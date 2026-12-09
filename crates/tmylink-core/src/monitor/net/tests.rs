//! Kiểm thử giám sát với máy chủ giả `wiremock` (http trên 127.0.0.1 - chỉ chính sách kiểm thử được nới).
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::time::Duration;

use wiremock::matchers::{method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

use super::*;

const TEST: Policy = Policy {
    https_only: false,
    allow_loopback: true,
    min_interval: Duration::ZERO,
};

fn monitor(cfg: MonitorConfig) -> Monitor {
    Monitor::with_policy(cfg, TEST).unwrap()
}

fn target(id: &str, url: String, hosts: &[&str]) -> Target {
    Target {
        system_id: id.to_owned(),
        url,
        hosts: hosts.iter().map(|h| (*h).to_owned()).collect(),
        private: Vec::new(),
    }
}

async fn server_with(m: Mock) -> MockServer {
    let s = MockServer::start().await;
    m.mount(&s).await;
    s
}

#[tokio::test]
async fn up_with_head_only_and_no_credentials() {
    let s = server_with(
        Mock::given(method("HEAD"))
            .and(path("/"))
            .respond_with(ResponseTemplate::new(200)),
    )
    .await;
    let p = monitor(MonitorConfig::default())
        .probe(&target("a", format!("{}/", s.uri()), &[]), 42)
        .await;
    assert_eq!(p.state, ProbeState::Up, "{p:?}");
    assert_eq!(p.http_status, Some(200));
    assert_eq!(p.checked_ms, 42);
    assert_eq!(p.error, None);
    assert_eq!(p.cert_expires_ms, None);
    let reqs = s.received_requests().await.unwrap();
    assert_eq!(reqs.len(), 1);
    let r = &reqs[0];
    assert_eq!(r.method.as_str(), "HEAD");
    assert!(r.headers.get("cookie").is_none());
    assert!(r.headers.get("authorization").is_none());
    let ua = r.headers.get("user-agent").unwrap().to_str().unwrap();
    assert_eq!(ua, "TsuMIND/tmylink");
    // Đúng tập header tối thiểu: không định danh, không ngôn ngữ, không proxy.
    for h in [
        "cookie",
        "authorization",
        "accept-language",
        "proxy-authorization",
        "referer",
        "x-forwarded-for",
    ] {
        assert!(r.headers.get(h).is_none(), "{h}");
    }
}

#[tokio::test]
async fn head_refused_405_501_is_up_without_get() {
    for code in [405, 501] {
        let s = MockServer::start().await;
        Mock::given(method("HEAD"))
            .respond_with(ResponseTemplate::new(code))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(200))
            .mount(&s)
            .await;
        let p = monitor(MonitorConfig::default())
            .probe(&target("a", s.uri(), &[]), 0)
            .await;
        assert_eq!(
            (p.state, p.http_status, p.error.as_deref()),
            (ProbeState::Up, Some(code), None)
        );
        let reqs = s.received_requests().await.unwrap();
        let methods: Vec<&str> = reqs.iter().map(|r| r.method.as_str()).collect();
        assert_eq!(methods, ["HEAD"], "máy chủ giả chỉ được thấy HEAD");
    }
}

#[tokio::test]
async fn login_pages_count_as_up_and_5xx_as_down() {
    let s = server_with(Mock::given(path("/login")).respond_with(ResponseTemplate::new(401))).await;
    Mock::given(path("/err"))
        .respond_with(ResponseTemplate::new(503))
        .mount(&s)
        .await;
    let m = monitor(MonitorConfig::default());
    let up = m.probe(&target("a", format!("{}/login", s.uri()), &[]), 0).await;
    assert_eq!((up.state, up.http_status), (ProbeState::Up, Some(401)));
    let down = m.probe(&target("b", format!("{}/err", s.uri()), &[]), 0).await;
    assert_eq!(down.state, ProbeState::Down);
    assert_eq!(down.http_status, Some(503));
    assert_eq!(down.error.as_deref(), Some(codes::SERVER_ERROR));
}

