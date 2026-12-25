//! Thông điệp giao thức đồng bộ `v1` (docs/api/dong-bo.md): bộ ĐỌC chặt cho mọi thứ từ máy chủ (dữ liệu mạng không tin
//! cậy - có fuzz `sync_message`) và bộ DỰNG thông điệp gửi lên.
//!
//! Quy tắc đọc: thân ≤ [`TRAN_THAN`]; `v` phải bằng [`PHIEN_BAN`]; trường bắt buộc đúng kiểu; mã định danh là UUIDv7 chữ
//! thường; `seq`/`version` là số nguyên an toàn của JavaScript (≤ 2^53 - 1); số phần tử có trần. Trường LẠ trong thông
//! điệp từ máy chủ được bỏ qua (máy chủ thêm trường mới trong cùng `v` không làm app cũ ngừng đồng bộ); phần tử thay đổi
//! có `kieu` lạ (loại bản ghi mở ở Phase sau) bị bỏ qua nhưng vẫn phải đúng khuôn.

use serde_json::{Map, Value};

use crate::loi::{KetQua, SaiThongDiep};

/// Phiên bản giao thức bản này nói.
pub const PHIEN_BAN: i64 = 1;
/// Trần thân một phản hồi HTTP hoặc một thông điệp WebSocket (16 MiB - trang ảnh chụp 500 văn bản dài vẫn dưới 4 MiB).
pub const TRAN_THAN: usize = 16 * 1024 * 1024;
/// Trần phần tử trong một trang/thông điệp (máy chủ gửi tối đa 500).
pub const TRAN_PHAN_TU: usize = 2_000;
/// Trần một lô lệnh (dong-bo.md mục 3).
pub const TRAN_LO: usize = 100;
/// Trần thân yêu cầu gửi lên (dong-bo.md: 256 KiB); lô được cắt dưới mức này.
pub const TRAN_THAN_GUI: usize = 240 * 1024;
/// Trần `du_lieu` của một lệnh khi xếp hàng (một lô luôn chứa được ít nhất một lệnh).
pub const TRAN_DU_LIEU_LENH: usize = 64 * 1024;
/// Số nguyên lớn nhất an toàn ở JavaScript - máy chủ không bao giờ sinh số lớn hơn.
pub const SO_AN_TOAN: i64 = (1 << 53) - 1;

/// Loại bản ghi đi qua đồng bộ (dong-bo.md mục 4), theo thứ tự ảnh chụp.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Kieu {
    /// Đơn vị (một bản ghi).
    DonVi,
    /// Bộ phận.
    BoPhan,
    /// Tài khoản (đã bỏ trường chỉ quản trị).
    TaiKhoan,
    /// Văn bản.
    VanBan,
    /// Nhắc việc theo lịch (TT5, chỉ người nhận thấy).
    Nhac,
    /// Đôn đốc (TT5): người nhận + lãnh đạo/trưởng bộ phận theo phạm vi văn bản.
    DonDoc,
}

impl Kieu {
    /// Mọi loại, theo thứ tự ảnh chụp.
    pub const TAT_CA: [Self; 6] = [
        Self::DonVi,
        Self::BoPhan,
        Self::TaiKhoan,
        Self::VanBan,
        Self::Nhac,
        Self::DonDoc,
    ];

    /// Tên trên giao thức.
    #[must_use]
    pub fn ten(self) -> &'static str {
        match self {
            Self::DonVi => "don_vi",
            Self::BoPhan => "bo_phan",
            Self::TaiKhoan => "tai_khoan",
            Self::VanBan => "van_ban",
            Self::Nhac => "nhac",
            Self::DonDoc => "don_doc",
        }
    }

    /// Đọc tên trên giao thức; lạ ⇒ `None`.
    #[must_use]
    pub fn tu_ten(s: &str) -> Option<Self> {
        Self::TAT_CA.into_iter().find(|k| k.ten() == s)
    }
}

/// Bản ghi như máy chủ chiếu theo quyền người hỏi.
#[derive(Debug, Clone, PartialEq)]
pub struct BanGhi {
    /// Loại.
    pub kieu: Kieu,
    /// Mã định danh (UUIDv7).
    pub id: String,
    /// Phiên bản bản ghi (tăng mỗi lần đổi).
    pub version: i64,
    /// `seq` của lần đổi cuối.
    pub seq: i64,
    /// Các trường đã chiếu theo quyền.
    pub du_lieu: Map<String, Value>,
}

/// Một phần tử thay đổi.
#[derive(Debug, Clone, PartialEq)]
pub enum PhanTu {
    /// Trạng thái hiện tại của bản ghi người hỏi được thấy.
    BanGhi(BanGhi),
    /// Người hỏi không còn được thấy ⇒ xoá khỏi bản đệm.
    ThuHoi {
        /// Loại.
        kieu: Kieu,
        /// Mã định danh.
        id: String,
        /// `seq` của lần đổi.
        seq: i64,
    },
    /// Bản ghi bị xoá hẳn ⇒ xoá khỏi bản đệm.
    Xoa {
        /// Loại.
        kieu: Kieu,
        /// Mã định danh.
        id: String,
        /// `seq` của lần đổi.
        seq: i64,
    },
}

/// Trang `GET /v1/thay-doi` hoặc sự kiện `thay_doi` qua WebSocket.
#[derive(Debug, Clone, PartialEq)]
pub struct TrangThayDoi {
    /// Phần tử (đã bỏ loại lạ).
    pub thay_doi: Vec<PhanTu>,
    /// Con trỏ mới.
    pub den: i64,
    /// Còn trang sau (HTTP); WebSocket luôn `false`.
    pub con_nua: bool,
}

