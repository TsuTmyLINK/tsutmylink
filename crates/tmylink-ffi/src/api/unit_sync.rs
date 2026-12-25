//! Chế độ Đơn vị (ADR-0022, TT3): cầu tới `tmylink-sync` - kích hoạt thiết bị, bộ máy đồng bộ chạy nền, đọc bản đệm,
//! xếp lệnh, lệnh bị từ chối. Giao thức: `docs/api/dong-bo.md`.
//!
//! Luồng giao diện:
//! 1. Sinh khoá P-256 KHÔNG xuất được trong kho khoá nền tảng (Android Keystore / Windows CNG-TPM) + khoá bản đệm 32 byte
//!    ([`super::directory::generate_db_key`], cất như khoá kho) ⇒ [`unit_activate`] với mã quản trị cấp ⇒ màn xác nhận
//!    họ tên + tên đơn vị.
//! 2. [`UnitSync::open`] với hàm ký (Dart gọi kho khoá nền tảng; khoá riêng KHÔNG BAO GIỜ qua cầu) ⇒ [`UnitSync::events`]
//!    bắt đầu đồng bộ và trả luồng [`UnitEvent`].
//! 3. Sự kiện `Revoked`: bị thu hồi (bản đệm đã xoá trong tệp - kể cả khi bước đó hỏng, app vẫn làm tiếp) ⇒ CHỜ `Stopped`
//!    (bộ máy đã nhả tệp) ⇒ `dispose()` đối tượng ⇒ [`unit_wipe_cache`] ⇒ xoá khoá bản đệm + khoá thiết bị trong kho khoá
//!    nền tảng ⇒ về màn kích hoạt. Xoá tệp trước `Stopped` trên Windows hỏng (`unit.wipe`, tệp còn mở).
//!
//! Máy chủ chỉ chọn được trong [`UnitEnv`] (production / staging): app không có đường trỏ tới máy chủ tuỳ ý.

use std::future::Future;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use flutter_rust_bridge::{DartFnFuture, frb};
use serde_json::{Map, Value};
use tmylink_sync::ban_dem::xoa_tep;
use tmylink_sync::dong_bo::{DieuKhien, DongBo, SuKien, TrangThai, kich_hoat};
use tmylink_sync::ky::KyThietBi;
use tmylink_sync::mang::{CauHinh, MangThat};
use tmylink_sync::thong_diep::{BanGhi, Kieu, Lenh};
use tmylink_sync::{BanDem, KetQua, LenhLoi, LenhMoi, Loi, TomTat};
use tokio::runtime::Runtime;
use tokio::sync::Notify;
use tokio::sync::mpsc::UnboundedReceiver;

use super::error::{ApiError, ApiResult};
use crate::doc_quyen::Quyen;
use crate::frb_generated::StreamSink;

/// Chờ hàm ký của Dart tối đa chừng này (hộp thoại xác thực của hệ điều hành) rồi coi là ký thất bại.
const KY_TOI_DA: Duration = Duration::from_mins(2);
/// Bị đòi nhường bản đệm ⇒ đóng WebSocket tử tế trong chừng này rồi cắt (đang chờ HTTP cũng bỏ: mỗi thay đổi bản đệm là một
/// giao dịch đồng bộ, lệnh gửi dở gửi lại cùng `khoa`).
const DONG_KHI_NHUONG: Duration = Duration::from_secs(2);
/// Giao diện chờ bên đang giữ nhả tối đa chừng này (> [`DONG_KHI_NHUONG`]).
const GIAO_DIEN_CHO: Duration = Duration::from_secs(8);
/// Mở mà không bắt đầu trong chừng này ⇒ nhả bản đệm.
const CHUA_CHAY_TOI_DA: Duration = Duration::from_secs(30);
/// Tác vụ nền chờ chừng này xem bên giữ có phải bộ máy mồ côi không.
const NEN_CHO: Duration = Duration::from_secs(4);

impl From<Loi> for ApiError {
    fn from(e: Loi) -> Self {
        // Chi tiết chỉ là mã + trạng thái HTTP: lỗi mạng/SQLite có thể kèm địa chỉ hoặc câu lệnh.
        let detail = match &e {
            Loi::MayChu { trang_thai, loi, .. } => format!("máy chủ {trang_thai} {loi}"),
            Loi::LenhSai(s) | Loi::CauHinh(s) => (*s).to_owned(),
            _ => e.ma().to_owned(),
        };
        // Mã của bộ kiểm tệp dùng chung với chế độ Trên máy: cùng một câu báo lỗi.
        if e.ma().starts_with("attachment.") {
            return Self::new(e.ma(), detail);
        }
        Self::new(&format!("unit.{}", e.ma()), detail)
    }
}

fn runtime() -> ApiResult<&'static Runtime> {
    static RT: OnceLock<Option<Runtime>> = OnceLock::new();
    RT.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .thread_name("tmylink-dong-bo")
            .enable_all()
            .build()
            .ok()
    })
    .as_ref()
    .ok_or_else(|| ApiError::new("unit.runtime", "không dựng được runtime đồng bộ"))
}

/// Máy chủ API đơn vị.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnitEnv {
    /// `api-tmylink.tsumind.com`.
    Production,
    /// `api-thu-tmylink.tsumind.com` - chỉ dữ liệu giả (bản dựng thử).
    Staging,
}

impl UnitEnv {
    fn cau_hinh(self) -> CauHinh {
        match self {
            Self::Production => CauHinh::production(),
            Self::Staging => CauHinh::staging(),
        }
    }
}

fn mo_ban_dem(cache_path: &str, db_key: Vec<u8>, create: bool) -> ApiResult<BanDem> {
    let key = super::directory::once_key(db_key)?;
    Ok(BanDem::mo(Path::new(cache_path), &key, create)?)
}

fn kieu(kind: &str) -> ApiResult<Kieu> {
    Kieu::tu_ten(kind).ok_or_else(|| ApiError::new("unit.bad_kind", "loại bản ghi không hỗ trợ"))
}

fn doi_tuong_json(data_json: &str) -> ApiResult<Map<String, Value>> {
    match serde_json::from_str::<Value>(data_json) {
        Ok(Value::Object(o)) => Ok(o),
        _ => Err(ApiError::new(
            "unit.bad_data",
            "dữ liệu lệnh phải là đối tượng JSON",
        )),
    }
}

