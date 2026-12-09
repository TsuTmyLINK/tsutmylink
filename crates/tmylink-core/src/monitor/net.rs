//! Phần mạng của giám sát: client `reqwest` + rustls (aws-lc-rs - KN-0051). Kiểm chứng thư: Windows/Linux dùng kho gốc của hệ điều hành
//! (`rustls-platform-verifier`, tôn trọng CA cơ quan cài vào máy); Android dùng kho gốc Mozilla (`webpki-root-certs`) vì
//! bộ kiểm của hệ điều hành trên Android cần khởi tạo JNI + thành phần Kotlin - và app Android mặc định cũng không tin CA
//! người dùng tự cài, nên hai cách cho cùng kết quả.

use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, SocketAddr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::header::LOCATION;
use reqwest::{Method, StatusCode, Url};

use super::{
    DEFAULT_SLOW_MS, DEFAULT_TIMEOUT_MS, MAX_REDIRECTS, MIN_INTERVAL_MS, Probe, ProbeState, Target, codes,
};
use crate::error::{Error, Result};
use crate::netrange::{IpClass, PrivateAllow, ip_class};

/// Số lượt kiểm chạy đồng thời tối đa của [`check_all`].
const CONCURRENCY: usize = 4;

/// Cấu hình giám sát người dùng chỉnh được.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MonitorConfig {
    /// Ngưỡng "chậm" (mili giây).
    pub slow_ms: u64,
    /// Thời gian chờ tối đa một lượt (gồm chuyển hướng), kẹp 1-60 giây.
    pub timeout_ms: u64,
}

impl Default for MonitorConfig {
    fn default() -> Self {
        Self {
            slow_ms: DEFAULT_SLOW_MS,
            timeout_ms: DEFAULT_TIMEOUT_MS,
        }
    }
}

/// Chính sách an toàn - chỉ kiểm thử trong crate được nới (máy chủ giả chạy `http` trên 127.0.0.1).
#[derive(Debug, Clone, Copy)]
struct Policy {
    https_only: bool,
    allow_loopback: bool,
    min_interval: Duration,
}

impl Policy {
    const STRICT: Self = Self {
        https_only: true,
        allow_loopback: false,
        min_interval: Duration::from_millis(MIN_INTERVAL_MS.unsigned_abs()),
    };
}

struct Inner {
    client: reqwest::Client,
    private_clients: Mutex<HashMap<String, reqwest::Client>>,
    cfg: MonitorConfig,
    policy: Policy,
    last: Mutex<HashMap<String, Instant>>,
}

/// Bộ giám sát. Rẻ khi sao chép (dùng chung client + bộ đếm tần suất).
#[derive(Clone)]
pub struct Monitor(Arc<Inner>);

impl std::fmt::Debug for Monitor {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Monitor")
            .field("cfg", &self.0.cfg)
            .finish_non_exhaustive()
    }
}

/// User-Agent chung của mọi yêu cầu giám sát: không số phiên bản, không URL (ADR-0007 mục 2 điều 5).
pub const USER_AGENT: &str = "TsuMIND/tmylink";

/// Địa chỉ bị chặn khi không có quyền địa chỉ riêng: mọi thứ không phải công khai ([`crate::netrange::ip_class`]).
/// Loopback chỉ được khi `allow_loopback` (kiểm thử).
#[must_use]
pub fn is_blocked_ip(ip: IpAddr, allow_loopback: bool) -> bool {
    ip_class(ip, allow_loopback) != IpClass::Public
}

/// Địa chỉ được kết nối với tập quyền `allow` (tên `host` là tên đang phân giải/viết trong URL).
fn ip_allowed(host: &str, ip: IpAddr, allow: &PrivateAllow, allow_loopback: bool) -> bool {
    match ip_class(ip, allow_loopback) {
        IpClass::Public => true,
        IpClass::Private => allow.permits(host, ip),
        IpClass::Forbidden => false,
    }
}

#[derive(Debug)]
struct BlockedAddress;

impl std::fmt::Display for BlockedAddress {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(codes::BLOCKED_ADDRESS)
    }
}

impl std::error::Error for BlockedAddress {}

/// Bộ phân giải bỏ mọi địa chỉ không được phép (chặn đổi DNS trỏ tên miền khai báo về máy nội bộ/siêu dữ liệu). Mỗi
/// client có tập quyền địa chỉ riêng cố định; client mặc định không có quyền nào.
struct GuardedResolver {
    allow_loopback: bool,
    allow: Arc<PrivateAllow>,
}

