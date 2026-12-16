//! Cổng phiên bản: kiểm bản kê (`APP_INTEGRITY.md` mục 6) + quyết định khoá/huy hiệu (mục 2.1.1, 2.6).
//!
//! Khoá thử sinh từ hạt giống cố định - KHÔNG BAO GIỜ là khoá production. Mẫu `tests/mau/versions/that-*.json` là bản
//! kê thật tải từ tsumind.com: `that-20261212` (ký `tsu-versions-2026b`) chứng minh khoá ghim xác minh được dữ liệu production;
//! `that-20261203` (ký khoá cũ `tsu-versions-2026`, đã gỡ - HD-0199) chứng minh bản kê ký bằng khoá nghi lộ bị từ chối.

#![allow(
    missing_docs,
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    clippy::needless_pass_by_value
)]

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
use ed25519_dalek::{Signer, SigningKey};
use tmylink_core::integrity::keys::{self, PinnedKey};
use tmylink_core::integrity::{
    Badge, Channel, DEFAULT_UPDATE_URL, Gate, Platform, Rejected, Version, allowed_update_url,
    app_header_value, decide, decide_raw, verify,
};

const KID: &str = "test-only";
const NOW: i64 = 1_796_400_000;
const DAY: i64 = 86_400;

fn signer() -> SigningKey {
    SigningKey::from_bytes(&[7u8; 32])
}

fn test_keys() -> Vec<PinnedKey> {
    vec![(KID, signer().verifying_key().to_bytes())]
}

fn sign_header(header: &str, body: &[u8]) -> Vec<u8> {
    let h = B64.encode(header);
    let input = format!("{h}.{}", B64.encode(body));
    let sig = signer().sign(input.as_bytes());
    format!("{h}..{}", B64.encode(sig.to_bytes())).into_bytes()
}