// ---------------------------------------------------------------- DTO

/// Kết quả kích hoạt (màn xác nhận).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitActivation {
    /// Mã thiết bị máy chủ cấp.
    pub device: String,
    /// Mã tài khoản.
    pub account: String,
    /// Họ tên chủ tài khoản.
    pub full_name: String,
    /// Mã đơn vị.
    pub unit: String,
    /// Tên đơn vị.
    pub unit_name: String,
}

/// Danh tính đã lưu trong bản đệm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitIdentity {
    /// Mã thiết bị.
    pub device: String,
    /// Mã tài khoản.
    pub account: String,
    /// Mã đơn vị.
    pub unit: String,
}

/// Một bản ghi trong bản đệm (đã chiếu theo quyền ở máy chủ).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitRecord {
    /// `don_vi` | `bo_phan` | `tai_khoan` | `van_ban`.
    pub kind: String,
    /// Mã định danh.
    pub id: String,
    /// Phiên bản (gửi làm `base_version` khi sửa).
    pub version: i64,
    /// `seq` lần đổi cuối.
    pub seq: i64,
    /// Các trường, dạng đối tượng JSON.
    pub data_json: String,
}

impl From<BanGhi> for UnitRecord {
    fn from(b: BanGhi) -> Self {
        Self {
            kind: b.kieu.ten().to_owned(),
            id: b.id,
            version: b.version,
            seq: b.seq,
            data_json: Value::Object(b.du_lieu).to_string(),
        }
    }
}

/// Lệnh trong hàng đợi (giao diện phủ lên bản ghi để hiện "Chưa gửi").
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitCommand {
    /// Khoá idempotency.
    pub key: String,
    /// Hành động (`quyen.json` `hanh_dong`).
    pub action: String,
    /// Bản ghi đích.
    pub id: Option<String>,
    /// Phiên bản bản ghi lúc thao tác.
    pub base_version: Option<i64>,
    /// Dữ liệu lệnh, dạng đối tượng JSON.
    pub data_json: String,
}

impl From<Lenh> for UnitCommand {
    fn from(l: Lenh) -> Self {
        Self {
            key: l.khoa,
            action: l.loai,
            id: l.id,
            base_version: l.base_version,
            data_json: Value::Object(l.du_lieu).to_string(),
        }
    }
}

/// Lệnh vừa thao tác, chưa xếp hàng.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitNewCommand {
    /// Loại lệnh.
    pub action: String,
    /// Bản ghi đích.
    pub id: Option<String>,
    /// Phiên bản bản ghi lúc thao tác.
    pub base_version: Option<i64>,
    /// Dữ liệu lệnh, dạng đối tượng JSON.
    pub data_json: String,
}

/// Một văn bản trong thùng rác.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitTrashedDoc {
    /// Mã văn bản.
    pub id: String,
    /// Phiên bản (gửi làm `base_version`).
    pub version: i64,
    /// Văn bản đến (`false` = đi).
    pub incoming: bool,
    /// Số, ký hiệu.
    pub number: String,
    /// Ngày ban hành `YYYY-MM-DD`.
    pub issued_on: Option<String>,
    /// Cơ quan ban hành.
    pub issuer: String,
    /// Trích yếu.
    pub summary: String,
    /// Lúc bị xoá (mili-giây Unix).
    pub deleted_at_ms: i64,
    /// Tài khoản đã xoá.
    pub deleted_by: Option<String>,
    /// Người dùng máy này được xoá hẳn văn bản này.
    pub can_purge: bool,
}

/// Danh sách thùng rác, mới xoá trước.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitTrash {
    /// Văn bản khôi phục được.
    pub docs: Vec<UnitTrashedDoc>,
    /// Còn văn bản cũ hơn chưa liệt kê.
    pub more: bool,
}

/// Một trường đổi trong một lần sửa; giá trị trống ⇒ danh sách rỗng, danh sách ⇒ từng mã.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitFieldChange {
    /// Tên trường ở máy chủ (`han_xu_ly`...).
    pub field: String,
    /// Giá trị trước.
    pub before: Vec<String>,
    /// Giá trị sau.
    pub after: Vec<String>,
}

/// Một lần sửa văn bản.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitEdit {
    /// Phiên bản sau lần sửa.
    pub version: i64,
    /// Lúc sửa (mili-giây Unix).
    pub at_ms: i64,
    /// Tài khoản đã sửa.
    pub by: String,
    /// Loại lệnh.
    pub action: String,
    /// Các trường đổi.
    pub changes: Vec<UnitFieldChange>,
}

/// Một trang lịch sử sửa, mới nhất trước.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitHistory {
    /// Các lần sửa.
    pub edits: Vec<UnitEdit>,
    /// Còn lần sửa cũ hơn.
    pub more: bool,
}

/// Lệnh bị máy chủ từ chối.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitFailedCommand {
    /// Lệnh gốc.
    pub command: UnitCommand,
    /// Mã lỗi (`xung_dot`, `khong_du_quyen`, `khong_tim_thay`, `du_lieu_sai`...).
    pub code: String,
    /// Lúc bị từ chối (mili-giây Unix).
    pub at_ms: i64,
}

impl From<LenhLoi> for UnitFailedCommand {
    fn from(l: LenhLoi) -> Self {
        Self {
            command: l.lenh.into(),
            code: l.ma_loi,
            at_ms: l.luc,
        }
    }
}

/// Tệp đính kèm máy chủ đã nhận.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitFile {
    /// Mã tệp.
    pub id: String,
    /// Tên đã làm sạch (an toàn làm tên tệp trên đĩa).
    pub name: String,
    /// Kiểu MIME.
    pub mime: String,
    /// Cỡ (byte).
    pub size: i64,
    /// SHA-256 hex thường.
    pub sha256: String,
    /// Tài khoản tải lên.
    pub uploader: String,
    /// Lúc tải lên (mili-giây Unix).
    pub uploaded_at_ms: i64,
    /// Nội dung có sẵn trên máy: mở được khi mất mạng.
    pub downloaded: bool,
}

