//! Cập nhật một chạm - phần tải + kiểm gói (`APP_INTEGRITY.md` mục 2.7, ADR-0011).
//!
//! Bản kê chung đã nói **khi nào** cập nhật (`latest` của kênh/nền tảng > bản đang chạy). Mô-đun này quyết **tệp nào** được
//! chạy, theo thứ tự - sai bước nào dừng ngay và xoá tệp tạm:
//!
//! 1. URL dựng từ hằng số [`RELEASE_BASE`] + `latest` đã kiểm cú pháp (không bao giờ lấy URL từ dữ liệu tải về).
//! 2. Mô tả gói `tsutmylink_<V>_update-<nền tảng>-<kiến trúc>.json` (Windows ADR-0011, Android ADR-0012) + `.sig` (JWS tách như bản kê) đúng khoá updater ghim
//!    ([`keys::UPDATER`]) ⇒ đúng sản phẩm/nền tảng/kiến trúc, `version` = `latest` và **lớn hơn** bản đang chạy (chống
//!    hạ cấp), `asset` đúng tên chuẩn, `size` trong trần.
//! 3. Tải `asset` (chỉ HTTPS, chỉ chuyển hướng trong [`ALLOWED_HOSTS`], dừng khi vượt `size`, huỷ được giữa chừng) vào
//!    `<asset>.part` ⇒ SHA-256 trùng mô tả ⇒ đổi tên thành `<asset>`.
//!
//! Mạng chỉ E1/E2 (ADR-0008): GET, User-Agent chung, không cookie, không định danh.

use super::keys::{self, PinnedKey};
use super::manifest::verify_signature;
use super::{PRODUCT, Version};
use crate::monitor::USER_AGENT;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Thư mục tải của mọi bản phát hành (`/v<V>/<tệp>` nối sau).
// GHLINK-MAY: thư mục tệp đính kèm Release để updater tải gói cập nhật đã ký, không hiện cho người dùng
pub const RELEASE_BASE: &str = "https://github.com/TsuTmyLINK/tsutmylink/releases/download";
/// Host được phép trên đường tải (GitHub chuyển hướng tệp Release sang hai host lưu trữ của mình).
pub const ALLOWED_HOSTS: &[&str] = &[
    "github.com",
    "release-assets.githubusercontent.com",
    "objects.githubusercontent.com",
];
/// Mô tả gói lớn nhất được nhận.
pub const MAX_DESCRIPTOR_BYTES: usize = 4 * 1024;
/// Gói lớn nhất được nhận (mô tả khai lớn hơn ⇒ bỏ).
pub const MAX_PACKAGE_BYTES: u64 = 512 * 1024 * 1024;
/// Thời hạn nối + chờ mỗi lượt đọc (không phải cả lượt tải: gói lớn trên mạng chậm vẫn tải xong).
pub const READ_TIMEOUT: Duration = Duration::from_secs(30);

/// Gói cài đặt của một nền tảng + kiến trúc.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Target {
    /// Bộ cài NSIS Windows x64 (kênh `github`, cũng là bộ cài của winget).
    WindowsX64,
    /// APK Android chỉ `arm64-v8a` (kênh `github`, ADR-0012 mục 2.1).
    AndroidArm64,
    /// APK Android nhiều ABI (`arm64-v8a`, `armeabi-v7a`, `x86_64`) cho máy 32-bit/giả lập (kênh `github`).
    AndroidUniversal,
}

impl Target {
    /// Mọi đích có mô tả gói (thứ tự cố định - workflow phát hành ký đúng các đích này).
    pub const ALL: [Self; 3] = [Self::WindowsX64, Self::AndroidArm64, Self::AndroidUniversal];

