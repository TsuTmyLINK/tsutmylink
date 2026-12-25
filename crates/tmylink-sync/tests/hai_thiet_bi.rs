//! Test đồng bộ nhiều thiết bị với MÁY CHỦ THẬT (TT3 mốc B): mã `server/` chạy local (`server/scripts/thu-nhieu-thiet-bi.sh`)
//! hoặc staging. Không đặt biến môi trường ⇒ bỏ qua (cargo test thường vẫn xanh).
//!
//!   server/scripts/thu-nhieu-thiet-bi.sh     # mỗi bài một máy chủ local mới, cổng 8787
//!
//! Staging (chỉ dữ liệu giả): `set -a; . ~/.config/tsumind/tsutmylink-api-thu.env; set +a` rồi
//! `TMYLINK_API_GOC=https://api-thu-tmylink.tsumind.com`. `KHOA_THU` local mặc định là giá trị giả của chay-cuc-bo.sh.
//!
//! Kiểm: thay đổi tới máy kia (đo p95), xung đột cùng trường / trộn khác trường, ngoại tuyến rồi gửi lại qua mạng chập
//! chờn (mất yêu cầu trước VÀ sau khi máy chủ nhận, WebSocket rớt) mà không lệnh nào áp hai lần, mất quyền giữa chừng
//! ⇒ bản ghi rời bản đệm.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic, missing_docs)]
#![allow(
    clippy::cast_precision_loss,
    clippy::cast_possible_truncation,
    clippy::cast_sign_loss,
    clippy::cast_possible_wrap,
    clippy::too_many_lines,
    clippy::similar_names,
    clippy::unused_async
)]

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use aws_lc_rs::rand::SystemRandom;
use aws_lc_rs::signature::{ECDSA_P256_SHA256_FIXED_SIGNING, EcdsaKeyPair, KeyPair};
use serde_json::{Map, Value, json};
use tmylink_core::MemoryKeyProvider;
use tmylink_sync::dong_bo::{DieuKhien, DongBo, SuKien, TrangThai, kich_hoat};
use tmylink_sync::ky::KyThietBi;
use tmylink_sync::lui_dan::LuiDan;
use tmylink_sync::mang::{CauHinh, KenhWs, Mang, MangThat, PhanHoi, SuKienWs};
use tmylink_sync::thong_diep::{Kieu, uuid_moi};
use tmylink_sync::{BanDem, KetQua, LenhMoi, Loi};
use tokio::sync::mpsc::UnboundedReceiver;
use tokio::task::JoinHandle;
use tokio::time::{Instant, sleep, timeout};

/// Mỗi bước của luồng 4 vai trò chờ quá một cửa sổ RL_IP (60 giây): chạy ngay sau test kia trên CI, các yêu cầu dồn vào cùng phút ⇒
/// 429 + retry-after 60.
const CHO_BUOC: Duration = Duration::from_secs(90);
const KHOA_THU_CUC_BO: &str = "test-khoa-thu-cuc-bo-khong-phai-bi-mat-0000";
const SPKI_P256: [u8; 26] = [
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86,
    0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00,
];

struct KyThu(EcdsaKeyPair);

impl KyThietBi for KyThu {
    fn ky(&self, du_lieu: Vec<u8>) -> impl std::future::Future<Output = KetQua<Vec<u8>>> + Send {
        std::future::ready(
            self.0
                .sign(&SystemRandom::new(), &du_lieu)
                .map(|s| s.as_ref().to_vec())
                .map_err(|_| Loi::Ky),
        )
    }
}

// ---------------------------------------------------------------- mạng chập chờn

/// Bọc mạng thật: mất yêu cầu TRƯỚC khi tới máy chủ (`p_truoc`), mất trả lời SAU khi máy chủ đã xử lý (`p_sau` - trường hợp
/// nguy hiểm cho "áp hai lần"), WebSocket rớt ngẫu nhiên (`p_ws`).
struct ChapChon<M> {
    goc: M,
    p_truoc: f64,
    p_sau: f64,
    p_ws: f64,
    hat: Arc<AtomicU64>,
    dem: Arc<Mutex<[u32; 3]>>,
}

fn ngau_nhien(hat: &AtomicU64) -> f64 {
    let mut x = hat.load(Ordering::Relaxed);
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    hat.store(x, Ordering::Relaxed);
    (x >> 11) as f64 / (1u64 << 53) as f64
}

struct WsChapChon<W> {
    goc: W,
    p: f64,
    hat: Arc<AtomicU64>,
    dem: Arc<Mutex<[u32; 3]>>,
}

impl<W: KenhWs> KenhWs for WsChapChon<W> {
    async fn nhan(&mut self) -> KetQua<SuKienWs> {
        let r = self.goc.nhan().await?;
        if matches!(r, SuKienWs::VanBan(_)) && ngau_nhien(&self.hat) < self.p {
            self.dem.lock().unwrap()[2] += 1;
            // Rớt kết nối giữa chừng: sự kiện vừa tới bị mất - con trỏ chưa dời, lần nối sau lấy lại.
            return Ok(SuKienWs::Dong(None));
        }
        Ok(r)
    }
    async fn gui(&mut self, van_ban: &str) -> KetQua<()> {
        self.goc.gui(van_ban).await
    }
    async fn dong(&mut self) {
        self.goc.dong().await;
    }
}

impl<M: Mang> Mang for ChapChon<M> {
    type Ws = WsChapChon<M::Ws>;

    async fn gui(&self, duong: &str, phien: Option<&str>, than: Option<Vec<u8>>) -> KetQua<PhanHoi> {
        if ngau_nhien(&self.hat) < self.p_truoc {
            self.dem.lock().unwrap()[0] += 1;
            return Err(Loi::Mang("gia_lap_truoc".into()));
        }
        let r = self.goc.gui(duong, phien, than).await?;
        if ngau_nhien(&self.hat) < self.p_sau {
            self.dem.lock().unwrap()[1] += 1;
            return Err(Loi::Mang("gia_lap_sau".into()));
        }
        Ok(r)
    }

