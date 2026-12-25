//! Bộ máy đồng bộ một thiết bị (dong-bo.md mục 2-4). Một tác vụ [`DongBo::chay`] sở hữu kết nối; giao diện dùng
//! [`DieuKhien`] (đọc bản đệm, xếp lệnh, dừng) và nhận [`SuKien`] qua kênh.
//!
//! Vòng đời một lượt nối:
//! 1. Phiên: thách thức ⇒ ký ES256 bằng kho khoá thiết bị ⇒ `POST /v1/phien`. Phiên sống 10 phút; bộ máy đổi phiên sau
//!    [`TUOI_PHIEN`] tính theo đồng hồ ĐƠN ĐIỆU của máy (không tin đồng hồ tường - lệch giờ không làm phiên "hết hạn sớm/muộn").
//! 2. Chưa có con trỏ ⇒ ảnh chụp (tải tiếp được nếu bị ngắt, thay bản đệm trọn ở trang cuối).
//! 3. Gửi hết hàng đợi lệnh (mỗi lô một giao dịch bản đệm; gửi lại cùng `khoa`).
//! 4. WebSocket `?tu=<con trỏ>`: áp từng sự kiện; `ping` mỗi 30 giây; có lệnh mới ⇒ gửi ngay qua HTTP; gần hết phiên ⇒
//!    đóng, lấy phiên mới, nối lại. Mã đóng 4401/4408/4409 xử lý theo bảng dong-bo.md mục 4.
//!
//! Lỗi tạm (mạng, 5xx, 429/503, thông điệp hỏng) ⇒ lùi dần rồi nối lại; `401 thu_hoi` ⇒ XOÁ SẠCH bản đệm, phát
//! [`SuKien::ThuHoi`], dừng. Lỗi bản đệm (đĩa, khoá) ⇒ dừng, phát [`SuKien::Loi`].

use std::collections::HashSet;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde_json::{Map, Value};
use tokio::sync::{Notify, mpsc, oneshot, watch};
use tokio::time::{Instant, sleep, sleep_until};

use crate::ban_dem::{BanDem, DanhTinh, LenhMoi, TomTat};
use crate::dong_tep::{DongTep, YeuCauDoc, YeuCauTai};
use crate::ky::{KyThietBi, chu_ky_tho};
use crate::loi::{KetQua, Loi};
use crate::lui_dan::LuiDan;
use crate::mang::{CauHinh, KenhWs, Mang, SuKienWs};
use crate::tep::TepMoi;
use crate::thong_diep::{
    KichHoat, LichSu, LoaiKetQua, TOI_DA_DA_TOI, TRAN_LO, ThongDiepWs, ThungRac, chuoi_ky_phien,
    doc_ket_qua_lenh, doc_kich_hoat, doc_lich_su, doc_phien, doc_thach_thuc, doc_thung_rac,
    doc_trang_anh_chup, doc_trang_thay_doi, doc_ws, dung_da_toi, dung_kich_hoat, dung_lo, dung_phien,
    dung_thach_thuc,
};

/// Dùng một phiên tối đa chừng này rồi lấy phiên mới (phiên máy chủ sống 10 phút).
pub const TUOI_PHIEN: Duration = Duration::from_mins(8);
/// Hai lần gửi `da_toi` cách nhau ít nhất chừng này: tối đa 20 thông điệp/phút, dưới trần 30/phút/kết nối của máy chủ
/// (vượt ⇒ đóng `4400`, dong-bo.md mục 5) và chừa chỗ cho `ping`.
pub const NHIP_DA_TOI: Duration = Duration::from_secs(3);
/// Nhịp `ping` (dong-bo.md mục 4).
pub const NHIP_PING: Duration = Duration::from_secs(30);
/// Dừng: chờ lượt nối đang chạy đóng êm tối đa chừng này rồi bỏ.
pub const CHO_DUNG: Duration = Duration::from_secs(1);
/// Không nhận gì (kể cả `pong`) trong chừng này ⇒ coi kết nối đã chết, nối lại.
pub const IM_LANG_TOI_DA: Duration = Duration::from_secs(75);
/// Bị [`DieuKhien::noi_ngay`] gọi lúc trực tuyến: chờ hồi đáp tối đa chừng này.
pub const THU_TOI_DA: Duration = Duration::from_secs(8);
/// Kéo `GET /v1/thay-doi` qua HTTP ít nhất một lần mỗi chừng này (TT4, việc TT3 chuyển sang): máy chủ chỉ đẩy qua WebSocket
/// thay đổi thiết bị THẤY, nên thiết bị ít việc có con trỏ đứng yên tới khi tụt dưới điểm nén (`4409`/`410` ⇒ chụp lại cả
/// bản đệm). Lượt kéo dời con trỏ qua cả thay đổi không thấy (`den`). Kiểm ở đầu mỗi lượt nối (đổi phiên mỗi
/// [`TUOI_PHIEN`] nên lượt nối chạy ít nhất từng ấy một lần), so với mốc kéo thành công cuối LƯU TRONG BẢN ĐỆM theo đồng
/// hồ thực: tiến trình bị dừng/khởi động lại và máy ngủ (đồng hồ đơn điệu đứng) không làm lỡ chu kỳ.
pub const CHU_KY_KEO: Duration = Duration::from_hours(6);

/// Trạng thái kết nối cho giao diện.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TrangThai {
    /// Đang lấy phiên/ảnh chụp/nối WebSocket.
    DangNoi,
    /// WebSocket mở, thay đổi tới ngay.
    TrucTuyen,
    /// Mất kết nối; thử lại sau `thu_lai_sau`. `ma` là [`Loi::ma`] của lỗi cuối.
    NgoaiTuyen {
        /// Thời gian chờ trước lần thử kế.
        thu_lai_sau: Duration,
        /// Mã lỗi.
        ma: &'static str,
    },
    /// Đã dừng (theo yêu cầu, bị thay thế, thu hồi hoặc lỗi bản đệm).
    DaDung,
}