    fn platform(self) -> &'static str {
        match self {
            Self::WindowsX64 => "windows",
            Self::AndroidArm64 | Self::AndroidUniversal => "android",
        }
    }

    fn arch(self) -> &'static str {
        match self {
            Self::WindowsX64 => "x64",
            Self::AndroidArm64 => "arm64",
            Self::AndroidUniversal => "universal",
        }
    }

    /// Tên tệp gói chuẩn của phiên bản `v` (`VERSIONING.md` 2.2).
    #[must_use]
    pub fn asset_name(self, v: &str) -> String {
        match self {
            Self::WindowsX64 => format!("{PRODUCT}_{v}_windows-x64-setup.exe"),
            Self::AndroidArm64 | Self::AndroidUniversal => {
                format!("{PRODUCT}_{v}_android-{}.apk", self.arch())
            }
        }
    }

    /// Tên tệp mô tả gói (chữ ký = tên này + `.sig`).
    #[must_use]
    pub fn descriptor_name(self, v: &str) -> String {
        format!("{PRODUCT}_{v}_update-{}-{}.json", self.platform(), self.arch())
    }
}

/// Lý do dừng. Mọi lý do đều giữ bản đang chạy nguyên vẹn; giao diện hiện một câu + **Thử lại** + **Tải thủ công**.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum UpdateError {
    /// `latest` không phải phiên bản hợp lệ / không lớn hơn bản đang chạy.
    #[error("phiên bản không hợp lệ hoặc không mới hơn")]
    NotNewer,
    /// Lỗi mạng, mã HTTP khác 200, chuyển hướng ra ngoài danh sách host.
    #[error("lỗi mạng")]
    Network,
    /// Mô tả/gói vượt trần cỡ.
    #[error("tệp quá lớn")]
    TooLarge,
    /// Chữ ký mô tả gói sai, thiếu hoặc khoá chưa ghim.
    #[error("chữ ký gói không hợp lệ")]
    BadSignature,
    /// Mô tả gói đúng chữ ký nhưng không dành cho bản này (sản phẩm, nền tảng, phiên bản, tên tệp).
    #[error("mô tả gói không khớp")]
    Mismatch,
    /// SHA-256 của tệp đã tải khác mô tả.
    #[error("SHA-256 không khớp")]
    HashMismatch,
    /// Người dùng bấm **Huỷ**.
    #[error("đã huỷ")]
    Cancelled,
    /// Không ghi được tệp tạm (hết chỗ, tệp bị khoá).
    #[error("lỗi ghi tệp")]
    Io,
}

/// Mô tả gói đã kiểm.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Package {
    /// Phiên bản trong gói (= `latest` của bản kê).
    pub version: String,
    /// Tên tệp gói.
    pub asset: String,
    /// Số byte chính xác của gói.
    pub size: u64,
    /// SHA-256 của gói (hex thường).
    pub sha256: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Descriptor {
    v: u32,
    product: String,
    platform: String,
    arch: String,
    version: String,
    asset: String,
    size: u64,
    sha256: String,
}

/// Kiểm cú pháp `latest` và so với bản đang chạy; trả chuỗi phiên bản dùng trong URL.
fn checked_latest(latest: &str, current: &str) -> Result<String, UpdateError> {
    // Chỉ ký tự của phiên bản: chuỗi đi vào URL và tên tệp.
    let clean = latest.len() <= 32
        && !latest.is_empty()
        && latest
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    let lv = Version::parse(latest).filter(|_| clean && !latest.starts_with('v'));
    let cv = Version::parse(current);
    match (lv, cv) {
        (Some(l), Some(c)) if l > c => Ok(latest.to_owned()),
        _ => Err(UpdateError::NotNewer),
    }
}

/// URL của mô tả gói, chữ ký và gói cho `latest` (đã kiểm cú pháp bằng [`verify_descriptor`]/[`fetch_package`]).
#[must_use]
pub fn urls(base: &str, target: Target, latest: &str) -> (String, String, String) {
    let dir = format!("{base}/v{latest}");
    let d = target.descriptor_name(latest);
    (
        format!("{dir}/{d}"),
        format!("{dir}/{d}.sig"),
        format!("{dir}/{}", target.asset_name(latest)),
    )
}