/// Trang `GET /v1/anh-chup`.
#[derive(Debug, Clone, PartialEq)]
pub struct TrangAnhChup {
    /// Bản ghi (đã bỏ loại lạ).
    pub ban_ghi: Vec<BanGhi>,
    /// `seq` của ảnh chụp (cố định từ trang đầu).
    pub seq: i64,
    /// Con trỏ trang sau; `None` = trang cuối.
    pub trang_tiep: Option<String>,
}

/// Thông điệp máy chủ đẩy qua WebSocket.
#[derive(Debug, Clone, PartialEq)]
pub enum ThongDiepWs {
    /// Trả lời `ping`.
    Pong,
    /// Thay đổi đã chiếu theo quyền của kết nối này.
    ThayDoi(TrangThayDoi),
}

/// Kết quả một lệnh trong lô.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoaiKetQua {
    /// Đã áp.
    Ap,
    /// Đã áp ở lần gửi trước (cùng `khoa`) - không áp lại.
    Trung,
    /// Bị từ chối (`ma_loi`).
    TuChoi,
}

/// Kết quả một lệnh (`POST /v1/lenh`).
#[derive(Debug, Clone, PartialEq)]
pub struct KetQuaLenh {
    /// Khoá idempotency của lệnh.
    pub khoa: String,
    /// Kết quả.
    pub ket_qua: LoaiKetQua,
    /// Mã lỗi khi bị từ chối.
    pub ma_loi: Option<String>,
    /// `seq` của lần đổi (khi áp).
    pub seq: Option<i64>,
    /// Văn bản hiện tại đã chiếu theo quyền (khi áp/trùng/xung đột và người gửi còn thấy).
    pub ban_ghi: Option<BanGhi>,
}

/// Thân lỗi `{v, loi, chi_tiet?, xoa_ban_dem?}`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThanLoi {
    /// Mã lỗi.
    pub loi: String,
    /// Máy chủ yêu cầu xoá bản đệm (thiết bị/tài khoản bị thu hồi).
    pub xoa_ban_dem: bool,
}

/// Thách thức phiên.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThachThuc {
    /// Chuỗi base64url 32 byte.
    pub thach_thuc: String,
}

/// Phiên đã cấp.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Phien {
    /// Mã phiên (gửi bằng `Authorization: Bearer`).
    pub phien: String,
    /// Hết hạn (mili-giây Unix).
    pub het_han: i64,
    /// Tài khoản.
    pub tai_khoan: String,
    /// Vai trò.
    pub vai_tro: String,
    /// `seq` hiện tại của đơn vị.
    pub seq_hien_tai: i64,
}

/// Kết quả kích hoạt thiết bị.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct KichHoat {
    /// Mã thiết bị máy chủ cấp.
    pub thiet_bi: String,
    /// Tài khoản.
    pub tai_khoan: String,
    /// Họ tên chủ tài khoản (để màn kích hoạt xác nhận).
    pub ho_ten: String,
    /// Đơn vị.
    pub don_vi: String,
    /// Tên đơn vị.
    pub ten_don_vi: String,
}

/// Lệnh gửi lên (dong-bo.md mục 3).
#[derive(Debug, Clone, PartialEq)]
pub struct Lenh {
    /// Khoá idempotency UUIDv7 - tạo MỘT lần lúc người dùng thao tác, KHÔNG tạo lại khi gửi lại.
    pub khoa: String,
    /// Hành động (`quyen.json` `hanh_dong`).
    pub loai: String,
    /// Bản ghi đích.
    pub id: Option<String>,
    /// Phiên bản bản ghi app đang thấy (lệnh sửa).
    pub base_version: Option<i64>,
    /// Dữ liệu lệnh.
    pub du_lieu: Map<String, Value>,
}

// ---------------------------------------------------------------- kiểm giá trị đơn

/// UUIDv7 dạng chuỗi chữ thường (khớp `UUID_V7` của máy chủ).
#[must_use]
pub fn la_uuid_v7(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 36 {
        return false;
    }
    for (i, &c) in b.iter().enumerate() {
        let dung = match i {
            8 | 13 | 18 | 23 => c == b'-',
            14 => c == b'7',
            19 => matches!(c, b'8' | b'9' | b'a' | b'b'),
            _ => c.is_ascii_digit() || (b'a'..=b'f').contains(&c),
        };
        if !dung {
            return false;
        }
    }
    true
}

/// Mã ngắn `^[a-z_]{1,64}$` (loại lệnh, mã lỗi, vai trò).
#[must_use]
pub fn la_ma(s: &str) -> bool {
    (1..=64).contains(&s.len()) && s.bytes().all(|c| c.is_ascii_lowercase() || c == b'_')
}