/// Sự kiện gửi tới giao diện.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SuKien {
    /// Trạng thái kết nối đổi.
    KetNoi(TrangThai),
    /// Bản đệm đổi (vẽ lại danh sách).
    DuLieuDoi(TomTat),
    /// Một lệnh bị máy chủ từ chối (nằm trong `lenh_loi`).
    LenhBiTuChoi {
        /// Khoá lệnh.
        khoa: String,
        /// Mã lỗi.
        ma_loi: String,
    },
    /// Một tệp bị máy chủ từ chối hẳn (nằm trong `tep_gui` kèm mã lỗi).
    TepBiTuChoi {
        /// Mã tệp.
        id: String,
        /// Mã lỗi.
        ma_loi: String,
    },
    /// Máy chủ báo gửi quá nhiều (`429`, gồm trần lệnh của ngày): lệnh nằm lại trong hàng, tự gửi lại sau chừng này. Vẫn nối và nhận.
    HoanGui(Duration),
    /// Hết hoãn: hàng lệnh đã gửi được trở lại.
    HetHoanGui,
    /// Thiết bị/tài khoản bị thu hồi: bản đệm ĐÃ xoá sạch; app xoá tệp + khoá rồi về màn kích hoạt.
    ThuHoi,
    /// Kết nối này bị thay bởi kết nối mới hơn của cùng thiết bị (mã đóng 4000) - không tự nối lại.
    BiThayThe,
    /// Lỗi không tự khắc phục được (bản đệm hỏng, chưa kích hoạt).
    Loi(&'static str),
}

/// Tay điều khiển cho giao diện (rẻ để nhân bản).
#[derive(Debug, Clone)]
pub struct DieuKhien {
    ban_dem: Arc<Mutex<BanDem>>,
    co_lenh: Arc<Notify>,
    noi_ngay: Arc<Notify>,
    co_tep: Arc<Notify>,
    tai: mpsc::UnboundedSender<YeuCauTai>,
    doc: mpsc::UnboundedSender<YeuCauDoc>,
    dung: Arc<watch::Sender<bool>>,
}

pub(crate) fn khoa(m: &Mutex<BanDem>) -> KetQua<MutexGuard<'_, BanDem>> {
    m.lock().map_err(|_| Loi::DaDung)
}

impl DieuKhien {
    /// Đọc/ghi bản đệm trong một khối ngắn (giữ khoá - không `await` bên trong).
    pub fn voi_ban_dem<T>(&self, f: impl FnOnce(&mut BanDem) -> KetQua<T>) -> KetQua<T> {
        f(&mut *khoa(&self.ban_dem)?)
    }

    /// Xếp lệnh và báo bộ máy gửi ngay nếu đang trực tuyến. Trả `khoa`.
    pub fn them_lenh(
        &self,
        loai: &str,
        id: Option<&str>,
        base_version: Option<i64>,
        du_lieu: Map<String, Value>,
    ) -> KetQua<String> {
        let k = khoa(&self.ban_dem)?.them_lenh(loai, id, base_version, du_lieu)?;
        self.co_lenh.notify_one();
        Ok(k)
    }

    /// Xếp cả lô trong một giao dịch ([`BanDem::them_nhieu_lenh`]) rồi gửi ngay nếu đang trực tuyến.
    pub fn them_nhieu_lenh(&self, ds: Vec<LenhMoi>) -> KetQua<Vec<String>> {
        let k = khoa(&self.ban_dem)?.them_nhieu_lenh(ds)?;
        self.co_lenh.notify_one();
        Ok(k)
    }

    /// Thùng rác, hỏi thẳng máy chủ; không ghi gì vào bản đệm.
    pub async fn thung_rac(&self) -> KetQua<ThungRac> {
        Ok(doc_thung_rac(&self.doc_thang("/v1/thung-rac".into()).await?)?)
    }

    /// Các lần sửa một văn bản, mới nhất trước, hỏi thẳng máy chủ; `truoc` ⇒ chỉ lần sửa có phiên bản nhỏ hơn (trang kế). Không ghi gì vào bản đệm.
    pub async fn lich_su(&self, van_ban: &str, truoc: Option<i64>) -> KetQua<LichSu> {
        if !crate::thong_diep::la_uuid_v7(van_ban) {
            return Err(Loi::LenhSai("mã văn bản"));
        }
        let truoc = truoc.map(|t| format!("&truoc={t}")).unwrap_or_default();
        Ok(doc_lich_su(
            &self
                .doc_thang(format!("/v1/lich-su?van_ban={van_ban}{truoc}"))
                .await?,
        )?)
    }

    async fn doc_thang(&self, duong: String) -> KetQua<Vec<u8>> {
        let (tra, nhan) = oneshot::channel();
        self.doc.send(YeuCauDoc { duong, tra }).map_err(|_| Loi::DaDung)?;
        nhan.await.map_err(|_| Loi::DaDung)?
    }

    /// Báo có lệnh (sau khi giao diện tự xếp/gộp/thử lại qua [`Self::voi_ban_dem`]).
    pub fn bao_co_lenh(&self) {
        self.co_lenh.notify_one();
    }

    /// Kiểm tệp, xếp vào hàng gửi và gửi ngay nếu có mạng. Trả mã tệp.
    pub fn them_tep(&self, van_ban: &str, ten: &str, than: &[u8]) -> KetQua<String> {
        let t = TepMoi::kiem(ten, than)?;
        let id = khoa(&self.ban_dem)?.them_tep_gui(van_ban, &t)?;
        self.co_tep.notify_one();
        Ok(id)
    }

