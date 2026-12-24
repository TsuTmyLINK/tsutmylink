//! Lớp mạng: trait [`Mang`] (để test thay bằng mạng giả/mạng chập chờn) và bản thật [`MangThat`] - HTTPS qua `reqwest`,
//! WebSocket qua `tokio-tungstenite` trên TLS tự dựng bằng `tokio-rustls`. Cả hai dùng CÙNG kho gốc Mozilla
//! (`webpki-root-certs`) trên mọi nền tảng: không phụ thuộc kho chứng thư hệ điều hành (proxy chặn TLS của máy văn phòng
//! không chen được vào), không cần JNI trên Android. Không theo chuyển hướng, không proxy, trần cỡ thân [`TRAN_THAN`].

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio_tungstenite::WebSocketStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::protocol::WebSocketConfig;
use tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode;
use tokio_tungstenite::tungstenite::{Error as WsLoi, Message};

use crate::loi::{KetQua, Loi};
use crate::thong_diep::{TRAN_THAN, doc_loi};

/// Phản hồi HTTP đã đọc trọn (≤ [`TRAN_THAN`]).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PhanHoi {
    /// Mã HTTP.
    pub trang_thai: u16,
    /// Thân.
    pub than: Vec<u8>,
    /// `Retry-After` (giây) khi có.
    pub cho_giay: Option<u64>,
}

impl PhanHoi {
    /// Đổi phản hồi không phải 2xx thành lỗi có mã `loi`.
    #[must_use]
    pub fn thanh_loi(&self) -> Loi {
        let than = doc_loi(&self.than);
        if self.trang_thai == 401 && than.as_ref().is_some_and(|t| t.loi == "thu_hoi") {
            return Loi::ThuHoi;
        }
        Loi::MayChu {
            trang_thai: self.trang_thai,
            loi: than.map(|t| t.loi).unwrap_or_default(),
            cho_giay: self.cho_giay,
        }
    }
}

/// Sự kiện nhận từ WebSocket.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SuKienWs {
    /// Khung văn bản.
    VanBan(String),
    /// Kết nối đóng (mã đóng nếu có).
    Dong(Option<u16>),
}

/// Một kết nối WebSocket đã xác thực.
pub trait KenhWs: Send {
    /// Chờ sự kiện kế (huỷ được an toàn - dùng trong `select!`).
    fn nhan(&mut self) -> impl Future<Output = KetQua<SuKienWs>> + Send;
    /// Gửi khung văn bản (`"ping"`).
    fn gui(&mut self, van_ban: &str) -> impl Future<Output = KetQua<()>> + Send;
    /// Đóng bình thường (1000).
    fn dong(&mut self) -> impl Future<Output = ()> + Send;
}

/// Đường mạng tới API đơn vị.
pub trait Mang: Send + Sync {
    /// Kiểu kết nối WebSocket.
    type Ws: KenhWs;
    /// `GET` (`than == None`) hoặc `POST` JSON tới `duong` (bắt đầu bằng `/`), kèm Bearer nếu có phiên.
    fn gui(
        &self,
        duong: &str,
        phien: Option<&str>,
        than: Option<Vec<u8>>,
    ) -> impl Future<Output = KetQua<PhanHoi>> + Send;
    /// `PUT` nội dung tệp với tiêu đề kèm theo (dong-bo.md mục 6). Không có hạn "mạng im": máy chủ chỉ trả lời sau khi nhận và kiểm xong.
    fn gui_tep(
        &self,
        duong: &str,
        phien: &str,
        dau: Vec<(&'static str, String)>,
        than: Vec<u8>,
    ) -> impl Future<Output = KetQua<PhanHoi>> + Send;
    /// `GET` nội dung tệp; thân dài hơn `co` ⇒ [`crate::loi::SaiThongDiep::QuaLon`].
    fn tai_tep(&self, duong: &str, phien: &str, co: usize) -> impl Future<Output = KetQua<PhanHoi>> + Send;
    /// Mở WebSocket `duong` với `Authorization: Bearer` trên yêu cầu nâng cấp. Máy chủ từ chối nâng cấp ⇒
    /// [`PhanHoi::thanh_loi`] của phản hồi đó.
    fn mo_ws(&self, duong: &str, phien: &str) -> impl Future<Output = KetQua<Self::Ws>> + Send;
}

/// Cấu hình máy chủ.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CauHinh {
    /// Gốc API, vd. `https://api-tmylink.tsumind.com` (không `/` cuối, không đường dẫn).
    pub goc: String,
    /// Miền đưa vào chuỗi ký phiên (đúng `TEN_MIEN` của môi trường).
    pub mien: String,
    /// CHỈ cho test với máy chủ local: cho phép `http://127.0.0.1`/`http://localhost`. App không bao giờ bật.
    pub cho_phep_http_cuc_bo: bool,
}