impl Resolve for GuardedResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = name.as_str().to_owned();
        let loopback = self.allow_loopback;
        let allow = Arc::clone(&self.allow);
        Box::pin(async move {
            let found: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0)).await?.collect();
            let ok: Vec<SocketAddr> = found
                .into_iter()
                .filter(|a| ip_allowed(&host, a.ip(), &allow, loopback))
                .collect();
            if ok.is_empty() {
                return Err(Box::new(BlockedAddress) as Box<dyn std::error::Error + Send + Sync>);
            }
            Ok(Box::new(ok.into_iter()) as Addrs)
        })
    }
}

/// Ngày hết hạn (mili giây Unix) của chứng thư X.509 dạng DER.
#[must_use]
pub fn cert_not_after_ms(der: &[u8]) -> Option<i64> {
    let (_, cert) = x509_parser::parse_x509_certificate(der).ok()?;
    cert.validity().not_after.timestamp().checked_mul(1000)
}

impl Monitor {
    /// Tạo bộ giám sát với chính sách an toàn mặc định.
    pub fn new(cfg: MonitorConfig) -> Result<Self> {
        Self::with_policy(cfg, Policy::STRICT)
    }

    fn with_policy(cfg: MonitorConfig, policy: Policy) -> Result<Self> {
        ensure_crypto_provider();
        let timeout = Duration::from_millis(cfg.timeout_ms.clamp(1000, 60_000));
        let cfg = MonitorConfig {
            timeout_ms: u64::try_from(timeout.as_millis()).unwrap_or(DEFAULT_TIMEOUT_MS),
            ..cfg
        };
        let client = build_client(&cfg, policy, PrivateAllow::default())?;
        Ok(Self(Arc::new(Inner {
            client,
            private_clients: Mutex::new(HashMap::new()),
            cfg,
            policy,
            last: Mutex::new(HashMap::new()),
        })))
    }