    async fn gui_tep(
        &self,
        duong: &str,
        phien: &str,
        dau: Vec<(&'static str, String)>,
        than: Vec<u8>,
    ) -> KetQua<PhanHoi> {
        // Đếm lúc GỬI: WebSocket có thể báo văn bản đã có tệp trước cả trả lời.
        let lan = {
            let mut dem = self.dem.lock().unwrap();
            dem[1] += 1;
            dem[1]
        };
        let r = self.goc.gui_tep(duong, phien, dau, than).await?;
        // Mất trả lời của lần gửi ĐẦU (máy chủ đã nhận tệp): không được thành tệp thứ hai.
        if self.p_sau > 0.0 && lan == 1 {
            return Err(Loi::Mang("gia_lap_sau".into()));
        }
        Ok(r)
    }

    async fn tai_tep(&self, duong: &str, phien: &str, co: usize) -> KetQua<PhanHoi> {
        self.goc.tai_tep(duong, phien, co).await
    }

    async fn mo_ws(&self, duong: &str, phien: &str) -> KetQua<Self::Ws> {
        if ngau_nhien(&self.hat) < self.p_truoc {
            self.dem.lock().unwrap()[0] += 1;
            return Err(Loi::Mang("gia_lap_truoc".into()));
        }
        let w = self.goc.mo_ws(duong, phien).await?;
        Ok(WsChapChon {
            goc: w,
            p: self.p_ws,
            hat: self.hat.clone(),
            dem: self.dem.clone(),
        })
    }
}

// ---------------------------------------------------------------- máy chủ thử

struct MayChu {
    ch: CauHinh,
    http: reqwest::Client,
    khoa_thu: String,
}

impl MayChu {
    fn tu_moi_truong() -> Option<Self> {
        let goc = std::env::var("TMYLINK_API_GOC").ok()?;
        let url = reqwest::Url::parse(&goc).unwrap();
        let cuc_bo = matches!(url.host_str(), Some("127.0.0.1" | "localhost"));
        let mien = std::env::var("TMYLINK_API_MIEN").unwrap_or_else(|_| "api-thu-tmylink.tsumind.com".into());
        let khoa_thu = std::env::var("KHOA_THU").unwrap_or_else(|_| KHOA_THU_CUC_BO.into());
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
        Some(Self {
            ch: CauHinh {
                goc,
                mien,
                cho_phep_http_cuc_bo: cuc_bo,
            },
            http: reqwest::Client::new(),
            khoa_thu,
        })
    }

    async fn thu(&self, duong: &str, than: Value) -> Value {
        let r = self
            .http
            .post(format!("{}{duong}", self.ch.goc))
            .bearer_auth(&self.khoa_thu)
            .header("content-type", "application/json")
            .body(than.to_string())
            .send()
            .await
            .unwrap();
        let st = r.status();
        let j: Value = serde_json::from_slice(&r.bytes().await.unwrap()).unwrap();
        assert!(st.is_success(), "{duong}: {st} {j}");
        j
    }
}

struct ThietBi {
    ten: &'static str,
    dk: DieuKhien,
    su_kien: UnboundedReceiver<SuKien>,
    tac_vu: JoinHandle<KetQua<()>>,
    _thu_muc: tempfile::TempDir,
}

impl ThietBi {
    fn doc(&self, id: &str) -> Option<Map<String, Value>> {
        self.dk
            .voi_ban_dem(|b| b.doc(Kieu::VanBan, id))
            .unwrap()
            .map(|b| b.du_lieu)
    }

    fn version(&self, id: &str) -> i64 {
        self.dk
            .voi_ban_dem(|b| b.doc(Kieu::VanBan, id))
            .unwrap()
            .map_or(0, |b| b.version)
    }

    /// Chờ tới khi `dk` đúng (kiểm lại sau mỗi sự kiện); trả thời điểm đúng.
    async fn cho(&mut self, toi_da: Duration, mut dk: impl FnMut(&Self) -> bool) -> Instant {
        let han = Instant::now() + toi_da;
        loop {
            if dk(self) {
                return Instant::now();
            }
            let con = han.saturating_duration_since(Instant::now());
            assert!(!con.is_zero(), "{}: quá {toi_da:?} chưa đạt", self.ten);
            match timeout(con.min(Duration::from_millis(200)), self.su_kien.recv()).await {
                Ok(Some(SuKien::Loi(m))) => panic!("{}: lỗi {m}", self.ten),
                Ok(Some(SuKien::ThuHoi)) => panic!("{}: bị thu hồi", self.ten),
                _ => {}
            }
        }
    }

    async fn cho_truc_tuyen(&mut self) {
        let han = Instant::now() + Duration::from_secs(120);
        loop {
            let ev = timeout(han.saturating_duration_since(Instant::now()), self.su_kien.recv()).await;
            match ev {
                Ok(Some(SuKien::KetNoi(TrangThai::TrucTuyen))) => return,
                Ok(Some(SuKien::KetNoi(TrangThai::NgoaiTuyen { ma, .. }))) => {
                    eprintln!("{}: ngoại tuyến ({ma}), thử lại", self.ten);
                }
                Ok(Some(SuKien::Loi(m))) => panic!("{}: lỗi {m}", self.ten),
                Ok(Some(_)) => {}
                _ => panic!("{}: không trực tuyến", self.ten),
            }
        }
    }

    async fn dung(self) {
        self.dk.dung();
        let kq = timeout(Duration::from_secs(10), self.tac_vu)
            .await
            .unwrap()
            .unwrap();
        assert!(kq.is_ok(), "{}: {kq:?}", self.ten);
    }
}

/// Kích hoạt một thiết bị cho `tai_khoan`; trả bản đệm đã có danh tính + bộ ký.
async fn kich_hoat_tb(mc: &MayChu, don_vi: &str, tai_khoan: &str) -> (tempfile::TempDir, BanDem, KyThu) {
    let ma = mc
        .thu(
            "/thu/ma-kich-hoat",
            json!({"v": 1, "don_vi": don_vi, "tai_khoan": tai_khoan}),
        )
        .await["ma"]["ma"]
        .as_str()
        .unwrap()
        .to_owned();
    let kp = EcdsaKeyPair::generate(&ECDSA_P256_SHA256_FIXED_SIGNING).unwrap();
    let mut spki = SPKI_P256.to_vec();
    spki.extend_from_slice(kp.public_key().as_ref());
    let d = tempfile::tempdir().unwrap();
    let mut bd = BanDem::mo(
        &d.path().join("donvi.db"),
        &MemoryKeyProvider::random().unwrap(),
        true,
    )
    .unwrap();
    let mang = MangThat::moi(&mc.ch).unwrap();
    let dt = loop {
        match kich_hoat(&mang, &mut bd, &ma, &spki, "Máy thử TT3", "windows", false).await {
            Err(Loi::MayChu {
                trang_thai: 429,
                cho_giay,
                ..
            }) => {
                assert!(
                    cho_giay.is_none_or(|c| c <= 60),
                    "chạm trần 10 lần kích hoạt/15 phút: chạy bằng server/scripts/thu-nhieu-thiet-bi.sh"
                );
                eprintln!("kích hoạt: 429, chờ {cho_giay:?} giây (RL_IP)");
                sleep(Duration::from_secs(cho_giay.unwrap_or(10))).await;
            }
            r => break r.unwrap(),
        }
    };
    assert_eq!(dt.tai_khoan, tai_khoan);
    (d, bd, KyThu(kp))
}

fn chay<M: Mang + 'static>(
    ten: &'static str,
    mang: M,
    ky: KyThu,
    ch: &CauHinh,
    bd: BanDem,
    d: tempfile::TempDir,
) -> ThietBi {
    let (may, dk, su_kien) = DongBo::moi(mang, ky, ch, bd);
    let may = may.voi_lui_dan(LuiDan::moi(Duration::from_millis(200), Duration::from_secs(5)));
    let tac_vu = tokio::spawn(may.chay());
    ThietBi {
        ten,
        dk,
        su_kien,
        tac_vu,
        _thu_muc: d,
    }
}