/// Kiểm mô tả gói (bước 2). Chữ ký đứng vững rồi mới đọc JSON.
pub fn verify_descriptor(
    body: &[u8],
    sig: &[u8],
    keys: &[PinnedKey],
    target: Target,
    latest: &str,
    current: &str,
) -> Result<Package, UpdateError> {
    let latest = checked_latest(latest, current)?;
    if body.len() > MAX_DESCRIPTOR_BYTES || sig.len() > MAX_DESCRIPTOR_BYTES {
        return Err(UpdateError::TooLarge);
    }
    verify_signature(body, sig, keys).map_err(|_| UpdateError::BadSignature)?;
    let d: Descriptor = serde_json::from_slice(body).map_err(|_| UpdateError::Mismatch)?;
    let sha_ok = d.sha256.len() == 64
        && d.sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    if d.v != 1
        || d.product != PRODUCT
        || d.platform != target.platform()
        || d.arch != target.arch()
        || d.version != latest
        || d.asset != target.asset_name(&latest)
        || !sha_ok
        || d.size == 0
    {
        return Err(UpdateError::Mismatch);
    }
    if d.size > MAX_PACKAGE_BYTES {
        return Err(UpdateError::TooLarge);
    }
    // Phiên bản trong gói (đã ký) phải lớn hơn bản đang chạy - `latest` đã so ở trên và `version` == `latest`.
    Ok(Package {
        version: d.version,
        asset: d.asset,
        size: d.size,
        sha256: d.sha256,
    })
}

/// Kiểm SHA-256 + cỡ của tệp đã tải (bước 3).
pub fn verify_file(path: &Path, pkg: &Package) -> Result<(), UpdateError> {
    let mut f = std::fs::File::open(path).map_err(|_| UpdateError::Io)?;
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut n: u64 = 0;
    loop {
        let k = std::io::Read::read(&mut f, &mut buf).map_err(|_| UpdateError::Io)?;
        if k == 0 {
            break;
        }
        h.update(&buf[..k]);
        n += k as u64;
    }
    if n != pkg.size {
        return Err(UpdateError::HashMismatch);
    }
    let hex = to_hex(&h.finalize());
    if hex == pkg.sha256 {
        Ok(())
    } else {
        Err(UpdateError::HashMismatch)
    }
}

pub(super) fn to_hex(b: &[u8]) -> String {
    use std::fmt::Write as _;
    b.iter().fold(String::with_capacity(b.len() * 2), |mut s, x| {
        let _ = write!(s, "{x:02x}");
        s
    })
}

/// Xoá mọi tệp tạm của cập nhật trong `dir` (gói, `.part`). Gọi khi huỷ/lỗi và ở lần mở đầu tiên sau khi cập nhật.
pub fn clean(dir: &Path) {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return;
    };
    for e in rd.flatten() {
        let name = e.file_name();
        let name = name.to_string_lossy();
        if name.starts_with(&format!("{PRODUCT}_"))
            && [".exe", ".apk", ".part"].iter().any(|x| name.ends_with(x))
        {
            let _ = std::fs::remove_file(e.path());
        }
    }
}

struct Endpoints<'a> {
    base: &'a str,
    keys: &'a [PinnedKey],
    https_only: bool,
}

const PRODUCTION: Endpoints<'static> = Endpoints {
    base: RELEASE_BASE,
    keys: keys::UPDATER,
    https_only: true,
};

