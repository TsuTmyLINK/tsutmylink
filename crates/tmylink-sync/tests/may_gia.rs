//! Test bộ máy đồng bộ với MÁY CHỦ GIẢ theo kịch bản (TT3 mốc B): các nhánh khó dựng với máy chủ thật - thu hồi giữa
//! phiên xoá sạch bản đệm, `410`/`4409` ⇒ chụp lại, `4408` ⇒ kéo HTTP, `400` trên lô ⇒ tách lô cô lập lệnh hỏng, `4000`
//! ⇒ dừng không nối lại, `401` thường ⇒ lấy phiên mới. Thời gian ảo (`start_paused`) - lùi dần không làm chậm test.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, missing_docs)]
#![allow(
    clippy::too_many_lines,
    clippy::type_complexity,
    clippy::unused_async_trait_impl
)]

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Map, Value, json};
use tmylink_core::MemoryKeyProvider;
use tmylink_sync::dong_bo::{DieuKhien, DongBo, DongHo, NHIP_DA_TOI, SuKien, TrangThai};
use tmylink_sync::ky::KyThietBi;
use tmylink_sync::lui_dan::LuiDan;
use tmylink_sync::mang::{CauHinh, KenhWs, Mang, PhanHoi, SuKienWs};
use tmylink_sync::tep::TepMoi;
use tmylink_sync::thong_diep::{BanGhi, Kieu, TrangAnhChup, uuid_moi};
use tmylink_sync::{BanDem, DanhTinh, KetQua, Loi};
use tokio::sync::mpsc::UnboundedReceiver;
use tokio::task::JoinHandle;
use tokio::time::timeout;

// ---------------------------------------------------------------- máy chủ giả

type XuLy = Box<dyn FnMut(&str, Option<Value>) -> Option<PhanHoi> + Send>;

struct MayGia {
    /// Trả `None` ⇒ dùng phản hồi mặc định (thách thức, phiên) hoặc lỗi mạng.
    xu_ly: Mutex<XuLy>,
    /// Mỗi lần `mo_ws` lấy một mục: sự kiện kết nối sẽ nhận (hết ⇒ treo như kết nối im) hoặc lỗi nâng cấp.
    ws: Mutex<VecDeque<KetQua<Vec<SuKienWs>>>>,
    nhat_ky: Mutex<Vec<String>>,
    /// Mở WebSocket không bao giờ xong (mạng nuốt gói).
    treo_ws: std::sync::atomic::AtomicBool,
    /// Số phiên đã cấp: mỗi lần một mã khác.
    so_phien: Mutex<u32>,
    tai_khoan: String,
}

#[derive(Clone)]
struct MangGia(Arc<MayGia>);

struct WsGia(VecDeque<SuKienWs>, Arc<MayGia>);

impl KenhWs for WsGia {
    async fn nhan(&mut self) -> KetQua<SuKienWs> {
        match self.0.pop_front() {
            Some(s) => Ok(s),
            None => std::future::pending().await,
        }
    }
    async fn gui(&mut self, van_ban: &str) -> KetQua<()> {
        if van_ban != "ping" {
            self.1.ghi(format!("WSGUI {van_ban}"));
        }
        Ok(())
    }
    async fn dong(&mut self) {}
}

fn phan_hoi(trang_thai: u16, than: &Value) -> PhanHoi {
    PhanHoi {
        trang_thai,
        than: than.to_string().into_bytes(),
        cho_giay: None,
    }
}

fn loi(trang_thai: u16, ma: &str) -> PhanHoi {
    phan_hoi(trang_thai, &json!({"v": 1, "loi": ma}))
}

impl MayGia {
    fn mac_dinh(&self, duong: &str) -> Option<PhanHoi> {
        match duong {
            "/v1/phien/thach-thuc" => Some(phan_hoi(
                200,
                &json!({"v": 1, "thach_thuc": "dGhhY2gtdGh1Yy1naWEtMzItYnl0ZS0wMDAwMDAwMA"}),
            )),
            "/v1/phien" => Some(phan_hoi(
                201,
                &json!({"v": 1, "phien": self.phien_moi(), "het_han": 1, "tai_khoan": self.tai_khoan,
                        "vai_tro": "cong_chuc", "seq_hien_tai": 5}),
            )),
            _ => None,
        }
    }

    fn phien_moi(&self) -> String {
        let mut n = self.so_phien.lock().unwrap();
        *n += 1;
        format!("cGhpZW4tZ2lh{n}")
    }

    fn ghi(&self, s: String) {
        self.nhat_ky.lock().unwrap().push(s);
    }

    fn nhat_ky(&self) -> Vec<String> {
        self.nhat_ky.lock().unwrap().clone()
    }

    fn dem(&self, tien_to: &str) -> usize {
        self.nhat_ky().iter().filter(|d| d.starts_with(tien_to)).count()
    }
}

impl Mang for MangGia {
    type Ws = WsGia;

    async fn gui(&self, duong: &str, _phien: Option<&str>, than: Option<Vec<u8>>) -> KetQua<PhanHoi> {
        let than: Option<Value> = than.map(|t| serde_json::from_slice(&t).unwrap());
        let so_lenh = than
            .as_ref()
            .and_then(|t| t.get("lenh"))
            .and_then(Value::as_array)
            .map(Vec::len);
        self.0.ghi(match so_lenh {
            Some(n) => format!("{duong} [{n}]"),
            None => duong.to_owned(),
        });
        let r = (self.0.xu_ly.lock().unwrap())(duong, than);
        r.or_else(|| self.0.mac_dinh(duong))
            .ok_or_else(|| Loi::Mang("may_gia_khong_co_kich_ban".into()))
    }

    async fn gui_tep(
        &self,
        duong: &str,
        phien: &str,
        dau: Vec<(&'static str, String)>,
        than: Vec<u8>,
    ) -> KetQua<PhanHoi> {
        self.0.ghi(format!("PUT {duong}"));
        let dau: Map<String, Value> = dau.into_iter().map(|(k, v)| (k.to_owned(), v.into())).collect();
        tokio::time::sleep(Duration::from_secs(5)).await;
        let r = (self.0.xu_ly.lock().unwrap())(
            &format!("PUT {duong}"),
            Some(json!({"dau": dau, "co": than.len(), "phien": phien})),
        );
        r.ok_or_else(|| Loi::Mang("may_gia_khong_co_kich_ban".into()))
    }

    async fn tai_tep(&self, duong: &str, phien: &str, co: usize) -> KetQua<PhanHoi> {
        self.0.ghi(format!("TAI {duong}"));
        tokio::time::sleep(Duration::from_secs(5)).await;
        let r = (self.0.xu_ly.lock().unwrap())(&format!("TAI {duong}"), Some(json!({"phien": phien})))
            .ok_or_else(|| Loi::Mang("may_gia_khong_co_kich_ban".into()))?;
        assert!(r.trang_thai != 200 || r.than.len() <= co);
        Ok(r)
    }

    async fn mo_ws(&self, duong: &str, _phien: &str) -> KetQua<WsGia> {
        self.0.ghi(format!("WS {duong}"));
        if self.0.treo_ws.load(std::sync::atomic::Ordering::Relaxed) {
            std::future::pending::<()>().await;
        }
        match self.0.ws.lock().unwrap().pop_front() {
            Some(Ok(s)) => Ok(WsGia(s.into(), self.0.clone())),
            Some(Err(e)) => Err(e),
            None => Err(Loi::Mang("may_gia_het_ws".into())),
        }
    }
}

/// Nằm trong bộ máy: bị huỷ đúng lúc bộ máy nhả bản đệm. `kenh` có kênh sự kiện ⇒ ghi lại nếu `DaDung` đã phát trước đó.
#[derive(Default)]
struct KyGia {
    kenh: Arc<Mutex<Option<UnboundedReceiver<SuKien>>>>,
    phat_som: Arc<Mutex<Option<bool>>>,
}

impl Drop for KyGia {
    fn drop(&mut self) {
        if let Some(k) = self.kenh.lock().unwrap().as_mut() {
            let som =
                std::iter::from_fn(|| k.try_recv().ok()).any(|s| s == SuKien::KetNoi(TrangThai::DaDung));
            *self.phat_som.lock().unwrap() = Some(som);
        }
    }
}

impl KyThietBi for KyGia {
    fn ky(&self, _du_lieu: Vec<u8>) -> impl std::future::Future<Output = KetQua<Vec<u8>>> + Send {
        std::future::ready(Ok(vec![7u8; 64]))
    }
}

// ---------------------------------------------------------------- dựng thiết bị

struct Thu {
    may: Arc<MayGia>,
    dk: DieuKhien,
    su_kien: UnboundedReceiver<SuKien>,
    tac_vu: Option<JoinHandle<KetQua<()>>>,
    kenh: Arc<Mutex<Option<UnboundedReceiver<SuKien>>>>,
    phat_som: Arc<Mutex<Option<bool>>>,
    _thu_muc: tempfile::TempDir,
}

fn ban_ghi(id: &str, version: i64, seq: i64, ten: &str) -> BanGhi {
    let mut du_lieu = Map::new();
    du_lieu.insert("ten".into(), Value::from(ten));
    BanGhi {
        kieu: Kieu::VanBan,
        id: id.to_owned(),
        version,
        seq,
        du_lieu,
    }
}

fn phan_tu(b: &BanGhi) -> Value {
    json!({"kieu": "van_ban", "id": b.id, "loai": "ban_ghi", "version": b.version, "seq": b.seq,
           "du_lieu": b.du_lieu})
}

/// Bản đệm đã kích hoạt, có ảnh chụp ở `seq` 5 chứa `san` bản ghi; máy giả chạy `xu_ly` + kịch bản `ws`.
fn dung(san: &[BanGhi], xu_ly: XuLy, ws: Vec<KetQua<Vec<SuKienWs>>>) -> Thu {
    dung_voi(san, xu_ly, ws, Some(0), |b| b)
}

/// Đồng hồ thực giả chạy theo thời gian ảo của tokio (mili-giây Unix).
fn dong_ho_ao() -> DongHo {
    let goc = tokio::time::Instant::now();
    Arc::new(move || 1_766_000_000_000 + i64::try_from(goc.elapsed().as_millis()).unwrap())
}

/// Như [`dung`]; `moc_keo` = mốc kéo thành công cuối đã lưu, tính bằng mili-giây so với lúc dựng (`None` ⇒ chưa từng kéo);
/// `chinh` đổi cấu hình bộ máy (chu kỳ kéo...).
fn dung_voi(
    san: &[BanGhi],
    xu_ly: XuLy,
    ws: Vec<KetQua<Vec<SuKienWs>>>,
    moc_keo: Option<i64>,
    chinh: impl FnOnce(DongBo<MangGia, KyGia>) -> DongBo<MangGia, KyGia>,
) -> Thu {
    let dong_ho = dong_ho_ao();
    let d = tempfile::tempdir().unwrap();
    let mut bd = BanDem::mo(
        &d.path().join("dv.db"),
        &MemoryKeyProvider::random().unwrap(),
        true,
    )
    .unwrap();
    let tai_khoan = uuid_moi();
    bd.dat_danh_tinh(&DanhTinh {
        thiet_bi: uuid_moi(),
        tai_khoan: tai_khoan.clone(),
        don_vi: uuid_moi(),
    })
    .unwrap();
    bd.ap_trang_anh(
        true,
        &TrangAnhChup {
            ban_ghi: san.to_vec(),
            seq: 5,
            trang_tiep: None,
        },
    )
    .unwrap();
    if let Some(lech) = moc_keo {
        bd.dat_keo_cuoi_ms(dong_ho() + lech).unwrap();
    }
    let may = Arc::new(MayGia {
        xu_ly: Mutex::new(xu_ly),
        ws: Mutex::new(ws.into()),
        nhat_ky: Mutex::new(Vec::new()),
        treo_ws: std::sync::atomic::AtomicBool::new(false),
        so_phien: Mutex::new(0),
        tai_khoan,
    });
    let ch = CauHinh {
        goc: "https://api-gia.invalid".into(),
        mien: "api-gia.invalid".into(),
        cho_phep_http_cuc_bo: false,
    };
    let ky = KyGia::default();
    let (kenh, phat_som) = (ky.kenh.clone(), ky.phat_som.clone());
    let (bo_may, dk, su_kien) = DongBo::moi(MangGia(may.clone()), ky, &ch, bd);
    let bo_may = chinh(
        bo_may
            .voi_lui_dan(LuiDan::moi(Duration::from_millis(100), Duration::from_secs(2)))
            .voi_dong_ho(dong_ho),
    );
    Thu {
        may,
        dk,
        su_kien,
        kenh,
        phat_som,
        tac_vu: Some(tokio::spawn(bo_may.chay())),
        _thu_muc: d,
    }
}

impl Thu {
    /// Chờ (thời gian ảo) sự kiện thoả `dieu_kien`; trả mọi sự kiện đã nhận tới đó.
    async fn cho(&mut self, dieu_kien: impl Fn(&SuKien) -> bool) -> Vec<SuKien> {
        let mut da = Vec::new();
        let r = timeout(Duration::from_secs(600), async {
            while let Some(s) = self.su_kien.recv().await {
                let xong = dieu_kien(&s);
                da.push(s);
                if xong {
                    return true;
                }
            }
            false
        })
        .await;
        assert_eq!(
            r,
            Ok(true),
            "không thấy sự kiện mong đợi; đã nhận {da:?}; nhật ký {:?}",
            self.may.nhat_ky()
        );
        da
    }