    /// Gửi lại một tệp bị từ chối.
    pub fn thu_lai_tep(&self, id: &str) -> KetQua<bool> {
        let co = khoa(&self.ban_dem)?.thu_lai_tep_gui(id)?;
        self.co_tep.notify_one();
        Ok(co)
    }

    /// Nội dung tệp: lấy từ bản đệm, chưa có thì tải. Bỏ future này ⇒ thôi tải.
    pub async fn mo_tep(&self, van_ban: &str, id: &str) -> KetQua<Vec<u8>> {
        let than = self.lay_tep(van_ban, id).await?;
        // Băm chỉ chứng minh đúng tệp máy chủ khai. Chạy lại bộ kiểm loại tệp trên máy: máy chủ bị chiếm cũng không đưa được `.lnk`, `.exe`
        // hay tệp có macro tới tay hệ điều hành.
        let ten = khoa(&self.ban_dem)?.ten_tep(van_ban, id)?;
        crate::tep::kiem_mo(&ten, &than)?;
        Ok(than)
    }

    async fn lay_tep(&self, van_ban: &str, id: &str) -> KetQua<Vec<u8>> {
        if let Some(t) = khoa(&self.ban_dem)?.doc_tep_dem(van_ban, id)? {
            return Ok(t);
        }
        let (tra, nhan) = oneshot::channel();
        self.tai
            .send(YeuCauTai {
                van_ban: van_ban.to_owned(),
                id: id.to_owned(),
                tra,
            })
            .map_err(|_| Loi::DaDung)?;
        nhan.await.map_err(|_| Loi::DaDung)?
    }

    /// Đang lùi dần sau lỗi mạng ⇒ thử nối ngay, không chờ hết hạn. Đang trực tuyến ⇒ `ping` ngay, không ai đáp trong
    /// [`THU_TOI_DA`] thì coi là kết nối đã chết (máy vừa ngủ dậy). Đang nối ⇒ không làm gì.
    pub fn noi_ngay(&self) {
        self.noi_ngay.notify_waiters();
    }

    /// Dừng bộ máy (đóng WebSocket bình thường).
    pub fn dung(&self) {
        let _ = self.dung.send(true);
    }
}

#[derive(Debug, Clone)]
pub(crate) struct PhienDung {
    pub(crate) ma: String,
    doi_luc: Instant,
}

/// Phiên dùng chung của vòng đồng bộ và bộ gửi/tải tệp: hai bên cần phiên cùng lúc thì chỉ ký một lần.
pub(crate) struct BoPhien<M: Mang, K: KyThietBi> {
    pub(crate) mang: Arc<M>,
    ky: Arc<K>,
    mien: String,
    ban_dem: Arc<Mutex<BanDem>>,
    phien: Arc<tokio::sync::Mutex<Option<PhienDung>>>,
}

impl<M: Mang, K: KyThietBi> Clone for BoPhien<M, K> {
    fn clone(&self) -> Self {
        Self {
            mang: self.mang.clone(),
            ky: self.ky.clone(),
            mien: self.mien.clone(),
            ban_dem: self.ban_dem.clone(),
            phien: self.phien.clone(),
        }
    }
}

impl<M: Mang, K: KyThietBi> BoPhien<M, K> {
    /// Phiên còn dùng được, lấy mới nếu cần.
    pub(crate) async fn lay(&self) -> KetQua<PhienDung> {
        let mut giu = self.phien.lock().await;
        if let Some(p) = &*giu
            && Instant::now() < p.doi_luc
        {
            return Ok(p.clone());
        }
        *giu = None;
        let dt: DanhTinh = khoa(&self.ban_dem)?
            .danh_tinh()?
            .ok_or(Loi::CauHinh("chưa kích hoạt"))?;
        let r = self
            .mang
            .gui("/v1/phien/thach-thuc", None, Some(dung_thach_thuc(&dt.thiet_bi)))
            .await?;
        if r.trang_thai != 200 {
            return Err(r.thanh_loi());
        }
        let tt = doc_thach_thuc(&r.than)?;
        let ky = self
            .ky
            .ky(chuoi_ky_phien(&dt.thiet_bi, &tt.thach_thuc, &self.mien))
            .await?;
        let ky = URL_SAFE_NO_PAD.encode(chu_ky_tho(&ky)?);
        let bat_dau = Instant::now();
        let r = self
            .mang
            .gui(
                "/v1/phien",
                None,
                Some(dung_phien(&dt.thiet_bi, &tt.thach_thuc, &ky)),
            )
            .await?;
        if r.trang_thai != 201 && r.trang_thai != 200 {
            return Err(r.thanh_loi());
        }
        let p = doc_phien(&r.than)?;
        if p.tai_khoan != dt.tai_khoan {
            return Err(Loi::ThongDiep(crate::loi::SaiThongDiep::Truong("tai_khoan")));
        }
        let p = PhienDung {
            ma: p.phien,
            doi_luc: bat_dau + TUOI_PHIEN,
        };
        *giu = Some(p.clone());
        Ok(p)
    }

    /// Bỏ phiên `ma` nếu nó còn là phiên hiện tại (bên kia có thể đã lấy phiên mới).
    pub(crate) async fn bo(&self, ma: &str) {
        let mut giu = self.phien.lock().await;
        if giu.as_ref().is_some_and(|p| p.ma == ma) {
            *giu = None;
        }
    }
}