impl CauHinh {
    /// Production.
    #[must_use]
    pub fn production() -> Self {
        Self {
            goc: "https://api-tmylink.tsumind.com".into(),
            mien: "api-tmylink.tsumind.com".into(),
            cho_phep_http_cuc_bo: false,
        }
    }

    /// Staging (chỉ dữ liệu giả).
    #[must_use]
    pub fn staging() -> Self {
        Self {
            goc: "https://api-thu-tmylink.tsumind.com".into(),
            mien: "api-thu-tmylink.tsumind.com".into(),
            cho_phep_http_cuc_bo: false,
        }
    }
}

trait Luong: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Luong for T {}

/// Kết nối WebSocket thật.
pub struct WsThat(WebSocketStream<Pin<Box<dyn Luong>>>);

impl std::fmt::Debug for WsThat {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("WsThat")
    }
}

impl KenhWs for WsThat {
    async fn nhan(&mut self) -> KetQua<SuKienWs> {
        loop {
            match self.0.next().await {
                None | Some(Err(WsLoi::ConnectionClosed | WsLoi::AlreadyClosed)) => {
                    return Ok(SuKienWs::Dong(None));
                }
                Some(Ok(Message::Text(t))) => return Ok(SuKienWs::VanBan(t.as_str().to_owned())),
                Some(Ok(Message::Close(c))) => return Ok(SuKienWs::Dong(c.map(|c| u16::from(c.code)))),
                // Ping/pong khung điều khiển do tungstenite tự trả; khung nhị phân không thuộc giao thức ⇒ bỏ qua.
                Some(Ok(_)) => {}
                Some(Err(e)) => return Err(Loi::Mang(format!("ws: {e}"))),
            }
        }
    }

    async fn gui(&mut self, van_ban: &str) -> KetQua<()> {
        self.0
            .send(Message::text(van_ban))
            .await
            .map_err(|e| Loi::Mang(format!("ws gửi: {e}")))
    }

    async fn dong(&mut self) {
        let khung = tokio_tungstenite::tungstenite::protocol::CloseFrame {
            code: CloseCode::Normal,
            reason: "".into(),
        };
        let _ = tokio::time::timeout(Duration::from_secs(2), self.0.close(Some(khung))).await;
    }
}

/// Mạng thật.
#[derive(Debug, Clone)]
pub struct MangThat {
    goc: reqwest::Url,
    http: reqwest::Client,
    http_gui: reqwest::Client,
    http_tai: reqwest::Client,
    tls: Arc<rustls::ClientConfig>,
}

fn kho_goc() -> rustls::RootCertStore {
    let mut k = rustls::RootCertStore::empty();
    for c in webpki_root_certs::TLS_SERVER_ROOT_CERTS {
        // Mục hỏng (không thể với dữ liệu đóng gói sẵn) bị bỏ qua thay vì làm hỏng cả client.
        let _ = k.add(c.clone());
    }
    k
}