    async fn dung_va_cho(&mut self) -> KetQua<()> {
        self.dk.dung();
        self.tac_vu.take().unwrap().await.unwrap()
    }

    async fn ket_thuc(&mut self) -> KetQua<()> {
        timeout(Duration::from_secs(600), self.tac_vu.take().unwrap())
            .await
            .expect("bộ máy không tự dừng")
            .unwrap()
    }

    fn ids(&self) -> Vec<String> {
        let mut v: Vec<String> = self
            .dk
            .voi_ban_dem(|b| b.danh_sach(Kieu::VanBan))
            .unwrap()
            .into_iter()
            .map(|b| b.id)
            .collect();
        v.sort();
        v
    }

    fn con_tro(&self) -> Option<i64> {
        self.dk.voi_ban_dem(|b| b.con_tro()).unwrap()
    }
}

fn truc_tuyen(s: &SuKien) -> bool {
    *s == SuKien::KetNoi(TrangThai::TrucTuyen)
}

fn khong_co(_: &str, _: Option<Value>) -> Option<PhanHoi> {
    None
}

/// Mọi lệnh trong lô ⇒ `ap`.
fn ap_het(than: &Value) -> PhanHoi {
    let kq: Vec<Value> = than["lenh"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| json!({"khoa": l["khoa"], "ket_qua": "ap", "seq": 6}))
        .collect();
    phan_hoi(200, &json!({"v": 1, "ket_qua": kq}))
}

// ---------------------------------------------------------------- kịch bản

/// Chạm trần số lệnh (`429`) ⇒ vẫn mở WebSocket và nhận thay đổi; lệnh còn trong hàng, hết hạn chờ thì tự gửi lại.
#[tokio::test(start_paused = true)]
async fn qua_nhieu_lenh_van_nhan_thay_doi() {
    let a = ban_ghi(&uuid_moi(), 1, 3, "A");
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, than| {
        if duong != "/v1/lenh" {
            return None;
        }
        lan += 1;
        if lan == 1 {
            let mut r = phan_hoi(429, &json!({"v": 1, "loi": "qua_nhieu"}));
            r.cho_giay = Some(60);
            return Some(r);
        }
        let l = &than.unwrap()["lenh"][0];
        Some(phan_hoi(
            200,
            &json!({"v": 1, "ket_qua": [{"khoa": l["khoa"], "ket_qua": "tu_choi", "ma_loi": "khong_du_quyen"}]}),
        ))
    });
    let b = ban_ghi(&uuid_moi(), 1, 6, "B");
    let thay_doi = json!({"v": 1, "loai": "thay_doi", "den": 6, "thay_doi": [phan_tu(&b)]}).to_string();
    let mut t = dung(
        std::slice::from_ref(&a),
        xu_ly,
        vec![Ok(vec![SuKienWs::VanBan(thay_doi)])],
    );
    t.dk.voi_ban_dem(|bd| bd.them_lenh("cap_nhat_van_ban", Some(&a.id), Some(1), Map::new()))
        .unwrap();
    // Người dùng phải biết việc đang nằm chờ, kể cả khi kết nối vẫn tốt.
    t.cho(|s| *s == SuKien::HoanGui(Duration::from_secs(60))).await;
    t.cho(|s| *s == SuKien::KetNoi(TrangThai::TrucTuyen)).await;
    timeout(Duration::from_secs(5), async {
        while t.ids().len() < 2 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .expect("không nhận thay đổi khi chạm trần lệnh");
    assert_eq!(t.may.dem("/v1/lenh"), 1);
    let truoc = tokio::time::Instant::now();
    t.cho(|s| matches!(s, SuKien::LenhBiTuChoi { .. })).await;
    assert!(
        truoc.elapsed() >= Duration::from_secs(50),
        "{:?}",
        truoc.elapsed()
    );
    t.cho(|s| *s == SuKien::HetHoanGui).await;
    assert_eq!(t.may.dem("/v1/lenh"), 2);
    assert_eq!(t.may.dem("WS "), 1);
    t.dung_va_cho().await.unwrap();
}

/// Đang hoãn gửi mà lần gửi lại gặp lỗi máy chủ ⇒ nối lại, gửi được thì PHẢI báo hết hoãn, không để giao diện kẹt ở "Tạm hoãn gửi".
#[tokio::test(start_paused = true)]
async fn hoan_gui_gap_loi_roi_gui_duoc_van_bao_het_hoan() {
    let a = ban_ghi(&uuid_moi(), 1, 3, "A");
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, than| {
        if duong != "/v1/lenh" {
            return None;
        }
        lan += 1;
        match lan {
            1 => {
                let mut r = phan_hoi(429, &json!({"v": 1, "loi": "qua_nhieu"}));
                r.cho_giay = Some(120);
                Some(r)
            }
            2 => Some(phan_hoi(500, &json!({"v": 1, "loi": "loi_may_chu"}))),
            _ => {
                let l = &than.unwrap()["lenh"][0];
                Some(phan_hoi(
                    200,
                    &json!({"v": 1, "ket_qua": [{"khoa": l["khoa"], "ket_qua": "tu_choi", "ma_loi": "khong_du_quyen"}]}),
                ))
            }
        }
    });
    let mut t = dung(std::slice::from_ref(&a), xu_ly, vec![Ok(vec![]), Ok(vec![])]);
    t.dk.voi_ban_dem(|bd| bd.them_lenh("cap_nhat_van_ban", Some(&a.id), Some(1), Map::new()))
        .unwrap();
    t.cho(|s| *s == SuKien::HoanGui(Duration::from_secs(120))).await;
    t.cho(|s| matches!(s, SuKien::KetNoi(TrangThai::NgoaiTuyen { .. })))
        .await;
    t.cho(|s| *s == SuKien::HetHoanGui).await;
    assert_eq!(t.may.dem("/v1/lenh"), 3);
    t.dung_va_cho().await.unwrap();
}

/// Bấm dừng (rời đơn vị, đóng app) khi đang kẹt ở bước mở WebSocket ⇒ dừng trong vài giây, lệnh chưa gửi còn nguyên.
#[tokio::test(start_paused = true)]
async fn dung_khi_dang_ket_o_buoc_noi() {
    let a = ban_ghi(&uuid_moi(), 1, 3, "A");
    let mut t = dung(std::slice::from_ref(&a), Box::new(|_, _| None), vec![]);
    t.may.treo_ws.store(true, std::sync::atomic::Ordering::Relaxed);
    timeout(Duration::from_secs(60), async {
        while t.may.dem("WS ") == 0 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .unwrap();
    t.dk.voi_ban_dem(|bd| bd.them_lenh("cap_nhat_van_ban", Some(&a.id), Some(1), Map::new()))
        .unwrap();
    let ket = timeout(Duration::from_secs(3), t.dung_va_cho()).await;
    assert!(matches!(ket, Ok(Ok(()))), "{ket:?}");
    t.dk.voi_ban_dem(|bd| {
        assert_eq!(bd.so_lenh_cho()?, 1);
        Ok(())
    })
    .unwrap();
}

/// WebSocket đóng 4401 ⇒ lấy phiên mới ⇒ máy chủ trả `401 thu_hoi` ⇒ XOÁ SẠCH bản đệm (bản ghi, lệnh chờ, lệnh lỗi,
/// danh tính, con trỏ), phát `ThuHoi`, dừng hẳn (không thử lại).
#[tokio::test(start_paused = true)]
async fn thu_hoi_giua_phien_xoa_sach_ban_dem() {
    let a = ban_ghi(&uuid_moi(), 1, 3, "A");
    let mut lan_phien = 0;
    let xu_ly: XuLy = Box::new(move |duong, than| match duong {
        "/v1/phien" => {
            lan_phien += 1;
            (lan_phien > 1).then(|| phan_hoi(401, &json!({"v": 1, "loi": "thu_hoi", "xoa_ban_dem": true})))
        }
        // Lệnh đầu bị từ chối (nằm trong lenh_loi lúc thu hồi).
        "/v1/lenh" => {
            let l = &than.unwrap()["lenh"][0];
            Some(phan_hoi(
                200,
                &json!({"v": 1, "ket_qua": [{"khoa": l["khoa"], "ket_qua": "tu_choi", "ma_loi": "khong_du_quyen"}]}),
            ))
        }
        _ => None,
    });
    let b = ban_ghi(&uuid_moi(), 1, 6, "B");
    let thay_doi = json!({"v": 1, "loai": "thay_doi", "den": 6, "thay_doi": [phan_tu(&b)]}).to_string();
    let mut t = dung(
        std::slice::from_ref(&a),
        xu_ly,
        vec![Ok(vec![SuKienWs::VanBan(thay_doi), SuKienWs::Dong(Some(4401))])],
    );
    t.dk.voi_ban_dem(|bd| bd.them_lenh("cap_nhat_van_ban", Some(&a.id), Some(1), Map::new()))
        .unwrap();

    let da = t.cho(|s| *s == SuKien::ThuHoi).await;
    assert!(
        da.iter()
            .any(|s| matches!(s, SuKien::LenhBiTuChoi { ma_loi, .. } if ma_loi == "khong_du_quyen"))
    );
    // `ThuHoi` luôn theo sau bởi `DaDung` (app chờ sự kiện này rồi mới đóng + xoá tệp).
    t.cho(|s| *s == SuKien::KetNoi(TrangThai::DaDung)).await;
    assert!(matches!(t.ket_thuc().await, Err(Loi::ThuHoi)));

    t.dk.voi_ban_dem(|bd| {
        assert_eq!(bd.danh_tinh()?, None);
        assert_eq!(bd.con_tro()?, None);
        assert_eq!(bd.dem(Kieu::VanBan)?, 0);
        assert_eq!(bd.so_lenh_cho()?, 0);
        assert_eq!(bd.lenh_loi()?.len(), 0);
        Ok(())
    })
    .unwrap();
    // Đúng hai lần lấy phiên, một lần mở WebSocket: thu hồi không bị thử lại.
    assert_eq!(t.may.dem("/v1/phien"), 4, "{:?}", t.may.nhat_ky()); // 2 × (thách thức + phiên)
    assert_eq!(t.may.dem("WS "), 1);
}

/// Nâng cấp WebSocket bị `410 can_tai_lai` ⇒ bỏ con trỏ ⇒ lượt sau tải ảnh chụp (nhiều trang) thay TRỌN bản đệm rồi nối
/// WebSocket từ `seq` của ảnh chụp.
#[tokio::test(start_paused = true)]
async fn ws_410_tai_lai_anh_chup() {
    let cu = ban_ghi(&uuid_moi(), 1, 3, "cũ");
    let (m1, m2) = (
        ban_ghi(&uuid_moi(), 2, 8, "mới 1"),
        ban_ghi(&uuid_moi(), 1, 9, "mới 2"),
    );
    let (p1, p2) = (phan_tu(&m1), phan_tu(&m2));
    let xu_ly: XuLy = Box::new(move |duong, _| match duong {
        "/v1/anh-chup" => Some(phan_hoi(
            200,
            &json!({"v": 1, "seq": 9, "ban_ghi": [p1], "trang_tiep": "dHJhbmctMg"}),
        )),
        "/v1/anh-chup?trang=dHJhbmctMg" => Some(phan_hoi(
            200,
            &json!({"v": 1, "seq": 9, "ban_ghi": [p2], "trang_tiep": null}),
        )),
        _ => None,
    });
    let mut t = dung(
        &[cu],
        xu_ly,
        vec![
            Err(Loi::MayChu {
                trang_thai: 410,
                loi: "can_tai_lai".into(),
                cho_giay: None,
            }),
            Ok(vec![]),
        ],
    );
    t.cho(truc_tuyen).await;
    let mut mong = vec![m1.id.clone(), m2.id.clone()];
    mong.sort();
    assert_eq!(t.ids(), mong, "bản ghi cũ phải rời bản đệm");
    assert_eq!(t.con_tro(), Some(9));
    let ws: Vec<String> = t
        .may
        .nhat_ky()
        .into_iter()
        .filter(|d| d.starts_with("WS "))
        .collect();
    assert_eq!(ws, ["WS /v1/ws?tu=5", "WS /v1/ws?tu=9"]);
    assert!(t.dung_va_cho().await.is_ok());
}

/// Thùng rác hỏi thẳng máy chủ, tự lấy phiên mới khi hết hạn, không chạm bản đệm; thông điệp sai khuôn bị từ chối.
#[tokio::test(start_paused = true)]
async fn thung_rac_khong_vao_ban_dem() {
    let (a, xoa) = (ban_ghi(&uuid_moi(), 1, 3, "còn"), uuid_moi());
    let dong = json!({"id": xoa, "version": 4, "chieu": "den", "so_ky_hieu": "1/A", "ngay_ban_hanh": null, "co_quan_ban_hanh": "",
                      "trich_yeu": "đã xoá", "xoa_luc": 1_766_000_000_000_i64, "nguoi_xoa": null, "xoa_han": true});
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, _| {
        (duong == "/v1/thung-rac").then(|| {
            lan += 1;
            match lan {
                1 => loi(401, "khong_xac_thuc"),
                2 => phan_hoi(200, &json!({"v": 1, "van_ban": [dong], "con_nua": false})),
                3 => {
                    let mut sai = dong.clone();
                    sai["xoa_han"] = json!("co");
                    phan_hoi(200, &json!({"v": 1, "van_ban": [sai], "con_nua": false}))
                }
                _ => loi(503, "tam_ngung"),
            }
        })
    });
    let mut t = dung(std::slice::from_ref(&a), xu_ly, vec![Ok(vec![])]);
    t.cho(truc_tuyen).await;
    let r = t.dk.thung_rac().await.unwrap();
    assert_eq!(r.van_ban.len(), 1);
    assert_eq!(
        (r.van_ban[0].id.as_str(), r.van_ban[0].version),
        (xoa.as_str(), 4)
    );
    assert!(r.van_ban[0].xoa_han && !r.con_nua);
    assert_eq!(t.ids(), vec![a.id.clone()], "không ghi vào bản đệm");
    assert_eq!(t.dk.thung_rac().await.unwrap_err().ma(), "thong_diep_sai");
    assert_eq!(t.dk.thung_rac().await.unwrap_err().ma(), "may_chu");
    t.dung_va_cho().await.unwrap();
    assert_eq!(t.dk.thung_rac().await.unwrap_err().ma(), "da_dung");
}

/// Đóng 4409 (con trỏ quá cũ/quyền đổi) ⇒ chụp lại; đóng 4408 (chậm) ⇒ kéo `thay-doi` qua HTTP rồi nối từ con trỏ mới.
#[tokio::test(start_paused = true)]
async fn dong_4409_chup_lai_va_4408_keo_http() {
    let cu = ban_ghi(&uuid_moi(), 1, 3, "cũ");
    let moi = ban_ghi(&uuid_moi(), 1, 12, "chụp");
    let keo = ban_ghi(&uuid_moi(), 1, 14, "kéo");
    let (pm, pk) = (phan_tu(&moi), phan_tu(&keo));
    let xu_ly: XuLy = Box::new(move |duong, _| match duong {
        "/v1/anh-chup" => Some(phan_hoi(
            200,
            &json!({"v": 1, "seq": 12, "ban_ghi": [pm], "trang_tiep": null}),
        )),
        "/v1/thay-doi?tu=12" => Some(phan_hoi(
            200,
            &json!({"v": 1, "den": 14, "con_nua": false, "thay_doi": [pk]}),
        )),
        _ => None,
    });
    let mut t = dung(
        &[cu],
        xu_ly,
        vec![
            Ok(vec![SuKienWs::Dong(Some(4409))]),
            Ok(vec![SuKienWs::Dong(Some(4408))]),
            Ok(vec![]),
        ],
    );
    // Ba lần trực tuyến: tu=5 ⇒ 4409; tu=12 (sau ảnh chụp) ⇒ 4408; tu=14 (sau kéo).
    for _ in 0..3 {
        t.cho(truc_tuyen).await;
    }
    let mut mong = vec![moi.id.clone(), keo.id.clone()];
    mong.sort();
    assert_eq!(t.ids(), mong);
    assert_eq!(t.con_tro(), Some(14));
    let ws: Vec<String> = t
        .may
        .nhat_ky()
        .into_iter()
        .filter(|d| d.starts_with("WS "))
        .collect();
    assert_eq!(ws, ["WS /v1/ws?tu=5", "WS /v1/ws?tu=12", "WS /v1/ws?tu=14"]);
    assert!(t.dung_va_cho().await.is_ok());
}

/// Thiết bị ít việc (WebSocket không đẩy gì): tới chu kỳ kéo ⇒ lượt nối kế kéo `thay-doi` qua HTTP, con trỏ tiến qua thay
/// đổi không thấy (`den`) dù không có bản ghi mới; lượt nối đầu KHÔNG kéo.
#[tokio::test(start_paused = true)]
async fn keo_http_dinh_ky_doi_con_tro_khi_it_viec() {
    let xu_ly: XuLy = Box::new(move |duong, _| match duong {
        "/v1/thay-doi?tu=5" => Some(phan_hoi(
            200,
            &json!({"v": 1, "den": 40, "con_nua": false, "thay_doi": []}),
        )),
        _ => None,
    });
    // Mỗi WebSocket im lặng ⇒ đóng sau `IM_LANG_TOI_DA` (75 giây ảo, quá chu kỳ 60 giây) ⇒ nối lại.
    let mut t = dung_voi(&[], xu_ly, vec![Ok(vec![]), Ok(vec![])], Some(0), |b| {
        b.voi_chu_ky_keo(Duration::from_secs(60))
    });
    for _ in 0..2 {
        t.cho(truc_tuyen).await;
    }
    let nk: Vec<String> = t
        .may
        .nhat_ky()
        .into_iter()
        .filter(|d| d.starts_with("WS ") || d.starts_with("/v1/thay-doi"))
        .collect();
    assert_eq!(nk, ["WS /v1/ws?tu=5", "/v1/thay-doi?tu=5", "WS /v1/ws?tu=40"]);
    assert_eq!(t.con_tro(), Some(40));
    assert!(t.dung_va_cho().await.is_ok());
}

/// Mốc kéo lưu trong bản đệm (bền qua lần mở app): chưa từng kéo ⇒ kéo ngay ở lượt nối ĐẦU; mốc ở tương lai (đồng hồ bị
/// chỉnh lùi) ⇒ cũng kéo, không để mốc sai chặn mãi; sau khi kéo, mốc được ghi.
#[tokio::test(start_paused = true)]
async fn moc_keo_ben_chua_co_hoac_tuong_lai_thi_keo_ngay() {
    for moc in [None, Some(3_600_000)] {
        let xu_ly: XuLy = Box::new(move |duong, _| match duong {
            "/v1/thay-doi?tu=5" => Some(phan_hoi(
                200,
                &json!({"v": 1, "den": 9, "con_nua": false, "thay_doi": []}),
            )),
            _ => None,
        });
        let mut t = dung_voi(&[], xu_ly, vec![Ok(vec![])], moc, |b| b);
        t.cho(truc_tuyen).await;
        assert_eq!(t.may.dem("/v1/thay-doi"), 1, "{moc:?}: {:?}", t.may.nhat_ky());
        assert_eq!(t.con_tro(), Some(9));
        let ghi = t.dk.voi_ban_dem(|b| b.keo_cuoi_ms()).unwrap();
        assert!(
            ghi.is_some_and(|m| m < 1_766_000_000_000 + 3_600_000),
            "{moc:?}: {ghi:?}"
        );
        assert!(t.dung_va_cho().await.is_ok());
    }
}

/// Lượt kéo định kỳ hỏng (mạng, 5xx) ⇒ VẪN nối WebSocket (kéo hỏng không chặn đồng bộ) nhưng KHÔNG ghi mốc ⇒ lượt nối kế
/// kéo lại (không hoãn thêm trọn chu kỳ).
#[tokio::test(start_paused = true)]
async fn keo_hong_van_noi_ws_va_keo_lai_luot_sau() {
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, _| {
        if duong != "/v1/thay-doi?tu=5" {
            return None;
        }
        lan += 1;
        match lan {
            // Không có kịch bản ⇒ máy giả báo lỗi mạng.
            1 => None,
            2 => Some(loi(503, "ban")),
            _ => Some(phan_hoi(
                200,
                &json!({"v": 1, "den": 7, "con_nua": false, "thay_doi": []}),
            )),
        }
    });
    let mut t = dung_voi(&[], xu_ly, vec![Ok(vec![]), Ok(vec![]), Ok(vec![])], None, |b| b);
    for _ in 0..3 {
        t.cho(truc_tuyen).await;
    }
    let nk: Vec<String> = t
        .may
        .nhat_ky()
        .into_iter()
        .filter(|d| d.starts_with("WS ") || d.starts_with("/v1/thay-doi"))
        .collect();
    assert_eq!(
        nk,
        [
            "/v1/thay-doi?tu=5",
            "WS /v1/ws?tu=5",
            "/v1/thay-doi?tu=5",
            "WS /v1/ws?tu=5",
            "/v1/thay-doi?tu=5",
            "WS /v1/ws?tu=7"
        ]
    );
    assert!(t.dk.voi_ban_dem(|b| b.keo_cuoi_ms()).unwrap().is_some());
    assert!(t.dung_va_cho().await.is_ok());
}

/// Lượt kéo định kỳ gặp `410` ⇒ bỏ con trỏ, lượt sau chụp lại cả bản đệm rồi nối từ `seq` của ảnh chụp.
#[tokio::test(start_paused = true)]
async fn keo_dinh_ky_410_chup_lai() {
    let moi = ban_ghi(&uuid_moi(), 1, 30, "chụp");
    let pm = phan_tu(&moi);
    let xu_ly: XuLy = Box::new(move |duong, _| match duong {
        "/v1/thay-doi?tu=5" => Some(loi(410, "can_tai_lai")),
        "/v1/anh-chup" => Some(phan_hoi(
            200,
            &json!({"v": 1, "seq": 30, "ban_ghi": [pm], "trang_tiep": null}),
        )),
        _ => None,
    });
    let mut t = dung_voi(&[], xu_ly, vec![Ok(vec![])], None, |b| b);
    t.cho(truc_tuyen).await;
    assert_eq!(t.ids(), std::slice::from_ref(&moi.id));
    assert_eq!(t.con_tro(), Some(30));
    let ws: Vec<String> = t
        .may
        .nhat_ky()
        .into_iter()
        .filter(|d| d.starts_with("WS "))
        .collect();
    assert_eq!(ws, ["WS /v1/ws?tu=30"]);
    assert!(t.dung_va_cho().await.is_ok());
}

/// Chưa tới chu kỳ kéo (mặc định 6 giờ) ⇒ nối lại không kéo HTTP.
#[tokio::test(start_paused = true)]
async fn chua_toi_chu_ky_khong_keo() {
    let mut t = dung(&[], Box::new(khong_co), vec![Ok(vec![]), Ok(vec![])]);
    for _ in 0..2 {
        t.cho(truc_tuyen).await;
    }
    assert_eq!(t.may.dem("/v1/thay-doi"), 0, "{:?}", t.may.nhat_ky());
    assert!(t.dung_va_cho().await.is_ok());
}

/// Lô bị `400` cả yêu cầu ⇒ tách tới khi cô lập lệnh hỏng: lệnh đó sang `lenh_loi` (mã của máy chủ), các lệnh khác vẫn
/// áp; một lệnh hỏng không chặn hàng đợi.
#[tokio::test(start_paused = true)]
async fn lo_400_co_lap_lenh_hong() {
    let xu_ly: XuLy = Box::new(|duong, than| {
        if duong != "/v1/lenh" {
            return None;
        }
        let than = than.unwrap();
        let lenh = than["lenh"].as_array().unwrap();
        let hong = lenh.iter().any(|l| l["du_lieu"]["hong"] == json!(true));
        Some(match (hong, lenh.len()) {
            (true, 1) => loi(400, "truong_sai"),
            (true, _) => loi(400, "du_lieu_sai"),
            _ => ap_het(&than),
        })
    });
    let mut t = dung(&[], xu_ly, vec![Ok(vec![])]);
    let mut hong = Map::new();
    hong.insert("hong".into(), Value::Bool(true));
    let khoa: Vec<String> = [Map::new(), hong, Map::new()]
        .into_iter()
        .map(|d| {
            t.dk.voi_ban_dem(|b| b.them_lenh("tao_van_ban", Some(&uuid_moi()), None, d))
                .unwrap()
        })
        .collect();

    let da = t.cho(truc_tuyen).await;
    assert!(da.contains(&SuKien::LenhBiTuChoi {
        khoa: khoa[1].clone(),
        ma_loi: "truong_sai".into(),
    }));
    t.dk.voi_ban_dem(|b| {
        assert_eq!(b.so_lenh_cho()?, 0);
        let l = b.lenh_loi()?;
        assert_eq!(l.len(), 1);
        assert_eq!(
            (l[0].lenh.khoa.as_str(), l[0].ma_loi.as_str()),
            (khoa[1].as_str(), "truong_sai")
        );
        Ok(())
    })
    .unwrap();
    // 3 ⇒ 400 ⇒ từng lệnh: [1] áp, trần lô về mặc định ⇒ [2] ⇒ 400 ⇒ [1] hỏng ⇒ lenh_loi ⇒ [1] áp.
    let lo: Vec<String> = t
        .may
        .nhat_ky()
        .into_iter()
        .filter(|d| d.starts_with("/v1/lenh"))
        .collect();
    assert_eq!(
        lo,
        [
            "/v1/lenh [3]",
            "/v1/lenh [1]",
            "/v1/lenh [2]",
            "/v1/lenh [1]",
            "/v1/lenh [1]"
        ]
    );
    assert!(t.dung_va_cho().await.is_ok());
}

/// `400 phien_ban_la` (app lệch phiên bản giao thức với máy chủ) ⇒ lỗi của cả app: KHÔNG tách lô, KHÔNG đẩy lệnh nào
/// sang `lenh_loi`; báo `cau_hinh_sai`, dừng, hàng đợi giữ nguyên chờ bản app mới.
#[tokio::test(start_paused = true)]
async fn lo_400_phien_ban_la_dung_giu_hang_doi() {
    let xu_ly: XuLy = Box::new(|duong, _| (duong == "/v1/lenh").then(|| loi(400, "phien_ban_la")));
    let mut t = dung(&[], xu_ly, vec![Ok(vec![])]);
    for _ in 0..3 {
        t.dk.voi_ban_dem(|b| b.them_lenh("tao_van_ban", Some(&uuid_moi()), None, Map::new()))
            .unwrap();
    }
    t.cho(|s| *s == SuKien::Loi("cau_hinh_sai")).await;
    assert!(matches!(t.ket_thuc().await, Err(Loi::CauHinh("phien_ban_la"))));
    t.dk.voi_ban_dem(|b| {
        assert_eq!(b.so_lenh_cho()?, 3);
        assert_eq!(b.lenh_loi()?.len(), 0);
        Ok(())
    })
    .unwrap();
    assert_eq!(t.may.dem("/v1/lenh"), 1, "{:?}", t.may.nhat_ky());
}

/// Đóng 4000 (thiết bị mở kết nối thứ ba ở nơi khác) ⇒ `BiThayThe`, dừng, KHÔNG tự nối lại; bản đệm giữ nguyên.
#[tokio::test(start_paused = true)]
async fn dong_4000_dung_khong_noi_lai() {
    let a = ban_ghi(&uuid_moi(), 1, 3, "A");
    let mut t = dung(
        std::slice::from_ref(&a),
        Box::new(khong_co),
        vec![Ok(vec![SuKienWs::Dong(Some(4000))]), Ok(vec![])],
    );
    t.cho(|s| *s == SuKien::BiThayThe).await;
    assert!(t.ket_thuc().await.is_ok());
    assert_eq!(t.may.dem("WS "), 1);
    assert_eq!(t.ids(), [a.id]);
    assert_eq!(t.con_tro(), Some(5));
}

/// `401` thường (phiên hết hạn, không phải thu hồi) khi gửi lệnh ⇒ bỏ phiên, lùi dần, lấy phiên mới, gửi lại CÙNG `khoa`;
/// bản đệm không bị xoá.
#[tokio::test(start_paused = true)]
async fn het_phien_lay_phien_moi_gui_lai_cung_khoa() {
    let khoa_da_thay = Arc::new(Mutex::new(Vec::<String>::new()));
    let ghi = khoa_da_thay.clone();
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, than| {
        if duong != "/v1/lenh" {
            return None;
        }
        let than = than.unwrap();
        ghi.lock()
            .unwrap()
            .push(than["lenh"][0]["khoa"].as_str().unwrap().to_owned());
        lan += 1;
        Some(if lan == 1 {
            loi(401, "phien_het_han")
        } else {
            ap_het(&than)
        })
    });
    let mut t = dung(&[], xu_ly, vec![Ok(vec![])]);
    let k =
        t.dk.voi_ban_dem(|b| b.them_lenh("tao_van_ban", Some(&uuid_moi()), None, Map::new()))
            .unwrap();
    let da = t.cho(truc_tuyen).await;
    assert!(
        da.iter()
            .any(|s| matches!(s, SuKien::KetNoi(TrangThai::NgoaiTuyen { ma: "may_chu", .. })))
    );
    assert_eq!(*khoa_da_thay.lock().unwrap(), [k.clone(), k]);
    assert_eq!(t.may.dem("/v1/phien/thach-thuc"), 2, "{:?}", t.may.nhat_ky());
    t.dk.voi_ban_dem(|b| {
        assert!(b.danh_tinh()?.is_some());
        assert_eq!(b.so_lenh_cho()?, 0);
        Ok(())
    })
    .unwrap();
    assert!(t.dung_va_cho().await.is_ok());
}