fn obj(v: Value) -> Map<String, Value> {
    match v {
        Value::Object(o) => o,
        _ => unreachable!(),
    }
}

fn pv(mau: &[Duration], q: f64) -> Duration {
    let mut s = mau.to_vec();
    s.sort();
    let i = ((q * s.len() as f64).ceil() as usize).clamp(1, s.len()) - 1;
    s[i]
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn dong_bo_nhieu_thiet_bi_voi_may_chu_that() {
    let Some(mc) = MayChu::tu_moi_truong() else {
        eprintln!("BỎ QUA: chưa đặt TMYLINK_API_GOC (xem đầu tệp)");
        return;
    };
    let so_mau: usize = std::env::var("SO_MAU")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(30);

    // Đơn vị giả: văn thư (2 thiết bị), lãnh đạo, công chức bộ phận A.
    let dv = uuid_moi();
    let (bp_a, bp_b) = (uuid_moi(), uuid_moi());
    let (vt, ct, cc) = (uuid_moi(), uuid_moi(), uuid_moi());
    mc.thu(
        "/thu/don-vi",
        json!({"v": 1, "don_vi": {"id": dv, "ten": "THỬ tmylink-sync hai thiết bị"},
               "bo_phan": [{"id": bp_a, "ten": "Văn phòng"}, {"id": bp_b, "ten": "Địa chính"}],
               "tai_khoan": [{"id": vt, "ho_ten": "Văn thư Giả", "vai_tro": "van_thu", "bo_phan": bp_a},
                             {"id": ct, "ho_ten": "Chủ tịch Giả", "vai_tro": "lanh_dao"},
                             {"id": cc, "ho_ten": "Công chức Giả", "vai_tro": "cong_chuc", "bo_phan": bp_a}]}),
    )
    .await;

    let ch = mc.ch.clone();
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &vt).await;
    let mut m_vt = chay("văn thư", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &ct).await;
    let mut m_ct = chay("chủ tịch", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &cc).await;
    let mut m_cc = chay("công chức", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    m_vt.cho_truc_tuyen().await;
    m_ct.cho_truc_tuyen().await;
    m_cc.cho_truc_tuyen().await;
    assert_eq!(
        m_cc.dk.voi_ban_dem(|b| b.dem(Kieu::TaiKhoan)).unwrap(),
        3,
        "ảnh chụp có danh bạ đơn vị"
    );

    // 1. Thay đổi tới máy kia: chủ tịch tạo văn bản giao công chức.
    let vb = uuid_moi();
    m_ct.dk
        .them_lenh("tao_van_ban", Some(&vb), None, obj(json!({"chieu": "den", "trich_yeu": "Đo độ trễ", "bo_phan_chu_tri": bp_a, "nguoi_chu_tri": cc})))
        .unwrap();
    m_cc.cho(CHO_BUOC, |t| t.doc(&vb).is_some()).await;
    m_vt.cho(CHO_BUOC, |t| t.version(&vb) == 1).await;
    println!("ĐẠT  văn bản lãnh đạo tạo tới máy công chức + văn thư");

    // 2. Độ trễ: văn thư sửa, đo tới lúc bản đệm công chức có giá trị mới (gồm cả lúc gửi lệnh HTTP).
    let mut tre = Vec::new();
    for i in 0..so_mau {
        sleep(Duration::from_millis(1100)).await; // RL_IP 60/phút - mọi thiết bị thử chung một IP.
        let gia_tri = format!("lần {i}");
        let v = m_vt.version(&vb);
        let t0 = Instant::now();
        m_vt.dk
            .them_lenh(
                "sua_thong_tin_so",
                Some(&vb),
                Some(v),
                obj(json!({"ghi_chu_so": gia_tri})),
            )
            .unwrap();
        let t1 = m_cc
            .cho(CHO_BUOC, |t| {
                t.doc(&vb).is_some_and(|d| d["ghi_chu_so"] == gia_tri.as_str())
            })
            .await;
        tre.push(t1 - t0);
        m_vt.cho(CHO_BUOC, |t| t.version(&vb) == v + 1).await;
    }
    let (p50, p95) = (pv(&tre, 0.5), pv(&tre, 0.95));
    println!(
        "Độ trễ {so_mau} mẫu (từ lúc xếp lệnh tới bản đệm máy kia): p50 {p50:?}, p95 {p95:?}, tối đa {:?}",
        tre.iter().max().unwrap()
    );
    assert!(p95 < Duration::from_secs(1), "p95 {p95:?} ≥ 1 giây");
    println!("ĐẠT  p95 < 1 giây");

    // 3. Xung đột cùng trường: hai người sửa `ghi_chu_so` từ cùng base_version ⇒ đúng một `ap`, một `xung_dot`.
    sleep(Duration::from_secs(2)).await;
    let v = m_vt.version(&vb);
    assert_eq!(m_ct.version(&vb), v);
    m_vt.dk
        .them_lenh(
            "sua_thong_tin_so",
            Some(&vb),
            Some(v),
            obj(json!({"ghi_chu_so": "văn thư"})),
        )
        .unwrap();
    m_ct.dk
        .them_lenh(
            "sua_thong_tin_so",
            Some(&vb),
            Some(v),
            obj(json!({"ghi_chu_so": "chủ tịch"})),
        )
        .unwrap();
    let ma_loi = |t: &ThietBi| {
        t.dk.voi_ban_dem(|b| b.lenh_loi())
            .unwrap()
            .into_iter()
            .map(|l| l.ma_loi)
            .collect::<Vec<_>>()
    };
    let xong = |t: &ThietBi| t.dk.voi_ban_dem(|b| b.so_lenh_cho()).unwrap() == 0;
    m_vt.cho(CHO_BUOC, |t| xong(t) && t.version(&vb) == v + 1).await;
    m_ct.cho(CHO_BUOC, |t| xong(t) && t.version(&vb) == v + 1).await;
    let mut loi = ma_loi(&m_vt);
    loi.extend(ma_loi(&m_ct));
    assert_eq!(loi, ["xung_dot"], "đúng một lệnh bị xung đột");
    assert_eq!(m_vt.doc(&vb), m_ct.doc(&vb), "hai máy hội tụ về cùng bản");
    println!("ĐẠT  xung đột cùng trường: một áp, một xung_dot, hai máy hội tụ");
    // Khác trường từ cùng base ⇒ máy chủ trộn, cả hai áp.
    sleep(Duration::from_secs(2)).await;
    let v = m_vt.version(&vb);
    m_vt.dk
        .them_lenh(
            "sua_thong_tin_so",
            Some(&vb),
            Some(v),
            obj(json!({"trich_yeu": "Trộn - văn thư"})),
        )
        .unwrap();
    m_ct.dk
        .them_lenh(
            "sua_thong_tin_so",
            Some(&vb),
            Some(v),
            obj(json!({"ghi_chu_so": "Trộn - chủ tịch"})),
        )
        .unwrap();
    m_cc.cho(CHO_BUOC, |t| {
        t.doc(&vb)
            .is_some_and(|d| d["trich_yeu"] == "Trộn - văn thư" && d["ghi_chu_so"] == "Trộn - chủ tịch")
    })
    .await;
    assert_eq!(
        ma_loi(&m_vt).len() + ma_loi(&m_ct).len(),
        1,
        "không thêm lệnh lỗi"
    );
    println!("ĐẠT  khác trường từ cùng base_version: trộn, cả hai áp");

    // 4. Ngoại tuyến rồi gửi lại qua mạng chập chờn: thiết bị thứ hai của văn thư xếp lệnh khi chưa nối, rồi chạy trên mạng
    //    mất 25% yêu cầu trước máy chủ, 25% trả lời sau máy chủ, 50% sự kiện WebSocket.
    let (d, mut bd, ky) = kich_hoat_tb(&mc, &dv, &vt).await;
    let v0 = m_vt.version(&vb);
    let so_sua = 12;
    let moi: Vec<String> = (0..6).map(|_| uuid_moi()).collect();
    for id in &moi {
        bd.them_lenh(
            "tao_van_ban",
            Some(id),
            None,
            obj(json!({"chieu": "di", "trich_yeu": "Ngoại tuyến"})),
        )
        .unwrap();
    }
    for i in 0..so_sua {
        // Cùng base v0: bộ máy dời base theo kết quả lệnh trước của chính máy này.
        bd.them_lenh(
            "sua_thong_tin_so",
            Some(&vb),
            Some(v0),
            obj(json!({"ghi_chu_so": format!("ngoại tuyến {i}")})),
        )
        .unwrap();
    }
    let dem = Arc::new(Mutex::new([0u32; 3]));
    let chap = ChapChon {
        goc: MangThat::moi(&ch).unwrap(),
        p_truoc: 0.25,
        p_sau: 0.25,
        p_ws: 0.5,
        hat: Arc::new(AtomicU64::new(0x9e37_79b9_7f4a_7c15)),
        dem: dem.clone(),
    };
    let mut m_vt2 = chay("văn thư máy 2", chap, ky, &ch, bd, d);
    m_vt2.cho(Duration::from_secs(300), |t| xong(t)).await;
    assert_eq!(ma_loi(&m_vt2), Vec::<String>::new(), "không lệnh nào bị từ chối");
    let cuoi = format!("ngoại tuyến {}", so_sua - 1);
    m_vt.cho(CHO_BUOC, |t| t.version(&vb) >= v0 + so_sua).await;
    assert_eq!(m_vt.version(&vb), v0 + so_sua, "mỗi lệnh sửa áp ĐÚNG một lần");
    assert_eq!(m_vt.doc(&vb).unwrap()["ghi_chu_so"], cuoi.as_str());
    m_vt.cho(CHO_BUOC, |t| moi.iter().all(|id| t.version(id) == 1))
        .await;
    // Máy 1 sửa tiếp khi máy 2 đang nghe qua WebSocket chập chờn: sự kiện mất khi rớt được lấy lại từ con trỏ lúc nối lại.
    for i in 0..8 {
        sleep(Duration::from_millis(1100)).await;
        let v = m_vt.version(&vb);
        m_vt.dk
            .them_lenh(
                "sua_thong_tin_so",
                Some(&vb),
                Some(v),
                obj(json!({"ghi_chu_so": format!("trực tuyến {i}")})),
            )
            .unwrap();
        m_vt.cho(CHO_BUOC, |t| t.version(&vb) == v + 1).await;
    }
    let v_cuoi = m_vt.version(&vb);
    m_vt2
        .cho(Duration::from_secs(120), |t| t.version(&vb) == v_cuoi)
        .await;
    assert_eq!(
        m_vt2.doc(&vb),
        m_vt.doc(&vb),
        "máy 2 hội tụ sau các lần rớt WebSocket"
    );
    let [truoc, sau, ws] = *dem.lock().unwrap();
    println!(
        "ĐẠT  ngoại tuyến + mạng chập chờn: {so_sua} sửa + {} tạo áp đúng một lần (mất {truoc} trước, {sau} sau máy chủ, rớt WS {ws})",
        moi.len()
    );
    assert!(
        sau > 0 && truoc > 0 && ws > 0,
        "mỗi kiểu lỗi mạng phải xảy ra ít nhất một lần"
    );

    // 5. Mất quyền giữa chừng: giao lại việc sang bộ phận khác ⇒ văn bản rời bản đệm công chức.
    sleep(Duration::from_secs(2)).await;
    let v = m_ct.version(&vb);
    m_ct.dk
        .them_lenh(
            "giao_viec",
            Some(&vb),
            Some(v),
            obj(json!({"bo_phan_chu_tri": bp_b, "nguoi_chu_tri": null})),
        )
        .unwrap();
    m_cc.cho(CHO_BUOC, |t| t.doc(&vb).is_none()).await;
    println!("ĐẠT  giao lại việc ⇒ thu hồi khỏi bản đệm công chức");

    for t in [m_vt, m_vt2, m_ct, m_cc] {
        t.dung().await;
    }
}

/// Ngày giờ Việt Nam (UTC+7) dạng `YYYY-MM-DD`, lệch `them` ngày - máy chủ kiểm `ngay_hoan_thanh` ≤ hôm nay giờ Việt Nam.
fn ngay_vn(them: i64) -> String {
    let giay = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as i64;
    // days_from_civil ngược (Howard Hinnant).
    let z = (giay + 7 * 3600).div_euclid(86_400) + them + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Luồng 4 vai trò (TT4 mốc D) với ĐÚNG khuôn dữ liệu giao diện gửi (`unit_doc_form.dart`, `unit_doc_detail.dart`): trường chữ là
/// chuỗi (rỗng = xoá, KHÔNG `null`), `nguoi_chu_tri`/`ngay_hoan_thanh` được `null`. Văn thư nhập ⇒ phân phối ⇒ lãnh đạo giao ⇒
/// trưởng bộ phận phân công ⇒ công chức tiến độ + đề nghị gia hạn ⇒ lãnh đạo duyệt ⇒ công chức hoàn thành ⇒ lãnh đạo mở lại.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn luong_bon_vai_tro_khuon_giao_dien() {
    let Some(mc) = MayChu::tu_moi_truong() else {
        eprintln!("BỎ QUA: chưa đặt TMYLINK_API_GOC (xem đầu tệp)");
        return;
    };
    let dv = uuid_moi();
    let (bp_a, bp_b) = (uuid_moi(), uuid_moi());
    let (vt, ld, tbp, cc, pct) = (uuid_moi(), uuid_moi(), uuid_moi(), uuid_moi(), uuid_moi());
    mc.thu(
        "/thu/don-vi",
        json!({"v": 1, "don_vi": {"id": dv, "ten": "THỬ luồng bốn vai trò"},
               "bo_phan": [{"id": bp_a, "ten": "Địa chính"}, {"id": bp_b, "ten": "Văn phòng"}],
               "tai_khoan": [{"id": vt, "ho_ten": "Văn thư Giả", "vai_tro": "van_thu", "bo_phan": bp_b},
                             {"id": ld, "ho_ten": "Chủ tịch Giả", "vai_tro": "lanh_dao"},
                             {"id": tbp, "ho_ten": "Trưởng phòng Giả", "vai_tro": "truong_bo_phan", "bo_phan": bp_a},
                             {"id": cc, "ho_ten": "Công chức Giả", "vai_tro": "cong_chuc", "bo_phan": bp_a},
                             {"id": pct, "ho_ten": "Phó chủ tịch Giả", "vai_tro": "lanh_dao", "phu_trach": [bp_a]}]}),
    )
    .await;
    let ch = mc.ch.clone();
    let mut may = Vec::new();
    for (ten, tk) in [
        ("văn thư", &vt),
        ("lãnh đạo", &ld),
        ("trưởng bộ phận", &tbp),
        ("công chức", &cc),
    ] {
        let (d, bd, ky) = kich_hoat_tb(&mc, &dv, tk).await;
        may.push(chay(ten, MangThat::moi(&ch).unwrap(), ky, &ch, bd, d));
    }
    let [mut m_vt, mut m_ld, mut m_tbp, mut m_cc]: [ThietBi; 4] = may.try_into().ok().unwrap();
    for t in [&mut m_vt, &mut m_ld, &mut m_tbp, &mut m_cc] {
        t.cho_truc_tuyen().await;
    }
    let khong_loi = |t: &ThietBi| {
        let loi = t.dk.voi_ban_dem(|b| b.lenh_loi()).unwrap();
        assert!(
            loi.is_empty(),
            "{}: lệnh bị từ chối {:?}",
            t.ten,
            loi.iter().map(|l| (&l.lenh.loai, &l.ma_loi)).collect::<Vec<_>>()
        );
        t.dk.voi_ban_dem(|b| b.so_lenh_cho()).unwrap() == 0
    };
    let (hom_nay, han, han_moi) = (ngay_vn(0), ngay_vn(5), ngay_vn(12));
    let vb = uuid_moi();
    let buoc = || sleep(Duration::from_millis(1100)); // RL_IP 60/phút - mọi thiết bị thử chung một IP.

    // 1. Văn thư nhập văn bản đến (form tạo: bỏ trường rỗng/null, `do_khan` 0 vẫn gửi).
    m_vt.dk
        .them_lenh(
            "tao_van_ban",
            Some(&vb),
            None,
            obj(json!({"chieu": "den", "so_ky_hieu": "12/UBND", "co_quan_ban_hanh": "UBND huyện", "ngay_den": hom_nay,
                       "trich_yeu": "Báo cáo đất đai quý IV", "do_khan": 0})),
        )
        .unwrap();
    m_vt.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 1).await;
    m_ld.cho(CHO_BUOC, |t| t.version(&vb) == 1).await;
    println!("ĐẠT  văn thư nhập ⇒ lãnh đạo thấy");

    // 2. Văn thư phân phối theo ý kiến lãnh đạo (hộp giao việc, nhánh phân phối: `y_kien_chi_dao` chuỗi rỗng).
    buoc().await;
    m_vt.dk
        .them_lenh(
            "phan_phoi",
            Some(&vb),
            Some(1),
            obj(json!({"bo_phan_chu_tri": bp_a, "bo_phan_phoi_hop": [], "lanh_dao_chi_dao": ld, "y_kien_chi_dao": ""})),
        )
        .unwrap();
    m_vt.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 2).await;
    m_tbp.cho(CHO_BUOC, |t| t.version(&vb) == 2).await;
    println!("ĐẠT  văn thư phân phối ⇒ trưởng bộ phận chủ trì thấy");

    // 3. Lãnh đạo giao: chưa chọn người (`nguoi_chu_tri: null`), đặt hạn, chữ rỗng.
    buoc().await;
    m_ld.dk
        .them_lenh(
            "giao_viec",
            Some(&vb),
            Some(2),
            obj(json!({"bo_phan_chu_tri": bp_a, "bo_phan_phoi_hop": [], "lanh_dao_chi_dao": ld, "y_kien_chi_dao": "Khẩn trương",
                       "nguoi_chu_tri": null, "nguoi_phoi_hop": [], "han_xu_ly": han, "ket_qua_du_kien": ""})),
        )
        .unwrap();
    m_ld.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 3).await;
    m_tbp
        .cho(CHO_BUOC, |t| {
            t.doc(&vb).is_some_and(|d| d["han_xu_ly"] == han.as_str())
        })
        .await;
    println!("ĐẠT  lãnh đạo giao (người chủ trì null) ⇒ trưởng bộ phận thấy hạn");

    // 4. Trưởng bộ phận phân công công chức chủ trì.
    buoc().await;
    m_tbp
        .dk
        .them_lenh(
            "phan_cong_trong_bo_phan",
            Some(&vb),
            Some(3),
            obj(json!({"nguoi_chu_tri": cc, "nguoi_phoi_hop": []})),
        )
        .unwrap();
    m_tbp.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 4).await;
    m_cc.cho(CHO_BUOC, |t| t.version(&vb) == 4).await;
    assert_eq!(m_cc.doc(&vb).unwrap()["nguoi_chu_tri"], cc.as_str());
    println!("ĐẠT  trưởng bộ phận phân công ⇒ công chức thấy");

    // 5. Công chức cập nhật tiến độ (ghi chú rỗng) ⇒ lãnh đạo thấy ngay.
    buoc().await;
    m_cc.dk
        .them_lenh(
            "cap_nhat_tien_do",
            Some(&vb),
            Some(4),
            obj(json!({"tien_do_phan_tram": 40, "trang_thai": "dang_xu_ly", "ghi_chu_tien_do": ""})),
        )
        .unwrap();
    m_cc.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 5).await;
    m_ld.cho(CHO_BUOC, |t| {
        t.doc(&vb)
            .is_some_and(|d| d["tien_do_phan_tram"] == 40 && d["trang_thai"] == "dang_xu_ly")
    })
    .await;
    println!("ĐẠT  công chức cập nhật tiến độ ⇒ lãnh đạo thấy");

    // 6. Công chức đề nghị gia hạn (mã mới, không base, bỏ `ly_do` rỗng) ⇒ lãnh đạo duyệt bằng mã + phiên bản đề nghị trong `gia_han[]`.
    buoc().await;
    let gh = uuid_moi();
    m_cc.dk
        .them_lenh(
            "de_nghi_gia_han",
            Some(&gh),
            None,
            obj(json!({"van_ban": vb, "han_de_nghi": han_moi})),
        )
        .unwrap();
    m_cc.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 6).await;
    let de_nghi = |t: &ThietBi| {
        t.doc(&vb)
            .and_then(|d| d.get("gia_han").and_then(Value::as_array).cloned())
            .and_then(|a| a.into_iter().find(|g| g["id"] == gh.as_str()))
    };
    m_ld.cho(CHO_BUOC, |t| de_nghi(t).is_some_and(|g| g["trang_thai"] == "cho"))
        .await;
    let ver_gh = de_nghi(&m_ld).unwrap()["version"].as_i64().unwrap();
    buoc().await;
    m_ld.dk
        .them_lenh(
            "duyet_gia_han",
            Some(&gh),
            Some(ver_gh),
            obj(json!({"dong_y": true})),
        )
        .unwrap();
    m_ld.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 7).await;
    m_cc.cho(CHO_BUOC, |t| {
        t.doc(&vb).is_some_and(|d| d["han_xu_ly"] == han_moi.as_str())
            && de_nghi(t).is_some_and(|g| g["trang_thai"] == "dong_y" && g["nguoi_duyet"] == ld.as_str())
    })
    .await;
    println!("ĐẠT  đề nghị gia hạn ⇒ lãnh đạo duyệt ⇒ công chức thấy hạn mới");

    // 7. Công chức hoàn thành hôm nay (bỏ `ket_qua` rỗng) ⇒ lãnh đạo mở lại (`ngay_hoan_thanh: null`).
    buoc().await;
    m_cc.dk
        .them_lenh(
            "hoan_thanh",
            Some(&vb),
            Some(7),
            obj(json!({"trang_thai": "hoan_thanh", "ngay_hoan_thanh": hom_nay})),
        )
        .unwrap();
    m_cc.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 8).await;
    m_ld.cho(CHO_BUOC, |t| {
        t.doc(&vb).is_some_and(|d| d["trang_thai"] == "hoan_thanh")
    })
    .await;
    buoc().await;
    m_ld.dk
        .them_lenh(
            "mo_lai",
            Some(&vb),
            Some(8),
            obj(json!({"trang_thai": "dang_xu_ly", "ngay_hoan_thanh": null})),
        )
        .unwrap();
    m_ld.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 9).await;
    m_cc.cho(CHO_BUOC, |t| {
        t.doc(&vb)
            .is_some_and(|d| d["trang_thai"] == "dang_xu_ly" && d["ngay_hoan_thanh"].is_null())
    })
    .await;
    println!("ĐẠT  công chức hoàn thành ⇒ lãnh đạo mở lại");

    // 8. Văn thư sửa thông tin sổ, xoá số ký hiệu bằng chuỗi rỗng (form sửa chỉ gửi trường đổi).
    buoc().await;
    m_vt.dk
        .them_lenh(
            "sua_thong_tin_so",
            Some(&vb),
            Some(9),
            obj(json!({"so_ky_hieu": ""})),
        )
        .unwrap();
    m_vt.cho(CHO_BUOC, |t| khong_loi(t) && t.version(&vb) == 10).await;
    m_cc.cho(CHO_BUOC, |t| t.version(&vb) == 10).await;
    println!("ĐẠT  văn thư xoá trường chữ bằng chuỗi rỗng");

    // 9. Phó chủ tịch (lãnh đạo có danh sách phụ trách) tạo văn bản: form thêm `lanh_dao_chi_dao` = chính mình (UnitPermissions.createExtras)
    //    vì máy chủ đòi người tạo THẤY văn bản mới; thiếu trường đó ⇒ `khong_du_quyen` (rà độc lập TT4 mốc D).
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &pct).await;
    let mut m_pct = chay("phó chủ tịch", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    m_pct.cho_truc_tuyen().await;
    let (vb_ok, vb_sai) = (uuid_moi(), uuid_moi());
    let mau = json!({"chieu": "den", "ngay_den": hom_nay, "trich_yeu": "PCT nhập", "do_khan": 0});
    let mut co_ld = obj(mau.clone());
    co_ld.insert("lanh_dao_chi_dao".into(), json!(pct));
    m_pct
        .dk
        .them_lenh("tao_van_ban", Some(&vb_ok), None, co_ld)
        .unwrap();
    buoc().await;
    m_pct
        .dk
        .them_lenh("tao_van_ban", Some(&vb_sai), None, obj(mau))
        .unwrap();
    let ma_loi = |t: &ThietBi| {
        t.dk.voi_ban_dem(|b| b.lenh_loi())
            .unwrap()
            .into_iter()
            .map(|l| (l.lenh.id.unwrap_or_default(), l.ma_loi))
            .collect::<Vec<_>>()
    };
    m_pct
        .cho(CHO_BUOC, |t| {
            t.dk.voi_ban_dem(|b| b.so_lenh_cho()).unwrap() == 0 && t.version(&vb_ok) == 1
        })
        .await;
    assert_eq!(
        ma_loi(&m_pct),
        [(vb_sai.clone(), "khong_du_quyen".to_owned())],
        "thiếu lãnh đạo chỉ đạo ⇒ bị từ chối"
    );
    // Văn bản PCT tạo: giao cho bộ phận trong phạm vi được (bộ phận chủ trì cũ trống).
    buoc().await;
    m_pct
        .dk
        .them_lenh(
            "giao_viec",
            Some(&vb_ok),
            Some(1),
            obj(json!({"bo_phan_chu_tri": bp_a, "bo_phan_phoi_hop": [], "lanh_dao_chi_dao": pct, "y_kien_chi_dao": "",
                       "nguoi_chu_tri": null, "nguoi_phoi_hop": [], "ket_qua_du_kien": ""})),
        )
        .unwrap();
    m_tbp.cho(CHO_BUOC, |t| t.version(&vb_ok) == 2).await;
    assert_eq!(ma_loi(&m_pct).len(), 1, "giao việc của PCT không bị từ chối");
    println!(
        "ĐẠT  phó chủ tịch tạo văn bản (tự chỉ đạo) rồi giao bộ phận trong phạm vi; thiếu chỉ đạo ⇒ khong_du_quyen"
    );

    for t in [m_vt, m_ld, m_tbp, m_cc, m_pct] {
        t.dung().await;
    }
}