impl MangThat {
    /// Dựng client theo cấu hình: `goc` phải là `https://<miền>` (hoặc `http://127.0.0.1|localhost[:cổng]` khi
    /// `cho_phep_http_cuc_bo`).
    pub fn moi(ch: &CauHinh) -> KetQua<Self> {
        let goc = reqwest::Url::parse(&ch.goc).map_err(|_| Loi::CauHinh("goc"))?;
        let cuc_bo = matches!(goc.host_str(), Some("127.0.0.1" | "localhost"));
        let dung_scheme =
            goc.scheme() == "https" || (ch.cho_phep_http_cuc_bo && cuc_bo && goc.scheme() == "http");
        if !dung_scheme
            || goc.path() != "/"
            || goc.query().is_some()
            || !goc.username().is_empty()
            || goc.password().is_some()
        {
            return Err(Loi::CauHinh("goc phải là https://<miền>"));
        }
        let nha_cung_cap = Arc::new(rustls::crypto::aws_lc_rs::default_provider());
        let tls = rustls::ClientConfig::builder_with_provider(nha_cung_cap)
            .with_safe_default_protocol_versions()
            .map_err(|_| Loi::CauHinh("tls"))?
            .with_root_certificates(kho_goc())
            .with_no_client_auth();
        let goc_chung: Vec<reqwest::Certificate> = webpki_root_certs::TLS_SERVER_ROOT_CERTS
            .iter()
            .filter_map(|c| reqwest::Certificate::from_der(c.as_ref()).ok())
            .collect();
        // reqwest dựng TLS bằng nhà cung cấp mặc định của tiến trình; cài nếu chưa có (lần sau trả "đã cài" - bỏ qua).
        let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();
        let chung = || {
            reqwest::Client::builder()
                .tls_certs_only(goc_chung.clone())
                .redirect(reqwest::redirect::Policy::none())
                .https_only(!ch.cho_phep_http_cuc_bo)
                .no_proxy()
                .user_agent(concat!("TsuTmyLINK-sync/", env!("CARGO_PKG_VERSION")))
                .connect_timeout(Duration::from_secs(10))
        };
        let http = chung()
            // Hạn theo lần đọc (mạng im 30 giây ⇒ lỗi), không theo cả yêu cầu: trang ảnh chụp vài MiB trên 3G yếu phải tải
            // xong được. Trần tổng 5 phút chặn máy chủ nhỏ giọt vô hạn.
            .read_timeout(Duration::from_secs(30))
            .timeout(Duration::from_mins(5))
            .build()
            .map_err(|_| Loi::CauHinh("http"))?;
        // Gửi tệp: máy chủ có thể giữ yêu cầu 2 phút chờ lượt + 5 phút nhận + ghi R2 mà chưa trả byte nào ⇒ chỉ có hạn tổng; kết nối chết
        // lặng do keepalive TCP phát hiện. Tải xuống: byte đầu tới trong 30 giây (hạn mở R2) nên im 60 giây là hỏng.
        let tep = || {
            chung()
                .tcp_keepalive(Duration::from_secs(20))
                .timeout(Duration::from_mins(11))
        };
        let http_gui = tep().build().map_err(|_| Loi::CauHinh("http"))?;
        let http_tai = tep()
            .read_timeout(Duration::from_secs(60))
            .build()
            .map_err(|_| Loi::CauHinh("http"))?;
        Ok(Self {
            goc,
            http,
            http_gui,
            http_tai,
            tls: Arc::new(tls),
        })
    }

    fn url(&self, duong: &str) -> KetQua<reqwest::Url> {
        if !duong.starts_with("/v1/") {
            return Err(Loi::CauHinh("duong"));
        }
        self.goc.join(duong).map_err(|_| Loi::CauHinh("duong"))
    }
}

fn loi_mang(e: &reqwest::Error) -> Loi {
    let loai = if e.is_timeout() {
        "het_gio"
    } else if e.is_connect() {
        "ket_noi"
    } else {
        "khac"
    };
    Loi::Mang(loai.into())
}