/// Chuỗi base64url không đệm, dài `1..=max` (mã phiên, thách thức, con trỏ trang).
#[must_use]
pub fn la_b64u(s: &str, max: usize) -> bool {
    (1..=max).contains(&s.len())
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

/// UUIDv7 mới cho `khoa` lệnh hoặc bản ghi app tạo.
#[must_use]
pub fn uuid_moi() -> String {
    uuid::Uuid::now_v7().to_string()
}

// ---------------------------------------------------------------- đọc

type Obj = Map<String, Value>;

fn doc_goc(than: &[u8]) -> KetQua<Obj, SaiThongDiep> {
    if than.len() > TRAN_THAN {
        return Err(SaiThongDiep::QuaLon);
    }
    match serde_json::from_slice::<Value>(than) {
        Ok(Value::Object(o)) => {
            if o.get("v").and_then(Value::as_i64) != Some(PHIEN_BAN) {
                return Err(SaiThongDiep::PhienBan);
            }
            Ok(o)
        }
        _ => Err(SaiThongDiep::KhongPhaiJson),
    }
}

fn so(o: &Obj, k: &'static str) -> KetQua<i64, SaiThongDiep> {
    match o.get(k).and_then(Value::as_i64) {
        Some(n) if (0..=SO_AN_TOAN).contains(&n) => Ok(n),
        _ => Err(SaiThongDiep::Truong(k)),
    }
}

fn chuoi<'a>(o: &'a Obj, k: &'static str) -> KetQua<&'a str, SaiThongDiep> {
    o.get(k.rsplit('.').next().unwrap_or(k))
        .and_then(Value::as_str)
        .ok_or(SaiThongDiep::Truong(k))
}

fn id(o: &Obj, k: &'static str) -> KetQua<String, SaiThongDiep> {
    let s = chuoi(o, k)?;
    if la_uuid_v7(s) {
        Ok(s.to_owned())
    } else {
        Err(SaiThongDiep::Truong(k))
    }
}

fn mang<'a>(o: &'a Obj, k: &'static str) -> KetQua<&'a Vec<Value>, SaiThongDiep> {
    let a = o
        .get(k)
        .and_then(Value::as_array)
        .ok_or(SaiThongDiep::Truong(k))?;
    if a.len() > TRAN_PHAN_TU {
        return Err(SaiThongDiep::QuaLon);
    }
    Ok(a)
}

fn doi_tuong<'a>(v: &'a Value, k: &'static str) -> KetQua<&'a Obj, SaiThongDiep> {
    v.as_object().ok_or(SaiThongDiep::Truong(k))
}

fn bool_(o: &Obj, k: &'static str) -> KetQua<bool, SaiThongDiep> {
    o.get(k).and_then(Value::as_bool).ok_or(SaiThongDiep::Truong(k))
}

/// `du_lieu` phải là đối tượng; nếu có `id` thì phải trùng `id` của phần tử (máy chủ không bao giờ gửi lệch - lệch là
/// thông điệp hỏng, không áp).
fn du_lieu(o: &Obj, id_: &str) -> KetQua<Obj, SaiThongDiep> {
    let d = o
        .get("du_lieu")
        .and_then(Value::as_object)
        .ok_or(SaiThongDiep::Truong("du_lieu"))?;
    if let Some(x) = d.get("id")
        && x.as_str() != Some(id_)
    {
        return Err(SaiThongDiep::Truong("du_lieu.id"));
    }
    Ok(d.clone())
}

/// Một phần tử; `Ok(None)` = loại lạ (bỏ qua).
fn phan_tu(v: &Value) -> KetQua<Option<PhanTu>, SaiThongDiep> {
    let o = doi_tuong(v, "thay_doi[]")?;
    let ten_kieu = chuoi(o, "kieu")?;
    if !la_ma(ten_kieu) {
        return Err(SaiThongDiep::Truong("kieu"));
    }
    let id_ = id(o, "id")?;
    let seq = so(o, "seq")?;
    let loai = chuoi(o, "loai")?;
    let ban_ghi = match loai {
        "ban_ghi" => true,
        "thu_hoi" | "xoa" => false,
        _ => return Err(SaiThongDiep::Truong("loai")),
    };
    let version = if ban_ghi { Some(so(o, "version")?) } else { None };
    if version == Some(0) {
        return Err(SaiThongDiep::Truong("version"));
    }
    let du = if ban_ghi { Some(du_lieu(o, &id_)?) } else { None };
    let Some(kieu) = Kieu::tu_ten(ten_kieu) else {
        return Ok(None);
    };
    Ok(Some(match (loai, version, du) {
        ("thu_hoi", _, _) => PhanTu::ThuHoi { kieu, id: id_, seq },
        ("xoa", _, _) => PhanTu::Xoa { kieu, id: id_, seq },
        (_, Some(version), Some(du_lieu)) => PhanTu::BanGhi(BanGhi {
            kieu,
            id: id_,
            version,
            seq,
            du_lieu,
        }),
        _ => return Err(SaiThongDiep::Truong("loai")),
    }))
}

fn danh_sach_phan_tu(o: &Obj) -> KetQua<Vec<PhanTu>, SaiThongDiep> {
    let mut ra = Vec::new();
    for v in mang(o, "thay_doi")? {
        if let Some(p) = phan_tu(v)? {
            ra.push(p);
        }
    }
    Ok(ra)
}

/// Đọc trang `GET /v1/thay-doi`.
pub fn doc_trang_thay_doi(than: &[u8]) -> KetQua<TrangThayDoi, SaiThongDiep> {
    let o = doc_goc(than)?;
    Ok(TrangThayDoi {
        thay_doi: danh_sach_phan_tu(&o)?,
        den: so(&o, "den")?,
        con_nua: bool_(&o, "con_nua")?,
    })
}

/// Đọc trang `GET /v1/anh-chup`.
pub fn doc_trang_anh_chup(than: &[u8]) -> KetQua<TrangAnhChup, SaiThongDiep> {
    let o = doc_goc(than)?;
    let mut ban_ghi = Vec::new();
    for v in mang(&o, "ban_ghi")? {
        match phan_tu(v)? {
            Some(PhanTu::BanGhi(b)) => ban_ghi.push(b),
            Some(_) => return Err(SaiThongDiep::Truong("ban_ghi[].loai")),
            None => {}
        }
    }
    let trang_tiep = match o.get("trang_tiep") {
        Some(Value::Null) => None,
        Some(Value::String(s)) if la_b64u(s, 200) => Some(s.clone()),
        _ => return Err(SaiThongDiep::Truong("trang_tiep")),
    };
    Ok(TrangAnhChup {
        ban_ghi,
        seq: so(&o, "seq")?,
        trang_tiep,
    })
}

/// Đọc một thông điệp văn bản WebSocket từ máy chủ.
pub fn doc_ws(van_ban: &str) -> KetQua<ThongDiepWs, SaiThongDiep> {
    if van_ban == "pong" {
        return Ok(ThongDiepWs::Pong);
    }
    let o = doc_goc(van_ban.as_bytes())?;
    if chuoi(&o, "loai")? != "thay_doi" {
        return Err(SaiThongDiep::Truong("loai"));
    }
    Ok(ThongDiepWs::ThayDoi(TrangThayDoi {
        thay_doi: danh_sach_phan_tu(&o)?,
        den: so(&o, "den")?,
        con_nua: false,
    }))
}

/// Bản ghi văn bản phẳng trong kết quả lệnh (có `id`, `version`, `seq` trong chính bản ghi).
fn ban_ghi_lenh(v: &Value) -> KetQua<BanGhi, SaiThongDiep> {
    let o = doi_tuong(v, "ban_ghi")?;
    let id_ = id(o, "id")?;
    let version = so(o, "version")?;
    if version == 0 {
        return Err(SaiThongDiep::Truong("version"));
    }
    let seq = so(o, "seq")?;
    Ok(BanGhi {
        kieu: Kieu::VanBan,
        id: id_,
        version,
        seq,
        du_lieu: o.clone(),
    })
}

/// Đọc kết quả `POST /v1/lenh` (200).
pub fn doc_ket_qua_lenh(than: &[u8]) -> KetQua<Vec<KetQuaLenh>, SaiThongDiep> {
    let o = doc_goc(than)?;
    let a = mang(&o, "ket_qua")?;
    let mut ra = Vec::with_capacity(a.len());
    for v in a {
        let k = doi_tuong(v, "ket_qua[]")?;
        let khoa = id(k, "khoa")?;
        let ket_qua = match chuoi(k, "ket_qua")? {
            "ap" => LoaiKetQua::Ap,
            "trung" => LoaiKetQua::Trung,
            "tu_choi" => LoaiKetQua::TuChoi,
            _ => return Err(SaiThongDiep::Truong("ket_qua")),
        };
        let ma_loi = match k.get("ma_loi") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) if la_ma(s) => Some(s.clone()),
            _ => return Err(SaiThongDiep::Truong("ma_loi")),
        };
        if (ket_qua == LoaiKetQua::TuChoi) != ma_loi.is_some() {
            return Err(SaiThongDiep::Truong("ma_loi"));
        }
        let seq = if k.contains_key("seq") {
            Some(so(k, "seq")?)
        } else {
            None
        };
        let ban_ghi = match k.get("ban_ghi") {
            None | Some(Value::Null) => None,
            Some(b) => Some(ban_ghi_lenh(b)?),
        };
        ra.push(KetQuaLenh {
            khoa,
            ket_qua,
            ma_loi,
            seq,
            ban_ghi,
        });
    }
    Ok(ra)
}