/// TT5 mốc B: nhận nhắc/đôn đốc GỬI CHO MÌNH ⇒ gửi `da_toi` qua WebSocket (dong-bo.md mục 5); bản ghi của người khác
/// (lãnh đạo thấy đôn đốc gửi cán bộ) không báo; mã đã gửi không gửi lặp; lần gửi kế giãn ít nhất `NHIP_DA_TOI`.
#[tokio::test(start_paused = true)]
async fn ws_bao_da_toi_cho_nhac_don_doc_cua_minh() {
    let mut t = dung(&[], Box::new(khong_co), vec![]);
    let toi = t.may.tai_khoan.clone();
    let khac = uuid_moi();
    let (n1, d1, d2, d3) = (uuid_moi(), uuid_moi(), uuid_moi(), uuid_moi());
    let pt = |kieu: &str, id: &str, seq: i64, du: Value| json!({"kieu": kieu, "id": id, "loai": "ban_ghi", "version": 1, "seq": seq, "du_lieu": du});
    let trang = |den: i64, ds: Vec<Value>| {
        SuKienWs::VanBan(json!({"v": 1, "loai": "thay_doi", "den": den, "thay_doi": ds}).to_string())
    };
    t.may.ws.lock().unwrap().push_back(Ok(vec![
        trang(
            8,
            vec![
                pt(
                    "nhac",
                    &n1,
                    6,
                    json!({"nguoi_nhan": toi, "moc": "dung_han", "da_toi": null}),
                ),
                pt("don_doc", &d1, 7, json!({"nguoi_nhan": khac, "toi_luc": null})),
                pt("don_doc", &d2, 8, json!({"nguoi_nhan": toi, "toi_luc": null})),
            ],
        ),
        // Máy chủ trả lại d2 đã có `toi_luc`: không gửi gì thêm (n1 đang chờ máy chủ, đã gửi trên kết nối này).
        trang(
            9,
            vec![pt("don_doc", &d2, 9, json!({"nguoi_nhan": toi, "toi_luc": 1}))],
        ),
        // Đôn đốc mới ngay sau lần gửi: chờ đủ nhịp rồi mới gửi.
        trang(
            10,
            vec![pt(
                "don_doc",
                &d3,
                10,
                json!({"nguoi_nhan": toi, "toi_luc": null}),
            )],
        ),
    ]));
    t.cho(truc_tuyen).await;
    // Giãn nhịp: d3 tới ngay sau lần gửi đầu ⇒ 1 giây sau vẫn chỉ một khung, đủ `NHIP_DA_TOI` mới có khung thứ hai.
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(t.may.dem("WSGUI "), 1, "nhật ký {:?}", t.may.nhat_ky());
    tokio::time::sleep(NHIP_DA_TOI).await;
    assert_eq!(t.may.dem("WSGUI "), 2, "nhật ký {:?}", t.may.nhat_ky());
    tokio::time::sleep(Duration::from_secs(10)).await;
    let gui: Vec<Value> = t
        .may
        .nhat_ky()
        .into_iter()
        .filter_map(|d| d.strip_prefix("WSGUI ").map(|x| serde_json::from_str(x).unwrap()))
        .collect();
    assert_eq!(
        gui,
        [
            json!({"v": 1, "loai": "da_toi", "id": [n1, d2]}),
            json!({"v": 1, "loai": "da_toi", "id": [d3]}),
        ],
        "nhật ký {:?}",
        t.may.nhat_ky()
    );
    assert!(t.dung_va_cho().await.is_ok());
}