/// Tệp ở máy này chờ gửi hoặc bị từ chối.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitPendingFile {
    /// Mã tệp (đổi khi gửi lại một tệp bị `du_lieu_sai`: đọc lại danh sách sau [`UnitSync::retry_file`]).
    pub id: String,
    /// Văn bản chứa tệp.
    pub document: String,
    /// Tên đã làm sạch.
    pub name: String,
    /// Cỡ (byte).
    pub size: i64,
    /// SHA-256 hex thường.
    pub sha256: String,
    /// Mã lỗi khi máy chủ từ chối; `None` = đang chờ gửi.
    pub code: Option<String>,
}

/// Loại sự kiện đồng bộ.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UnitEventKind {
    /// Đang lấy phiên / ảnh chụp / nối.
    Connecting,
    /// Trực tuyến: thay đổi tới ngay.
    Online,
    /// Mất kết nối; thử lại sau `retry_ms`; `code` là mã lỗi cuối.
    Offline,
    /// Bộ máy đã dừng VÀ đã nhả bản đệm (sau `Revoked`: lúc này mới `dispose()` + xoá tệp).
    Stopped,
    /// Bản đệm đổi (`updated` thêm/thay, `removed` rời): vẽ lại danh sách.
    DataChanged,
    /// Lệnh `key` bị từ chối với `code` (nằm trong [`UnitSync::failed`]).
    CommandRejected,
    /// Tệp chờ gửi `key` bị máy chủ từ chối hẳn với `code` (nằm trong [`UnitSync::pending_files`]).
    FileRejected,
    /// Máy chủ báo gửi quá nhiều: lệnh nằm lại trong hàng, tự gửi lại sau `retry_ms`. Kết nối vẫn mở.
    SendPaused,
    /// Hết hoãn: hàng lệnh đã gửi được trở lại.
    SendResumed,
    /// Thiết bị/tài khoản bị thu hồi - luôn theo sau bởi `Stopped`; xem đầu module.
    Revoked,
    /// Thiết bị mở kết nối mới ở nơi khác: dừng, không tự nối lại.
    Replaced,
    /// Lỗi không tự khắc phục (`code`): bản đệm hỏng, chưa kích hoạt.
    Error,
}

/// Sự kiện đồng bộ (trường không dùng của loại đó để trống/0).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnitEvent {
    /// Loại.
    pub kind: UnitEventKind,
    /// Mã lỗi (`Offline`, `CommandRejected`, `FileRejected`, `Error`).
    pub code: Option<String>,
    /// Khoá lệnh (`CommandRejected`) hoặc mã tệp (`FileRejected`).
    pub key: Option<String>,
    /// Chờ trước lần thử kế, mili-giây (`Offline`, `SendPaused`).
    pub retry_ms: Option<u64>,
    /// Số bản ghi thêm/thay (`DataChanged`).
    pub updated: u32,
    /// Số bản ghi rời bản đệm (`DataChanged`).
    pub removed: u32,
    /// Số tệp chưa gửi bị bỏ vì người dùng không còn thấy văn bản (`DataChanged`).
    pub files_dropped: u32,
}

fn dem(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

impl From<SuKien> for UnitEvent {
    fn from(s: SuKien) -> Self {
        let mut e = Self {
            kind: UnitEventKind::Stopped,
            code: None,
            key: None,
            retry_ms: None,
            updated: 0,
            removed: 0,
            files_dropped: 0,
        };
        match s {
            SuKien::KetNoi(TrangThai::DangNoi) => e.kind = UnitEventKind::Connecting,
            SuKien::KetNoi(TrangThai::TrucTuyen) => e.kind = UnitEventKind::Online,
            SuKien::KetNoi(TrangThai::NgoaiTuyen { thu_lai_sau, ma }) => {
                e.kind = UnitEventKind::Offline;
                e.code = Some(ma.to_owned());
                e.retry_ms = Some(u64::try_from(thu_lai_sau.as_millis()).unwrap_or(u64::MAX));
            }
            SuKien::KetNoi(TrangThai::DaDung) => {}
            SuKien::DuLieuDoi(t) => {
                e.kind = UnitEventKind::DataChanged;
                e.updated = dem(t.cap_nhat);
                e.removed = dem(t.xoa);
                e.files_dropped = dem(t.tep_bo);
            }
            SuKien::LenhBiTuChoi { khoa, ma_loi } => {
                e.kind = UnitEventKind::CommandRejected;
                e.key = Some(khoa);
                e.code = Some(ma_loi);
            }
            SuKien::TepBiTuChoi { id, ma_loi } => {
                e.kind = UnitEventKind::FileRejected;
                e.key = Some(id);
                e.code = Some(ma_loi);
            }
            SuKien::HoanGui(cho) => {
                e.kind = UnitEventKind::SendPaused;
                e.retry_ms = Some(u64::try_from(cho.as_millis()).unwrap_or(u64::MAX));
            }
            SuKien::HetHoanGui => e.kind = UnitEventKind::SendResumed,
            SuKien::ThuHoi => e.kind = UnitEventKind::Revoked,
            SuKien::BiThayThe => e.kind = UnitEventKind::Replaced,
            SuKien::Loi(ma) => {
                e.kind = UnitEventKind::Error;
                e.code = Some(ma.to_owned());
            }
        }
        e
    }
}

// ---------------------------------------------------------------- ký qua Dart

type HamKy = Arc<dyn Fn(Vec<u8>) -> DartFnFuture<Vec<u8>> + Send + Sync>;

/// Ký bằng hàm Dart (kho khoá nền tảng). Hàm Dart PHẢI bắt mọi ngoại lệ và trả danh sách rỗng khi thất bại; future
/// chạy trong tác vụ riêng nên kể cả khi cầu nối hoảng (ngoại lệ lọt qua) bộ máy chỉ nhận [`Loi::Ky`] và lùi dần.
struct KyDart(HamKy);

impl KyThietBi for KyDart {
    fn ky(&self, du_lieu: Vec<u8>) -> impl Future<Output = KetQua<Vec<u8>>> + Send {
        let f = (self.0)(du_lieu);
        async move {
            match tokio::time::timeout(KY_TOI_DA, tokio::spawn(f)).await {
                Ok(Ok(k)) if !k.is_empty() => Ok(k),
                _ => Err(Loi::Ky),
            }
        }
    }
}

// ---------------------------------------------------------------- mã kích hoạt

/// Liên kết kích hoạt quản trị cấp (`server/src/quan-tri.ts`): `https://tmylink.tsumind.com/kich-hoat#<MÃ>`. Mã nằm sau
/// `#` nên không bao giờ tới máy chủ website hay nhật ký truy cập.
const LIEN_KET_KICH_HOAT: &str = "https://tmylink.tsumind.com/kich-hoat";
const CROCKFORD: &str = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const DO_DAI_MA: usize = 12;

/// Rút mã kích hoạt từ chữ người dùng gõ/dán (mã trần hoặc liên kết kích hoạt) hoặc nội dung QR, chuẩn hoá như máy chủ
/// (`chuanHoaMa`: bỏ khoảng trắng/gạch, viết hoa, I/L ⇒ 1, O ⇒ 0). Sai khuôn hoặc liên kết khác ⇒ `None`.
#[frb(sync)]
#[must_use]
pub fn unit_activation_code(input: String) -> Option<String> {
    let s = input.trim();
    if s.len() > 128 {
        return None;
    }
    let ma = match s.split_once('#') {
        Some((dau, ma)) => {
            let dau = dau.strip_suffix('/').unwrap_or(dau);
            if !dau.eq_ignore_ascii_case(LIEN_KET_KICH_HOAT) {
                return None;
            }
            ma
        }
        None if s.contains(':') || s.contains('/') => return None,
        None => s,
    };
    let ma: String = ma
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| match c.to_ascii_uppercase() {
            'I' | 'L' => '1',
            'O' => '0',
            c => c,
        })
        .collect();
    (ma.len() == DO_DAI_MA && ma.chars().all(|c| CROCKFORD.contains(c))).then_some(ma)
}