/// Đọc phản hồi `PUT /v1/tep/{id}` (200/201): văn bản kèm `tep[]` phải có tệp vừa gửi.
pub fn doc_ket_qua_tep(than: &[u8], tep: &str) -> KetQua<BanGhi, SaiThongDiep> {
    let o = doc_goc(than)?;
    if !matches!(chuoi(&o, "ket_qua")?, "ap" | "trung") {
        return Err(SaiThongDiep::Truong("ket_qua"));
    }
    let b = ban_ghi_lenh(o.get("ban_ghi").ok_or(SaiThongDiep::Truong("ban_ghi"))?)?;
    let co = b
        .du_lieu
        .get("tep")
        .and_then(Value::as_array)
        .is_some_and(|a| a.iter().any(|t| t.get("id").and_then(Value::as_str) == Some(tep)));
    if co {
        Ok(b)
    } else {
        Err(SaiThongDiep::Truong("tep"))
    }
}

/// Một văn bản trong thùng rác (`GET /v1/thung-rac`). Chỉ để hiện, KHÔNG BAO GIỜ ghi vào bản đệm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VanBanDaXoa {
    /// Mã văn bản.
    pub id: String,
    /// Phiên bản (gửi làm `base_version` khi khôi phục hoặc xoá hẳn).
    pub version: i64,
    /// `den` hoặc `di`.
    pub chieu: String,
    /// Số, ký hiệu.
    pub so_ky_hieu: String,
    /// `YYYY-MM-DD`.
    pub ngay_ban_hanh: Option<String>,
    /// Cơ quan ban hành.
    pub co_quan_ban_hanh: String,
    /// Trích yếu.
    pub trich_yeu: String,
    /// Lúc bị xoá (mili-giây Unix).
    pub xoa_luc: i64,
    /// Tài khoản đã xoá.
    pub nguoi_xoa: Option<String>,
    /// Người hỏi được xoá hẳn dòng này.
    pub xoa_han: bool,
}

/// Danh sách thùng rác, mới xoá trước.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThungRac {
    /// Văn bản người hỏi khôi phục được.
    pub van_ban: Vec<VanBanDaXoa>,
    /// Còn nữa ngoài trần một trang.
    pub con_nua: bool,
}

fn chuoi_hoac_null(o: &Obj, k: &'static str) -> KetQua<Option<String>, SaiThongDiep> {
    match o.get(k) {
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => Ok(Some(s.clone())),
        _ => Err(SaiThongDiep::Truong(k)),
    }
}