#[tokio::test]
async fn slow_when_over_threshold() {
    let s = server_with(
        Mock::given(method("HEAD"))
            .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_millis(250))),
    )
    .await;
    let cfg = MonitorConfig {
        slow_ms: 100,
        ..MonitorConfig::default()
    };
    let p = monitor(cfg).probe(&target("a", s.uri(), &[]), 0).await;
    assert_eq!(p.state, ProbeState::Slow, "{p:?}");
    assert!(p.latency_ms >= 250);
}

#[tokio::test]
async fn timeout_is_down() {
    let s = server_with(
        Mock::given(method("HEAD"))
            .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_secs(3))),
    )
    .await;
    let cfg = MonitorConfig {
        timeout_ms: 1,
        ..MonitorConfig::default()
    };
    // Thời gian chờ kẹp tối thiểu 1 giây.
    let p = monitor(cfg).probe(&target("a", s.uri(), &[]), 0).await;
    assert_eq!(p.state, ProbeState::Down);
    assert_eq!(p.error.as_deref(), Some(codes::TIMEOUT));
    assert!(p.latency_ms >= 1000 && p.latency_ms < 2900, "{}", p.latency_ms);
}

#[tokio::test]
async fn follows_redirect_on_same_host_without_cookies() {
    let s = MockServer::start().await;
    Mock::given(path("/"))
        .respond_with(
            ResponseTemplate::new(302)
                .insert_header("location", "/home")
                .insert_header("set-cookie", "sid=demo-not-real; Path=/"),
        )
        .mount(&s)
        .await;
    Mock::given(path("/home"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&s)
        .await;
    let p = monitor(MonitorConfig::default())
        .probe(&target("a", format!("{}/", s.uri()), &[]), 0)
        .await;
    assert_eq!((p.state, p.http_status), (ProbeState::Up, Some(200)), "{p:?}");
    let reqs = s.received_requests().await.unwrap();
    assert_eq!(reqs.len(), 2);
    assert!(reqs.iter().all(|r| r.headers.get("cookie").is_none()));
}

#[tokio::test]
async fn redirect_outside_declared_hosts_is_blocked() {
    let s = server_with(
        Mock::given(path("/"))
            .respond_with(ResponseTemplate::new(302).insert_header("location", "https://evil.example/x")),
    )
    .await;
    let p = monitor(MonitorConfig::default())
        .probe(&target("a", format!("{}/", s.uri()), &[]), 0)
        .await;
    assert_eq!(p.state, ProbeState::Down);
    assert_eq!(p.http_status, Some(302));
    assert_eq!(p.error.as_deref(), Some(codes::REDIRECT_BLOCKED));
}

#[tokio::test]
async fn redirect_to_declared_host_is_followed() {
    let s = MockServer::start().await;
    let port = s.address().port();
    Mock::given(path("/"))
        .respond_with(
            ResponseTemplate::new(302).insert_header("location", format!("http://localhost:{port}/sso")),
        )
        .mount(&s)
        .await;
    Mock::given(path("/sso"))
        .respond_with(ResponseTemplate::new(200))
        .mount(&s)
        .await;
    let m = monitor(MonitorConfig::default());
    let ok = m
        .probe(&target("a", format!("{}/", s.uri()), &["localhost"]), 0)
        .await;
    assert_eq!((ok.state, ok.http_status), (ProbeState::Up, Some(200)), "{ok:?}");
    let blocked = m.probe(&target("b", format!("{}/", s.uri()), &[]), 0).await;
    assert_eq!(blocked.error.as_deref(), Some(codes::REDIRECT_BLOCKED));
}

#[tokio::test]
async fn redirect_loop_stops() {
    let s = server_with(
        Mock::given(path("/")).respond_with(ResponseTemplate::new(301).insert_header("location", "/")),
    )
    .await;
    let p = monitor(MonitorConfig::default())
        .probe(&target("a", format!("{}/", s.uri()), &[]), 0)
        .await;
    assert_eq!(p.error.as_deref(), Some(codes::TOO_MANY_REDIRECTS));
    assert_eq!(s.received_requests().await.unwrap().len(), MAX_REDIRECTS + 1);
}

#[tokio::test]
async fn connection_refused_is_down() {
    let p = monitor(MonitorConfig::default())
        .probe(&target("a", "http://127.0.0.1:1/".to_owned(), &[]), 0)
        .await;
    assert_eq!(p.state, ProbeState::Down);
    assert_eq!(p.error.as_deref(), Some(codes::CONNECT));
    let bad = monitor(MonitorConfig::default())
        .probe(&target("b", "khong phai url".to_owned(), &[]), 0)
        .await;
    assert_eq!(bad.error.as_deref(), Some(codes::BAD_URL));
}

#[tokio::test]
async fn rate_limit_per_system_without_network() {
    let s = server_with(Mock::given(method("HEAD")).respond_with(ResponseTemplate::new(200))).await;
    let m = Monitor::with_policy(
        MonitorConfig::default(),
        Policy {
            min_interval: Policy::STRICT.min_interval,
            ..TEST
        },
    )
    .unwrap();
    let t = target("a", s.uri(), &[]);
    assert_eq!(m.probe(&t, 0).await.state, ProbeState::Up);
    let again = m.clone().probe(&t, 1).await;
    assert_eq!(again.error.as_deref(), Some(codes::RATE_LIMITED));
    // Hệ thống khác không bị ảnh hưởng.
    assert_eq!(m.probe(&target("b", s.uri(), &[]), 0).await.state, ProbeState::Up);
    assert_eq!(s.received_requests().await.unwrap().len(), 2);
}

#[tokio::test]
async fn strict_policy_refuses_http_and_internal_addresses() {
    let m = Monitor::new(MonitorConfig::default()).unwrap();
    for (url, code) in [
        ("http://example.com/", codes::BAD_URL),
        ("https://127.0.0.1/", codes::BLOCKED_ADDRESS),
        ("https://169.254.169.254/latest/meta-data", codes::BLOCKED_ADDRESS),
        ("https://[::1]/", codes::BLOCKED_ADDRESS),
        ("https://user:pw@example.com/", codes::BAD_URL),
    ] {
        let p = m.probe(&target(url, url.to_owned(), &[]), 0).await;
        assert_eq!(p.error.as_deref(), Some(code), "{url}");
        assert_eq!(p.http_status, None);
    }
    // Tên miền trỏ về loopback bị bộ phân giải chặn.
    let p = m
        .probe(&target("lh", "https://localhost/".to_owned(), &[]), 0)
        .await;
    assert_eq!(p.error.as_deref(), Some(codes::BLOCKED_ADDRESS), "{p:?}");
    assert!(format!("{m:?}").starts_with("Monitor"));
}

#[tokio::test]
async fn check_all_keeps_order_and_limits() {
    let s = server_with(Mock::given(method("HEAD")).respond_with(ResponseTemplate::new(204))).await;
    let targets: Vec<Target> = (0..9).map(|i| target(&format!("s{i}"), s.uri(), &[])).collect();
    let out = check_all(&monitor(MonitorConfig::default()), targets, 7).await;
    let ids: Vec<&str> = out.iter().map(|p| p.system_id.as_str()).collect();
    assert_eq!(ids, ["s0", "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8"]);
    assert!(out.iter().all(|p| p.state == ProbeState::Up && p.checked_ms == 7));
}

#[test]
fn blocked_ip_table() {
    let v4 = |a, b, c, d| IpAddr::V4(Ipv4Addr::new(a, b, c, d));
    for ip in [
        v4(127, 0, 0, 1),
        v4(0, 0, 0, 0),
        v4(169, 254, 169, 254),
        v4(224, 0, 0, 1),
        v4(255, 255, 255, 255),
        IpAddr::V6(Ipv6Addr::LOCALHOST),
        "fe80::1".parse().unwrap(),
        "::ffff:127.0.0.1".parse().unwrap(),
        // Địa chỉ riêng: chặn mặc định (ADR-0007 thay ADR-0005 mục 6).
        v4(10, 1, 2, 3),
        v4(192, 168, 1, 1),
        v4(172, 16, 0, 1),
        v4(100, 64, 0, 1),
        "fd00::1".parse().unwrap(),
    ] {
        assert!(is_blocked_ip(ip, false), "{ip}");
    }
    assert!(!is_blocked_ip(v4(203, 162, 4, 190), false));
    assert!(!is_blocked_ip(v4(127, 0, 0, 1), true));
    assert!(is_blocked_ip(v4(169, 254, 1, 1), true));
}

#[test]
fn allowance_never_opens_forbidden_and_needs_private_class() {
    let allow = PrivateAllow::from_entries(&["10.1.2.0/24".to_owned()]);
    let v4 = |a, b, c, d| IpAddr::V4(Ipv4Addr::new(a, b, c, d));
    assert!(ip_allowed("x.vn", v4(10, 1, 2, 9), &allow, false));
    assert!(!ip_allowed("x.vn", v4(10, 1, 3, 9), &allow, false));
    assert!(!ip_allowed(
        "x.vn",
        v4(10, 1, 2, 9),
        &PrivateAllow::default(),
        false
    ));
    assert!(!ip_allowed("x.vn", v4(169, 254, 169, 254), &allow, false));
    assert!(ip_allowed("x.vn", v4(8, 8, 8, 8), &allow, false));
}

#[test]
fn hop_classification_drops_private_after_public() {
    let sa = |s: &str| Some(s.parse::<SocketAddr>().unwrap());
    assert!(hop_was_private(sa("10.1.2.3:443"), false));
    assert!(!hop_was_private(sa("203.162.4.190:443"), false));
    assert!(
        !hop_was_private(None, false),
        "không biết địa chỉ ⇒ coi như công khai"
    );
    assert!(!hop_was_private(sa("127.0.0.1:443"), true));
}

#[tokio::test]
async fn private_literal_needs_allowance() {
    let m = Monitor::new(MonitorConfig {
        timeout_ms: 1000,
        ..MonitorConfig::default()
    })
    .unwrap();
    let mut t = target("p", "https://10.1.2.3/".to_owned(), &[]);
    let p = m.probe(&t, 0).await;
    assert_eq!(p.error.as_deref(), Some(codes::BLOCKED_ADDRESS));
    // Có quyền: qua bước kiểm địa chỉ (kết quả mạng tuỳ môi trường, nhưng không còn bị chặn).
    t.system_id = "p2".to_owned();
    t.private = vec!["10.1.2.0/24".to_owned()];
    let p = m.probe(&t, 0).await;
    assert_ne!(p.error.as_deref(), Some(codes::BLOCKED_ADDRESS), "{p:?}");
    // Quyền không bao giờ mở loopback/siêu dữ liệu.
    t.system_id = "p3".to_owned();
    t.url = "https://169.254.169.254/".to_owned();
    let p = m.probe(&t, 0).await;
    assert_eq!(p.error.as_deref(), Some(codes::BLOCKED_ADDRESS));
}

#[test]
fn certificate_expiry_from_der() {
    let mut params = rcgen::CertificateParams::new(vec!["he-thong.example".to_owned()]).unwrap();
    params.not_after = rcgen::date_time_ymd(2030, 1, 2);
    let key = rcgen::KeyPair::generate().unwrap();
    let cert = params.self_signed(&key).unwrap();
    // 2030-01-02T00:00:00Z
    assert_eq!(cert_not_after_ms(cert.der()), Some(1_893_542_400_000));
    assert_eq!(cert_not_after_ms(b"khong phai der"), None);
}

#[test]
fn blocked_address_error_text() {
    assert_eq!(BlockedAddress.to_string(), codes::BLOCKED_ADDRESS);
}

#[test]
fn mozilla_roots_load_and_build_android_style_client() {
    let roots = mozilla_roots();
    // Toàn bộ kho phải đọc được (một mục hỏng sẽ âm thầm làm mất CA thật).
    assert_eq!(roots.len(), webpki_root_certs::TLS_SERVER_ROOT_CERTS.len());
    assert!(roots.len() > 100);
    let _ = crypto_provider().install_default();
    assert!(reqwest::Client::builder().tls_certs_only(roots).build().is_ok());
}

/// KN-0051: nhà cung cấp mật mã là aws-lc-rs và ưu tiên trao đổi khoá hậu lượng tử.
#[test]
fn crypto_provider_uu_tien_hau_luong_tu() {
    let p = crypto_provider();
    let first = p.kx_groups.first().expect("phải có nhóm trao đổi khoá");
    assert_eq!(first.name(), rustls::NamedGroup::X25519MLKEM768);
    assert!(p.kx_groups.iter().any(|g| g.name() == rustls::NamedGroup::X25519));
}