/// Tìm liên kết kích hoạt trong ảnh xám (kênh Y của khung camera) ⇒ mã đã chuẩn hoá. Không thấy ⇒ `None`. Giải mã bằng
/// Rust thuần như ghép đôi (không SDK nhận dạng có mạng).
#[must_use]
pub fn unit_qr_scan_luma(width: u32, height: u32, row_stride: u32, luma: Vec<u8>) -> Option<String> {
    super::link::quet_qr(width, height, row_stride, &luma, |s| {
        unit_activation_code(s.to_owned()).is_some()
    })
    .and_then(unit_activation_code)
}

// ---------------------------------------------------------------- API

/// Kích hoạt thiết bị bằng `code` quản trị cấp (QR hoặc gõ tay). Tạo bản đệm mới ở `cache_path` (phải chưa kích hoạt) và
/// ghi danh tính. `public_key_spki` = SPKI DER của khoá P-256 vừa sinh trong kho khoá nền tảng; `platform` =
/// `android` | `windows`. Lỗi: `unit.may_chu` (chi tiết có mã máy chủ, vd. `ma_sai`, `ma_het_han`), `unit.mang`,
/// `unit.lenh_sai` (mã sai khuôn / bản đệm đã kích hoạt). `hardware_key`: khoá nằm trong TPM/StrongBox/TEE.
#[expect(clippy::too_many_arguments, reason = "tham số có tên ở phía Dart")]
pub fn unit_activate(
    env: UnitEnv,
    cache_path: String,
    db_key: Vec<u8>,
    code: String,
    public_key_spki: Vec<u8>,
    device_name: String,
    platform: String,
    hardware_key: bool,
) -> ApiResult<UnitActivation> {
    let mut bd = mo_ban_dem(&cache_path, db_key, true)?;
    let mang = MangThat::moi(&env.cau_hinh())?;
    let k = runtime()?.block_on(kich_hoat(
        &mang,
        &mut bd,
        code.trim(),
        &public_key_spki,
        &device_name,
        &platform,
        hardware_key,
    ))?;
    Ok(UnitActivation {
        device: k.thiet_bi,
        account: k.tai_khoan,
        full_name: k.ho_ten,
        unit: k.don_vi,
        unit_name: k.ten_don_vi,
    })
}

/// Xoá tệp bản đệm (sau `Revoked`, hoặc người dùng rời đơn vị). Gọi SAU khi đã `dispose()` mọi [`UnitSync`] trên tệp
/// này (Windows không xoá được tệp đang mở).
pub fn unit_wipe_cache(cache_path: String) -> ApiResult<()> {
    // Tác vụ nền có thể đang chạy trên tệp này ⇒ đòi nhường trước; hết hạn chờ vẫn xoá (thu hồi không được bỏ dở).
    let _quyen = Quyen::gianh(&cache_path, false, GIAO_DIEN_CHO);
    xoa_tep(Path::new(&cache_path)).map_err(|_| ApiError::new("unit.wipe", "không xoá được bản đệm"))
}

type ChoChay = (DongBo<MangThat, KyDart>, UnboundedReceiver<SuKien>, Quyen);

/// Chạy bộ máy tới khi xong hoặc bị đòi nhường, rồi mới nhả quyền trên bản đệm.
async fn chay_co_quyen(chay: impl Future<Output = KetQua<()>> + Send, dk: DieuKhien, quyen: Quyen) {
    // `Box::pin`, không `std::pin::pin!`: bộ sinh mã cầu không đọc được cú pháp `super let` mà macro đó bung ra.
    let mut chay = Box::pin(chay);
    tokio::select! {
        _ = &mut chay => {}
        () = quyen.cho_nhuong() => {
            dk.dung();
            let _ = tokio::time::timeout(DONG_KHI_NHUONG, &mut chay).await;
        }
    }
    // Bỏ bộ máy (nhả bản đệm) TRƯỚC khi nhả quyền.
    drop(chay);
    drop(quyen);
}

/// Bộ máy đồng bộ của một bản đệm đã kích hoạt.
#[frb(opaque)]
pub struct UnitSync {
    dk: DieuKhien,
    thoi_mo: Arc<Notify>,
    cho_chay: Arc<Mutex<Option<ChoChay>>>,
}

impl std::fmt::Debug for UnitSync {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("UnitSync")
    }
}