/// Tệp đính kèm (TT6 mốc B): gửi lúc trả lời bị mất vẫn chỉ có một tệp; máy có quyền mở đúng từng byte, lần hai từ bản đệm; người ngoài phạm vi
/// không thấy; mất quyền thì nội dung rời máy; xoá tệp thì mọi máy mất tệp.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn tep_dinh_kem_giua_cac_may() {
    let Some(mc) = MayChu::tu_moi_truong() else {
        eprintln!("BỎ QUA: chưa đặt TMYLINK_API_GOC (xem đầu tệp)");
        return;
    };
    let (dv, bp_a, bp_b) = (uuid_moi(), uuid_moi(), uuid_moi());
    let (ld, cc_a, cc_b) = (uuid_moi(), uuid_moi(), uuid_moi());
    mc.thu(
        "/thu/don-vi",
        json!({"v": 1, "don_vi": {"id": dv, "ten": "THỬ tệp đính kèm"},
               "bo_phan": [{"id": bp_a, "ten": "Địa chính"}, {"id": bp_b, "ten": "Văn phòng"}],
               "tai_khoan": [{"id": ld, "ho_ten": "Chủ tịch Giả", "vai_tro": "lanh_dao"},
                             {"id": cc_a, "ho_ten": "Công chức A", "vai_tro": "cong_chuc", "bo_phan": bp_a},
                             {"id": cc_b, "ho_ten": "Công chức B", "vai_tro": "cong_chuc", "bo_phan": bp_b}]}),
    )
    .await;
    let ch = mc.ch.clone();
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &ld).await;
    let chap_chon = ChapChon {
        goc: MangThat::moi(&ch).unwrap(),
        p_truoc: 0.0,
        p_sau: 1e-12,
        p_ws: 0.0,
        hat: Arc::new(AtomicU64::new(7)),
        dem: Arc::default(),
    };
    let dem = chap_chon.dem.clone();
    let mut m_ld = chay("lãnh đạo", chap_chon, ky, &ch, bd, d);
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &cc_a).await;
    let mut m_a = chay("công chức A", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &cc_b).await;
    let mut m_b = chay("công chức B", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    for t in [&mut m_ld, &mut m_a, &mut m_b] {
        t.cho_truc_tuyen().await;
    }
    let vb = uuid_moi();
    m_ld.dk
        .them_lenh(
            "tao_van_ban",
            Some(&vb),
            None,
            obj(json!({"chieu": "den", "trich_yeu": "Văn bản có tệp", "bo_phan_chu_tri": bp_a, "nguoi_chu_tri": cc_a})),
        )
        .unwrap();
    m_ld.cho(CHO_BUOC, |t| t.version(&vb) == 1).await;

    let mut than = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% ".to_vec();
    than.resize(3 * 1024 * 1024 + 77, b'x');
    than.extend_from_slice(b"\ntrailer\n%%EOF\n");
    let id = m_ld.dk.them_tep(&vb, "Báo cáo quý.pdf", &than).unwrap();
    let tep = |t: &ThietBi| t.dk.voi_ban_dem(|b| b.tep_van_ban(&vb)).unwrap();
    m_ld.cho(CHO_BUOC, |t| {
        t.dk.voi_ban_dem(|b| b.ds_tep_gui(None)).unwrap().is_empty()
    })
    .await;
    // Trả lời đầu luôn bị bỏ: hoặc WebSocket báo văn bản đã có tệp (không gửi lại), hoặc gửi lại một lần và nhận `trung`.
    let so_gui = dem.lock().unwrap()[1];
    assert!((1..=2).contains(&so_gui), "gửi {so_gui} lần");
    let ds = tep(&m_ld);
    assert_eq!(
        (ds.len(), ds[0].id.as_str(), ds[0].da_tai),
        (1, id.as_str(), true)
    );

    m_a.cho(CHO_BUOC, |t| tep(t).len() == 1).await;
    let o_a = &tep(&m_a)[0];
    assert_eq!((o_a.ten.as_str(), o_a.da_tai), ("Báo cáo quý.pdf", false));
    assert!(
        m_a.dk.mo_tep(&vb, &id).await.unwrap() == than,
        "nội dung khác bản gốc"
    );
    assert!(tep(&m_a)[0].da_tai);
    assert_eq!(
        m_b.dk.mo_tep(&vb, &id).await.unwrap_err().ma(),
        "attachment.not_found",
        "người ngoài phạm vi"
    );

    // Giao cho bộ phận khác ⇒ nội dung rời máy A.
    let ver = m_ld.version(&vb);
    m_ld.dk
        .them_lenh(
            "giao_viec",
            Some(&vb),
            Some(ver),
            obj(json!({"bo_phan_chu_tri": bp_b, "nguoi_chu_tri": null})),
        )
        .unwrap();
    m_a.cho(CHO_BUOC, |t| t.doc(&vb).is_none()).await;
    assert_eq!(
        m_a.dk.mo_tep(&vb, &id).await.unwrap_err().ma(),
        "attachment.not_found"
    );

    m_ld.dk.them_lenh("xoa_tep", Some(&id), None, Map::new()).unwrap();
    m_ld.cho(CHO_BUOC, |t| tep(t).is_empty()).await;
    assert_eq!(
        m_ld.dk.mo_tep(&vb, &id).await.unwrap_err().ma(),
        "attachment.not_found"
    );
    for t in [m_ld, m_a, m_b] {
        t.dung().await;
    }
}