/// Bộ máy đồng bộ.
pub struct DongBo<M: Mang, K: KyThietBi> {
    mang: Arc<M>,
    bo_phien: BoPhien<M, K>,
    ban_dem: Arc<Mutex<BanDem>>,
    bao: mpsc::UnboundedSender<SuKien>,
    co_lenh: Arc<Notify>,
    noi_ngay: Arc<Notify>,
    co_tep: Arc<Notify>,
    tai: mpsc::UnboundedReceiver<YeuCauTai>,
    doc: mpsc::UnboundedReceiver<YeuCauDoc>,
    dung: watch::Receiver<bool>,
    phien: Option<PhienDung>,
    lui: LuiDan,
    gioi_han_lo: usize,
    chu_ky_keo: Duration,
    /// Đồng hồ thực, mili-giây Unix (test thay bằng đồng hồ ảo).
    dong_ho: DongHo,
    /// Mã đã gửi `da_toi` trên kết nối WebSocket hiện tại (máy chủ chưa kịp trả bản ghi có `toi_luc`) - không gửi lặp.
    da_bao: HashSet<String>,
    /// Lần gửi `da_toi` cuối (giãn nhịp theo [`NHIP_DA_TOI`]).
    bao_cuoi: Option<Instant>,
    /// Máy chủ báo gửi lệnh quá nhiều (`429`): chưa gửi tiếp trước mốc này. Chỉ hoãn GỬI, vẫn nối và nhận thay đổi.
    hoan_gui: Option<Instant>,
    /// Đã báo [`SuKien::HoanGui`] mà chưa báo [`SuKien::HetHoanGui`].
    da_bao_hoan: bool,
}

/// Đồng hồ thực, mili-giây Unix.
pub type DongHo = Arc<dyn Fn() -> i64 + Send + Sync>;

fn bay_gio_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX))
}

/// Một lượt kết nối kết thúc thế nào.
enum Het {
    /// Nối lại ngay (đổi phiên, sau 4401/4408/4409).
    NoiLai,
    /// Dừng theo yêu cầu.
    Dung,
    /// Bị thay thế (4000).
    ThayThe,
}

impl<M: Mang, K: KyThietBi> DongBo<M, K> {
    /// Dựng bộ máy trên bản đệm đã mở (đã kích hoạt). Trả bộ máy, tay điều khiển và kênh sự kiện.
    pub fn moi(
        mang: M,
        ky: K,
        cau_hinh: &CauHinh,
        ban_dem: BanDem,
    ) -> (Self, DieuKhien, mpsc::UnboundedReceiver<SuKien>) {
        let (bao, nhan) = mpsc::unbounded_channel();
        let (dung_tx, dung_rx) = watch::channel(false);
        let (tai_tx, tai_rx) = mpsc::unbounded_channel();
        let (doc_tx, doc_rx) = mpsc::unbounded_channel();
        let mang = Arc::new(mang);
        let dk = DieuKhien {
            ban_dem: Arc::new(Mutex::new(ban_dem)),
            co_lenh: Arc::new(Notify::new()),
            noi_ngay: Arc::new(Notify::new()),
            co_tep: Arc::new(Notify::new()),
            tai: tai_tx,
            doc: doc_tx,
            dung: Arc::new(dung_tx),
        };
        let s = Self {
            bo_phien: BoPhien {
                mang: mang.clone(),
                ky: Arc::new(ky),
                mien: cau_hinh.mien.clone(),
                ban_dem: dk.ban_dem.clone(),
                phien: Arc::default(),
            },
            mang,
            ban_dem: dk.ban_dem.clone(),
            bao,
            co_lenh: dk.co_lenh.clone(),
            noi_ngay: dk.noi_ngay.clone(),
            co_tep: dk.co_tep.clone(),
            tai: tai_rx,
            doc: doc_rx,
            dung: dung_rx,
            phien: None,
            lui: LuiDan::mac_dinh(),
            gioi_han_lo: TRAN_LO,
            chu_ky_keo: CHU_KY_KEO,
            dong_ho: Arc::new(bay_gio_ms),
            da_bao: HashSet::new(),
            bao_cuoi: None,
            hoan_gui: None,
            da_bao_hoan: false,
        };
        (s, dk, nhan)
    }

    /// Đổi bộ lùi dần (test).
    #[must_use]
    pub fn voi_lui_dan(mut self, lui: LuiDan) -> Self {
        self.lui = lui;
        self
    }

    /// Đổi chu kỳ kéo HTTP định kỳ (test).
    #[must_use]
    pub fn voi_chu_ky_keo(mut self, chu_ky: Duration) -> Self {
        self.chu_ky_keo = chu_ky;
        self
    }

    /// Đổi đồng hồ thực (test: đồng hồ theo thời gian ảo của tokio).
    #[must_use]
    pub fn voi_dong_ho(mut self, dong_ho: DongHo) -> Self {
        self.dong_ho = dong_ho;
        self
    }

    /// Tới hạn kéo định kỳ: chưa từng kéo, mốc cũ hơn [`CHU_KY_KEO`], hoặc mốc ở TƯƠNG LAI (đồng hồ máy bị chỉnh lùi - không
    /// để mốc sai chặn kéo mãi).
    fn toi_han_keo(&self) -> KetQua<bool> {
        let bay_gio = (self.dong_ho)();
        let chu_ky = i64::try_from(self.chu_ky_keo.as_millis()).unwrap_or(i64::MAX);
        Ok(match self.bd()?.keo_cuoi_ms()? {
            None => true,
            Some(t) => bay_gio < t || bay_gio - t >= chu_ky,
        })
    }

    /// Ghi mốc kéo thành công (chỉ khi xong: lượt hỏng vì mạng để lượt nối kế kéo lại, lùi dần chặn kéo dồn).
    fn danh_dau_keo(&self) -> KetQua<()> {
        let bay_gio = (self.dong_ho)();
        self.bd()?.dat_keo_cuoi_ms(bay_gio)
    }