/// Góp ý rà PR #163 (b): hơn 100 mã chờ ⇒ khung đầu đủ 100, phần còn lại sau `NHIP_DA_TOI`; kết nối mới (đổi phiên) gửi lại MỌI mã
/// máy chủ chưa ghi nhận (`da_bao` xoá theo kết nối) - lần đọc thứ hai đọc trọn danh sách nên nhánh `retain` chạy.
#[tokio::test(start_paused = true)]
async fn ws_da_toi_qua_100_ma_chia_lo_va_gui_lai_khi_noi_lai() {
    let mut t = dung(&[], Box::new(khong_co), vec![]);
    let toi = t.may.tai_khoan.clone();
    let ids: Vec<String> = (0..105).map(|_| uuid_moi()).collect();
    let dau: Vec<String> = ids.iter().take(100).cloned().collect();
    let sau: Vec<String> = ids.iter().skip(100).cloned().collect();
    let ds: Vec<Value> = ids
        .iter()
        .enumerate()
        .map(|(i, id)| {
            json!({"kieu": "nhac", "id": id, "loai": "ban_ghi", "version": 1, "seq": i + 1,
                   "du_lieu": {"nguoi_nhan": toi, "moc": "dung_han", "ngay": "2025-12-17", "da_toi": null}})
        })
        .collect();
    let trang = SuKienWs::VanBan(json!({"v": 1, "loai": "thay_doi", "den": 105, "thay_doi": ds}).to_string());
    {
        let mut ws = t.may.ws.lock().unwrap();
        ws.push_back(Ok(vec![trang]));
        ws.push_back(Ok(vec![]));
    }
    t.cho(truc_tuyen).await;
    let khung = |t: &Thu| -> Vec<Vec<String>> {
        t.may
            .nhat_ky()
            .into_iter()
            .filter_map(|d| {
                d.strip_prefix("WSGUI ")
                    .map(|x| serde_json::from_str::<Value>(x).unwrap())
            })
            .map(|v| {
                v["id"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|x| x.as_str().unwrap().to_owned())
                    .collect()
            })
            .collect()
    };
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(khung(&t), vec![dau.clone()], "lô đầu 100 mã");
    tokio::time::sleep(NHIP_DA_TOI).await;
    assert_eq!(
        khung(&t),
        vec![dau.clone(), sau.clone()],
        "5 mã còn lại sau nhịp giãn"
    );
    tokio::time::sleep(Duration::from_secs(60)).await;
    assert_eq!(khung(&t).len(), 2, "không gửi lặp trên cùng kết nối");
    // Phiên hết tuổi ⇒ nối lại; máy chủ chưa ghi nhận mã nào ⇒ gửi lại đủ 105 mã (100 + 5).
    t.cho(truc_tuyen).await;
    tokio::time::sleep(Duration::from_secs(1) + NHIP_DA_TOI).await;
    assert_eq!(
        khung(&t),
        vec![dau.clone(), sau.clone(), dau, sau],
        "nhật ký {:?}",
        t.may.nhat_ky()
    );
    assert!(t.dung_va_cho().await.is_ok());
}

