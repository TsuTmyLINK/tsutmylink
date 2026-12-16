//! Lượt kiểm bản kê (E1 - `network-egress.json` `update_hosts`): hai GET tới tsumind.com, không gửi gì ngoài header
//! `X-Tsu-App` (sản phẩm/phiên bản/kênh/nền tảng) và User-Agent chung - không cookie, không định danh (I5).
//!
//! Chỉ HTTPS, không chuyển hướng, thời hạn 5 giây cho cả lượt, đọc theo luồng có trần cỡ. Lỗi mạng/bản kê mới hỏng ⇒
//! dùng bản đệm còn hạn, không chặn (mục 2.2). URL là hằng số; hàm đổi URL chỉ có trong test của mô-đun này.

use super::cache::Cache;
use super::keys::{self, PinnedKey};
use super::manifest::{MAX_MANIFEST_BYTES, MAX_SIGNATURE_BYTES, verify};
use super::{Channel, Gate, MANIFEST_URL, PRODUCT, Platform, SIGNATURE_URL, app_header_value, decide};
use crate::monitor::USER_AGENT;
use std::time::Duration;

/// Thời hạn cả lượt kiểm (mục 2.2).
pub const TIMEOUT: Duration = Duration::from_secs(5);

/// Kết quả một lượt kiểm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Checked {
    /// Quyết định từ bản kê mới (nếu hợp lệ) hoặc bản đệm còn hạn; không có gì ⇒ [`Gate::open`].
    pub gate: Gate,
    /// Lượt tải vừa rồi lấy được bản kê mới hợp lệ (và đã đệm).
    pub fresh: bool,
}

struct Endpoints<'a> {
    manifest: &'a str,
    signature: &'a str,
    https_only: bool,
}

const PRODUCTION: Endpoints<'static> = Endpoints {
    manifest: MANIFEST_URL,
    signature: SIGNATURE_URL,
    https_only: true,
};

/// Tải bản kê, kiểm, đệm, rồi quyết định cho bản đang chạy `current`. `now` là giây Unix.
pub async fn check(cache: &Cache, now: i64, current: &str, channel: Channel, platform: Platform) -> Checked {
    check_with(
        &PRODUCTION,
        keys::PRODUCTION,
        cache,
        now,
        current,
        channel,
        platform,
    )
    .await
}

/// Quyết định chỉ từ bản đệm (không mạng) - dùng ngay khi mở app, trước khi lượt tải xong.
#[must_use]
pub fn cached(cache: &Cache, now: i64, current: &str, channel: Channel, platform: Platform) -> Gate {
    cache
        .load(now, keys::PRODUCTION)
        .map_or_else(Gate::open, |m| decide(&m, PRODUCT, channel, platform, current))
}

async fn check_with(
    ep: &Endpoints<'_>,
    keys: &[PinnedKey],
    cache: &Cache,
    now: i64,
    current: &str,
    channel: Channel,
    platform: Platform,
) -> Checked {
    let old = cache.load(now, keys);
    let header = app_header_value(current, channel, platform);
    let fresh = match tokio::time::timeout(TIMEOUT, download(ep, &header)).await {
        Ok(Some((body, sig))) => match verify(&body, &sig, now, old.as_ref().map(|m| m.issued_at), keys) {
            Ok(m) => {
                // Đệm hỏng không làm mất quyết định của lượt này.
                let _ = cache.save(&body, &sig);
                Some(m)
            }
            Err(_) => None,
        },
        _ => None,
    };
    let is_fresh = fresh.is_some();
    let gate = fresh
        .or(old)
        .map_or_else(Gate::open, |m| decide(&m, PRODUCT, channel, platform, current));
    Checked {
        gate,
        fresh: is_fresh,
    }
}

async fn download(ep: &Endpoints<'_>, header: &str) -> Option<(Vec<u8>, Vec<u8>)> {
    let client = client(ep.https_only)?;
    // Song song: cả lượt chung trần 5 giây.
    let (body, sig) = tokio::join!(
        get_capped(&client, ep.manifest, header, MAX_MANIFEST_BYTES),
        get_capped(&client, ep.signature, header, MAX_SIGNATURE_BYTES)
    );
    Some((body?, sig?))
}