    /// Client cho tập quyền địa chỉ riêng của một đích (dùng lại theo khoá; mặc định là client không quyền).
    fn client_for(&self, allow: &PrivateAllow) -> std::result::Result<reqwest::Client, &'static str> {
        if allow.is_empty() {
            return Ok(self.0.client.clone());
        }
        let mut cache = self.0.private_clients.lock().map_err(|_| codes::REQUEST)?;
        let key = allow.key();
        if let Some(c) = cache.get(&key) {
            return Ok(c.clone());
        }
        let c = build_client(&self.0.cfg, self.0.policy, allow.clone()).map_err(|_| codes::REQUEST)?;
        // Số tập quyền nhỏ (theo gói); giới hạn để không phình bộ nhớ nếu dữ liệu lạ.
        if cache.len() >= 64 {
            cache.clear();
        }
        cache.insert(key, c.clone());
        Ok(c)
    }

    /// Kiểm một hệ thống. Không bao giờ lỗi: mọi thất bại thành `Probe { state: Down, error: Some(mã) }`.
    /// `now_ms` là giờ ghi vào kết quả (giờ của kho, để lịch sử và lịch kiểm cùng một nguồn giờ).
    pub async fn probe(&self, t: &Target, now_ms: i64) -> Probe {
        let start = Instant::now();
        let mut probe = Probe {
            system_id: t.system_id.clone(),
            checked_ms: now_ms,
            state: ProbeState::Down,
            http_status: None,
            latency_ms: 0,
            cert_expires_ms: None,
            error: None,
        };
        if !self.take_slot(&t.system_id, start) {
            probe.error = Some(codes::RATE_LIMITED.to_owned());
            return probe;
        }
        let budget = Duration::from_millis(self.0.cfg.timeout_ms);
        let outcome = tokio::time::timeout(budget, self.follow(t, &mut probe)).await;
        probe.latency_ms = u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX);
        match outcome {
            Err(_) => probe.error = Some(codes::TIMEOUT.to_owned()),
            Ok(Err(code)) => probe.error = Some(code.to_owned()),
            Ok(Ok(status)) => {
                // 405/501: máy chủ đã trả lời nhưng không nhận `HEAD` ⇒ mở được (không thử `GET`).
                let head_refused = matches!(
                    status,
                    StatusCode::METHOD_NOT_ALLOWED | StatusCode::NOT_IMPLEMENTED
                );
                probe.state = if status.is_server_error() && !head_refused {
                    probe.error = Some(codes::SERVER_ERROR.to_owned());
                    ProbeState::Down
                } else if probe.latency_ms > self.0.cfg.slow_ms {
                    ProbeState::Slow
                } else {
                    ProbeState::Up
                };
            }
        }
        probe
    }

    /// Giữ chỗ tần suất: `false` nếu hệ thống vừa được kiểm trong khoảng tối thiểu.
    fn take_slot(&self, id: &str, now: Instant) -> bool {
        let Ok(mut last) = self.0.last.lock() else {
            return false;
        };
        if let Some(prev) = last.get(id)
            && now.duration_since(*prev) < self.0.policy.min_interval
        {
            return false;
        }
        last.insert(id.to_owned(), now);
        true
    }

    /// Gửi `HEAD` và theo chuyển hướng hợp lệ; trả mã HTTP cuối, điền `http_status` + `cert_expires_ms`.
    async fn follow(&self, t: &Target, probe: &mut Probe) -> std::result::Result<StatusCode, &'static str> {
        let mut url = Url::parse(&t.url).map_err(|_| codes::BAD_URL)?;
        let mut allowed: HashSet<String> = t.hosts.iter().map(|h| h.to_ascii_lowercase()).collect();
        allowed.insert(url.host_str().ok_or(codes::BAD_URL)?.to_ascii_lowercase());
        let mut allow = PrivateAllow::from_entries(&t.private);
        self.check_url(&url, &allowed, &allow).map_err(|e| {
            if e == codes::REDIRECT_BLOCKED {
                codes::BAD_URL
            } else {
                e
            }
        })?;
        for hop in 0..=MAX_REDIRECTS {
            let client = self.client_for(&allow)?;
            let resp = client
                .request(Method::HEAD, url.clone())
                .send()
                .await
                .map_err(|e| classify(&e))?;
            // Đã chạm địa chỉ công khai (hoặc không biết địa chỉ) ⇒ bỏ quyền địa chỉ riêng cho các bước sau: chuyển hướng
            // không được đi từ công khai vào mạng nội bộ (ADR-0007 mục 2 điều 4).
            if !allow.is_empty() && !hop_was_private(resp.remote_addr(), self.0.policy.allow_loopback) {
                allow = PrivateAllow::default();
            }
            let status = resp.status();
            probe.http_status = Some(status.as_u16());
            probe.cert_expires_ms = resp
                .extensions()
                .get::<reqwest::tls::TlsInfo>()
                .and_then(reqwest::tls::TlsInfo::peer_certificate)
                .and_then(cert_not_after_ms);
            let location = resp
                .headers()
                .get(LOCATION)
                .and_then(|v| v.to_str().ok())
                .map(str::to_owned);
            // Không đọc thân: bỏ phản hồi để đóng luồng.
            drop(resp);
            let Some(loc) = location.filter(|_| status.is_redirection()) else {
                return Ok(status);
            };
            if hop == MAX_REDIRECTS {
                return Err(codes::TOO_MANY_REDIRECTS);
            }
            url = url.join(&loc).map_err(|_| codes::REDIRECT_BLOCKED)?;
            self.check_url(&url, &allowed, &allow)?;
        }
        Err(codes::TOO_MANY_REDIRECTS)
    }

    fn check_url(
        &self,
        url: &Url,
        allowed: &HashSet<String>,
        allow: &PrivateAllow,
    ) -> std::result::Result<(), &'static str> {
        let scheme_ok = url.scheme() == "https" || (!self.0.policy.https_only && url.scheme() == "http");
        if !scheme_ok || !url.username().is_empty() || url.password().is_some() {
            return Err(codes::REDIRECT_BLOCKED);
        }
        let host = url
            .host_str()
            .ok_or(codes::REDIRECT_BLOCKED)?
            .to_ascii_lowercase();
        if !allowed.contains(&host) {
            return Err(codes::REDIRECT_BLOCKED);
        }
        // Địa chỉ IP viết thẳng không qua bộ phân giải - kiểm ở đây.
        let ip = match url.host() {
            Some(url::Host::Ipv4(v4)) => Some(IpAddr::V4(v4)),
            Some(url::Host::Ipv6(v6)) => Some(IpAddr::V6(v6)),
            _ => None,
        };
        if ip.is_some_and(|ip| !ip_allowed(&host, ip, allow, self.0.policy.allow_loopback)) {
            return Err(codes::BLOCKED_ADDRESS);
        }
        Ok(())
    }
}