fn sign(body: &[u8]) -> Vec<u8> {
    sign_header(&format!(r#"{{"alg":"EdDSA","kid":"{KID}"}}"#), body)
}

/// Bản kê hợp lệ quanh `NOW`, mục `tsutmylink` = `channels` truyền vào.
fn body_with(channels: serde_json::Value) -> Vec<u8> {
    serde_json::to_vec(&serde_json::json!({
        "v": 1,
        "issued_at": NOW - DAY,
        "expires_at": NOW + 6 * DAY,
        "products": {
            "tsudisk": { "channels": { "github": { "latest": "26.11.2702", "recent": "sai kiểu", "platforms": 7 } } },
            "tsutmylink": { "channels": channels }
        }
    }))
    .unwrap()
}

fn gate(channels: serde_json::Value, channel: Channel, platform: Platform, current: &str) -> Gate {
    let body = body_with(channels);
    let m = verify(&body, &sign(&body), NOW, None, &test_keys()).expect("bản kê thử hợp lệ");
    decide(&m, "tsutmylink", channel, platform, current)
}

fn gh(entry: serde_json::Value) -> serde_json::Value {
    serde_json::json!({ "github": entry })
}

// ---------- Kiểm bản kê ----------

#[test]
fn ban_ke_that_tu_tsumind_com_xac_minh_bang_khoa_ghim() {
    let body = include_bytes!("mau/versions/that-20261212.json");
    let sig = include_bytes!("mau/versions/that-20261212.json.sig");
    let issued: serde_json::Value = serde_json::from_slice(body).unwrap();
    let now = issued["issued_at"].as_i64().unwrap() + 60;
    let m = verify(body, sig, now, None, keys::PRODUCTION).expect("bản kê production phải xác minh được");
    assert!(m.channel("tsudisk", "github").is_some());
    assert!(m.channel("tsutmylink", "github").is_some());
    // Sửa một byte ⇒ chữ ký hỏng.
    let mut tampered = body.to_vec();
    let i = tampered.iter().position(|&b| b == b'7').unwrap();
    tampered[i] = b'8';
    assert_eq!(
        verify(&tampered, sig, now, None, keys::PRODUCTION),
        Err(Rejected::BadSignature)
    );
    // Khoá thử không xác minh được bản kê production.
    assert_eq!(
        verify(body, sig, now, None, &test_keys()),
        Err(Rejected::UnknownKey)
    );
}

/// Xoay khoá xong (phiếu HD-0029 ⇒ HD-0199): bản dựng chỉ ghim `tsu-versions-2026b`. Bản kê THẬT ký bằng khoá cũ nghi lộ
/// `tsu-versions-2026` (03/12) bị từ chối `UnknownKey` dù chữ ký đúng; kid mới đi tới bước kiểm chữ ký; kid lạ bị từ chối.
#[test]
fn khoa_cu_bi_go_chi_nhan_khoa_moi() {
    let body = include_bytes!("mau/versions/that-20261203.json");
    let sig = include_bytes!("mau/versions/that-20261203.json.sig");
    let issued: serde_json::Value = serde_json::from_slice(body).unwrap();
    let now = issued["issued_at"].as_i64().unwrap() + 60;
    assert_eq!(
        verify(body, sig, now, None, keys::PRODUCTION),
        Err(Rejected::UnknownKey),
        "bản kê ký bằng khoá đã gỡ phải bị từ chối"
    );

    let body = body_with(gh(serde_json::json!({ "latest": "26.12.0101" })));
    let cu = sign_header(
        &format!(r#"{{"alg":"EdDSA","kid":"{}"}}"#, keys::KID_2026_REVOKED),
        &body,
    );
    assert_eq!(
        verify(&body, &cu, NOW, None, keys::PRODUCTION),
        Err(Rejected::UnknownKey)
    );
    let moi = sign_header(
        &format!(r#"{{"alg":"EdDSA","kid":"{}"}}"#, keys::KID_2026B),
        &body,
    );
    assert_eq!(
        verify(&body, &moi, NOW, None, keys::PRODUCTION),
        Err(Rejected::BadSignature),
        "kid mới phải được ghim (đi tới bước kiểm chữ ký)"
    );
    let la = sign_header(r#"{"alg":"EdDSA","kid":"tsu-versions-2026c"}"#, &body);
    assert_eq!(
        verify(&body, &la, NOW, None, keys::PRODUCTION),
        Err(Rejected::UnknownKey)
    );
    assert_eq!(keys::PRODUCTION.len(), 1);
}

#[test]
fn chu_ky_sai_thi_bo() {
    let body = body_with(gh(serde_json::json!({ "latest": "26.12.0101" })));
    let other = body_with(gh(serde_json::json!({ "latest": "26.12.0102" })));
    assert_eq!(
        verify(&body, &sign(&other), NOW, None, &test_keys()),
        Err(Rejected::BadSignature)
    );
}

#[test]
fn header_chu_ky_phai_dung_khuon() {
    let body = body_with(gh(serde_json::json!({})));
    let k = test_keys();
    let alg = sign_header(&format!(r#"{{"alg":"HS256","kid":"{KID}"}}"#), &body);
    assert_eq!(verify(&body, &alg, NOW, None, &k), Err(Rejected::WrongAlgorithm));
    let none = sign_header(&format!(r#"{{"alg":"none","kid":"{KID}"}}"#), &body);
    assert_eq!(verify(&body, &none, NOW, None, &k), Err(Rejected::WrongAlgorithm));
    let crit = sign_header(
        &format!(r#"{{"alg":"EdDSA","kid":"{KID}","crit":["b64"]}}"#),
        &body,
    );
    assert_eq!(verify(&body, &crit, NOW, None, &k), Err(Rejected::CriticalHeader));
    let kid = sign_header(r#"{"alg":"EdDSA","kid":"tsu-versions-2025"}"#, &body);
    assert_eq!(verify(&body, &kid, NOW, None, &k), Err(Rejected::UnknownKey));
    let nokid = sign_header(r#"{"alg":"EdDSA"}"#, &body);
    assert_eq!(verify(&body, &nokid, NOW, None, &k), Err(Rejected::UnknownKey));
    for bad in [&b"abc"[..], b"a.b.c", b"a..b..c", b"", b"\xff\xfe..x"] {
        assert_eq!(
            verify(&body, bad, NOW, None, &k),
            Err(Rejected::MalformedSignature),
            "{bad:?}"
        );
    }
    // Payload nhúng (không tách) bị từ chối.
    let mut attached = sign(&body);
    let dot = attached.iter().position(|&b| b == b'.').unwrap();
    attached.splice((dot + 1)..=dot, B64.encode(&body).into_bytes());
    assert_eq!(
        verify(&body, &attached, NOW, None, &k),
        Err(Rejected::MalformedSignature)
    );
    // Dòng mới cuối tệp được phép.
    let mut nl = sign(&body);
    nl.extend_from_slice(b"\r\n");
    assert!(verify(&body, &nl, NOW, None, &k).is_ok());
}

#[test]
fn qua_lon_thi_bo_truoc_khi_kiem() {
    let big = vec![b' '; 256 * 1024 + 1];
    assert_eq!(
        verify(&big, &sign(&big), NOW, None, &test_keys()),
        Err(Rejected::TooLarge)
    );
    let body = body_with(gh(serde_json::json!({})));
    assert_eq!(
        verify(&body, &vec![b'a'; 1025], NOW, None, &test_keys()),
        Err(Rejected::TooLarge)
    );
}

fn envelope(v: u32, issued: i64, expires: i64) -> Vec<u8> {
    serde_json::to_vec(
        &serde_json::json!({ "v": v, "issued_at": issued, "expires_at": expires, "products": {} }),
    )
    .unwrap()
}

#[test]
fn ngay_va_dinh_dang() {
    let k = test_keys();
    let check = |b: Vec<u8>, cached: Option<i64>| verify(&b, &sign(&b), NOW, cached, &k).map(|_| ());
    assert_eq!(
        check(envelope(2, NOW - DAY, NOW + DAY), None),
        Err(Rejected::UnsupportedFormat)
    );
    assert_eq!(
        check(envelope(1, NOW - DAY, NOW + 6 * DAY + 1), None),
        Err(Rejected::BadWindow)
    );
    assert_eq!(check(envelope(1, NOW, NOW), None), Err(Rejected::BadWindow));
    assert_eq!(check(envelope(1, NOW, NOW - 1), None), Err(Rejected::BadWindow));
    assert_eq!(
        check(envelope(1, NOW - 7 * DAY, NOW), None),
        Err(Rejected::Expired)
    );
    assert_eq!(
        check(envelope(1, NOW - DAY, NOW + DAY), Some(NOW - DAY + 1)),
        Err(Rejected::Replayed)
    );
    assert_eq!(check(envelope(1, NOW - DAY, NOW + DAY), Some(NOW - DAY)), Ok(()));
    assert_eq!(check(b"not json".to_vec(), None), Err(Rejected::InvalidJson));
    assert_eq!(check(br#"{"v":1}"#.to_vec(), None), Err(Rejected::InvalidJson));
}

#[test]
fn muc_la_cua_san_pham_khac_khong_lam_hong_ban_ke() {
    // body_with() luôn có mục `tsudisk` với `recent`/`platforms` sai kiểu.
    let g = gate(
        gh(serde_json::json!({ "latest": "26.12.0101" })),
        Channel::Github,
        Platform::Windows,
        "26.12.0101",
    );
    assert_eq!(
        g,
        Gate {
            latest: Some("26.12.0101".into()),
            ..Gate::open()
        }
    );
}

// ---------- Quyết định khoá ----------

#[test]
fn co_ban_moi_thi_khoa_cung_ban_thi_mo() {
    let ch = gh(serde_json::json!({
        "latest": "26.12.1501",
        "url": "https://github.com/TsuTmyLINK/tsutmylink/releases/tag/v26.12.1501"
    }));
    let g = gate(ch.clone(), Channel::Github, Platform::Windows, "26.12.0201");
    assert!(g.locked);
    assert_eq!(g.latest.as_deref(), Some("26.12.1501"));
    assert_eq!(
        g.update_url, DEFAULT_UPDATE_URL,
        "trang Release GitHub là lớp máy ⇒ người dùng tới trang Tải về (HD-0220)"
    );
    assert!(!gate(ch.clone(), Channel::Github, Platform::Windows, "26.12.1501").locked);
    assert!(
        !gate(ch, Channel::Github, Platform::Windows, "26.12.1601").locked,
        "bản dev mới hơn không khoá"
    );
}

#[test]
fn chot_chan_theo_kenh() {
    let ch = serde_json::json!({
        "github": { "latest": "26.12.0201" },
        "play": { "latest": "26.12.1501" }
    });
    assert!(
        !gate(ch.clone(), Channel::Github, Platform::Windows, "26.12.0201").locked,
        "play mới không khoá github"
    );
    assert!(gate(ch.clone(), Channel::Play, Platform::Android, "26.12.0201").locked);
    assert_eq!(
        gate(ch, Channel::Scoop, Platform::Windows, "26.12.0201"),
        Gate::open(),
        "kênh không có ⇒ không khoá"
    );
}

/// Bản cài Scoop (STATE 6f): bucket chậm hơn Release ⇒ không khoá; bucket có bản mới ⇒ khoá.
#[test]
fn bucket_scoop_cham_khong_khoa() {
    let cur = "26.12.0401";
    let github = serde_json::json!({ "latest": "26.12.0803" });
    let g = |ch| gate(ch, Channel::Scoop, Platform::Windows, cur);
    assert_eq!(
        g(serde_json::json!({ "github": github })),
        Gate::open(),
        "bản kê chưa có kênh scoop"
    );
    assert!(!g(serde_json::json!({ "github": github, "scoop": { "latest": cur } })).locked);

    let url = "https://github.com/TsuTmyLINK/tsutmylink/releases/download/v26.12.0803/tsutmylink_26.12.0803_windows-x64-portable.zip";
    let up = g(serde_json::json!({ "github": github, "scoop": { "latest": "26.12.0803", "url": url } }));
    assert!(up.locked);
    assert_eq!(
        up.update_url, DEFAULT_UPDATE_URL,
        "URL tệp Release không mở cho người dùng"
    );
    let trang = "https://tmylink.tsumind.com/tai-ve/#scoop";
    let up = g(serde_json::json!({ "github": github, "scoop": { "latest": "26.12.0803", "url": trang } }));
    assert_eq!(up.update_url, trang, "url trên website dùng nguyên");
}

#[test]
fn chot_chan_theo_nen_tang() {
    let ch = gh(serde_json::json!({
        "latest": "26.12.0201",
        "url": "https://tmylink.tsumind.com/tai-ve/#windows",
        "platforms": {
            "windows": { "latest": "26.12.1501" },
            "android": { "latest": "26.12.0201", "paused": true,
                         "url": "https://github.com/TsuTmyLINK/tsutmylink/releases/tag/v26.12.0201" }
        }
    }));
    let w = gate(ch.clone(), Channel::Github, Platform::Windows, "26.12.0201");
    assert!(w.locked, "nâng platforms.windows khoá bản Windows");
    assert_eq!(
        w.update_url, "https://tmylink.tsumind.com/tai-ve/#windows",
        "thiếu url nền tảng ⇒ url kênh"
    );
    assert!(
        !gate(ch.clone(), Channel::Github, Platform::Android, "26.12.0201").locked,
        "nền tảng paused không khoá"
    );
    // Nền tảng không khai ⇒ dùng `latest` cấp kênh.
    assert!(!gate(ch.clone(), Channel::Github, Platform::Linux, "26.12.0201").locked);
    assert!(gate(ch, Channel::Github, Platform::Linux, "26.11.2501").locked);
}

#[test]
fn khong_chac_thi_khong_khoa() {
    let ch = gh(serde_json::json!({ "latest": "26.12.1501" }));
    assert_eq!(
        gate(ch, Channel::Github, Platform::Windows, "dev"),
        Gate::open(),
        "phiên bản đang chạy lạ"
    );
    let ch = gh(serde_json::json!({ "latest": "mới nhất" }));
    assert!(
        !gate(ch, Channel::Github, Platform::Windows, "26.12.0201").locked,
        "latest lạ"
    );
    let ch = gh(serde_json::json!({ "latest": 261_215 }));
    assert!(
        !gate(ch, Channel::Github, Platform::Windows, "26.12.0201").locked,
        "latest sai kiểu"
    );
    // Bản kê hỏng/hết hạn qua decide_raw ⇒ mở.
    let body = body_with(gh(serde_json::json!({ "latest": "26.12.1501" })));
    let k = test_keys();
    let raw =
        |b: &[u8], s: &[u8], now| decide_raw(b, s, now, &k, Channel::Github, Platform::Windows, "26.12.0201");
    assert!(raw(&body, &sign(&body), NOW).locked);
    assert_eq!(raw(&body, b"x..y", NOW), Gate::open());
    assert_eq!(
        raw(&body, &sign(&body), NOW + 6 * DAY),
        Gate::open(),
        "bản kê đệm hết hạn ⇒ không khoá"
    );
}

#[test]
fn url_cap_nhat_la_thi_dung_mac_dinh() {
    let ch = gh(serde_json::json!({ "latest": "26.12.1501", "url": "https://evil.example/tsutmylink.exe" }));
    assert_eq!(
        gate(ch, Channel::Github, Platform::Windows, "26.12.0201").update_url,
        DEFAULT_UPDATE_URL
    );
    for ok in [
        "https://tmylink.tsumind.com/tai-ve/",
        "https://tmylink.tsumind.com/download/",
        "https://play.google.com/store/apps/details?id=com.tsumind.tmylink",
    ] {
        assert_eq!(allowed_update_url(ok).as_deref(), Some(ok));
    }
    for bad in [
        // Trang/tệp Release GitHub: lớp máy, không mở cho người dùng (HD-0220, ADR-0036 bộ quy ước).
        "https://github.com/TsuTmyLINK/tsutmylink/releases/tag/v26.12.1501",
        "https://github.com/TsuTmyLINK/tsutmylink/releases/latest",
        "http://github.com/TsuTmyLINK/tsutmylink/releases/latest",
        "https://github.com/TsuTmyLINK/tsutmylink/releases/../../evil/releases",
        "https://github.com/TsuTmyLINK/tsutmylinkx/releases/",
        "https://play.google.com/store/apps/details?id=com.tsumind.tmylinkevil",
        "https://play.google.com/store/apps/details?id=com.tsumind.tmylink&hl=vi",
        "https://play.google.com/store/apps/details?id=com.tsumind.tmylink&id=com.khac",
        "ms-windows-store://pdp/?productid=9NXXXXXXXXXX",
        "https://github.com/TsuTmyLINK/tsutmylink/releases/%2e%2e/x",
        "https://tmylink.tsumind.com.evil.example/",
        "https://tmylink.tsumind.com/ x",
        "https://user@tmylink.tsumind.com/",
        "javascript:alert(1)",
    ] {
        assert_eq!(allowed_update_url(bad), None, "{bad}");
    }
}

// ---------- Huy hiệu (mục 2.6, khai ở app-integrity.json update_gate.badge.test) ----------

fn badge(entry: serde_json::Value, current: &str) -> (u32, Badge) {
    let g = gate(gh(entry), Channel::Github, Platform::Windows, current);
    (g.behind, g.badge)
}

#[test]
fn huy_hieu_k0_khong_co() {
    let e = serde_json::json!({ "latest": "26.12.1501", "recent": ["26.12.1501", "26.12.0101"] });
    assert_eq!(badge(e, "26.12.1501"), (0, Badge::None));
}

#[test]
fn huy_hieu_k1_vang() {
    let e =
        serde_json::json!({ "latest": "26.12.1501", "recent": ["26.12.1501", "26.12.0101", "26.11.2501"] });
    assert_eq!(badge(e, "26.12.0101"), (1, Badge::Warning));
}

#[test]
fn huy_hieu_k2_tro_len_do() {
    let e =
        serde_json::json!({ "latest": "26.12.1501", "recent": ["26.12.1501", "26.12.0101", "26.11.2501"] });
    assert_eq!(badge(e.clone(), "26.11.2501"), (2, Badge::Critical));
    assert_eq!(badge(e, "26.11.0101"), (3, Badge::Critical));
}

#[test]
fn huy_hieu_thieu_recent_thi_vang() {
    let e = serde_json::json!({ "latest": "26.12.1501" });
    assert_eq!(
        badge(e, "26.10.0101"),
        (1, Badge::Warning),
        "không đoán số bản bằng hiệu số phiên bản"
    );
    let e = serde_json::json!({ "latest": "26.12.1501", "recent": "26.12.1501" });
    assert_eq!(
        badge(e, "26.10.0101"),
        (1, Badge::Warning),
        "recent sai kiểu = thiếu"
    );
}

#[test]
fn huy_hieu_recent_trung_hoac_rac_khong_dem_thua() {
    let e = serde_json::json!({ "latest": "26.12.1501", "recent": ["26.12.1501", "26.12.1501", "x", 5, "26.12.0101"] });
    assert_eq!(badge(e, "26.11.2501"), (2, Badge::Critical));
    // recent lỗi thời (không chứa bản mới hơn) nhưng latest mới hơn ⇒ vẫn ≥ 1.
    let e = serde_json::json!({ "latest": "26.12.1501", "recent": ["26.11.0101"] });
    assert_eq!(badge(e, "26.11.2501"), (1, Badge::Warning));
}

#[test]
fn huy_hieu_doc_recent_cap_nen_tang_truoc() {
    let e = serde_json::json!({
        "latest": "26.12.0101",
        "recent": ["26.12.0101"],
        "platforms": { "windows": { "latest": "26.12.1501", "recent": ["26.12.1501", "26.12.0801", "26.12.0101"] } }
    });
    assert_eq!(badge(e, "26.12.0101"), (2, Badge::Critical));
}

// ---------- Phiên bản + header ----------

#[test]
fn so_phien_ban_yy_m_ddnn() {
    let v = |s| Version::parse(s).unwrap();
    assert!(v("26.12.0101") > v("26.11.3099"));
    assert!(v("27.1.0101") > v("26.12.3101"));
    assert!(v("26.11.2001") > v("2.4.1"));
    assert_eq!(v("v26.12.0101"), v("26.12.0101"));
    assert!(v("26.12.0101-beta.1") < v("26.12.0101-rc.1"));
    assert!(v("26.12.0101-rc.2") < v("26.12.0101"));
    assert!(v("26.12.0101-beta.10") > v("26.12.0101-beta.9"));
    for bad in [
        "",
        "26.12",
        "26.12.01.01",
        "26.12.x",
        "26.12.0101-alpha.1",
        "26.12.0101-beta",
        "+1.2.3",
        " 1.2.3",
    ] {
        assert!(Version::parse(bad).is_none(), "{bad}");
    }
}

#[test]
fn header_x_tsu_app_chi_co_san_pham_phien_ban_kenh_nen_tang() {
    assert_eq!(
        app_header_value("26.12.0201", Channel::Winget, Platform::Windows),
        "tsutmylink/26.12.0201/winget/windows"
    );
    assert_eq!(Channel::parse("msstore"), Some(Channel::MsStore));
    assert_eq!(Channel::parse("apt"), None);
    assert_eq!(Platform::parse("android"), Some(Platform::Android));
}