/// Đọc `GET /v1/thung-rac`.
pub fn doc_thung_rac(than: &[u8]) -> KetQua<ThungRac, SaiThongDiep> {
    let o = doc_goc(than)?;
    let mut van_ban = Vec::new();
    for v in mang(&o, "van_ban")? {
        let d = doi_tuong(v, "van_ban[]")?;
        let version = so(d, "version")?;
        let chieu = chuoi(d, "chieu")?;
        if version == 0 {
            return Err(SaiThongDiep::Truong("version"));
        }
        if !matches!(chieu, "den" | "di") {
            return Err(SaiThongDiep::Truong("chieu"));
        }
        van_ban.push(VanBanDaXoa {
            id: id(d, "id")?,
            version,
            chieu: chieu.to_owned(),
            so_ky_hieu: chuoi(d, "so_ky_hieu")?.to_owned(),
            ngay_ban_hanh: chuoi_hoac_null(d, "ngay_ban_hanh")?,
            co_quan_ban_hanh: chuoi(d, "co_quan_ban_hanh")?.to_owned(),
            trich_yeu: chuoi(d, "trich_yeu")?.to_owned(),
            xoa_luc: so(d, "xoa_luc")?,
            nguoi_xoa: chuoi_hoac_null(d, "nguoi_xoa")?,
            xoa_han: bool_(d, "xoa_han")?,
        });
    }
    Ok(ThungRac {
        van_ban,
        con_nua: bool_(&o, "con_nua")?,
    })
}

/// Một trường đổi trong một lần sửa. Giá trị đưa về danh sách chữ: trống ⇒ rỗng, số ⇒ chữ số, danh sách ⇒ từng mã.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TruongDoi {
    /// Tên trường ở máy chủ.
    pub truong: String,
    /// Giá trị trước.
    pub cu: Vec<String>,
    /// Giá trị sau.
    pub moi: Vec<String>,
}

/// Một lần sửa văn bản (`GET /v1/lich-su`). Chỉ để hiện, KHÔNG BAO GIỜ ghi vào bản đệm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LanSua {
    /// Phiên bản sau lần sửa.
    pub version: i64,
    /// Lúc sửa (mili-giây Unix).
    pub luc: i64,
    /// Tài khoản đã sửa.
    pub nguoi: String,
    /// Loại lệnh.
    pub lenh: String,
    /// Các trường đổi.
    pub doi: Vec<TruongDoi>,
}

/// Một trang lịch sử, mới nhất trước.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LichSu {
    /// Các lần sửa.
    pub muc: Vec<LanSua>,
    /// Còn lần sửa cũ hơn.
    pub con_nua: bool,
}

fn gia_tri_chu(v: &Value) -> KetQua<Vec<String>, SaiThongDiep> {
    let mot = |v: &Value| match v {
        Value::String(s) => Ok(s.clone()),
        Value::Number(n) => Ok(n.to_string()),
        _ => Err(SaiThongDiep::Truong("doi")),
    };
    match v {
        Value::Null => Ok(Vec::new()),
        Value::String(s) if s.is_empty() => Ok(Vec::new()),
        Value::Array(a) => a.iter().map(mot).collect(),
        v => Ok(vec![mot(v)?]),
    }
}

/// Đọc `GET /v1/lich-su`.
pub fn doc_lich_su(than: &[u8]) -> KetQua<LichSu, SaiThongDiep> {
    let o = doc_goc(than)?;
    let mut muc = Vec::new();
    for v in mang(&o, "muc")? {
        let d = doi_tuong(v, "muc[]")?;
        let mut doi = Vec::new();
        for (truong, cap) in doi_tuong(d.get("doi").unwrap_or(&Value::Null), "doi")? {
            let Some([cu, moi]) = cap.as_array().map(Vec::as_slice) else {
                return Err(SaiThongDiep::Truong("doi"));
            };
            doi.push(TruongDoi {
                truong: truong.clone(),
                cu: gia_tri_chu(cu)?,
                moi: gia_tri_chu(moi)?,
            });
        }
        muc.push(LanSua {
            version: so(d, "version")?,
            luc: so(d, "luc")?,
            nguoi: chuoi(d, "nguoi")?.to_owned(),
            lenh: chuoi(d, "lenh")?.to_owned(),
            doi,
        });
    }
    Ok(LichSu {
        muc,
        con_nua: bool_(&o, "con_nua")?,
    })
}

/// Đọc thân lỗi; không đọc được ⇒ `None` (bên gọi chỉ dựa vào mã HTTP).
#[must_use]
pub fn doc_loi(than: &[u8]) -> Option<ThanLoi> {
    let o = doc_goc(than).ok()?;
    let loi = o
        .get("loi")
        .and_then(Value::as_str)
        .filter(|s| la_ma(s))?
        .to_owned();
    let xoa_ban_dem = o.get("xoa_ban_dem").and_then(Value::as_bool).unwrap_or(false);
    Some(ThanLoi { loi, xoa_ban_dem })
}

/// Đọc `POST /v1/phien/thach-thuc`.
pub fn doc_thach_thuc(than: &[u8]) -> KetQua<ThachThuc, SaiThongDiep> {
    let o = doc_goc(than)?;
    let t = chuoi(&o, "thach_thuc")?;
    if !la_b64u(t, 128) {
        return Err(SaiThongDiep::Truong("thach_thuc"));
    }
    Ok(ThachThuc {
        thach_thuc: t.to_owned(),
    })
}

