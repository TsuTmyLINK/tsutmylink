//! Lượt tải bản phát Danh bạ (`network-egress.json` `signed_feed`, ADR-0019 mục 2.4 điểm 4): MỘT `GET` HTTPS tới đúng máy chủ phát,
//! không cookie, token, thân yêu cầu, tham số hay header định danh người dùng/máy; User-Agent chung; `If-None-Match` chỉ mang `ETag`
//! app tự tính từ bản đang giữ, không bao giờ là giá trị máy chủ trả. Không chuyển hướng, có thời hạn, đọc theo luồng có trần cỡ. Mất mạng hoặc bản phát hỏng
//! ⇒ giữ bản tốt cuối.
//!
//! URL và khoá là hằng ghim lúc dựng: không biến môi trường, tham số hay tệp cấu hình nào đổi được (như `integrity::keys`).

use std::time::Duration;

use super::Rejected;
use super::content::Directory;
use super::store::{KeyRing, MAX_FILE_BYTES, Offer, Store};
use crate::monitor::USER_AGENT;

/// Thời hạn cả lượt (tệp tối đa ~576 KiB).
pub const TIMEOUT: Duration = Duration::from_secs(15);

/// Một nguồn phát: URL + cặp khoá ghim.
#[derive(Debug, Clone, Copy)]
pub struct Feed {
    /// URL tệp bản phát.
    pub url: &'static str,
    /// Khoá ghim.
    pub ring: KeyRing,
    /// Bản mang theo bộ cài (đúng byte tệp bản phát, ký bằng `ring`): máy mới cài thấy danh bạ ngay, kể cả khi không có mạng.
    /// `None` khi chưa có bản ký bằng khoá thật; không bao giờ kèm bản ký khoá THỬ vào nguồn production (test kiểm).
    pub bundled: Option<&'static [u8]>,
}

/// Khoá THỬ của Worker ký staging (sinh 17/12/2026, BG-0020; khoá riêng chỉ ở secret `KHOA_KY` env staging).
const KHOA_THU_2026: [u8; 32] = [
    0x35, 0x8d, 0xd3, 0x3d, 0xf1, 0x93, 0x19, 0x07, 0xb0, 0xbb, 0xc2, 0xa5, 0x47, 0x95, 0xf8, 0x0d, 0x26,
    0xd8, 0x1c, 0xf9, 0x5f, 0x50, 0x68, 0x33, 0xb8, 0x13, 0xeb, 0x5a, 0xa2, 0xf1, 0xaf, 0xf2,
];

/// Môi trường thử (`danhba-tmylink-thu.tsumind.com`): chỉ cho bản dựng kiểm thử, không bao giờ cho bản phát hành.
pub const STAGING: Feed = Feed {
    url: "https://danhba-tmylink-thu.tsumind.com/v1/danhba.bin",
    ring: KeyRing {
        primary: ("danhba-thu-2026", KHOA_THU_2026),
        backup: None,
    },
    bundled: None,
};

/// Production (`danhba-tmylink.tsumind.com`). `None` cho tới khi chủ dự án sinh cặp khoá production (runbook `KHOA-KY-DANH-BA.md`
/// mục 3, trước QT7): bản dựng khi đó không tải gì, chỉ dùng bản mang theo bộ cài/bản đã giữ.
pub const PRODUCTION: Option<Feed> = None;

/// Kết quả một lượt kiểm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Checked {
    /// Có bản mới hợp lệ, đã thay bản tốt cuối.
    Updated(Directory),
    /// Máy chủ báo không đổi (304) hoặc trả đúng bản đang giữ.
    Unchanged,
    /// Không tải được (mạng, mã HTTP, quá cỡ, quá hạn).
    Unreachable,
    /// Tải được nhưng bị bỏ; bản tốt cuối giữ nguyên.
    Rejected(Rejected),
}