impl UnitSync {
    /// Mở bản đệm đã kích hoạt (chưa nối mạng - gọi [`Self::events`] để bắt đầu). `sign` ký ES256 bằng khoá thiết bị,
    /// trả chữ ký DER hoặc thô 64 byte; thất bại ⇒ trả danh sách RỖNG (không ném).
    ///
    /// Mỗi bản đệm chỉ một bộ máy trong tiến trình (`doc_quyen.rs`). `background` = tác vụ nền Android: giao diện đang giữ ⇒
    /// thúc nó nối lại ngay và trả lỗi `unit.busy`. Giao diện (`false`) thì đòi bên đang giữ nhường.
    pub fn open(
        env: UnitEnv,
        cache_path: String,
        db_key: Vec<u8>,
        background: bool,
        sign: impl Fn(Vec<u8>) -> DartFnFuture<Vec<u8>> + Send + Sync + 'static,
    ) -> ApiResult<UnitSync> {
        let cho = if background { NEN_CHO } else { GIAO_DIEN_CHO };
        let quyen = Quyen::gianh(&cache_path, background, cho)
            .ok_or_else(|| ApiError::new("unit.busy", "bản đệm đang được đồng bộ"))?;
        let bd = mo_ban_dem(&cache_path, db_key, false)?;
        if bd.danh_tinh()?.is_none() {
            return Err(ApiError::new("unit.not_activated", "bản đệm chưa kích hoạt"));
        }
        let mang = MangThat::moi(&env.cau_hinh())?;
        let (bo_may, dk, nhan) = DongBo::moi(mang, KyDart(Arc::new(sign)), &env.cau_hinh(), bd);
        let nhuong = quyen.cho_nhuong();
        let cho_chay = Arc::new(Mutex::new(Some((bo_may, nhan, quyen))));
        // Chưa gọi `events` mà bị đòi nhường, hoặc quá hạn (isolate mất ngay lúc `open` trả về: cầu nối làm rò đối tượng này,
        // không bao giờ bỏ) ⇒ thu lại quyền. `Weak`: không giữ quyền hộ đối tượng đã bỏ.
        let yeu = Arc::downgrade(&cho_chay);
        runtime()?.spawn(async move {
            let _ = tokio::time::timeout(CHUA_CHAY_TOI_DA, nhuong).await;
            if let Some(c) = yeu.upgrade() {
                let bo = c.lock().ok().and_then(|mut c| c.take());
                drop(bo);
            }
        });
        Ok(Self {
            dk,
            thoi_mo: Arc::default(),
            cho_chay,
        })
    }

    /// Bắt đầu đồng bộ (một lần) và đẩy sự kiện vào `sink` tới khi bộ máy dừng. Gọi lần hai ⇒ `unit.already_started`.
    pub fn events(&self, sink: StreamSink<UnitEvent>) -> ApiResult<()> {
        let (bo_may, mut nhan, quyen) = self
            .cho_chay
            .lock()
            .map_err(|_| ApiError::new("internal.poisoned", "khoá hỏng"))?
            .take()
            .ok_or_else(|| ApiError::new("unit.already_started", "đồng bộ đã chạy"))?;
        let rt = runtime()?;
        let tay = quyen.tay();
        rt.spawn(chay_co_quyen(bo_may.chay(), self.dk.clone(), quyen));
        let dk = self.dk.clone();
        rt.spawn(async move {
            loop {
                let su_kien = tokio::select! {
                    s = nhan.recv() => match s {
                        Some(s) => s,
                        None => break,
                    },
                    // Tác vụ nền gọi: thử nối ngay + gửi một sự kiện rỗng để biết Dart còn nghe không.
                    () = tay.cho_goi() => {
                        dk.noi_ngay();
                        SuKien::DuLieuDoi(TomTat::default())
                    }
                };
                // Isolate đã mất (Android huỷ activity, tiến trình còn) ⇒ bộ máy mồ côi: dừng, nhả bản đệm.
                if sink.add(su_kien.into()).is_err() {
                    tay.tu_nhuong();
                }
            }
        });
        Ok(())
    }

    /// Dừng đồng bộ (đóng WebSocket bình thường). Hàng đợi lệnh giữ nguyên trong bản đệm.
    #[frb(sync)]
    pub fn stop(&self) {
        self.dk.dung();
    }

    /// Danh tính trong bản đệm (`None` sau khi bị thu hồi).
    pub fn identity(&self) -> ApiResult<Option<UnitIdentity>> {
        Ok(self.dk.voi_ban_dem(|b| b.danh_tinh())?.map(|d| UnitIdentity {
            device: d.thiet_bi,
            account: d.tai_khoan,
            unit: d.don_vi,
        }))
    }

    /// Mọi bản ghi loại `kind`.
    pub fn records(&self, kind: String) -> ApiResult<Vec<UnitRecord>> {
        let k = kieu(&kind)?;
        Ok(self
            .dk
            .voi_ban_dem(|b| b.danh_sach(k))?
            .into_iter()
            .map(Into::into)
            .collect())
    }

    /// Một bản ghi.
    pub fn record(&self, kind: String, id: String) -> ApiResult<Option<UnitRecord>> {
        let k = kieu(&kind)?;
        Ok(self.dk.voi_ban_dem(|b| b.doc(k, &id))?.map(Into::into))
    }

    /// Xếp lệnh người dùng vừa thao tác và gửi ngay nếu trực tuyến. Trả khoá lệnh. `data_json` là đối tượng JSON.
    pub fn enqueue(
        &self,
        action: String,
        id: Option<String>,
        base_version: Option<i64>,
        data_json: String,
    ) -> ApiResult<String> {
        let du = doi_tuong_json(&data_json)?;
        Ok(self.dk.them_lenh(&action, id.as_deref(), base_version, du)?)
    }

    /// Xếp cả lô (thao tác trên nhiều văn bản, tối đa 100) trong một giao dịch: đủ hết hoặc không lệnh nào. Trả khoá theo thứ tự.
    pub fn enqueue_all(&self, commands: Vec<UnitNewCommand>) -> ApiResult<Vec<String>> {
        let ds = commands
            .into_iter()
            .map(|c| {
                Ok(LenhMoi {
                    du_lieu: doi_tuong_json(&c.data_json)?,
                    loai: c.action,
                    id: c.id,
                    base_version: c.base_version,
                })
            })
            .collect::<ApiResult<Vec<_>>>()?;
        Ok(self.dk.them_nhieu_lenh(ds)?)
    }