/// Đọc `POST /v1/phien`.
pub fn doc_phien(than: &[u8]) -> KetQua<Phien, SaiThongDiep> {
    let o = doc_goc(than)?;
    let phien = chuoi(&o, "phien")?;
    if !la_b64u(phien, 128) {
        return Err(SaiThongDiep::Truong("phien"));
    }
    let vai_tro = chuoi(&o, "vai_tro")?;
    if !la_ma(vai_tro) {
        return Err(SaiThongDiep::Truong("vai_tro"));
    }
    Ok(Phien {
        phien: phien.to_owned(),
        het_han: so(&o, "het_han")?,
        tai_khoan: id(&o, "tai_khoan")?,
        vai_tro: vai_tro.to_owned(),
        seq_hien_tai: so(&o, "seq_hien_tai")?,
    })
}

/// Đọc `POST /v1/thiet-bi/kich-hoat`.
pub fn doc_kich_hoat(than: &[u8]) -> KetQua<KichHoat, SaiThongDiep> {
    let o = doc_goc(than)?;
    let tk = o
        .get("tai_khoan")
        .ok_or(SaiThongDiep::Truong("tai_khoan"))
        .and_then(|v| doi_tuong(v, "tai_khoan"))?;
    let dv = o
        .get("don_vi")
        .ok_or(SaiThongDiep::Truong("don_vi"))
        .and_then(|v| doi_tuong(v, "don_vi"))?;
    Ok(KichHoat {
        thiet_bi: id(&o, "thiet_bi")?,
        tai_khoan: id(tk, "tai_khoan.id")?,
        ho_ten: chuoi(tk, "tai_khoan.ho_ten")?.to_owned(),
        don_vi: id(dv, "don_vi.id")?,
        ten_don_vi: chuoi(dv, "don_vi.ten")?.to_owned(),
    })
}

// ---------------------------------------------------------------- dựng