/// Bước vừa rồi kết nối tới địa chỉ riêng? Không biết địa chỉ ⇒ coi như công khai (an toàn: bỏ quyền địa chỉ riêng).
fn hop_was_private(remote: Option<SocketAddr>, allow_loopback: bool) -> bool {
    remote.is_some_and(|a| ip_class(a.ip(), allow_loopback) == IpClass::Private)
}

/// Nhà cung cấp mật mã cho rustls: `aws-lc-rs` (cùng thư viện tsulink dùng - không mang hai thư viện mật mã). Từ rustls
/// 0.23.48, `X25519MLKEM768` (hậu lượng tử) đứng đầu nhóm trao đổi khoá theo mặc định - tính năng `prefer-post-quantum` đã lỗi
/// thời nên không bật; test `crypto_provider_uu_tien_hau_luong_tu` giữ thứ tự này. KN-0051: `ring` bị rustls 0.23.48 đánh dấu lỗi thời.
pub(crate) fn crypto_provider() -> rustls::crypto::CryptoProvider {
    rustls::crypto::aws_lc_rs::default_provider()
}

/// Cài nhà cung cấp mật mã mặc định cho rustls (giám sát + kiểm bản kê dùng chung).
pub(crate) fn ensure_crypto_provider() {
    // Nhiều thành phần cùng gọi là bình thường: lần sau trả lỗi "đã cài" - bỏ qua.
    let _ = crypto_provider().install_default();
}

fn build_client(cfg: &MonitorConfig, policy: Policy, allow: PrivateAllow) -> Result<reqwest::Client> {
    let timeout = Duration::from_millis(cfg.timeout_ms);
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = builder.tls_certs_only(mozilla_roots());
    builder
        .redirect(reqwest::redirect::Policy::none())
        .https_only(policy.https_only)
        .tls_info(true)
        .no_proxy()
        .dns_resolver(GuardedResolver {
            allow_loopback: policy.allow_loopback,
            allow: Arc::new(allow),
        })
        .user_agent(USER_AGENT)
        .connect_timeout(timeout.min(Duration::from_secs(10)))
        .timeout(timeout)
        .pool_max_idle_per_host(1)
        .build()
        .map_err(|_| Error::InvalidChange("monitor client"))
}

/// Kho gốc Mozilla (chỉ chứng thư gốc cho TLS máy chủ) dạng `reqwest::Certificate`. Mục hỏng (không thể với dữ liệu
/// đóng gói sẵn) bị bỏ qua thay vì làm hỏng cả client.
#[cfg(any(target_os = "android", test))]
pub(crate) fn mozilla_roots() -> Vec<reqwest::Certificate> {
    webpki_root_certs::TLS_SERVER_ROOT_CERTS
        .iter()
        .filter_map(|c| reqwest::Certificate::from_der(c.as_ref()).ok())
        .collect()
}

fn classify(e: &reqwest::Error) -> &'static str {
    let mut src: Option<&(dyn std::error::Error + 'static)> = Some(e);
    while let Some(s) = src {
        if s.is::<BlockedAddress>() {
            return codes::BLOCKED_ADDRESS;
        }
        src = s.source();
    }
    if e.is_timeout() {
        codes::TIMEOUT
    } else if e.is_connect() {
        codes::CONNECT
    } else {
        codes::REQUEST
    }
}

/// Kiểm nhiều hệ thống, tối đa 4 lượt đồng thời; kết quả theo thứ tự đầu vào.
pub async fn check_all(monitor: &Monitor, targets: Vec<Target>, now_ms: i64) -> Vec<Probe> {
    let mut out = Vec::with_capacity(targets.len());
    for chunk in targets.chunks(CONCURRENCY) {
        let mut set = tokio::task::JoinSet::new();
        for (i, t) in chunk.iter().cloned().enumerate() {
            let m = monitor.clone();
            set.spawn(async move { (i, m.probe(&t, now_ms).await) });
        }
        let mut part: Vec<(usize, Probe)> = Vec::with_capacity(chunk.len());
        while let Some(r) = set.join_next().await {
            if let Ok(x) = r {
                part.push(x);
            }
        }
        part.sort_by_key(|(i, _)| *i);
        out.extend(part.into_iter().map(|(_, p)| p));
    }
    out
}

#[cfg(test)]
mod tests;