/// Thùng rác (VB1, ADR-0023): xoá cả lô ở máy A ⇒ văn bản rời máy B và không nằm lại trong bản đệm máy A; khôi phục thì về đủ cả hai máy; hoàn tác xếp
/// ngay sau lệnh xoá không làm mất văn bản; xoá hẳn thì hết trong thùng rác; người không có quyền chỉ thấy danh sách rỗng.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn thung_rac_giua_hai_may() {
    let Some(mc) = MayChu::tu_moi_truong() else {
        eprintln!("BỎ QUA: chưa đặt TMYLINK_API_GOC (xem đầu tệp)");
        return;
    };
    let (dv, bp) = (uuid_moi(), uuid_moi());
    let (ld, cc) = (uuid_moi(), uuid_moi());
    mc.thu(
        "/thu/don-vi",
        json!({"v": 1, "don_vi": {"id": dv, "ten": "THỬ thùng rác"},
               "bo_phan": [{"id": bp, "ten": "Địa chính"}],
               "tai_khoan": [{"id": ld, "ho_ten": "Chủ tịch Giả", "vai_tro": "lanh_dao"},
                             {"id": cc, "ho_ten": "Công chức Giả", "vai_tro": "cong_chuc", "bo_phan": bp}]}),
    )
    .await;
    let ch = mc.ch.clone();
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &ld).await;
    let mut a = chay("lãnh đạo", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    let (d, bd, ky) = kich_hoat_tb(&mc, &dv, &cc).await;
    let mut b = chay("công chức", MangThat::moi(&ch).unwrap(), ky, &ch, bd, d);
    for t in [&mut a, &mut b] {
        t.cho_truc_tuyen().await;
    }
    let vb: Vec<String> = (0..3).map(|_| uuid_moi()).collect();
    let lo = |loai: &str, ds: &[(String, i64)]| -> Vec<LenhMoi> {
        ds.iter()
            .map(|(id, v)| LenhMoi {
                loai: loai.into(),
                id: Some(id.clone()),
                base_version: Some(*v),
                du_lieu: Map::new(),
            })
            .collect()
    };
    let het_hang = |t: &ThietBi| {
        assert!(
            t.dk.voi_ban_dem(|b| b.lenh_loi()).unwrap().is_empty(),
            "có lệnh bị từ chối"
        );
        t.dk.voi_ban_dem(|b| b.lenh_cho()).unwrap().is_empty()
    };
    a.dk.them_nhieu_lenh(
        vb.iter()
            .map(|id| LenhMoi {
                loai: "tao_van_ban".into(),
                id: Some(id.clone()),
                base_version: None,
                du_lieu: obj(
                    json!({"chieu": "den", "trich_yeu": "Văn bản thử", "bo_phan_chu_tri": bp, "nguoi_chu_tri": cc}),
                ),
            })
            .collect(),
    )
    .unwrap();
    for t in [&mut a, &mut b] {
        t.cho(CHO_BUOC, |t| vb.iter().all(|id| t.version(id) == 1)).await;
    }

    // Xoá hai văn bản một lần.
    let xoa: Vec<(String, i64)> = vb.iter().take(2).map(|id| (id.clone(), 1)).collect();
    a.dk.them_nhieu_lenh(lo("xoa_van_ban", &xoa)).unwrap();
    for t in [&mut a, &mut b] {
        t.cho(CHO_BUOC, |t| xoa.iter().all(|(id, _)| t.doc(id).is_none()))
            .await;
        assert!(t.doc(&vb[2]).is_some());
    }
    a.cho(CHO_BUOC, het_hang).await;
    let rac = a.dk.thung_rac().await.unwrap();
    assert_eq!((rac.van_ban.len(), rac.con_nua), (2, false));
    assert!(
        rac.van_ban
            .iter()
            .all(|v| v.xoa_han && v.nguoi_xoa.as_deref() == Some(ld.as_str()))
    );
    assert_eq!(
        b.dk.thung_rac().await.unwrap().van_ban,
        [],
        "công chức không khôi phục được gì ⇒ rỗng"
    );

    // Lịch sử (VB2): văn bản ở thùng rác thì không đọc được; văn bản đang dùng thì đủ.
    assert!(a.dk.lich_su(&vb[0], None).await.is_err());
    let su = b.dk.lich_su(&vb[2], None).await.unwrap();
    assert_eq!(
        (
            su.muc.len(),
            su.con_nua,
            su.muc[0].lenh.as_str(),
            su.muc[0].nguoi.as_str()
        ),
        (1, false, "tao_van_ban", ld.as_str())
    );

    // Khôi phục một, xoá hẳn một.
    let ver = |id: &str| rac.van_ban.iter().find(|v| v.id == id).unwrap().version;
    a.dk.them_nhieu_lenh(lo("khoi_phuc_van_ban", &[(vb[0].clone(), ver(&vb[0]))]))
        .unwrap();
    a.dk.them_nhieu_lenh(lo("xoa_han_van_ban", &[(vb[1].clone(), ver(&vb[1]))]))
        .unwrap();
    for t in [&mut a, &mut b] {
        t.cho(CHO_BUOC, |t| t.doc(&vb[0]).is_some()).await;
    }
    a.cho(CHO_BUOC, het_hang).await;
    assert_eq!(a.dk.thung_rac().await.unwrap().van_ban, []);
    assert!(a.doc(&vb[1]).is_none() && b.doc(&vb[1]).is_none());

    // Hoàn tác bấm ngay: lệnh khôi phục mang phiên bản TRƯỚC khi xoá.
    let truoc = vec![(vb[2].clone(), a.version(&vb[2]))];
    a.dk.them_nhieu_lenh(lo("xoa_van_ban", &truoc)).unwrap();
    a.dk.them_nhieu_lenh(lo("khoi_phuc_van_ban", &truoc)).unwrap();
    a.cho(CHO_BUOC, het_hang).await;
    for t in [&mut a, &mut b] {
        t.cho(CHO_BUOC, |t| t.version(&vb[2]) > truoc[0].1).await;
    }
    a.dk.them_lenh(
        "giao_viec",
        Some(&vb[2]),
        Some(a.version(&vb[2])),
        obj(json!({"han_xu_ly": "2099-01-05", "nguoi_phoi_hop": [ld]})),
    )
    .unwrap();
    a.cho(CHO_BUOC, het_hang).await;
    let su = b.dk.lich_su(&vb[2], None).await.unwrap().muc;
    let mut doi = su[0].doi.clone();
    doi.sort_by(|x, y| x.truong.cmp(&y.truong));
    let cap: Vec<_> = doi
        .iter()
        .map(|d| (d.truong.as_str(), d.cu.clone(), d.moi.clone()))
        .collect();
    assert_eq!(
        cap,
        [
            ("han_xu_ly", vec![], vec!["2099-01-05".to_owned()]),
            ("nguoi_phoi_hop", vec![], vec![ld.clone()])
        ]
    );
    let truoc = b.dk.lich_su(&vb[2], Some(su[0].version)).await.unwrap().muc;
    assert_eq!(truoc[0].lenh, "khoi_phuc_van_ban");
    for t in [a, b] {
        t.dung().await;
    }
}