/// Gửi yêu cầu và đọc trọn thân, tối đa `toi_da` byte.
async fn doc_phan_hoi(yc: reqwest::RequestBuilder, toi_da: usize) -> KetQua<PhanHoi> {
    let mut r = yc.send().await.map_err(|e| loi_mang(&e))?;
    let trang_thai = r.status().as_u16();
    let cho_giay = r
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse().ok());
    if r.content_length().is_some_and(|n| n > toi_da as u64) {
        return Err(Loi::ThongDiep(crate::loi::SaiThongDiep::QuaLon));
    }
    let mut than = Vec::new();
    while let Some(c) = r.chunk().await.map_err(|e| loi_mang(&e))? {
        if than.len() + c.len() > toi_da {
            return Err(Loi::ThongDiep(crate::loi::SaiThongDiep::QuaLon));
        }
        than.extend_from_slice(&c);
    }
    Ok(PhanHoi {
        trang_thai,
        than,
        cho_giay,
    })
}

impl Mang for MangThat {
    type Ws = WsThat;

    async fn gui(&self, duong: &str, phien: Option<&str>, than: Option<Vec<u8>>) -> KetQua<PhanHoi> {
        let url = self.url(duong)?;
        let mut yc = match than {
            None => self.http.get(url),
            Some(t) => self
                .http
                .post(url)
                .header("content-type", "application/json")
                .body(t),
        };
        if let Some(p) = phien {
            yc = yc.bearer_auth(p);
        }
        doc_phan_hoi(yc, TRAN_THAN).await
    }