/// Góp ý rà PR #163 (c): máy chủ đóng `4400` (khung bị từ chối) ⇒ ngoại tuyến rồi lùi dần và nối lại - KHÔNG dừng đồng bộ.
#[tokio::test(start_paused = true)]
async fn ws_4400_lui_dan_roi_noi_lai_khong_dung() {
    let mut t = dung(
        &[],
        Box::new(khong_co),
        vec![Ok(vec![SuKienWs::Dong(Some(4400))]), Ok(vec![])],
    );
    t.cho(truc_tuyen).await;
    let da = t.cho(truc_tuyen).await;
    assert!(
        da.iter()
            .any(|s| matches!(s, SuKien::KetNoi(TrangThai::NgoaiTuyen { .. }))),
        "{da:?}"
    );
    assert!(!da.iter().any(|s| matches!(s, SuKien::Loi(_))), "{da:?}");
    assert_eq!(t.may.dem("WS "), 2, "nhật ký {:?}", t.may.nhat_ky());
    assert!(t.dung_va_cho().await.is_ok());
}

/// TT5 B3c: thúc lúc "trực tuyến" mà kết nối đã chết lặng ⇒ phát hiện trong vài giây, không chờ hết 75 giây im lặng.
#[tokio::test(start_paused = true)]
async fn noi_ngay_phat_hien_ket_noi_chet_lang() {
    let mut t = dung(&[], Box::new(khong_co), vec![Ok(vec![]), Ok(vec![])]);
    t.cho(truc_tuyen).await;
    tokio::time::sleep(Duration::from_millis(10)).await;
    let luc = tokio::time::Instant::now();
    t.dk.noi_ngay();
    t.cho(truc_tuyen).await;
    assert!(luc.elapsed() < Duration::from_secs(12), "{:?}", luc.elapsed());
    assert_eq!(t.may.dem("WS "), 2);
    assert!(t.dung_va_cho().await.is_ok());
}