    /// Thùng rác của đơn vị, hỏi thẳng máy chủ (cần mạng). Không lưu gì trên máy.
    pub async fn trash(&self) -> ApiResult<UnitTrash> {
        let r = self.dk.thung_rac().await?;
        Ok(UnitTrash {
            docs: r
                .van_ban
                .into_iter()
                .map(|d| UnitTrashedDoc {
                    id: d.id,
                    version: d.version,
                    incoming: d.chieu == "den",
                    number: d.so_ky_hieu,
                    issued_on: d.ngay_ban_hanh,
                    issuer: d.co_quan_ban_hanh,
                    summary: d.trich_yeu,
                    deleted_at_ms: d.xoa_luc,
                    deleted_by: d.nguoi_xoa,
                    can_purge: d.xoa_han,
                })
                .collect(),
            more: r.con_nua,
        })
    }

    /// Lịch sử sửa một văn bản, hỏi thẳng máy chủ (cần mạng); `before` ⇒ trang kế (phiên bản nhỏ hơn). Không lưu gì trên máy.
    pub async fn history(&self, document: String, before: Option<i64>) -> ApiResult<UnitHistory> {
        let r = self.dk.lich_su(&document, before).await?;
        Ok(UnitHistory {
            edits: r
                .muc
                .into_iter()
                .map(|m| UnitEdit {
                    version: m.version,
                    at_ms: m.luc,
                    by: m.nguoi,
                    action: m.lenh,
                    changes: m
                        .doi
                        .into_iter()
                        .map(|d| UnitFieldChange {
                            field: d.truong,
                            before: d.cu,
                            after: d.moi,
                        })
                        .collect(),
                })
                .collect(),
            more: r.con_nua,
        })
    }

    /// Gộp thêm trường vào lệnh CHƯA từng gửi; `false` ⇒ lệnh đã rời máy, xếp lệnh mới bằng [`Self::enqueue`].
    pub fn merge_pending(&self, key: String, data_json: String) -> ApiResult<bool> {
        let du = doi_tuong_json(&data_json)?;
        let ok = self.dk.voi_ban_dem(|b| b.gop_lenh(&key, du))?;
        if ok {
            self.dk.bao_co_lenh();
        }
        Ok(ok)
    }

    /// Lệnh đang chờ gửi, theo thứ tự xếp.
    pub fn pending(&self) -> ApiResult<Vec<UnitCommand>> {
        Ok(self
            .dk
            .voi_ban_dem(|b| b.lenh_cho())?
            .into_iter()
            .map(Into::into)
            .collect())
    }

    /// Lệnh bị từ chối, mới nhất trước.
    pub fn failed(&self) -> ApiResult<Vec<UnitFailedCommand>> {
        Ok(self
            .dk
            .voi_ban_dem(|b| b.lenh_loi())?
            .into_iter()
            .map(Into::into)
            .collect())
    }

    /// Đưa lệnh bị từ chối về hàng đợi (vd. sau xung đột, với `base_version` mới người dùng đã xem).
    pub fn retry_failed(&self, key: String, base_version: Option<i64>) -> ApiResult<bool> {
        let ok = self.dk.voi_ban_dem(|b| b.thu_lai_lenh_loi(&key, base_version))?;
        if ok {
            self.dk.bao_co_lenh();
        }
        Ok(ok)
    }

    /// Bỏ hẳn lệnh bị từ chối.
    pub fn drop_failed(&self, key: String) -> ApiResult<bool> {
        Ok(self.dk.voi_ban_dem(|b| b.bo_lenh_loi(&key))?)
    }

    /// Tệp của văn bản `document` máy chủ đã nhận.
    pub fn files(&self, document: String) -> ApiResult<Vec<UnitFile>> {
        Ok(self
            .dk
            .voi_ban_dem(|b| b.tep_van_ban(&document))?
            .into_iter()
            .map(|t| UnitFile {
                id: t.id,
                mime: mime_theo_duoi(&t.ten),
                name: t.ten,
                size: t.co,
                sha256: t.sha256,
                uploader: t.nguoi_tai_len,
                uploaded_at_ms: t.tai_len_luc,
                downloaded: t.da_tai,
            })
            .collect())
    }

    /// Tệp chờ gửi hoặc bị từ chối, của `document` hoặc của mọi văn bản.
    pub fn pending_files(&self, document: Option<String>) -> ApiResult<Vec<UnitPendingFile>> {
        Ok(self
            .dk
            .voi_ban_dem(|b| b.ds_tep_gui(document.as_deref()))?
            .into_iter()
            .map(|t| UnitPendingFile {
                id: t.id,
                document: t.van_ban,
                name: t.ten,
                size: t.co,
                sha256: t.sha256,
                code: t.ma_loi,
            })
            .collect())
    }

    /// Kiểm tệp (ADR-0017), xếp vào hàng gửi trong bản đệm mã hoá, gửi khi có mạng. Trả mã tệp; tệp sai ⇒ `attachment.*`.
    pub fn add_file(&self, document: String, name: String, data: Vec<u8>) -> ApiResult<String> {
        Ok(self.dk.them_tep(&document, &name, &data)?)
    }

    /// Gửi lại tệp bị từ chối.
    pub fn retry_file(&self, id: String) -> ApiResult<bool> {
        Ok(self.dk.thu_lai_tep(&id)?)
    }

    /// Bỏ một tệp chưa gửi hoặc bị từ chối. Lần gửi đang chạy vẫn có thể tới máy chủ.
    pub fn drop_file(&self, id: String) -> ApiResult<bool> {
        Ok(self.dk.voi_ban_dem(|b| b.bo_tep_gui(&id))?)
    }

    /// Nội dung tệp: có sẵn trên máy thì trả ngay, chưa có thì tải về, kiểm SHA-256 và giữ trong bản đệm mã hoá.
    /// [`Self::cancel_open`] ⇒ `unit.cancelled`.
    pub async fn open_file(&self, document: String, id: String) -> ApiResult<Vec<u8>> {
        let thoi = self.thoi_mo.notified();
        tokio::select! {
            kq = self.dk.mo_tep(&document, &id) => Ok(kq?),
            () = thoi => Err(ApiError::new("unit.cancelled", "người dùng thôi mở tệp")),
        }
    }

    /// Thôi mọi lần tải tệp đang chờ.
    #[frb(sync)]
    pub fn cancel_open(&self) {
        self.thoi_mo.notify_waiters();
    }
}