    /// Dọn nhắc cũ hơn 60 ngày mỗi lượt nối (máy chủ xoá không gửi `xoa`); có xoá ⇒ báo giao diện vẽ lại. Việc phụ: lỗi
    /// không chặn lượt nối (lượt sau dọn lại).
    fn don_nhac_cu(&self) {
        let xoa = self
            .bd()
            .and_then(|mut b| b.don_nhac_cu((self.dong_ho)()))
            .unwrap_or(0);
        if xoa > 0 {
            self.phat(SuKien::DuLieuDoi(TomTat {
                xoa,
                ..TomTat::default()
            }));
        }
    }

    fn phat(&self, s: SuKien) {
        let _ = self.bao.send(s);
    }

    fn bd(&self) -> KetQua<MutexGuard<'_, BanDem>> {
        khoa(&self.ban_dem)
    }

    fn da_dung(&self) -> bool {
        *self.dung.borrow()
    }

    /// Chạy tới khi dừng, bị thay thế hoặc bị thu hồi. `Err(Loi::ThuHoi)` = bị thu hồi (bản đệm đã xoá, hoặc xoá trong
    /// tệp hỏng - app vẫn xoá tệp). `DaDung` phát SAU khi bộ máy đã nhả bản đệm: nhận `DaDung` rồi mới đóng/xoá tệp.
    pub async fn chay(mut self) -> KetQua<()> {
        let tep = DongTep {
            phien: self.bo_phien.clone(),
            ban_dem: self.ban_dem.clone(),
            bao: self.bao.clone(),
            co_tep: self.co_tep.clone(),
            noi_ngay: self.noi_ngay.clone(),
            lui: self.lui.clone(),
        };
        // Đóng kênh khi dừng: người đang chờ mở tệp nhận `DaDung` ngay.
        let tai = std::mem::replace(&mut self.tai, mpsc::unbounded_channel().1);
        let doc = std::mem::replace(&mut self.doc, mpsc::unbounded_channel().1);
        let ket = tokio::select! {
            ket = self.chay_trong() => ket,
            () = tep.chay(tai, doc) => Err(Loi::DaDung),
        };
        let bao = self.bao.clone();
        drop(tep);
        drop(self);
        let _ = bao.send(SuKien::KetNoi(TrangThai::DaDung));
        ket
    }

    async fn chay_trong(&mut self) -> KetQua<()> {
        loop {
            if self.da_dung() {
                return Ok(());
            }
            self.phat(SuKien::KetNoi(TrangThai::DangNoi));
            // Dừng khi đang nối (mạng nuốt gói, máy chủ chậm) không phải chờ hết hạn mạng: vòng WebSocket tự nghe lệnh dừng và
            // có [`CHO_DUNG`] để đóng êm, quá hạn thì bỏ lượt. Bỏ giữa chừng như app bị tắt: lệnh còn trong hàng, máy chủ khử trùng
            // lặp theo khoá.
            let mut dung = self.dung.clone();
            let bo = async move {
                drop(dung.wait_for(|d| *d).await);
                sleep(CHO_DUNG).await;
            };
            let luot = tokio::select! {
                biased;
                r = self.mot_luot() => r,
                () = bo => return Ok(()),
            };
            let loi = match luot {
                Ok(Het::NoiLai) => continue,
                Ok(Het::Dung) => return Ok(()),
                Ok(Het::ThayThe) => {
                    self.phat(SuKien::BiThayThe);
                    return Ok(());
                }
                Err(e) => e,
            };
            match loi {
                Loi::ThuHoi => {
                    // Xoá trong tệp hỏng (đĩa đầy, I/O) vẫn phải báo thu hồi: app xoá cả tệp + khoá bản đệm, dữ liệu của
                    // người đã mất quyền không được ở lại máy chỉ vì bước xoá trong tệp thất bại.
                    let _ = self.bd().and_then(|mut b| b.xoa_sach());
                    self.phat(SuKien::ThuHoi);
                    return Err(Loi::ThuHoi);
                }
                Loi::Kho(_)
                | Loi::BanDem(_)
                | Loi::LuocDoMoiHon
                | Loi::CauHinh(_)
                | Loi::DaDung
                | Loi::LenhSai(_) => {
                    self.phat(SuKien::Loi(loi.ma()));
                    return Err(loi);
                }
                Loi::MayChu { trang_thai: 401, .. } => self.bo_phien_dang_dung().await,
                Loi::Mang(_) | Loi::MayChu { .. } | Loi::ThongDiep(_) | Loi::Ky => {}
            }
            let cho_may_chu = match &loi {
                Loi::MayChu {
                    cho_giay: Some(g), ..
                } => Some(Duration::from_secs(*g)),
                _ => None,
            };
            let cho = self.lui.tiep(cho_may_chu);
            self.phat(SuKien::KetNoi(TrangThai::NgoaiTuyen {
                thu_lai_sau: cho,
                ma: loi.ma(),
            }));
            let mut dung = self.dung.clone();
            tokio::select! {
                () = sleep(cho) => {}
                // Máy chủ bảo chờ (`Retry-After`) thì không cắt ngang.
                () = self.noi_ngay.notified(), if cho_may_chu.is_none() => {}
                _ = dung.wait_for(|d| *d) => return Ok(()),
            }
        }
    }

    // ------------------------------------------------------------ phiên

    async fn phien(&mut self) -> KetQua<String> {
        let p = self.bo_phien.lay().await?;
        self.phien = Some(p.clone());
        Ok(p.ma)
    }

    async fn bo_phien_dang_dung(&mut self) {
        if let Some(p) = self.phien.take() {
            self.bo_phien.bo(&p.ma).await;
        }
    }

    // ------------------------------------------------------------ một lượt nối

    async fn mot_luot(&mut self) -> KetQua<Het> {
        self.don_nhac_cu();
        let phien = self.phien().await?;
        if self.bd()?.con_tro()?.is_none() {
            self.anh_chup(&phien).await?;
            self.danh_dau_keo()?;
        } else if self.toi_han_keo()? {
            match self.keo_http(&phien).await {
                // Kéo định kỳ chỉ để dời con trỏ: đường `thay-doi` hỏng kéo dài (mạng, 5xx, trang đọc không được) không được
                // chặn WebSocket - vẫn nối, mốc không ghi nên lượt nối kế kéo lại. `410`/`401`... vẫn đi đường lỗi thường.
                Err(Loi::Mang(_) | Loi::ThongDiep(_)) => {}
                Err(Loi::MayChu { trang_thai, .. }) if trang_thai >= 500 => {}
                r => r?,
            }
        }
        self.gui_lenh_theo_han(&phien).await?;
        let Some(tu) = self.bd()?.con_tro()? else {
            return Ok(Het::NoiLai);
        };
        let mut ws = self
            .mang
            .mo_ws(&format!("/v1/ws?tu={tu}"), &phien)
            .await
            .map_err(|e| self.loi_410(e))?;
        // Vừa qua một lần mất kết nối dài ⇒ máy chủ có thể vừa khỏi: đừng để hàng tệp nghỉ tới 15 phút. Rớt ngắn thì không, nếu không tệp hỏng
        // lại bị gửi dồn theo mỗi lần rớt.
        if self.lui.so_lan() >= 3 {
            self.co_tep.notify_one();
        }
        self.lui.dat_lai();
        self.phat(SuKien::KetNoi(TrangThai::TrucTuyen));
        let ket = self.vong_ws(&mut ws, &phien).await;
        if !matches!(ket, Ok(Het::ThayThe)) {
            ws.dong().await;
        }
        ket
    }

    /// `410 can_tai_lai` ở bất kỳ đâu ⇒ bỏ con trỏ (lượt sau chụp lại) và nối lại ngay.
    fn loi_410(&self, e: Loi) -> Loi {
        if matches!(&e, Loi::MayChu { trang_thai: 410, .. })
            && let Ok(mut b) = self.bd()
        {
            let _ = b.can_tai_lai();
        }
        e
    }

    async fn vong_ws(&mut self, ws: &mut M::Ws, phien: &str) -> KetQua<Het> {
        enum Viec {
            Nhan(KetQua<SuKienWs>),
            Ping,
            Lenh,
            DoiPhien,
            DaToi,
            Thu,
            KhongDap,
            Dung,
        }
        // Kết nối mới: máy chủ có thể chưa áp lần gửi trên kết nối cũ ⇒ được gửi lại mọi mã còn trống `toi_luc`.
        self.da_bao.clear();
        let mut bao_sau = self.bao_da_toi(ws).await?;
        let doi_phien = self.phien.as_ref().map_or_else(Instant::now, |p| p.doi_luc);
        let mut ping = Instant::now() + NHIP_PING;
        let mut nhan_cuoi = Instant::now();
        let mut dung = self.dung.clone();
        let noi_ngay = self.noi_ngay.clone();
        let mut han_dap: Option<Instant> = None;
        loop {
            let viec = tokio::select! {
                r = ws.nhan() => Viec::Nhan(r),
                () = sleep_until(ping) => Viec::Ping,
                () = self.co_lenh.notified() => Viec::Lenh,
                () = sleep_until(self.hoan_gui.unwrap_or(doi_phien)), if self.hoan_gui.is_some() => Viec::Lenh,
                () = sleep_until(doi_phien) => Viec::DoiPhien,
                () = sleep_until(bao_sau.unwrap_or(doi_phien)), if bao_sau.is_some() => Viec::DaToi,
                () = noi_ngay.notified() => Viec::Thu,
                () = sleep_until(han_dap.unwrap_or(doi_phien)), if han_dap.is_some() => Viec::KhongDap,
                _ = dung.wait_for(|d| *d) => Viec::Dung,
            };
            match viec {
                Viec::Nhan(r) => {
                    nhan_cuoi = Instant::now();
                    han_dap = None;
                    match r? {
                        SuKienWs::VanBan(t) => {
                            if let ThongDiepWs::ThayDoi(trang) = doc_ws(&t)? {
                                let tom = self.bd()?.ap_trang(&trang)?;
                                if tom.cap_nhat + tom.xoa > 0 {
                                    self.phat(SuKien::DuLieuDoi(tom));
                                    if bao_sau.is_none() {
                                        bao_sau = self.bao_da_toi(ws).await?;
                                    }
                                }
                            }
                        }
                        SuKienWs::Dong(ma) => return self.xu_ly_dong(ma, phien).await,
                    }
                }
                Viec::Ping => {
                    if nhan_cuoi.elapsed() > IM_LANG_TOI_DA {
                        return Err(Loi::Mang("im_lang".into()));
                    }
                    ws.gui("ping").await?;
                    ping = Instant::now() + NHIP_PING;
                }
                Viec::Thu => {
                    ws.gui("ping").await?;
                    han_dap = han_dap.or(Some(Instant::now() + THU_TOI_DA));
                }
                Viec::KhongDap => return Err(Loi::Mang("im_lang".into())),
                Viec::Lenh => {
                    self.gui_lenh_theo_han(phien).await?;
                    // Gửi lâu trên mạng chậm: hồi đáp có thể đã nằm sẵn ⇒ tính lại hạn, không báo chết nhầm.
                    han_dap = han_dap.map(|_| Instant::now() + THU_TOI_DA);
                }
                Viec::DaToi => bao_sau = self.bao_da_toi(ws).await?,
                Viec::DoiPhien => {
                    self.bo_phien_dang_dung().await;
                    return Ok(Het::NoiLai);
                }
                Viec::Dung => return Ok(Het::Dung),
            }
        }
    }

    /// Gửi `da_toi` cho nhắc/đôn đốc gửi tới tài khoản này mà máy chủ chưa ghi nhận (dong-bo.md mục 5). Còn trong nhịp
    /// giãn ⇒ không gửi, trả mốc được gửi; gửi xong còn mã chờ (quá 100) ⇒ trả mốc lần kế; hết việc ⇒ `None`.
    async fn bao_da_toi(&mut self, ws: &mut M::Ws) -> KetQua<Option<Instant>> {
        let gioi_han = TOI_DA_DA_TOI + self.da_bao.len() + 1;
        let tat_ca = self.bd()?.cho_bao_da_toi(gioi_han)?;
        if tat_ca.len() < gioi_han {
            // Đọc trọn danh sách chờ: bỏ khỏi `da_bao` mã máy chủ đã ghi nhận (bản ghi đã có `toi_luc`).
            self.da_bao.retain(|id| tat_ca.contains(id));
        }
        let cho: Vec<String> = tat_ca
            .into_iter()
            .filter(|id| !self.da_bao.contains(id))
            .collect();
        if cho.is_empty() {
            return Ok(None);
        }
        if let Some(t) = self.bao_cuoi
            && t.elapsed() < NHIP_DA_TOI
        {
            return Ok(Some(t + NHIP_DA_TOI));
        }
        let con_lai = cho.len().saturating_sub(TOI_DA_DA_TOI);
        let lo: Vec<String> = cho.into_iter().take(TOI_DA_DA_TOI).collect();
        ws.gui(&dung_da_toi(&lo)).await?;
        let bay_gio = Instant::now();
        self.bao_cuoi = Some(bay_gio);
        self.da_bao.extend(lo);
        // Truy vấn bị cắt ở `gioi_han` ⇒ `cho` > 100 ⇒ `con_lai` > 0: luôn hẹn lần kế khi còn mã chưa gửi.
        Ok((con_lai > 0).then_some(bay_gio + NHIP_DA_TOI))
    }

    async fn xu_ly_dong(&mut self, ma: Option<u16>, phien: &str) -> KetQua<Het> {
        match ma {
            Some(4000) => Ok(Het::ThayThe),
            Some(4401) => {
                // Thu hồi hay chỉ hết phiên: lần lấy phiên kế sẽ trả `401 thu_hoi` nếu là thu hồi.
                self.bo_phien_dang_dung().await;
                Ok(Het::NoiLai)
            }
            Some(4408) => {
                self.keo_http(phien).await?;
                Ok(Het::NoiLai)
            }
            Some(4409) => {
                self.bd()?.can_tai_lai()?;
                Ok(Het::NoiLai)
            }
            Some(4400) => Err(Loi::MayChu {
                trang_thai: 400,
                loi: "thong_diep_la".into(),
                cho_giay: None,
            }),
            _ => Err(Loi::Mang("ws_dong".into())),
        }
    }

    // ------------------------------------------------------------ ảnh chụp + kéo

    async fn anh_chup(&mut self, phien: &str) -> KetQua<()> {
        let dang_do = self.bd()?.anh_dang_do()?;
        let (mut dau, mut tiep) = match dang_do {
            Some((_, t)) => (false, Some(t)),
            None => (true, None),
        };
        loop {
            let duong = tiep.as_ref().map_or_else(
                || "/v1/anh-chup".to_owned(),
                |t| format!("/v1/anh-chup?trang={t}"),
            );
            let r = self.mang.gui(&duong, Some(phien), None).await?;
            if r.trang_thai != 200 {
                // Con trỏ trang cũ bị từ chối (400/410) khi tải tiếp ⇒ làm lại từ đầu ở lượt sau.
                if !dau && matches!(r.trang_thai, 400 | 410) {
                    self.bd()?.can_tai_lai()?;
                }
                return Err(self.loi_410(r.thanh_loi()));
            }
            let t = doc_trang_anh_chup(&r.than)?;
            let (xong, tep_bo) = {
                let mut b = self.bd()?;
                (b.ap_trang_anh(dau, &t)?, b.lay_tep_bo())
            };
            if xong {
                self.phat(SuKien::DuLieuDoi(TomTat {
                    cap_nhat: t.ban_ghi.len(),
                    tep_bo,
                    ..TomTat::default()
                }));
                return Ok(());
            }
            dau = false;
            tiep = t.trang_tiep;
        }
    }

    async fn keo_http(&mut self, phien: &str) -> KetQua<()> {
        loop {
            let Some(tu) = self.bd()?.con_tro()? else {
                return Ok(());
            };
            let r = self
                .mang
                .gui(&format!("/v1/thay-doi?tu={tu}"), Some(phien), None)
                .await?;
            if r.trang_thai != 200 {
                return Err(self.loi_410(r.thanh_loi()));
            }
            let t = doc_trang_thay_doi(&r.than)?;
            let tom = self.bd()?.ap_trang(&t)?;
            if tom.cap_nhat + tom.xoa > 0 {
                self.phat(SuKien::DuLieuDoi(tom));
            }
            if !t.con_nua || t.den <= tu {
                return self.danh_dau_keo();
            }
        }
    }

    // ------------------------------------------------------------ lệnh

    /// Như [`Self::gui_het_lenh`], nhưng `429` thì hoãn việc gửi thay vì làm hỏng lượt nối: máy chạm trần lệnh vẫn phải nhận việc
    /// mới, nhắc và đôn đốc.
    async fn gui_lenh_theo_han(&mut self, phien: &str) -> KetQua<()> {
        if self.hoan_gui.is_some_and(|t| t > Instant::now()) {
            return Ok(());
        }
        self.hoan_gui = None;
        match self.gui_het_lenh(phien).await {
            Err(Loi::MayChu {
                trang_thai: 429,
                cho_giay,
                ..
            }) => {
                let cho = Duration::from_secs(cho_giay.unwrap_or(60).clamp(1, 3600));
                self.hoan_gui = Some(Instant::now() + cho);
                self.da_bao_hoan = true;
                self.phat(SuKien::HoanGui(cho));
                Ok(())
            }
            Ok(()) => {
                if std::mem::take(&mut self.da_bao_hoan) {
                    self.phat(SuKien::HetHoanGui);
                }
                Ok(())
            }
            r => r,
        }
    }

    async fn gui_het_lenh(&mut self, phien: &str) -> KetQua<()> {
        loop {
            // Lấy lô + đánh dấu `da_gui` dưới CÙNG một khoá bản đệm: giữa hai bước, `gop_lenh` của giao diện sẽ gộp vào lệnh
            // mà bản `lo` đã đọc không có ⇒ phần gộp mất im lặng khi máy chủ trả `ap`.
            let lo = self.bd()?.lay_lo_de_gui(self.gioi_han_lo)?;
            if lo.is_empty() {
                return Ok(());
            }
            let r = self.mang.gui("/v1/lenh", Some(phien), Some(dung_lo(&lo))).await?;
            match r.trang_thai {
                200 => {
                    let kq = doc_ket_qua_lenh(&r.than)?;
                    let tom = self.bd()?.xu_ly_ket_qua(&lo, &kq)?;
                    for k in kq.iter().filter(|k| k.ket_qua == LoaiKetQua::TuChoi) {
                        self.phat(SuKien::LenhBiTuChoi {
                            khoa: k.khoa.clone(),
                            ma_loi: k.ma_loi.clone().unwrap_or_default(),
                        });
                    }
                    // Tệp của văn bản vừa về từ thùng rác nằm chờ trong hàng (`tep_gui_ke` bỏ qua lúc văn bản vắng mặt).
                    if lo.iter().any(|l| l.loai == "khoi_phuc_van_ban") {
                        self.co_tep.notify_one();
                    }
                    // Cả khi chỉ có lệnh rời hàng đợi: "Chưa gửi" phải mất ngay, không chờ thay đổi tới qua WebSocket.
                    if tom.cap_nhat + tom.xoa + tom.lenh_xong + tom.tep_bo > 0 {
                        self.phat(SuKien::DuLieuDoi(tom));
                    }
                    self.gioi_han_lo = TRAN_LO;
                    if tom.lenh_xong + tom.lenh_loi == 0 {
                        // Máy chủ không trả kết quả cho lệnh nào (không xảy ra với máy chủ đúng) ⇒ không quay nóng.
                        return Err(Loi::ThongDiep(crate::loi::SaiThongDiep::Truong("ket_qua")));
                    }
                }
                // Lệch phiên bản giao thức với máy chủ: lỗi của cả app chứ không của lệnh nào - không đẩy từng lệnh sang
                // `lenh_loi`; dừng, báo `cau_hinh_sai` (giao diện: cần cập nhật app), hàng đợi giữ nguyên.
                400 if matches!(r.thanh_loi(), Loi::MayChu { ref loi, .. } if loi == "phien_ban_la") => {
                    return Err(Loi::CauHinh("phien_ban_la"));
                }
                // Cả yêu cầu bị từ chối vì khuôn/cỡ: tách lô tới khi cô lập được lệnh hỏng, rồi chuyển lệnh đó sang
                // `lenh_loi` - một lệnh hỏng không chặn cả hàng đợi.
                400 | 413 | 422 if lo.len() > 1 => self.gioi_han_lo = 1,
                400 | 413 | 422 => {
                    let ma = match r.thanh_loi() {
                        Loi::MayChu { loi, .. } if !loi.is_empty() => loi,
                        _ => "du_lieu_sai".to_owned(),
                    };
                    self.bd()?.chuyen_lenh_loi(&lo[0].khoa, &ma)?;
                    self.phat(SuKien::LenhBiTuChoi {
                        khoa: lo[0].khoa.clone(),
                        ma_loi: ma,
                    });
                }
                _ => return Err(r.thanh_loi()),
            }
        }
    }
}