/// Tải bản phát của `feed`, đưa vào `store` (phải được tạo với `feed.ring`).
pub async fn check(store: &Store, feed: &Feed) -> Checked {
    check_url(store, feed.url, true).await
}

async fn check_url(store: &Store, url: &str, https_only: bool) -> Checked {
    // Kho đọc/ghi đĩa và có thể chờ khoá: chạy ở luồng chặn, không giữ luồng async.
    let reader = store.clone();
    let Ok(etag) = tokio::task::spawn_blocking(move || reader.etag()).await else {
        return Checked::Unreachable;
    };
    match tokio::time::timeout(TIMEOUT, download(url, etag.as_deref(), https_only)).await {
        Ok(Some(Got::NotModified)) => Checked::Unchanged,
        Ok(Some(Got::Body(bytes))) => {
            let writer = store.clone();
            match tokio::task::spawn_blocking(move || writer.offer(&bytes)).await {
                Ok(Ok(Offer::Accepted(d))) => Checked::Updated(d),
                Ok(Ok(Offer::Unchanged)) => Checked::Unchanged,
                Ok(Err(e)) => Checked::Rejected(e),
                Err(_) => Checked::Unreachable,
            }
        }
        _ => Checked::Unreachable,
    }
}

enum Got {
    NotModified,
    Body(Vec<u8>),
}