/// TT5 B3c: tác vụ nền thúc bộ máy đang lùi dần ⇒ nối lại ngay, không chờ hết hạn lùi.
#[tokio::test(start_paused = true)]
async fn noi_ngay_cat_ngang_lui_dan() {
    let mut t = dung_voi(
        &[],
        Box::new(khong_co),
        vec![Ok(vec![SuKienWs::Dong(Some(4400))]), Ok(vec![])],
        Some(0),
        |b| b.voi_lui_dan(LuiDan::moi(Duration::from_hours(9), Duration::from_hours(9))),
    );
    t.cho(|s| matches!(s, SuKien::KetNoi(TrangThai::NgoaiTuyen { .. })))
        .await;
    tokio::time::sleep(Duration::from_millis(10)).await;
    let luc = tokio::time::Instant::now();
    t.dk.noi_ngay();
    t.cho(truc_tuyen).await;
    assert!(luc.elapsed() < Duration::from_secs(1), "{:?}", luc.elapsed());
    assert!(t.dung_va_cho().await.is_ok());
}

/// TT5 B3: mỗi lượt nối dọn nhắc cũ hơn 60 ngày (máy chủ xoá không gửi `xoa`) và báo giao diện vẽ lại; nhắc mới giữ.
#[tokio::test(start_paused = true)]
async fn moi_luot_noi_don_nhac_cu_va_bao_du_lieu_doi() {
    // Đồng hồ ảo bắt đầu 2025-12-17 19:33 UTC = 2025-12-18 giờ VN ⇒ mốc giữ 2025-10-19.
    let (cu, moi) = (uuid_moi(), uuid_moi());
    let nhac = |id: &str, ngay: &str| BanGhi {
        kieu: Kieu::Nhac,
        id: id.into(),
        version: 1,
        seq: 1,
        du_lieu: json!({"ngay": ngay, "moc": "dung_han"})
            .as_object()
            .unwrap()
            .clone(),
    };
    let mut t = dung(
        &[nhac(&cu, "2025-10-17"), nhac(&moi, "2025-12-17")],
        Box::new(khong_co),
        vec![Ok(vec![])],
    );
    let da = t.cho(truc_tuyen).await;
    assert!(
        da.iter().any(|s| matches!(s, SuKien::DuLieuDoi(x) if x.xoa == 1)),
        "{da:?}"
    );
    t.dk.voi_ban_dem(|b| {
        assert!(b.doc(Kieu::Nhac, &cu)?.is_none());
        assert!(b.doc(Kieu::Nhac, &moi)?.is_some());
        Ok(())
    })
    .unwrap();
    assert!(t.dung_va_cho().await.is_ok());
}

// ---------------------------------------------------------------- tệp đính kèm (TT6 mốc B)

const PHIEN_MOT: &str = "cGhpZW4tZ2lh1";
const PDF: &[u8] = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n%%EOF\n";

fn van_ban_co_tep(vb: &str, version: i64, tep: &[&str]) -> BanGhi {
    let mut b = ban_ghi(vb, version, version + 5, "A");
    let sha = tmylink_core::attachment::sha256_hex(PDF);
    let ds: Vec<Value> = tep
        .iter()
        .map(|t| json!({"id": t, "ten": "a.pdf", "mime": "application/pdf", "co": PDF.len(), "sha256": sha}))
        .collect();
    b.du_lieu.insert("tep".into(), ds.into());
    b
}

fn nhan_tep(vb: &str, version: i64, tep: &str) -> PhanHoi {
    let b = van_ban_co_tep(vb, version, &[tep]);
    let mut o = b.du_lieu.clone();
    o.insert("id".into(), vb.into());
    o.insert("version".into(), version.into());
    o.insert("seq".into(), b.seq.into());
    phan_hoi(201, &json!({"v": 1, "ket_qua": "ap", "ban_ghi": o}))
}

/// Mất mạng, 429 rồi 401 ⇒ gửi lại CÙNG mã tệp; nhận xong mở được ngay không tải; lệnh văn bản vẫn đi trong lúc tệp đang gửi.
#[tokio::test(start_paused = true)]
async fn gui_tep_thu_lai_cung_ma_va_khong_chan_lenh() {
    let vb = uuid_moi();
    let v = vb.clone();
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, than| {
        if duong == "/v1/lenh" {
            return Some(ap_het(&than.unwrap()));
        }
        let id = duong.strip_prefix("PUT /v1/tep/")?.to_owned();
        let than = than.unwrap();
        assert_eq!(than["co"], PDF.len());
        assert_eq!(than["dau"]["x-van-ban"], v);
        assert_eq!(than["dau"]["x-ten-tep"], "b%C3%A1o%20c%C3%A1o.pdf");
        lan += 1;
        match lan {
            1 => None,
            2 => Some(PhanHoi {
                cho_giay: Some(60),
                ..loi(429, "qua_nhieu")
            }),
            // Phiên đầu hết hạn: chỉ phiên MỚI mới gửi được.
            _ if than["phien"] == PHIEN_MOT => Some(loi(401, "phien_het_han")),
            _ => Some(nhan_tep(&v, 2, &id)),
        }
    });
    let mut t = dung(
        &[van_ban_co_tep(&vb, 1, &[])],
        xu_ly,
        vec![Ok(vec![]), Ok(vec![])],
    );
    t.cho(truc_tuyen).await;
    let id = t.dk.them_tep(&vb, "báo cáo.pdf", PDF).unwrap();
    tokio::time::sleep(Duration::from_secs(1)).await;
    t.dk.them_lenh("cap_nhat_tien_do", Some(&vb), Some(1), Map::new())
        .unwrap();
    tokio::time::sleep(Duration::from_secs(1)).await;
    assert_eq!(t.may.dem("/v1/lenh"), 1, "lệnh đi ngay khi tệp còn đang gửi");
    let dau = tokio::time::Instant::now();
    t.cho(|s| matches!(s, SuKien::DuLieuDoi(d) if d.cap_nhat > 0))
        .await;
    assert!(
        dau.elapsed() >= Duration::from_secs(60),
        "phải chờ đủ Retry-After"
    );
    assert_eq!(t.may.dem(&format!("PUT /v1/tep/{id}")), 4);
    assert_eq!(t.may.dem("PUT "), 4, "không sinh mã tệp mới");
    assert_eq!(t.dk.voi_ban_dem(|b| b.ds_tep_gui(None)).unwrap(), []);
    assert_eq!(t.dk.mo_tep(&vb, &id).await.unwrap(), PDF);
    assert_eq!(t.may.dem("TAI "), 0);
    t.dung_va_cho().await.unwrap();
}

/// Máy chủ từ chối hẳn một tệp ⇒ báo mã lỗi, gửi tiếp tệp sau, không gửi lại tệp hỏng.
#[tokio::test(start_paused = true)]
async fn tep_bi_tu_choi_khong_chan_tep_sau() {
    let vb = uuid_moi();
    let v = vb.clone();
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, _| {
        let id = duong.strip_prefix("PUT /v1/tep/")?.to_owned();
        lan += 1;
        Some(if lan == 1 {
            loi(422, "tep_bi_tu_choi")
        } else {
            nhan_tep(&v, 2, &id)
        })
    });
    let mut t = dung(&[van_ban_co_tep(&vb, 1, &[])], xu_ly, vec![Ok(vec![])]);
    let hong = t.dk.them_tep(&vb, "a.pdf", PDF).unwrap();
    t.dk.them_tep(&vb, "b.pdf", PDF).unwrap();
    let sk = t.cho(|s| matches!(s, SuKien::DuLieuDoi(_))).await;
    assert!(sk.contains(&SuKien::TepBiTuChoi {
        id: hong.clone(),
        ma_loi: "tep_bi_tu_choi".into()
    }));
    tokio::time::sleep(Duration::from_secs(120)).await;
    assert_eq!(t.may.dem("PUT "), 2);
    let con = t.dk.voi_ban_dem(|b| b.ds_tep_gui(None)).unwrap();
    assert_eq!((con.len(), con[0].id.as_str()), (1, hong.as_str()));
    t.dung_va_cho().await.unwrap();
}