/// Toàn bộ bước 1-3: trả đường dẫn gói đã kiểm trong `dir`. `progress(đã_tải, tổng)` gọi sau mỗi khối; `cancel` đặt
/// `true` ⇒ dừng ở khối kế tiếp. Lỗi/huỷ ⇒ không còn tệp tạm nào trong `dir`.
pub async fn fetch_package(
    dir: &Path,
    target: Target,
    latest: &str,
    current: &str,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<PathBuf, UpdateError> {
    fetch_verified(dir, target, latest, current, cancel, progress)
        .await
        .map(|(p, _)| p)
}

/// Như [`fetch_package`], trả kèm mô tả gói đã kiểm (để kiểm lại ngay trước khi chạy - [`super::install`]).
pub async fn fetch_verified(
    dir: &Path,
    target: Target,
    latest: &str,
    current: &str,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<(PathBuf, Package), UpdateError> {
    fetch_with(&PRODUCTION, dir, target, latest, current, cancel, progress).await
}

async fn fetch_with(
    ep: &Endpoints<'_>,
    dir: &Path,
    target: Target,
    latest: &str,
    current: &str,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<(PathBuf, Package), UpdateError> {
    let latest = checked_latest(latest, current)?;
    let r = run(ep, dir, target, &latest, current, cancel, progress).await;
    if r.is_err() {
        clean(dir);
    }
    r
}

async fn run(
    ep: &Endpoints<'_>,
    dir: &Path,
    target: Target,
    latest: &str,
    current: &str,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<(PathBuf, Package), UpdateError> {
    let client = client(ep.https_only)?;
    let (d_url, s_url, a_url) = urls(ep.base, target, latest);
    let body = get_small(&client, &d_url).await?;
    let sig = get_small(&client, &s_url).await?;
    let pkg = verify_descriptor(&body, &sig, ep.keys, target, latest, current)?;

    std::fs::create_dir_all(dir).map_err(|_| UpdateError::Io)?;
    clean(dir);
    let part = dir.join(format!("{}.part", pkg.asset));
    download(&client, &a_url, &part, pkg.size, cancel, progress).await?;
    verify_file(&part, &pkg)?;
    let done = dir.join(&pkg.asset);
    std::fs::rename(&part, &done).map_err(|_| UpdateError::Io)?;
    Ok((done, pkg))
}

fn client(https_only: bool) -> Result<reqwest::Client, UpdateError> {
    crate::monitor::net::ensure_crypto_provider();
    let policy = reqwest::redirect::Policy::custom(move |a| {
        let ok = a.previous().len() < 5
            && (!https_only || a.url().scheme() == "https")
            && a.url()
                .host_str()
                .is_some_and(|h| ALLOWED_HOSTS.contains(&h) || !https_only);
        if ok { a.follow() } else { a.stop() }
    });
    let builder = reqwest::Client::builder();
    #[cfg(target_os = "android")]
    let builder = builder.tls_certs_only(crate::monitor::net::mozilla_roots());
    builder
        .redirect(policy)
        .https_only(https_only)
        .user_agent(USER_AGENT)
        .connect_timeout(READ_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        .pool_max_idle_per_host(1)
        .build()
        .map_err(|_| UpdateError::Network)
}

async fn get_small(client: &reqwest::Client, url: &str) -> Result<Vec<u8>, UpdateError> {
    let mut resp = client.get(url).send().await.map_err(|_| UpdateError::Network)?;
    if resp.status() != reqwest::StatusCode::OK {
        return Err(UpdateError::Network);
    }
    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| UpdateError::Network)? {
        if buf.len() + chunk.len() > MAX_DESCRIPTOR_BYTES {
            return Err(UpdateError::TooLarge);
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

async fn download(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    size: u64,
    cancel: &AtomicBool,
    progress: &mut (dyn FnMut(u64, u64) + Send),
) -> Result<(), UpdateError> {
    let mut resp = client.get(url).send().await.map_err(|_| UpdateError::Network)?;
    if resp.status() != reqwest::StatusCode::OK {
        return Err(UpdateError::Network);
    }
    if resp.content_length().is_some_and(|n| n != size) {
        return Err(UpdateError::HashMismatch);
    }
    let mut f = std::fs::File::create(dest).map_err(|_| UpdateError::Io)?;
    let mut got: u64 = 0;
    progress(0, size);
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err(UpdateError::Cancelled);
        }
        let Some(chunk) = resp.chunk().await.map_err(|_| UpdateError::Network)? else {
            break;
        };
        got += chunk.len() as u64;
        if got > size {
            return Err(UpdateError::TooLarge);
        }
        f.write_all(&chunk).map_err(|_| UpdateError::Io)?;
        progress(got, size);
    }
    if cancel.load(Ordering::Relaxed) {
        return Err(UpdateError::Cancelled);
    }
    f.sync_all().map_err(|_| UpdateError::Io)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    //! Sáu ca bắt buộc của `APP_INTEGRITY.md` 2.7 (ADR-0011 mục 4; `app-integrity.json` `update_gate.silent_test` trỏ tệp này):
    //! (a) hợp lệ, (b) SHA-256 sai, (c) chữ ký sai, (d) phiên bản không mới hơn, (e) huỷ giữa chừng, (f) phát lại mô tả gói bản cũ -
    //! và mọi ca dừng đều không để lại tệp tạm. Phần "cài + khởi động lại đúng màn hình" của ca (a): test Rust ở `install.rs`
    //! (`kiem_lai_goi_truoc_khi_chay`, lệnh Scoop mở lại) và test Dart `apps/tmylink/test/update_install_test.dart`
    //! (lưu màn hình, chạy bộ cài, thoát; mở lại đúng thẻ); bước cài NSIS thật kiểm tay mỗi bản phát hành lớn.
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::URL_SAFE_NO_PAD as B64;
    use ed25519_dalek::{Signer, SigningKey};
    use wiremock::matchers::{method, path};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    const CUR: &str = "26.12.0401";
    const NEW: &str = "26.12.1001";
    const T: Target = Target::WindowsX64;

    fn sk(seed: u8) -> SigningKey {
        SigningKey::from_bytes(&[seed; 32])
    }

    fn pinned() -> Vec<PinnedKey> {
        vec![("u", sk(7).verifying_key().to_bytes())]
    }

    fn sign(body: &[u8], key: &SigningKey, kid: &str) -> Vec<u8> {
        let h = B64.encode(format!(r#"{{"alg":"EdDSA","kid":"{kid}"}}"#));
        let s = key.sign(format!("{h}.{}", B64.encode(body)).as_bytes());
        format!("{h}..{}", B64.encode(s.to_bytes())).into_bytes()
    }

    fn sha(b: &[u8]) -> String {
        to_hex(&Sha256::digest(b))
    }

    fn descriptor(version: &str, pkg: &[u8], sha256: &str) -> Vec<u8> {
        descriptor_for(T, version, pkg, sha256)
    }

    fn descriptor_for(t: Target, version: &str, pkg: &[u8], sha256: &str) -> Vec<u8> {
        serde_json::to_vec(&serde_json::json!({
            "v": 1, "product": "tsutmylink", "platform": t.platform(), "arch": t.arch(), "version": version,
            "asset": t.asset_name(version), "size": pkg.len(), "sha256": sha256
        }))
        .unwrap()
    }

    struct Release {
        version: &'static str,
        descriptor: Vec<u8>,
        sig: Vec<u8>,
        pkg: Vec<u8>,
    }

    fn release(version: &'static str) -> Release {
        let pkg: Vec<u8> = (0..200_000u32).map(|i| (i % 251) as u8).collect();
        let descriptor = descriptor(version, &pkg, &sha(&pkg));
        let sig = sign(&descriptor, &sk(7), "u");
        Release {
            version,
            descriptor,
            sig,
            pkg,
        }
    }

    async fn serve(r: &Release, delay: Option<Duration>) -> MockServer {
        let s = MockServer::start().await;
        let (d, g, a) = urls("", T, r.version);
        for (p, b) in [(d, &r.descriptor), (g, &r.sig)] {
            Mock::given(method("GET"))
                .and(path(p))
                .respond_with(ResponseTemplate::new(200).set_body_bytes(b.clone()))
                .mount(&s)
                .await;
        }
        let mut resp = ResponseTemplate::new(200).set_body_bytes(r.pkg.clone());
        if let Some(d) = delay {
            resp = resp.set_delay(d);
        }
        Mock::given(method("GET"))
            .and(path(a))
            .respond_with(resp)
            .mount(&s)
            .await;
        s
    }

    async fn go(
        s: &MockServer,
        dir: &Path,
        latest: &str,
        cancel: &AtomicBool,
    ) -> Result<PathBuf, UpdateError> {
        let base = s.uri();
        let keys = pinned();
        let ep = Endpoints {
            base: &base,
            keys: &keys,
            https_only: false,
        };
        let mut last = (0, 0);
        let r = fetch_with(&ep, dir, T, latest, CUR, cancel, &mut |a, b| last = (a, b)).await;
        if let Ok((p, pkg)) = &r {
            assert_eq!(last.0, last.1, "tiến trình tới 100%");
            // Mô tả trả về khớp tệp trên đĩa ⇒ bước kiểm lại trước khi chạy dùng được ngay.
            assert_eq!(
                super::super::install::checked_installer(dir, T, pkg).as_ref(),
                Ok(p)
            );
        }
        r.map(|(p, _)| p)
    }

    fn files(dir: &Path) -> Vec<String> {
        std::fs::read_dir(dir)
            .map(|rd| {
                rd.flatten()
                    .map(|e| e.file_name().to_string_lossy().into_owned())
                    .collect()
            })
            .unwrap_or_default()
    }

    #[tokio::test]
    async fn a_goi_hop_le_tai_ve_dung_tep() {
        let r = release(NEW);
        let s = serve(&r, None).await;
        let dir = tempfile::tempdir().unwrap();
        let p = go(&s, dir.path(), NEW, &AtomicBool::new(false)).await.unwrap();
        assert_eq!(p, dir.path().join(T.asset_name(NEW)));
        assert_eq!(std::fs::read(&p).unwrap(), r.pkg);
        assert_eq!(files(dir.path()), vec![T.asset_name(NEW)], "không còn .part");
        // Không cookie/định danh: chỉ UA chung.
        let req = &s.received_requests().await.unwrap()[0];
        assert_eq!(req.headers.get("user-agent").unwrap(), USER_AGENT);
        assert!(req.headers.get("cookie").is_none() && req.headers.get("x-tsu-app").is_none());
    }

    #[tokio::test]
    async fn b_sha256_sai_thi_dung_va_xoa_tep_tam() {
        let mut r = release(NEW);
        r.pkg[1000] ^= 0xff; // gói bị tráo trên đường, mô tả vẫn đúng chữ ký
        let s = serve(&r, None).await;
        let dir = tempfile::tempdir().unwrap();
        let e = go(&s, dir.path(), NEW, &AtomicBool::new(false))
            .await
            .unwrap_err();
        assert_eq!(e, UpdateError::HashMismatch);
        assert_eq!(files(dir.path()), Vec::<String>::new());
    }

    #[tokio::test]
    async fn c_chu_ky_sai_thi_dung_truoc_khi_tai_goi() {
        let mut r = release(NEW);
        r.sig = sign(&r.descriptor, &sk(8), "u"); // khoá lạ, cùng kid
        let s = serve(&r, None).await;
        let dir = tempfile::tempdir().unwrap();
        let e = go(&s, dir.path(), NEW, &AtomicBool::new(false))
            .await
            .unwrap_err();
        assert_eq!(e, UpdateError::BadSignature);
        assert_eq!(files(dir.path()), Vec::<String>::new());
        let got = s.received_requests().await.unwrap();
        assert!(
            got.iter()
                .all(|q| !q.url.path().to_ascii_lowercase().ends_with(".exe")),
            "không tải gói khi chữ ký sai"
        );
        // kid chưa ghim, chữ ký hỏng ⇒ cũng dừng.
        let k = pinned();
        assert_eq!(
            verify_descriptor(
                &r.descriptor,
                &sign(&r.descriptor, &sk(7), "khac"),
                &k,
                T,
                NEW,
                CUR
            ),
            Err(UpdateError::BadSignature)
        );
        assert_eq!(
            verify_descriptor(&r.descriptor, b"x..y", &k, T, NEW, CUR),
            Err(UpdateError::BadSignature)
        );
        // Khoá updater thật không nhận mô tả ký bằng khoá thử; không ghim khoá nào ⇒ không nhận gì.
        for keys in [keys::UPDATER, &[]] {
            assert_eq!(
                verify_descriptor(&r.descriptor, &r.sig, keys, T, NEW, CUR),
                Err(UpdateError::BadSignature)
            );
        }
    }

    #[tokio::test]
    async fn d_phien_ban_khong_moi_hon_thi_dung() {
        let k = pinned();
        // latest ≤ bản đang chạy ⇒ không cả tải.
        for v in [CUR, "26.12.0301", "v26.12.1001", "26.12.1001/../x", ""] {
            let dir = tempfile::tempdir().unwrap();
            let s = MockServer::start().await;
            let e = go(&s, dir.path(), v, &AtomicBool::new(false)).await.unwrap_err();
            assert_eq!(e, UpdateError::NotNewer, "{v}");
            assert!(s.received_requests().await.unwrap().is_empty());
        }
        // Mô tả gói khác sản phẩm/nền tảng/tên tệp ⇒ dừng.
        let pkg = b"x";
        for patch in [
            ("product", "tsufiles"),
            ("platform", "linux"),
            ("asset", "evil.exe"),
            ("arch", "arm64"),
        ] {
            let mut j: serde_json::Value = serde_json::from_slice(&descriptor(NEW, pkg, &sha(pkg))).unwrap();
            j[patch.0] = patch.1.into();
            let b = serde_json::to_vec(&j).unwrap();
            assert_eq!(
                verify_descriptor(&b, &sign(&b, &sk(7), "u"), &k, T, NEW, CUR),
                Err(UpdateError::Mismatch),
                "{patch:?}"
            );
        }
        // Khai cỡ vượt trần ⇒ dừng.
        let mut j: serde_json::Value = serde_json::from_slice(&descriptor(NEW, pkg, &sha(pkg))).unwrap();
        j["size"] = (MAX_PACKAGE_BYTES + 1).into();
        let b = serde_json::to_vec(&j).unwrap();
        assert_eq!(
            verify_descriptor(&b, &sign(&b, &sk(7), "u"), &k, T, NEW, CUR),
            Err(UpdateError::TooLarge)
        );
    }

    /// (f) APP_INTEGRITY 2.7: mô tả gói ký hợp lệ của bản CŨ phát lại dưới thư mục bản mới ⇒ `version` lệch `latest` ⇒ dừng.
    #[test]
    fn f_mo_ta_goi_ban_cu_phat_lai_thi_dung() {
        let old = release("26.12.0301");
        assert_eq!(
            verify_descriptor(&old.descriptor, &old.sig, &pinned(), T, NEW, CUR),
            Err(UpdateError::Mismatch)
        );
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn e_huy_giua_chung_ve_modal_khong_sot_tep_tam() {
        let r = release(NEW);
        let s = serve(&r, None).await;
        let dir = tempfile::tempdir().unwrap();
        let cancel = AtomicBool::new(false);
        let base = s.uri();
        let keys = pinned();
        let ep = Endpoints {
            base: &base,
            keys: &keys,
            https_only: false,
        };
        // Huỷ ngay sau khối đầu tiên (như người dùng bấm **Huỷ** khi đang tải).
        let e = fetch_with(&ep, dir.path(), T, NEW, CUR, &cancel, &mut |got, _| {
            if got > 0 {
                cancel.store(true, Ordering::Relaxed);
            }
        })
        .await
        .unwrap_err();
        assert_eq!(e, UpdateError::Cancelled);
        assert!(files(dir.path()).is_empty(), "{:?}", files(dir.path()));
    }

    #[tokio::test]
    async fn loi_mang_hoac_thieu_tep_thi_dung() {
        let s = MockServer::start().await; // không có tệp nào ⇒ 404
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            go(&s, dir.path(), NEW, &AtomicBool::new(false))
                .await
                .unwrap_err(),
            UpdateError::Network
        );
        assert_eq!(files(dir.path()), Vec::<String>::new());
    }

    /// Mô tả gói do chính `packaging/tools/mo_ta_goi.py` (workflow phát hành) sinh + ký phải qua được bộ kiểm của app. Mẫu ký bằng
    /// khoá dùng một lần đã bỏ, chỉ giữ khoá công khai.
    #[test]
    fn mo_ta_cua_workflow_phat_hanh_duoc_chap_nhan() {
        let body = include_bytes!("../../../../data/updater/mau/mo-ta.json");
        let sig = include_bytes!("../../../../data/updater/mau/mo-ta.json.sig");
        let jwks: serde_json::Value =
            serde_json::from_str(include_str!("../../../../data/updater/mau/jwks.json")).unwrap();
        let x = B64.decode(jwks["keys"][0]["x"].as_str().unwrap()).unwrap();
        let keys: [PinnedKey; 1] = [("thu", x.try_into().unwrap())];
        let pkg = verify_descriptor(body, sig, &keys, T, NEW, CUR).unwrap();
        assert_eq!((pkg.version.as_str(), pkg.size), (NEW, 7000));
        assert_eq!(pkg.sha256, sha(&b"goi thu".repeat(1000)));
    }

    #[test]
    fn ten_tep_android_theo_khuon_versioning() {
        let (d, _, a) = urls(RELEASE_BASE, Target::AndroidArm64, NEW);
        assert!(
            d.ends_with("/v26.12.1001/tsutmylink_26.12.1001_update-android-arm64.json"),
            "{d}"
        );
        assert!(
            a.ends_with("/v26.12.1001/tsutmylink_26.12.1001_android-arm64.apk"),
            "{a}"
        );
        assert_eq!(
            Target::AndroidUniversal.asset_name(NEW),
            "tsutmylink_26.12.1001_android-universal.apk"
        );
        assert_eq!(
            Target::AndroidUniversal.descriptor_name(NEW),
            "tsutmylink_26.12.1001_update-android-universal.json"
        );
    }

    /// Mỗi đích chỉ nhận mô tả gói của chính nó: mô tả ký đúng của đích khác (vd. bản universal đặt thay bản arm64, bản Windows
    /// đặt thay bản Android) ⇒ dừng. Các bước (b)-(f) còn lại dùng chung mã với Windows.
    #[tokio::test]
    async fn moi_dich_chi_nhan_mo_ta_cua_minh() {
        let k = pinned();
        let pkg: Vec<u8> = (0..50_000u32).map(|i| (i % 13) as u8).collect();
        for t in Target::ALL {
            let b = descriptor_for(t, NEW, &pkg, &sha(&pkg));
            let s = sign(&b, &sk(7), "u");
            let ok = verify_descriptor(&b, &s, &k, t, NEW, CUR).unwrap();
            assert_eq!(ok.asset, t.asset_name(NEW));
            for other in Target::ALL.into_iter().filter(|o| *o != t) {
                assert_eq!(
                    verify_descriptor(&b, &s, &k, other, NEW, CUR),
                    Err(UpdateError::Mismatch),
                    "{t:?} ⇒ {other:?}"
                );
            }
            // Đi trọn đường tải với máy chủ thử: gói đúng ⇒ tệp `.apk`/`.exe` đúng tên; SHA-256 sai ⇒ không sót tệp.
            for good in [true, false] {
                let srv = MockServer::start().await;
                let (d, g, a) = urls("", t, NEW);
                let body = if good { pkg.clone() } else { b"khac".repeat(10) };
                for (p, x) in [(d, b.clone()), (g, s.clone()), (a, body)] {
                    Mock::given(method("GET"))
                        .and(path(p))
                        .respond_with(ResponseTemplate::new(200).set_body_bytes(x))
                        .mount(&srv)
                        .await;
                }
                let dir = tempfile::tempdir().unwrap();
                let base = srv.uri();
                let ep = Endpoints {
                    base: &base,
                    keys: &k,
                    https_only: false,
                };
                let r = fetch_with(
                    &ep,
                    dir.path(),
                    t,
                    NEW,
                    CUR,
                    &AtomicBool::new(false),
                    &mut |_, _| {},
                )
                .await;
                if good {
                    assert_eq!(files(dir.path()), vec![t.asset_name(NEW)]);
                } else {
                    assert!(r.is_err(), "{t:?}");
                    assert!(files(dir.path()).is_empty(), "{t:?}");
                }
            }
        }
    }

    #[test]
    fn url_dung_tu_hang_so() {
        let (d, g, a) = urls(RELEASE_BASE, T, NEW);
        assert_eq!(
            d,
            // GHLINK-MAY: kiểm URL tải gói cập nhật dựng đúng từ hằng thư mục Release
            "https://github.com/TsuTmyLINK/tsutmylink/releases/download/v26.12.1001/tsutmylink_26.12.1001_update-windows-x64.json"
        );
        assert_eq!(g, format!("{d}.sig"));
        assert!(a.ends_with("/v26.12.1001/tsutmylink_26.12.1001_windows-x64-setup.exe"));
    }

    #[test]
    fn don_tep_tam_chi_xoa_tep_cua_app() {
        let dir = tempfile::tempdir().unwrap();
        for n in [
            "tsutmylink_1_windows-x64-setup.exe",
            "tsutmylink_1.exe.part",
            "tsutmylink_1_android-arm64.apk",
            "khac.exe",
            "ghi-chu.txt",
        ] {
            std::fs::write(dir.path().join(n), b"x").unwrap();
        }
        clean(dir.path());
        let mut f = files(dir.path());
        f.sort();
        assert_eq!(f, vec!["ghi-chu.txt", "khac.exe"]);
    }
}