    async fn gui_tep(
        &self,
        duong: &str,
        phien: &str,
        dau: Vec<(&'static str, String)>,
        than: Vec<u8>,
    ) -> KetQua<PhanHoi> {
        let mut yc = self
            .http_gui
            .put(self.url(duong)?)
            .header("content-type", "application/octet-stream")
            .bearer_auth(phien)
            .body(than);
        for (k, v) in dau {
            yc = yc.header(k, v);
        }
        doc_phan_hoi(yc, TRAN_THAN).await
    }

    async fn tai_tep(&self, duong: &str, phien: &str, co: usize) -> KetQua<PhanHoi> {
        // Thân lỗi JSON có thể dài hơn một tệp rất nhỏ.
        doc_phan_hoi(
            self.http_tai.get(self.url(duong)?).bearer_auth(phien),
            co.max(4096),
        )
        .await
    }

    async fn mo_ws(&self, duong: &str, phien: &str) -> KetQua<WsThat> {
        let mut url = self.url(duong)?;
        let tls = url.scheme() == "https";
        let _ = url.set_scheme(if tls { "wss" } else { "ws" });
        let host = url.host_str().ok_or(Loi::CauHinh("goc"))?.to_owned();
        let cong = url.port_or_known_default().ok_or(Loi::CauHinh("goc"))?;
        let mut yc = url
            .as_str()
            .into_client_request()
            .map_err(|_| Loi::CauHinh("ws"))?;
        let gia_tri = format!("Bearer {phien}")
            .parse()
            .map_err(|_| Loi::CauHinh("phien"))?;
        yc.headers_mut().insert("authorization", gia_tri);
        let tcp = tokio::time::timeout(Duration::from_secs(10), TcpStream::connect((host.as_str(), cong)))
            .await
            .map_err(|_| Loi::Mang("het_gio".into()))?
            .map_err(|_| Loi::Mang("ket_noi".into()))?;
        let _ = tcp.set_nodelay(true);
        let luong: Pin<Box<dyn Luong>> = if tls {
            let ten = rustls::pki_types::ServerName::try_from(host).map_err(|_| Loi::CauHinh("goc"))?;
            let bat_tay = tokio_rustls::TlsConnector::from(self.tls.clone()).connect(ten, tcp);
            // Mạng nuốt gói sau khi TCP đã nối (cổng Wi-Fi, tường lửa) ⇒ không hạn chờ là treo tới khi mở lại app.
            let s = tokio::time::timeout(Duration::from_secs(15), bat_tay)
                .await
                .map_err(|_| Loi::Mang("het_gio".into()))?
                .map_err(|_| Loi::Mang("tls".into()))?;
            Box::pin(s)
        } else {
            Box::pin(tcp)
        };
        let mut cfg = WebSocketConfig::default();
        cfg.max_message_size = Some(TRAN_THAN);
        cfg.max_frame_size = Some(TRAN_THAN);
        let bat_tay = tokio_tungstenite::client_async_with_config(yc, luong, Some(cfg));
        match tokio::time::timeout(Duration::from_secs(15), bat_tay).await {
            Err(_) => Err(Loi::Mang("het_gio".into())),
            Ok(Ok((ws, _))) => Ok(WsThat(ws)),
            Ok(Err(WsLoi::Http(r))) => {
                let ph = PhanHoi {
                    trang_thai: r.status().as_u16(),
                    than: r.body().clone().unwrap_or_default(),
                    cho_giay: None,
                };
                Err(ph.thanh_loi())
            }
            Ok(Err(e)) => Err(Loi::Mang(format!("ws bắt tay: {e}"))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chi_nhan_goc_https_hoac_http_cuc_bo_khi_bat() {
        assert!(MangThat::moi(&CauHinh::production()).is_ok());
        let ch = |goc: &str, cuc_bo| CauHinh {
            goc: goc.into(),
            mien: "x".into(),
            cho_phep_http_cuc_bo: cuc_bo,
        };
        for sai in [
            "http://api-tmylink.tsumind.com",
            "https://a.b/duong",
            "https://u:p@a.b",
            "https://a.b/?q=1",
            "ftp://a.b",
            "rác",
        ] {
            assert!(MangThat::moi(&ch(sai, false)).is_err(), "{sai}");
        }
        assert!(MangThat::moi(&ch("http://127.0.0.1:8787", false)).is_err());
        assert!(MangThat::moi(&ch("http://127.0.0.1:8787", true)).is_ok());
        assert!(
            MangThat::moi(&ch("http://10.0.0.1:8787", true)).is_err(),
            "chỉ loopback"
        );
        let m = MangThat::moi(&CauHinh::production()).unwrap();
        assert!(m.url("/thu/don-vi").is_err(), "lõi chỉ gọi /v1/*");
        assert_eq!(
            m.url("/v1/thay-doi?tu=3").unwrap().as_str(),
            "https://api-tmylink.tsumind.com/v1/thay-doi?tu=3"
        );
    }

    /// Máy chủ nhận kết nối TCP rồi im lặng ở bước TLS ⇒ hết hạn chờ, không treo.
    #[tokio::test]
    async fn bat_tay_tls_im_lang_thi_het_gio() {
        let may = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let cong = may.local_addr().unwrap().port();
        let mang = MangThat::moi(&CauHinh {
            goc: format!("https://127.0.0.1:{cong}"),
            mien: "x".into(),
            cho_phep_http_cuc_bo: false,
        })
        .unwrap();
        let giu = tokio::spawn(async move {
            let (s, _) = may.accept().await.unwrap();
            // Từ đây đồng hồ giả tự nhảy khi không còn việc.
            tokio::time::pause();
            std::future::pending::<()>().await;
            drop(s);
        });
        let r = tokio::time::timeout(Duration::from_secs(60), mang.mo_ws("/v1/ws?tu=0", "p")).await;
        assert!(matches!(r, Ok(Err(Loi::Mang(ref m))) if m == "het_gio"));
        giu.abort();
    }

    #[test]
    fn phan_hoi_401_thu_hoi_thanh_loi_thu_hoi() {
        let ph = PhanHoi {
            trang_thai: 401,
            than: br#"{"v":1,"loi":"thu_hoi","xoa_ban_dem":true}"#.to_vec(),
            cho_giay: None,
        };
        assert!(matches!(ph.thanh_loi(), Loi::ThuHoi));
        let ph = PhanHoi {
            trang_thai: 429,
            than: br#"{"v":1,"loi":"qua_nhieu"}"#.to_vec(),
            cho_giay: Some(7),
        };
        assert!(matches!(
            ph.thanh_loi(),
            Loi::MayChu {
                trang_thai: 429,
                cho_giay: Some(7),
                ..
            }
        ));
    }
}