/// Kích hoạt thiết bị bằng mã quản trị cấp (dong-bo.md mục 2.3) và ghi danh tính vào bản đệm (phải trống).
/// `khoa_cong_khai_spki` là SPKI DER của khoá P-256 vừa sinh; `phan_cung`: khoá nằm trong TPM/StrongBox/TEE (máy chủ ghi để quản trị biết). Trả trọn kết quả máy chủ (kèm họ
/// tên + tên đơn vị để màn kích hoạt xác nhận "đúng người, đúng đơn vị").
pub async fn kich_hoat<M: Mang>(
    mang: &M,
    ban_dem: &mut BanDem,
    ma: &str,
    khoa_cong_khai_spki: &[u8],
    ten_thiet_bi: &str,
    nen_tang: &str,
    phan_cung: bool,
) -> KetQua<KichHoat> {
    if !(1..=64).contains(&ma.len()) || !ma.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-') {
        return Err(Loi::LenhSai("mã kích hoạt"));
    }
    if ban_dem.danh_tinh()?.is_some() {
        return Err(Loi::LenhSai("bản đệm đã kích hoạt - xoá trước khi kích hoạt lại"));
    }
    let than = dung_kich_hoat(
        ma,
        &URL_SAFE_NO_PAD.encode(khoa_cong_khai_spki),
        ten_thiet_bi,
        nen_tang,
        phan_cung,
    );
    let r = mang.gui("/v1/thiet-bi/kich-hoat", None, Some(than)).await?;
    if r.trang_thai != 201 && r.trang_thai != 200 {
        return Err(r.thanh_loi());
    }
    let k = doc_kich_hoat(&r.than)?;
    ban_dem.dat_danh_tinh(&DanhTinh {
        thiet_bi: k.thiet_bi.clone(),
        tai_khoan: k.tai_khoan.clone(),
        don_vi: k.don_vi.clone(),
    })?;
    Ok(k)
}