fn client(https_only: bool) -> Option<reqwest::Client> {
    crate::monitor::net::ensure_crypto_provider();
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = builder.tls_certs_only(crate::monitor::net::mozilla_roots());
    builder
        .redirect(reqwest::redirect::Policy::none())
        .https_only(https_only)
        .user_agent(USER_AGENT)
        .connect_timeout(TIMEOUT)
        .timeout(TIMEOUT)
        .pool_max_idle_per_host(1)
        .build()
        .ok()
}

async fn get_capped(client: &reqwest::Client, url: &str, header: &str, cap: usize) -> Option<Vec<u8>> {
    let mut resp = client.get(url).header("X-Tsu-App", header).send().await.ok()?;
    if resp.status() != reqwest::StatusCode::OK || resp.content_length().is_some_and(|n| n > cap as u64) {
        return None;
    }
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.ok()? {
        if buf.len() + chunk.len() > cap {
            return None;
        }
        buf.extend_from_slice(&chunk);
    }
    Some(buf)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
    use ed25519_dalek::{Signer, SigningKey};
    use wiremock::matchers::{header, method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    const NOW: i64 = 1_796_400_000;
    const DAY: i64 = 86_400;

    fn sk() -> SigningKey {
        SigningKey::from_bytes(&[9u8; 32])
    }

    fn keys() -> Vec<PinnedKey> {
        vec![("t", sk().verifying_key().to_bytes())]
    }

    fn signed(issued: i64, latest: &str) -> (Vec<u8>, Vec<u8>) {
        let body = serde_json::to_vec(&serde_json::json!({
            "v": 1, "issued_at": issued, "expires_at": issued + 5 * DAY,
            "products": { "tsutmylink": { "channels": { "github": { "latest": latest } } } }
        }))
        .unwrap();
        let h = B64.encode(r#"{"alg":"EdDSA","kid":"t"}"#);
        let s = sk().sign(format!("{h}.{}", B64.encode(&body)).as_bytes());
        (body, format!("{h}..{}", B64.encode(s.to_bytes())).into_bytes())
    }

    async fn serve(body: Vec<u8>, sig: Vec<u8>) -> MockServer {
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v.json"))
            .and(header("X-Tsu-App", "tsutmylink/26.12.0201/github/windows"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(body))
            .mount(&s)
            .await;
        Mock::given(method("GET"))
            .and(path("/v.json.sig"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(sig))
            .mount(&s)
            .await;
        s
    }

    async fn run(s: &MockServer, cache: &Cache) -> Checked {
        let m = format!("{}/v.json", s.uri());
        let g = format!("{}/v.json.sig", s.uri());
        let ep = Endpoints {
            manifest: &m,
            signature: &g,
            https_only: false,
        };
        check_with(
            &ep,
            &keys(),
            cache,
            NOW,
            "26.12.0201",
            Channel::Github,
            Platform::Windows,
        )
        .await
    }

    #[tokio::test]
    async fn tai_kiem_dem_roi_khoa() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path());
        let (b, g) = signed(NOW - DAY, "26.12.1501");
        let s = serve(b.clone(), g).await;
        let r = run(&s, &cache).await;
        assert!(r.fresh && r.gate.locked);
        assert_eq!(cache.load_raw().unwrap().0, b, "đệm đúng các byte đã tải");
        // Chỉ header X-Tsu-App + UA chung: không cookie, không Accept-Language.
        let req = &s.received_requests().await.unwrap()[0];
        assert_eq!(req.headers.get("user-agent").unwrap(), USER_AGENT);
        assert!(req.headers.get("cookie").is_none() && req.headers.get("accept-language").is_none());
    }

    #[tokio::test]
    async fn mat_mang_hoac_ban_ke_hong_thi_dung_dem() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path());
        let (b, g) = signed(NOW - DAY, "26.12.1501");
        cache.save(&b, &g).unwrap();
        // Máy chủ trả chữ ký sai ⇒ không đệm đè, vẫn khoá theo đệm.
        let s = serve(b.clone(), b"x..y".to_vec()).await;
        let r = run(&s, &cache).await;
        assert!(!r.fresh && r.gate.locked);
        assert_eq!(cache.load_raw().unwrap().1, g);
        // Máy chủ 500 ⇒ như trên.
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(500))
            .mount(&s)
            .await;
        assert!(run(&s, &cache).await.gate.locked);
        // Không đệm + mất mạng ⇒ không khoá.
        let empty = Cache::new(dir.path().join("trong"));
        assert_eq!(
            run(&s, &empty).await,
            Checked {
                gate: Gate::open(),
                fresh: false
            }
        );
    }

    #[tokio::test]
    async fn ban_ke_cu_hon_dem_bi_bo() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path());
        let (b, g) = signed(NOW - DAY, "26.12.1501");
        cache.save(&b, &g).unwrap();
        // Kẻ tấn công phát lại bản kê cũ hơn (latest thấp) để gỡ khoá.
        let (old_b, old_g) = signed(NOW - 2 * DAY, "26.12.0201");
        let s = serve(old_b, old_g).await;
        let r = run(&s, &cache).await;
        assert!(!r.fresh && r.gate.locked, "bản kê cũ không gỡ được khoá");
    }

    #[tokio::test]
    async fn qua_co_hoac_chuyen_huong_bi_bo() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path());
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/v.json"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(vec![b' '; MAX_MANIFEST_BYTES + 1]))
            .mount(&s)
            .await;
        assert!(!run(&s, &cache).await.fresh);
        let s = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(302).insert_header("location", "https://evil.example/v.json"))
            .mount(&s)
            .await;
        assert!(!run(&s, &cache).await.fresh);
    }

    #[test]
    fn dem_hong_hoac_het_han_thi_mo() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path());
        let (b, g) = signed(NOW - DAY, "26.12.1501");
        cache.save(&b, &g).unwrap();
        assert!(cache.load(NOW, &keys()).is_some());
        assert!(cache.load(NOW + 5 * DAY, &keys()).is_none(), "hết hạn");
        std::fs::write(dir.path().join("versions.json"), b"{}").unwrap();
        assert!(cache.load(NOW, &keys()).is_none(), "tệp đệm bị sửa");
        assert_eq!(
            cached(&cache, NOW, "26.12.0201", Channel::Github, Platform::Windows),
            Gate::open()
        );
    }

    /// Chạy tay trước mỗi bản phát hành: `cargo test -p tmylink-core --lib -- --ignored ban_ke_production`.
    #[tokio::test]
    #[ignore = "gọi mạng thật tới tsumind.com"]
    async fn ban_ke_production_tai_va_kiem_duoc() {
        let dir = tempfile::tempdir().unwrap();
        let cache = Cache::new(dir.path());
        let now = i64::try_from(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_secs(),
        )
        .unwrap();
        let r = check(&cache, now, "26.12.0201", Channel::Github, Platform::Windows).await;
        assert!(
            r.fresh,
            "bản kê production phải tải + xác minh được bằng khoá ghim"
        );
        assert!(cache.load(now, keys::PRODUCTION).is_some());
        // VK-0001 (09/12/2026): bản kê đã có `tsutmylink` kênh `github` (>= 26.12.0803) ⇒ bản cũ bị khoá + có huy hiệu trên CẢ
        // Windows lẫn Android (`latest` cấp kênh); `url` của bản kê là trang Release GitHub (lớp máy) nên người dùng được đưa về
        // trang Tải về trên website (HD-0220); bản mới nhất thì mở.
        for platform in [Platform::Windows, Platform::Android] {
            let g = cached(&cache, now, "26.12.0201", Channel::Github, platform);
            assert!(g.locked, "{platform:?}: 26.12.0201 phải bị khoá");
            assert!(g.behind >= 1);
            assert!(
                g.update_url.starts_with("https://tmylink.tsumind.com/"),
                "{platform:?}: {}",
                g.update_url
            );
            let latest = g.latest.expect("có latest");
            assert!(!cached(&cache, now, &latest, Channel::Github, platform).locked);
        }
    }
}