/// Tải: 401 ⇒ đổi phiên một lần; lần sau mở từ bản đệm; nội dung sai băm bị bỏ; 404 ⇒ không tìm thấy; dừng bộ máy ⇒ người chờ nhận lỗi ngay.
#[tokio::test(start_paused = true)]
async fn tai_tep_kiem_bam_va_dung_ban_dem() {
    let (vb, tot, xau, mat) = (uuid_moi(), uuid_moi(), uuid_moi(), uuid_moi());
    let (a, b) = (tot.clone(), xau.clone());
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, _| {
        let id = duong.strip_prefix("TAI /v1/tep/")?;
        lan += 1;
        let than = |t: &[u8]| PhanHoi {
            trang_thai: 200,
            than: t.to_vec(),
            cho_giay: None,
        };
        Some(if lan == 1 {
            loi(401, "phien_het_han")
        } else if id == a {
            than(PDF)
        } else if id == b {
            than(&PDF[1..])
        } else {
            loi(404, "khong_tim_thay")
        })
    });
    let mut t = dung(
        &[van_ban_co_tep(&vb, 1, &[&tot, &xau, &mat])],
        xu_ly,
        vec![Ok(vec![]), Ok(vec![])],
    );
    t.cho(truc_tuyen).await;
    assert_eq!(t.dk.mo_tep(&vb, &tot).await.unwrap(), PDF);
    assert_eq!(t.may.dem("TAI "), 2);
    assert_eq!(t.dk.mo_tep(&vb, &tot).await.unwrap(), PDF);
    assert_eq!(t.may.dem("TAI "), 2, "lần hai không tải lại");
    assert_eq!(
        t.dk.mo_tep(&vb, &xau).await.unwrap_err().ma(),
        "attachment.corrupt"
    );
    assert_eq!(
        t.dk.mo_tep(&vb, &mat).await.unwrap_err().ma(),
        "attachment.not_found"
    );
    assert_eq!(
        t.dk.mo_tep(&vb, &uuid_moi()).await.unwrap_err().ma(),
        "attachment.not_found"
    );
    let (dk, v, x) = (t.dk.clone(), vb.clone(), xau.clone());
    let cho = tokio::spawn(async move { dk.mo_tep(&v, &x).await });
    tokio::time::sleep(Duration::from_secs(1)).await;
    t.dung_va_cho().await.unwrap();
    assert_eq!(cho.await.unwrap().unwrap_err().ma(), "da_dung");
    assert_eq!(t.dk.mo_tep(&vb, &xau).await.unwrap_err().ma(), "da_dung");
}

/// Tệp và tải xuống cùng nhận 401 của phiên CŨ, lệch nhau: bên tới sau không được bỏ phiên mới bên kia vừa lấy.
#[tokio::test(start_paused = true)]
async fn hai_ben_cung_401_chi_lay_mot_phien_moi() {
    let (vb, co_san) = (uuid_moi(), uuid_moi());
    let (v, s) = (vb.clone(), co_san.clone());
    let xu_ly: XuLy = Box::new(move |duong, than| {
        let tep = duong.strip_prefix("PUT /v1/tep/").map(str::to_owned);
        if tep.is_none() && !duong.starts_with("TAI ") {
            return None;
        }
        if than.unwrap()["phien"] == PHIEN_MOT {
            return Some(loi(401, "phien_het_han"));
        }
        Some(match tep {
            Some(id) => {
                let mut b = nhan_tep(&v, 2, &id);
                let mut j: Value = serde_json::from_slice(&b.than).unwrap();
                let cu = van_ban_co_tep(&v, 1, &[&s]).du_lieu["tep"][0].clone();
                j["ban_ghi"]["tep"].as_array_mut().unwrap().push(cu);
                b.than = j.to_string().into_bytes();
                b
            }
            None => PhanHoi {
                trang_thai: 200,
                than: PDF.to_vec(),
                cho_giay: None,
            },
        })
    });
    let ws = (0..20).map(|_| Ok(vec![])).collect();
    let mut t = dung(&[van_ban_co_tep(&vb, 1, &[&co_san])], xu_ly, ws);
    t.cho(truc_tuyen).await;
    let (dk, v, x) = (t.dk.clone(), vb.clone(), co_san.clone());
    let tai = tokio::spawn(async move { dk.mo_tep(&v, &x).await });
    tokio::time::sleep(Duration::from_secs(1)).await;
    t.dk.them_tep(&vb, "a.pdf", PDF).unwrap();
    assert_eq!(tai.await.unwrap().unwrap(), PDF);
    t.cho(|s| matches!(s, SuKien::DuLieuDoi(_))).await;
    assert_eq!(t.may.dem("/v1/phien/thach-thuc"), 2);
    t.dung_va_cho().await.unwrap();
}

/// Đóng tệp khi đang tải ⇒ thôi tải, tệp mở sau không phải chờ.
#[tokio::test(start_paused = true)]
async fn dong_tep_khi_dang_tai_thi_thoi_tai() {
    let (vb, a, b) = (uuid_moi(), uuid_moi(), uuid_moi());
    let xu_ly: XuLy = Box::new(|duong, _| {
        duong.starts_with("TAI ").then(|| PhanHoi {
            trang_thai: 200,
            than: PDF.to_vec(),
            cho_giay: None,
        })
    });
    let mut t = dung(&[van_ban_co_tep(&vb, 1, &[&a, &b])], xu_ly, vec![Ok(vec![])]);
    t.cho(truc_tuyen).await;
    assert!(
        timeout(Duration::from_secs(1), t.dk.mo_tep(&vb, &a))
            .await
            .is_err()
    );
    let dau = tokio::time::Instant::now();
    assert_eq!(t.dk.mo_tep(&vb, &b).await.unwrap(), PDF);
    assert!(dau.elapsed() < Duration::from_secs(6), "{:?}", dau.elapsed());
    t.dung_va_cho().await.unwrap();
}

/// Máy chủ lỗi ⇒ lùi dần, `noi_ngay` cắt ngang; 403 không có mã của API ⇒ thử lại; 403 của API ⇒ dừng; "Thử lại" ⇒ gửi ngay.
#[tokio::test(start_paused = true)]
async fn gui_tep_lui_dan_noi_ngay_va_thu_lai() {
    let vb = uuid_moi();
    let v = vb.clone();
    let mut lan = 0;
    let xu_ly: XuLy = Box::new(move |duong, _| {
        let id = duong.strip_prefix("PUT /v1/tep/")?.to_owned();
        lan += 1;
        Some(match lan {
            1 => loi(500, "loi_may_chu"),
            2 => PhanHoi {
                trang_thai: 403,
                than: b"<html>chan</html>".to_vec(),
                cho_giay: None,
            },
            3 => loi(403, "khong_du_quyen"),
            _ => nhan_tep(&v, 2, &id),
        })
    });
    let ws = (0..20).map(|_| Ok(vec![])).collect();
    let mut t = dung_voi(&[van_ban_co_tep(&vb, 1, &[])], xu_ly, ws, Some(0), |b| {
        b.voi_lui_dan(LuiDan::moi(
            Duration::from_hours(9000),
            Duration::from_hours(9000),
        ))
    });
    t.cho(truc_tuyen).await;
    let id = t.dk.them_tep(&vb, "a.pdf", PDF).unwrap();
    for lan in 1..=2 {
        tokio::time::sleep(Duration::from_secs(20)).await;
        assert_eq!(t.may.dem("PUT "), lan, "phải lùi dần, không gửi dồn");
        t.dk.noi_ngay();
    }
    t.cho(|s| matches!(s, SuKien::TepBiTuChoi { ma_loi, .. } if ma_loi == "khong_du_quyen"))
        .await;
    assert_eq!(t.may.dem("PUT "), 3);
    assert!(t.dk.thu_lai_tep(&id).unwrap());
    t.cho(|s| matches!(s, SuKien::DuLieuDoi(_))).await;
    assert_eq!(t.may.dem(&format!("PUT /v1/tep/{id}")), 4);
    t.dung_va_cho().await.unwrap();
}

/// `DaDung` phát SAU khi bộ máy nhả bản đệm: app dựa vào đó để xoá tệp.
#[tokio::test(start_paused = true)]
async fn da_dung_phat_sau_khi_nha_ban_dem() {
    let mut t = dung(&[], Box::new(|_, _| None), vec![Ok(vec![])]);
    t.cho(truc_tuyen).await;
    let thay = tokio::sync::mpsc::unbounded_channel().1;
    *t.kenh.lock().unwrap() = Some(std::mem::replace(&mut t.su_kien, thay));
    t.dung_va_cho().await.unwrap();
    assert_eq!(*t.phat_som.lock().unwrap(), Some(false));
    let mut k = t.kenh.lock().unwrap().take().unwrap();
    let con: Vec<_> = std::iter::from_fn(|| k.try_recv().ok()).collect();
    assert!(con.contains(&SuKien::KetNoi(TrangThai::DaDung)), "{con:?}");
}