/// Kiểu MIME theo đuôi tệp, không theo lời khai của máy chủ (hệ điều hành chọn app mở theo kiểu này).
fn mime_theo_duoi(ten: &str) -> String {
    let duoi = ten.rsplit_once('.').map_or("", |(_, d)| d).to_lowercase();
    tmylink_core::attachment::kinds()
        .iter()
        .find(|k| k.ext == duoi)
        .map_or("application/octet-stream", |k| k.mime)
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tmylink_sync::DanhTinh;

    #[test]
    fn mime_khong_theo_may_chu() {
        assert_eq!(mime_theo_duoi("Kế hoạch.PDF"), "application/pdf");
        assert_eq!(mime_theo_duoi("a.pdf.apk"), "application/octet-stream");
        assert_eq!(mime_theo_duoi("khong-duoi"), "application/octet-stream");
    }

    #[test]
    fn ma_kich_hoat_tu_lien_ket_va_chu_go() {
        let ma = |s: &str| unit_activation_code(s.to_owned());
        assert_eq!(ma("ABCD-EFGH-JKMN").as_deref(), Some("ABCDEFGHJKMN"));
        assert_eq!(ma("  abcd efgh jkmn ").as_deref(), Some("ABCDEFGHJKMN"));
        // Crockford: I/L ⇒ 1, O ⇒ 0.
        assert_eq!(ma("ilo0-1234-5678").as_deref(), Some("110012345678"));
        assert_eq!(
            ma("https://tmylink.tsumind.com/kich-hoat#ABCDEFGHJKMN").as_deref(),
            Some("ABCDEFGHJKMN")
        );
        assert_eq!(
            ma("HTTPS://TMYLINK.TSUMIND.COM/kich-hoat/#abcd-efgh-jkmn").as_deref(),
            Some("ABCDEFGHJKMN")
        );
        for sai in [
            "",
            "ABCDEFGHJKM",   // 11 ký tự
            "ABCDEFGHJKMNP", // 13 ký tự
            "ABCDEFGHJKMU",  // U không thuộc Crockford
            "https://tmylink.tsumind.com.evil.vn/kich-hoat#ABCDEFGHJKMN",
            "https://evil.vn/kich-hoat#ABCDEFGHJKMN",
            "http://tmylink.tsumind.com/kich-hoat#ABCDEFGHJKMN", // không https
            "tsulink:ABCDEFGHJKMN",
            "tmylink.tsumind.com/ABCDEFGHJKMN",
            "ABCDÉFGHJKMN",
        ] {
            assert_eq!(ma(sai), None, "{sai}");
        }
        assert_eq!(ma(&"A".repeat(200)), None);
    }

    #[test]
    fn quet_qr_kich_hoat_bo_qua_anh_hong() {
        assert_eq!(unit_qr_scan_luma(0, 10, 10, vec![0; 100]), None);
        assert_eq!(unit_qr_scan_luma(10, 10, 10, vec![255; 50]), None);
        assert_eq!(unit_qr_scan_luma(16, 16, 16, vec![255; 256]), None);
        let (s, img) =
            super::super::link::tests::ve_qr("https://tmylink.tsumind.com/kich-hoat#abcd-efgh-jkmn");
        assert_eq!(unit_qr_scan_luma(s, s, s, img).as_deref(), Some("ABCDEFGHJKMN"));
        // QR ghép đôi TsuLink hoặc trang khác ⇒ bỏ qua.
        let (s, img) = super::super::link::tests::ve_qr("tsulink:1?app=tmylink&fp=AB");
        assert_eq!(unit_qr_scan_luma(s, s, s, img), None);
        let (s, img) = super::super::link::tests::ve_qr("https://evil.vn/kich-hoat#ABCDEFGHJKMN");
        assert_eq!(unit_qr_scan_luma(s, s, s, img), None);
    }

    fn ky_rong() -> impl Fn(Vec<u8>) -> DartFnFuture<Vec<u8>> + Send + Sync + 'static {
        |_| Box::pin(async { Vec::new() })
    }

    fn uuid() -> String {
        tmylink_sync::thong_diep::uuid_moi()
    }

    #[test]
    fn mo_ban_dem_chua_kich_hoat_bi_tu_choi_va_khoa_sai_do_dai() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("dv.db").to_string_lossy().into_owned();
        let e = UnitSync::open(UnitEnv::Staging, p.clone(), vec![1; 31], false, ky_rong()).unwrap_err();
        assert_eq!(e.code, "db.bad_key_length");
        drop(mo_ban_dem(&p, vec![1; 32], true).unwrap());
        let e = UnitSync::open(UnitEnv::Staging, p, vec![1; 32], false, ky_rong()).unwrap_err();
        assert_eq!(e.code, "unit.not_activated");
    }

    #[test]
    fn doc_ghi_ban_dem_qua_cau_khong_can_mang() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("dv.db").to_string_lossy().into_owned();
        let tk = uuid();
        let mut bd = mo_ban_dem(&p, vec![2; 32], true).unwrap();
        bd.dat_danh_tinh(&DanhTinh {
            thiet_bi: uuid(),
            tai_khoan: tk.clone(),
            don_vi: uuid(),
        })
        .unwrap();
        drop(bd);

        let s = UnitSync::open(UnitEnv::Staging, p.clone(), vec![2; 32], false, ky_rong()).unwrap();
        // Giao diện đang giữ ⇒ tác vụ nền bị từ chối.
        let ban = UnitSync::open(UnitEnv::Staging, p.clone(), vec![2; 32], true, ky_rong()).unwrap_err();
        assert_eq!(ban.code, "unit.busy");
        assert_eq!(s.identity().unwrap().unwrap().account, tk);
        assert_eq!(s.records("van_ban".into()).unwrap().len(), 0);
        assert_eq!(s.records("la".into()).unwrap_err().code, "unit.bad_kind");
        assert_eq!(
            s.enqueue("tao_van_ban".into(), None, None, "[1]".into())
                .unwrap_err()
                .code,
            "unit.bad_data"
        );
        assert_eq!(
            s.enqueue("Sai Loai".into(), None, None, "{}".into())
                .unwrap_err()
                .code,
            "unit.lenh_sai"
        );
        let k = s
            .enqueue(
                "tao_van_ban".into(),
                Some(uuid()),
                None,
                r#"{"trich_yeu":"a"}"#.into(),
            )
            .unwrap();
        assert!(
            s.merge_pending(k.clone(), r#"{"so_ky_hieu":"1/UB"}"#.into())
                .unwrap()
        );
        let cho = s.pending().unwrap();
        assert_eq!(cho.len(), 1);
        assert_eq!(cho[0].key, k);
        let du: Value = serde_json::from_str(&cho[0].data_json).unwrap();
        assert_eq!(
            (du["trich_yeu"].as_str(), du["so_ky_hieu"].as_str()),
            (Some("a"), Some("1/UB"))
        );
        assert_eq!(s.failed().unwrap().len(), 0);
        assert!(!s.drop_failed(k).unwrap());
        // Không có runtime ⇒ không bắt đầu; dừng trước khi chạy không lỗi.
        s.stop();
        drop(s);
        unit_wipe_cache(p.clone()).unwrap();
        assert!(!Path::new(&p).exists());
    }

    #[test]
    fn su_kien_doi_dung_loai() {
        let e: UnitEvent = SuKien::KetNoi(TrangThai::NgoaiTuyen {
            thu_lai_sau: Duration::from_millis(1500),
            ma: "mang",
        })
        .into();
        assert_eq!(
            (e.kind, e.code.as_deref(), e.retry_ms),
            (UnitEventKind::Offline, Some("mang"), Some(1500))
        );
        let e: UnitEvent = SuKien::DuLieuDoi(TomTat {
            cap_nhat: 3,
            xoa: 1,
            ..TomTat::default()
        })
        .into();
        assert_eq!((e.kind, e.updated, e.removed), (UnitEventKind::DataChanged, 3, 1));
        let e: UnitEvent = SuKien::LenhBiTuChoi {
            khoa: "k".into(),
            ma_loi: "xung_dot".into(),
        }
        .into();
        assert_eq!(
            (e.kind, e.key.as_deref(), e.code.as_deref()),
            (UnitEventKind::CommandRejected, Some("k"), Some("xung_dot"))
        );
        let e: UnitEvent = SuKien::HoanGui(Duration::from_secs(3600)).into();
        assert_eq!((e.kind, e.retry_ms), (UnitEventKind::SendPaused, Some(3_600_000)));
        for (s, k) in [
            (SuKien::HetHoanGui, UnitEventKind::SendResumed),
            (SuKien::ThuHoi, UnitEventKind::Revoked),
            (SuKien::BiThayThe, UnitEventKind::Replaced),
            (SuKien::KetNoi(TrangThai::TrucTuyen), UnitEventKind::Online),
            (SuKien::KetNoi(TrangThai::DangNoi), UnitEventKind::Connecting),
            (SuKien::KetNoi(TrangThai::DaDung), UnitEventKind::Stopped),
            (SuKien::Loi("ban_dem"), UnitEventKind::Error),
        ] {
            assert_eq!(UnitEvent::from(s).kind, k);
        }
    }

    #[test]
    fn loi_doi_ma_on_dinh_khong_lo_chi_tiet() {
        let e: ApiError = Loi::MayChu {
            trang_thai: 404,
            loi: "ma_sai".into(),
            cho_giay: None,
        }
        .into();
        assert_eq!(
            (e.code.as_str(), e.detail.as_str()),
            ("unit.may_chu", "máy chủ 404 ma_sai")
        );
        let e: ApiError = Loi::Mang("https://x/v1/phien lỗi tls".into()).into();
        assert_eq!((e.code.as_str(), e.detail.as_str()), ("unit.mang", "mang"));
        assert_eq!(ApiError::from(Loi::ThuHoi).code, "unit.thu_hoi");
    }

    #[test]
    fn mo_ma_chua_chay_van_nhuong_duoc_cho_giao_dien() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("dv.db").to_string_lossy().into_owned();
        let mut bd = mo_ban_dem(&p, vec![2; 32], true).unwrap();
        bd.dat_danh_tinh(&DanhTinh {
            thiet_bi: uuid(),
            tai_khoan: uuid(),
            don_vi: uuid(),
        })
        .unwrap();
        drop(bd);
        // Isolate mất ngay sau `open`: đối tượng bị rò, không ai gọi `events`.
        std::mem::forget(UnitSync::open(UnitEnv::Staging, p.clone(), vec![2; 32], true, ky_rong()).unwrap());
        assert!(Quyen::gianh(&p, false, GIAO_DIEN_CHO).is_some());
    }

    #[tokio::test(start_paused = true)]
    async fn bi_doi_nhuong_thi_dung_va_nha_ban_dem_ke_ca_khi_bo_may_treo() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("dv.db").to_string_lossy().into_owned();
        let mut bd = mo_ban_dem(&p, vec![2; 32], true).unwrap();
        bd.dat_danh_tinh(&DanhTinh {
            thiet_bi: uuid(),
            tai_khoan: uuid(),
            don_vi: uuid(),
        })
        .unwrap();
        drop(bd);
        let s = UnitSync::open(UnitEnv::Staging, p.clone(), vec![2; 32], true, ky_rong()).unwrap();
        let (_, _, quyen) = s.cho_chay.lock().unwrap().take().unwrap();
        let tay = quyen.tay();
        // Bộ máy treo mãi trong một lời gọi mạng.
        let t = tokio::spawn(chay_co_quyen(std::future::pending(), s.dk.clone(), quyen));
        tay.tu_nhuong();
        tokio::time::timeout(DONG_KHI_NHUONG * 2, t)
            .await
            .unwrap()
            .unwrap();
        assert!(Quyen::gianh(&p, true, Duration::ZERO).is_some());
    }

    #[tokio::test]
    async fn ky_dart_rong_hoac_hoang_thanh_loi_ky() {
        let rong = KyDart(Arc::new(ky_rong()));
        assert!(matches!(rong.ky(vec![1]).await, Err(Loi::Ky)));
        let hoang = KyDart(Arc::new(|_| Box::pin(async { panic!("ngoại lệ Dart") })));
        assert!(matches!(hoang.ky(vec![1]).await, Err(Loi::Ky)));
        let tot = KyDart(Arc::new(|d: Vec<u8>| Box::pin(async move { d })));
        assert_eq!(tot.ky(vec![9; 64]).await.unwrap(), vec![9; 64]);
    }
}