async fn download(url: &str, etag: Option<&str>, https_only: bool) -> Option<Got> {
    crate::monitor::net::ensure_crypto_provider();
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = builder.tls_certs_only(crate::monitor::net::mozilla_roots());
    let client = builder
        .redirect(reqwest::redirect::Policy::none())
        .https_only(https_only)
        .user_agent(USER_AGENT)
        .connect_timeout(TIMEOUT)
        .timeout(TIMEOUT)
        .pool_max_idle_per_host(0)
        .build()
        .ok()?;
    let mut req = client.get(url);
    if let Some(tag) = etag {
        req = req.header(reqwest::header::IF_NONE_MATCH, tag);
    }
    let mut resp = req.send().await.ok()?;
    match resp.status() {
        reqwest::StatusCode::NOT_MODIFIED if etag.is_some() => return Some(Got::NotModified),
        reqwest::StatusCode::OK => {}
        _ => return None,
    }
    if resp.content_length().is_some_and(|n| n > MAX_FILE_BYTES as u64) {
        return None;
    }
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.ok()? {
        if buf.len() + chunk.len() > MAX_FILE_BYTES {
            return None;
        }
        buf.extend_from_slice(&chunk);
    }
    Some(Got::Body(buf))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD;
    use ed25519_dalek::{Signer, SigningKey};
    use serde_json::json;
    use wiremock::matchers::{header, header_exists, method, path};
    use wiremock::{Mock, MockServer, Request, ResponseTemplate};

    /// `ETag` máy chủ bị chiếm có thể cấp riêng cho từng máy: app không được lưu hay gửi lại.
    const ETAG_LA: &str = "\"ma-may-0001\"";

    fn sk() -> SigningKey {
        SigningKey::from_bytes(&[3; 32])
    }

    fn ring() -> KeyRing {
        KeyRing {
            primary: ("t", sk().verifying_key().to_bytes()),
            backup: None,
        }
    }

    fn ban(so: u64) -> Vec<u8> {
        let json = serde_json::to_vec(&json!({
            "dinh_dang": 1, "loai": "danh-ba", "san_pham": "tsutmylink", "so": so, "phat_luc": "2026-12-17T03:00:00Z",
            "nhom": [], "muc": []
        }))
        .unwrap();
        let mut out = sk().sign(&json).to_bytes().to_vec();
        out.extend_from_slice(&json);
        out
    }

    #[test]
    fn khoa_thu_khop_khoa_cong_khai_da_cong_bo() {
        let b64 = URL_SAFE_NO_PAD.encode(STAGING.ring.primary.1);
        assert_eq!(b64, "NY3TPfGTGQewu8KlR5X4DSbYHPlfUGgzuBPrWqLxr_I");
        assert!(STAGING.url.starts_with("https://danhba-tmylink-thu.tsumind.com/"));
    }

    /// Bản mang theo bộ cài phải kiểm đạt bằng chính khoá ghim của nguồn đó (bản ký sai khoá ⇒ máy mới cài thấy trống mà không ai biết).
    /// Nguồn thử không kèm bản nào: bản dựng thử không được trông như có dữ liệu thật.
    #[test]
    fn ban_kem_theo_kiem_dat_bang_khoa_ghim() {
        assert!(STAGING.bundled.is_none());
        if let Some(f) = PRODUCTION
            && let Some(b) = f.bundled
        {
            let d = tempfile::tempdir().unwrap();
            assert!(
                Store::new(d.path(), f.ring).current(Some(b)).is_some(),
                "bản kèm theo không kiểm đạt"
            );
        }
    }

    /// Lỗi của một nguồn định dùng cho production; `None` = đạt. Xét cả khi không kèm bản nào.
    fn loi_nguon_production(f: &Feed) -> Option<&'static str> {
        let thu = STAGING.ring.primary.1;
        let Some(backup) = f.ring.backup else {
            return Some("thiếu khoá dự phòng");
        };
        if f.ring.primary.1 == thu || backup.1 == thu {
            return Some("ghim khoá THỬ");
        }
        if f.ring.primary.1 == backup.1 {
            return Some("khoá dự phòng trùng khoá chính");
        }
        if f.url != "https://danhba-tmylink.tsumind.com/v1/danhba.bin" {
            return Some("sai địa chỉ bản phát");
        }
        None
    }

    #[test]
    fn nguon_production_ghim_dung() {
        if let Some(f) = PRODUCTION {
            assert_eq!(loi_nguon_production(&f), None);
        }
        // Chính bộ kiểm: từng kiểu ghim nhầm đều bị bắt.
        let that = |p: u8, b: u8| KeyRing {
            primary: ("a", [p; 32]),
            backup: Some(("b", [b; 32])),
        };
        let dung = Feed {
            url: "https://danhba-tmylink.tsumind.com/v1/danhba.bin",
            ring: that(1, 2),
            bundled: None,
        };
        assert_eq!(loi_nguon_production(&dung), None);
        assert!(loi_nguon_production(&STAGING).is_some());
        assert!(
            loi_nguon_production(&Feed {
                ring: that(1, 1),
                ..dung
            })
            .is_some()
        );
        assert!(
            loi_nguon_production(&Feed {
                url: STAGING.url,
                ..dung
            })
            .is_some()
        );
        let mut thu = that(1, 2);
        thu.backup = Some(STAGING.ring.primary);
        assert!(loi_nguon_production(&Feed { ring: thu, ..dung }).is_some());
    }

    #[tokio::test]
    async fn tai_kiem_giu_va_hoi_lai_co_dieu_kien() {
        let s = MockServer::start().await;
        let d = tempfile::tempdir().unwrap();
        let store = Store::new(d.path(), ring());
        let url = format!("{}/v1/danhba.bin", s.uri());

        // Lần 1: không If-None-Match; không cookie/định danh, chỉ User-Agent chung.
        Mock::given(method("GET"))
            .and(path("/v1/danhba.bin"))
            .and(header("user-agent", USER_AGENT))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_bytes(ban(1))
                    .insert_header("etag", ETAG_LA),
            )
            .up_to_n_times(1)
            .mount(&s)
            .await;
        assert!(matches!(check_url(&store, &url, false).await, Checked::Updated(d) if d.number == 1));
        let req: Vec<Request> = s.received_requests().await.unwrap();
        let h = &req[0].headers;
        assert!(
            h.get("if-none-match").is_none() && h.get("cookie").is_none() && h.get("authorization").is_none()
        );
        assert!(req[0].body.is_empty() && req[0].url.query().is_none());

        // Lần 2: gửi ETag tự tính (không phải giá trị lạ máy chủ trả), máy chủ trả 304.
        let tag = store.etag().unwrap();
        assert_ne!(tag, ETAG_LA);
        Mock::given(method("GET"))
            .and(header("if-none-match", tag.as_str()))
            .respond_with(ResponseTemplate::new(304))
            .up_to_n_times(1)
            .mount(&s)
            .await;
        assert_eq!(check_url(&store, &url, false).await, Checked::Unchanged);

        // Lần 3: bản hỏng bị bỏ, bản tốt cuối giữ nguyên.
        s.reset().await;
        Mock::given(method("GET"))
            .and(header_exists("if-none-match"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(vec![0u8; 10]))
            .mount(&s)
            .await;
        assert_eq!(
            check_url(&store, &url, false).await,
            Checked::Rejected(Rejected::Malformed)
        );
        assert_eq!(store.current(None).unwrap().number, 1);

        // Lần 4: tệp trên đĩa hỏng ⇒ không hỏi có điều kiện, tải lại đủ (không kẹt ở 304 mãi).
        std::fs::write(d.path().join("danhba.bin"), b"hong").unwrap();
        s.reset().await;
        Mock::given(method("GET"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(ban(1)))
            .mount(&s)
            .await;
        assert!(matches!(
            check_url(&store, &url, false).await,
            Checked::Updated(_)
        ));
        let req = s.received_requests().await.unwrap();
        assert!(req[0].headers.get("if-none-match").is_none());
    }

    #[tokio::test]
    async fn chuyen_huong_qua_co_va_loi_http_la_khong_toi_duoc() {
        let s = MockServer::start().await;
        let d = tempfile::tempdir().unwrap();
        let store = Store::new(d.path(), ring());
        for (p, resp) in [
            (
                "/chuyen",
                ResponseTemplate::new(302).insert_header("location", "https://evil.example/"),
            ),
            (
                "/to",
                ResponseTemplate::new(200).set_body_bytes(vec![0u8; MAX_FILE_BYTES + 1]),
            ),
            ("/loi", ResponseTemplate::new(500)),
            ("/304", ResponseTemplate::new(304)),
        ] {
            Mock::given(method("GET"))
                .and(path(p))
                .respond_with(resp)
                .mount(&s)
                .await;
            // 304 khi không hỏi có điều kiện cũng là không tới được (không có gì để giữ).
            assert_eq!(
                check_url(&store, &format!("{}{p}", s.uri()), false).await,
                Checked::Unreachable,
                "{p}"
            );
        }
        assert_eq!(store.current(None), None);
    }

    /// Bản phát THẬT trên môi trường thử: lượt đầu nhận, lượt hai hỏi có điều kiện thì không đổi. Cần mạng, chạy tay:
    /// `cargo test -p tmylink-core --lib directory::feed -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "gọi mạng thật (staging)"]
    async fn staging_that() {
        let d = tempfile::tempdir().unwrap();
        let store = Store::new(d.path(), STAGING.ring);
        let Checked::Updated(b) = check(&store, &STAGING).await else {
            panic!("không nhận được bản phát staging");
        };
        println!(
            "bản số {}, {} nhóm, {} mục",
            b.number,
            b.groups.len(),
            b.entries.len()
        );
        let got = download(STAGING.url, store.etag().as_deref(), true).await;
        println!("máy chủ trả 304: {}", matches!(got, Some(Got::NotModified)));
        assert_eq!(check(&store, &STAGING).await, Checked::Unchanged);
        assert_eq!(store.current(None), Some(b));
    }

    #[tokio::test]
    async fn chi_https() {
        let d = tempfile::tempdir().unwrap();
        let store = Store::new(d.path(), ring());
        assert_eq!(
            check_url(&store, "http://127.0.0.1:9/x", true).await,
            Checked::Unreachable
        );
    }
}