fn goc(cap: impl IntoIterator<Item = (&'static str, Value)>) -> Vec<u8> {
    let mut o = Obj::new();
    o.insert("v".into(), Value::from(PHIEN_BAN));
    for (k, v) in cap {
        o.insert(k.into(), v);
    }
    Value::Object(o).to_string().into_bytes()
}

/// Một lệnh dạng JSON (không `v`).
#[must_use]
pub fn lenh_json(l: &Lenh) -> Value {
    let mut o = Obj::new();
    o.insert("khoa".into(), Value::from(l.khoa.clone()));
    o.insert("loai".into(), Value::from(l.loai.clone()));
    if let Some(id) = &l.id {
        o.insert("id".into(), Value::from(id.clone()));
    }
    if let Some(b) = l.base_version {
        o.insert("base_version".into(), Value::from(b));
    }
    o.insert("du_lieu".into(), Value::Object(l.du_lieu.clone()));
    Value::Object(o)
}

/// Thân `POST /v1/lenh`.
#[must_use]
pub fn dung_lo(lenh: &[Lenh]) -> Vec<u8> {
    goc([("lenh", Value::Array(lenh.iter().map(lenh_json).collect()))])
}

/// Tối đa số mã trong một thông điệp `da_toi` (dong-bo.md mục 5; máy chủ `don-vi.ts`).
pub const TOI_DA_DA_TOI: usize = 100;

/// Khung WebSocket `da_toi` (dong-bo.md mục 5): `v`, `loai`, `id` (1-100 mã). Mã thừa bị cắt ở [`TOI_DA_DA_TOI`].
#[must_use]
pub fn dung_da_toi(id: &[String]) -> String {
    let id = Value::Array(
        id.iter()
            .take(TOI_DA_DA_TOI)
            .map(|x| Value::from(x.as_str()))
            .collect(),
    );
    String::from_utf8(goc([("loai", Value::from("da_toi")), ("id", id)])).unwrap_or_default()
}

/// Thân `POST /v1/phien/thach-thuc`.
#[must_use]
pub fn dung_thach_thuc(thiet_bi: &str) -> Vec<u8> {
    goc([("thiet_bi", Value::from(thiet_bi))])
}

/// Thân `POST /v1/phien`.
#[must_use]
pub fn dung_phien(thiet_bi: &str, thach_thuc: &str, chu_ky_b64u: &str) -> Vec<u8> {
    goc([
        ("thiet_bi", Value::from(thiet_bi)),
        ("thach_thuc", Value::from(thach_thuc)),
        ("chu_ky", Value::from(chu_ky_b64u)),
    ])
}

/// Thân `POST /v1/thiet-bi/kich-hoat`.
#[must_use]
pub fn dung_kich_hoat(
    ma: &str,
    khoa_cong_khai_b64u: &str,
    ten_thiet_bi: &str,
    nen_tang: &str,
    phan_cung: bool,
) -> Vec<u8> {
    goc([
        ("ma", Value::from(ma)),
        ("khoa_cong_khai", Value::from(khoa_cong_khai_b64u)),
        ("ten_thiet_bi", Value::from(ten_thiet_bi)),
        ("nen_tang", Value::from(nen_tang)),
        ("khoa_phan_cung", Value::from(phan_cung)),
    ])
}

/// Chuỗi ký thách thức phiên (dong-bo.md mục 2.5).
#[must_use]
pub fn chuoi_ky_phien(thiet_bi: &str, thach_thuc: &str, mien: &str) -> Vec<u8> {
    format!("tmylink-phien-v1\n{thiet_bi}\n{thach_thuc}\n{mien}").into_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "0193f2a0-0000-7000-8000-000000000001";
    const ID2: &str = "0193f2a0-0000-7000-8000-000000000002";

    #[test]
    fn khung_da_toi_dung_khuon_va_cat_100_ma() {
        let v: Value = serde_json::from_str(&dung_da_toi(&[ID.into(), ID2.into()])).unwrap();
        assert_eq!(v, serde_json::json!({"v": 1, "loai": "da_toi", "id": [ID, ID2]}));
        let nhieu: Vec<String> = (0..150).map(|_| uuid_moi()).collect();
        let v: Value = serde_json::from_str(&dung_da_toi(&nhieu)).unwrap();
        assert_eq!(v["id"].as_array().unwrap().len(), TOI_DA_DA_TOI);
        assert!(dung_da_toi(&nhieu).len() <= 8 * 1024, "thân ≤ 8 KiB");
        assert_eq!(Kieu::tu_ten("nhac"), Some(Kieu::Nhac));
        assert_eq!(Kieu::tu_ten("don_doc"), Some(Kieu::DonDoc));
    }

    #[test]
    fn uuid_v7_khop_bieu_thuc_may_chu() {
        assert!(la_uuid_v7(ID));
        assert!(la_uuid_v7(&uuid_moi()));
        assert!(!la_uuid_v7("0193F2A0-0000-7000-8000-000000000001"), "chữ hoa");
        assert!(!la_uuid_v7("0193f2a0-0000-4000-8000-000000000001"), "v4");
        assert!(!la_uuid_v7("0193f2a0-0000-7000-c000-000000000001"), "biến thể");
        assert!(!la_uuid_v7("0193f2a0-0000-7000-8000-00000000000"));
    }

    #[test]
    fn doc_thay_doi_du_ba_loai_va_bo_kieu_la() {
        let than = format!(
            r#"{{"v":1,"den":42,"con_nua":true,"thay_doi":[
              {{"loai":"ban_ghi","kieu":"van_ban","id":"{ID}","version":3,"seq":40,"du_lieu":{{"id":"{ID}","trich_yeu":"A"}}}},
              {{"loai":"thu_hoi","kieu":"van_ban","id":"{ID2}","seq":41}},
              {{"loai":"xoa","kieu":"bo_phan","id":"{ID2}","seq":41}},
              {{"loai":"ban_ghi","kieu":"gia_han","id":"{ID2}","version":1,"seq":42,"du_lieu":{{}}}}
            ],"truong_moi":1}}"#
        );
        let t = doc_trang_thay_doi(than.as_bytes()).unwrap();
        assert_eq!(t.den, 42);
        assert!(t.con_nua);
        assert_eq!(
            t.thay_doi.len(),
            3,
            "kiểu lạ bị bỏ qua, trường lạ ở gốc được bỏ qua"
        );
        assert!(
            matches!(&t.thay_doi[0], PhanTu::BanGhi(b) if b.version == 3 && b.du_lieu["trich_yeu"] == "A")
        );
        assert!(matches!(
            &t.thay_doi[1],
            PhanTu::ThuHoi {
                kieu: Kieu::VanBan,
                ..
            }
        ));
        assert!(matches!(
            &t.thay_doi[2],
            PhanTu::Xoa {
                kieu: Kieu::BoPhan,
                ..
            }
        ));
    }

    #[test]
    fn tu_choi_thong_diep_sai() {
        let sai = [
            r#"{"den":1,"con_nua":false,"thay_doi":[]}"#.to_owned(),
            r#"{"v":2,"den":1,"con_nua":false,"thay_doi":[]}"#.to_owned(),
            r#"{"v":1,"den":-1,"con_nua":false,"thay_doi":[]}"#.to_owned(),
            r#"{"v":1,"den":9007199254740992,"con_nua":false,"thay_doi":[]}"#.to_owned(),
            r#"{"v":1,"den":1.5,"con_nua":false,"thay_doi":[]}"#.to_owned(),
            r#"{"v":1,"den":1,"thay_doi":[]}"#.to_owned(),
            r"[1]".to_owned(),
            format!(r#"{{"v":1,"den":1,"con_nua":false,"thay_doi":[{{"loai":"ban_ghi","kieu":"van_ban","id":"{ID}","version":0,"seq":1,"du_lieu":{{}}}}]}}"#),
            format!(r#"{{"v":1,"den":1,"con_nua":false,"thay_doi":[{{"loai":"ban_ghi","kieu":"van_ban","id":"{ID}","version":1,"seq":1,"du_lieu":{{"id":"{ID2}"}}}}]}}"#),
            format!(r#"{{"v":1,"den":1,"con_nua":false,"thay_doi":[{{"loai":"ban_ghi","kieu":"van_ban","id":"{ID}","version":1,"seq":1}}]}}"#),
            format!(r#"{{"v":1,"den":1,"con_nua":false,"thay_doi":[{{"loai":"sua","kieu":"van_ban","id":"{ID}","seq":1}}]}}"#),
            r#"{"v":1,"den":1,"con_nua":false,"thay_doi":[{"loai":"xoa","kieu":"van_ban","id":"x","seq":1}]}"#.to_owned(),
            // Kiểu lạ vẫn phải đúng khuôn.
            r#"{"v":1,"den":1,"con_nua":false,"thay_doi":[{"loai":"xoa","kieu":"Gia-Han","id":"x","seq":1}]}"#.to_owned(),
        ];
        for s in sai {
            assert!(doc_trang_thay_doi(s.as_bytes()).is_err(), "phải từ chối: {s}");
        }
        let lon = format!(
            r#"{{"v":1,"den":1,"con_nua":false,"thay_doi":[{}]}}"#,
            vec!["1"; TRAN_PHAN_TU + 1].join(",")
        );
        assert_eq!(doc_trang_thay_doi(lon.as_bytes()), Err(SaiThongDiep::QuaLon));
    }

    #[test]
    fn doc_anh_chup_va_ws() {
        let than = format!(
            r#"{{"v":1,"seq":7,"trang_tiep":"WzcsMywiIl0","ban_ghi":[{{"loai":"ban_ghi","kieu":"don_vi","id":"{ID}","version":1,"seq":1,"du_lieu":{{"ten":"X"}}}}]}}"#
        );
        let a = doc_trang_anh_chup(than.as_bytes()).unwrap();
        assert_eq!(
            (a.seq, a.ban_ghi.len(), a.trang_tiep.as_deref()),
            (7, 1, Some("WzcsMywiIl0"))
        );
        let cuoi = r#"{"v":1,"seq":7,"trang_tiep":null,"ban_ghi":[]}"#;
        assert_eq!(doc_trang_anh_chup(cuoi.as_bytes()).unwrap().trang_tiep, None);
        let thu_hoi = format!(
            r#"{{"v":1,"seq":7,"trang_tiep":null,"ban_ghi":[{{"loai":"thu_hoi","kieu":"van_ban","id":"{ID}","seq":1}}]}}"#
        );
        assert!(doc_trang_anh_chup(thu_hoi.as_bytes()).is_err());
        let con_tro_xau = r#"{"v":1,"seq":7,"trang_tiep":"a b","ban_ghi":[]}"#;
        assert!(doc_trang_anh_chup(con_tro_xau.as_bytes()).is_err());

        assert_eq!(doc_ws("pong"), Ok(ThongDiepWs::Pong));
        let ws = r#"{"v":1,"loai":"thay_doi","thay_doi":[],"den":9}"#;
        assert!(matches!(doc_ws(ws), Ok(ThongDiepWs::ThayDoi(t)) if t.den == 9));
        assert!(doc_ws(r#"{"v":1,"loai":"nhac","den":9}"#).is_err());
        assert!(doc_ws("PONG").is_err());
    }

    #[test]
    fn doc_ket_qua_lenh_va_loi() {
        let than = format!(
            r#"{{"v":1,"ket_qua":[
              {{"khoa":"{ID}","ket_qua":"ap","seq":5,"ban_ghi":{{"id":"{ID2}","version":2,"seq":5,"trich_yeu":"A"}}}},
              {{"khoa":"{ID2}","ket_qua":"tu_choi","ma_loi":"xung_dot"}}
            ]}}"#
        );
        let k = doc_ket_qua_lenh(than.as_bytes()).unwrap();
        assert_eq!(k[0].ket_qua, LoaiKetQua::Ap);
        assert_eq!(k[0].ban_ghi.as_ref().map(|b| (b.version, b.seq)), Some((2, 5)));
        assert_eq!(k[1].ma_loi.as_deref(), Some("xung_dot"));
        let thieu_ma = format!(r#"{{"v":1,"ket_qua":[{{"khoa":"{ID}","ket_qua":"tu_choi"}}]}}"#);
        assert!(doc_ket_qua_lenh(thieu_ma.as_bytes()).is_err());
        let ma_thua = format!(r#"{{"v":1,"ket_qua":[{{"khoa":"{ID}","ket_qua":"ap","ma_loi":"x"}}]}}"#);
        assert!(doc_ket_qua_lenh(ma_thua.as_bytes()).is_err());

        assert_eq!(
            doc_loi(br#"{"v":1,"loi":"thu_hoi","xoa_ban_dem":true}"#),
            Some(ThanLoi {
                loi: "thu_hoi".into(),
                xoa_ban_dem: true
            })
        );
        assert_eq!(doc_loi(b"<html>"), None);
        assert_eq!(doc_loi(br#"{"v":1,"loi":"Thu Hoi"}"#), None);
    }

    #[test]
    fn dung_thong_diep_gui_len() {
        let l = Lenh {
            khoa: ID.into(),
            loai: "sua_thong_tin_so".into(),
            id: Some(ID2.into()),
            base_version: Some(3),
            du_lieu: serde_json::from_str(r#"{"ghi_chu_so":"x"}"#).unwrap(),
        };
        let v: Value = serde_json::from_slice(&dung_lo(&[l])).unwrap();
        assert_eq!(v["v"], 1);
        assert_eq!(v["lenh"][0]["base_version"], 3);
        assert_eq!(chuoi_ky_phien("a", "b", "c"), b"tmylink-phien-v1\na\nb\nc");
        let p = doc_phien(format!(r#"{{"v":1,"phien":"abc_-9","het_han":1,"tai_khoan":"{ID}","vai_tro":"van_thu","seq_hien_tai":0}}"#).as_bytes()).unwrap();
        assert_eq!(p.vai_tro, "van_thu");
        let k = doc_kich_hoat(
            format!(r#"{{"v":1,"thiet_bi":"{ID}","tai_khoan":{{"id":"{ID2}","ho_ten":"A","vai_tro":"van_thu"}},"don_vi":{{"id":"{ID}","ten":"UBND"}}}}"#)
                .as_bytes(),
        )
        .unwrap();
        assert_eq!((k.tai_khoan.as_str(), k.ten_don_vi.as_str()), (ID2, "UBND"));
        assert!(
            doc_kich_hoat(
                format!(r#"{{"v":1,"thiet_bi":"{ID}","tai_khoan":"{ID2}","don_vi":"{ID}"}}"#).as_bytes()
            )
            .is_err()
        );
        assert!(doc_phien(format!(r#"{{"v":1,"phien":"a\r\nX: y","het_han":1,"tai_khoan":"{ID}","vai_tro":"van_thu","seq_hien_tai":0}}"#).as_bytes()).is_err());
    }
}