/// Tệp làm máy chủ lỗi mãi: nhường tệp sau, rồi gửi thưa dần, tệp mới vẫn đi ngay. 429 không phải lỗi của tệp: giữ thứ tự.
#[tokio::test(start_paused = true)]
async fn tep_hong_nhuong_tep_sau_va_gui_thua() {
    for ma in [500, 429] {
        let vb = uuid_moi();
        let hong: Arc<Mutex<String>> = Arc::default();
        let (v, h) = (vb.clone(), hong.clone());
        let xu_ly: XuLy = Box::new(move |duong, _| {
            let id = duong.strip_prefix("PUT /v1/tep/")?.to_owned();
            Some(if *h.lock().unwrap() == id {
                loi(ma, if ma == 500 { "loi_may_chu" } else { "qua_nhieu" })
            } else {
                nhan_tep(&v, 2, &id)
            })
        });
        let ws = (0..200).map(|_| Ok(vec![])).collect();
        let mut t = dung(&[van_ban_co_tep(&vb, 1, &[])], xu_ly, ws);
        t.cho(truc_tuyen).await;
        // Hai tệp vào hàng trong cùng một khối: chưa tệp nào kịp gửi.
        let mot = t.dk.them_tep(&vb, "a.pdf", PDF).unwrap();
        hong.lock().unwrap().clone_from(&mot);
        let hai = t.dk.them_tep(&vb, "b.pdf", PDF).unwrap();
        tokio::time::sleep(Duration::from_secs(3600)).await;
        let lan = |id: &str| t.may.dem(&format!("PUT /v1/tep/{id}"));
        if ma == 429 {
            assert!(lan(&mot) > 10);
            assert_eq!(lan(&hai), 0, "429: giữ thứ tự");
        } else {
            assert_eq!(lan(&hai), 1);
            assert!((4..=20).contains(&lan(&mot)), "{} lần trong một giờ", lan(&mot));
            let ba = t.dk.them_tep(&vb, "c.pdf", PDF).unwrap();
            tokio::time::sleep(Duration::from_secs(5)).await;
            assert_eq!(lan(&ba), 1, "tệp mới không phải chờ tệp hỏng");
        }
        t.dung_va_cho().await.unwrap();
    }
}

/// Hai tệp nằm sẵn trong hàng lúc mở app (không có thông báo nào): tệp lành không phải chờ kỳ nghỉ dài của tệp hỏng.
#[tokio::test(start_paused = true)]
async fn tep_lanh_co_san_khong_cho_tep_hong() {
    let vb = uuid_moi();
    let hong: Arc<Mutex<String>> = Arc::default();
    let (v, h) = (vb.clone(), hong.clone());
    let xu_ly: XuLy = Box::new(move |duong, _| {
        let id = duong.strip_prefix("PUT /v1/tep/")?.to_owned();
        Some(if *h.lock().unwrap() == id {
            loi(500, "loi_may_chu")
        } else {
            nhan_tep(&v, 2, &id)
        })
    });
    let mut t = dung(&[van_ban_co_tep(&vb, 1, &[])], xu_ly, vec![Ok(vec![])]);
    let xep = |ten: &str| {
        let tep = TepMoi::kiem(ten, PDF).unwrap();
        t.dk.voi_ban_dem(|b| b.them_tep_gui(&vb, &tep)).unwrap()
    };
    let (mot, hai) = (xep("a.pdf"), xep("b.pdf"));
    hong.lock().unwrap().clone_from(&mot);
    t.cho(truc_tuyen).await;
    tokio::time::sleep(Duration::from_secs(20)).await;
    let lan = |id: &str| t.may.dem(&format!("PUT /v1/tep/{id}"));
    assert_eq!(lan(&hai), 1, "tệp lành phải đi ngay sau lần hỏng thứ ba");
    t.dung_va_cho().await.unwrap();
}

/// WebSocket báo văn bản đã có tệp trong lúc lần gửi lại đang bay, rồi `400` mới tới ⇒ tệp đã xong, không báo bị từ chối.
#[tokio::test(start_paused = true)]
async fn tu_choi_toi_sau_khi_tep_da_duoc_nhan_thi_khong_bao() {
    let vb = uuid_moi();
    let v = vb.clone();
    let tay: Arc<Mutex<Option<DieuKhien>>> = Arc::default();
    let k = tay.clone();
    let xu_ly: XuLy = Box::new(move |duong, _| {
        let id = duong.strip_prefix("PUT /v1/tep/")?.to_owned();
        let dk = k.lock().unwrap().clone().unwrap();
        dk.voi_ban_dem(|b| b.ap_ban_ghi(&van_ban_co_tep(&v, 2, &[&id])))
            .unwrap();
        Some(loi(400, "du_lieu_sai"))
    });
    let mut t = dung(&[van_ban_co_tep(&vb, 1, &[])], xu_ly, vec![Ok(vec![])]);
    *tay.lock().unwrap() = Some(t.dk.clone());
    t.cho(truc_tuyen).await;
    let id = t.dk.them_tep(&vb, "a.pdf", PDF).unwrap();
    tokio::time::sleep(Duration::from_secs(60)).await;
    assert_eq!(t.may.dem(&format!("PUT /v1/tep/{id}")), 1);
    while let Ok(s) = t.su_kien.try_recv() {
        assert!(!matches!(s, SuKien::TepBiTuChoi { .. }), "{s:?}");
    }
    assert!(t.dk.voi_ban_dem(|b| b.tep_van_ban(&vb)).unwrap()[0].da_tai);
    *tay.lock().unwrap() = None;
    t.dung_va_cho().await.unwrap();
}

/// Mất kết nối dài rồi nối lại được ⇒ kỳ nghỉ dài của tệp hỏng bị cắt: máy chủ vừa khỏi thì tệp đi ngay.
#[tokio::test(start_paused = true)]
async fn noi_lai_sau_mat_ket_noi_dai_thi_thu_lai_tep_ngay() {
    let vb = uuid_moi();
    let hong = Arc::new(Mutex::new(true));
    let (v, h) = (vb.clone(), hong.clone());
    let xu_ly: XuLy = Box::new(move |duong, _| {
        let id = duong.strip_prefix("PUT /v1/tep/")?.to_owned();
        Some(if *h.lock().unwrap() {
            loi(500, "loi_may_chu")
        } else {
            nhan_tep(&v, 2, &id)
        })
    });
    // Rớt rồi 900 lần nối hỏng (khoảng 15 phút, không ai bấm "thử lại"): tệp đã vào kỳ nghỉ 4 phút.
    let mut ws = vec![Ok(vec![SuKienWs::Dong(Some(1006))])];
    ws.extend((0..900).map(|_| Err(Loi::Mang("rot".into()))));
    ws.push(Ok(vec![]));
    let mut t = dung(&[van_ban_co_tep(&vb, 1, &[])], xu_ly, ws);
    let tep = TepMoi::kiem("a.pdf", PDF).unwrap();
    t.dk.voi_ban_dem(|b| b.them_tep_gui(&vb, &tep)).unwrap();
    t.cho(truc_tuyen).await;
    while t.may.dem("WS ") < 902 {
        tokio::time::sleep(Duration::from_secs(1)).await;
    }
    assert!(t.may.dem("PUT ") >= 9);
    *hong.lock().unwrap() = false;
    tokio::time::sleep(Duration::from_secs(20)).await;
    assert_eq!(t.dk.voi_ban_dem(|b| b.ds_tep_gui(None)).unwrap().len(), 0);
    t.dung_va_cho().await.unwrap();
}

/// Ảnh chụp mới không còn văn bản ⇒ tệp chưa gửi của nó bị bỏ, sự kiện mang đúng số tệp để giao diện báo.
#[tokio::test(start_paused = true)]
async fn anh_chup_mat_van_ban_thi_bao_so_tep_bi_bo() {
    let vb = uuid_moi();
    let xu_ly: XuLy = Box::new(|duong, _| match duong {
        "/v1/anh-chup" => Some(phan_hoi(
            200,
            &json!({"v": 1, "seq": 12, "ban_ghi": [], "trang_tiep": null}),
        )),
        d if d.starts_with("PUT ") => Some(loi(500, "loi_may_chu")),
        _ => None,
    });
    let mut t = dung(
        &[van_ban_co_tep(&vb, 1, &[])],
        xu_ly,
        vec![Ok(vec![SuKienWs::Dong(Some(4409))]), Ok(vec![])],
    );
    let tep = TepMoi::kiem("a.pdf", PDF).unwrap();
    t.dk.voi_ban_dem(|b| b.them_tep_gui(&vb, &tep)).unwrap();
    let sk = t.cho(|s| matches!(s, SuKien::DuLieuDoi(_))).await;
    assert!(
        sk.iter()
            .any(|s| matches!(s, SuKien::DuLieuDoi(m) if m.tep_bo == 1)),
        "{sk:?}"
    );
    t.dung_va_cho().await.unwrap();
}

/// Máy chủ khai tệp chạy được (đúng cỡ, đúng băm) ⇒ app không giao nội dung cho hệ điều hành.
#[tokio::test(start_paused = true)]
async fn khong_mo_tep_ngoai_danh_sach_du_dung_bam() {
    const MZ: &[u8] = b"MZ khong phai tai lieu";
    let (vb, a, b) = (uuid_moi(), uuid_moi(), uuid_moi());
    let mut v = van_ban_co_tep(&vb, 1, &[]);
    let khai = |id: &str, ten: &str| {
        json!({"id": id, "ten": ten, "mime": "application/pdf", "co": MZ.len(),
               "sha256": tmylink_core::attachment::sha256_hex(MZ)})
    };
    v.du_lieu.insert(
        "tep".into(),
        json!([khai(&a, "Công văn.pdf.lnk"), khai(&b, "Công văn.pdf")]),
    );
    let xu_ly: XuLy = Box::new(|duong, _| {
        duong.strip_prefix("TAI ")?;
        Some(PhanHoi {
            trang_thai: 200,
            than: MZ.to_vec(),
            cho_giay: None,
        })
    });
    let mut t = dung(&[v], xu_ly, vec![Ok(vec![])]);
    t.cho(truc_tuyen).await;
    for id in [&a, &b] {
        assert_eq!(
            t.dk.mo_tep(&vb, id).await.unwrap_err().ma(),
            "attachment.bad_type"
        );
    }
    t.dung_va_cho().await.unwrap();
}
