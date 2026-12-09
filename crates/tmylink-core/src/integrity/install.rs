//! Cập nhật một chạm - nhận biết kênh cài lúc chạy + chạy bộ cài tách rời (`APP_INTEGRITY.md` mục 2.7, ADR-0011 mục 2.1-2.2).
//!
//! Gói đã tải + kiểm ở [`super::update`]. Ở đây: kiểm lại gói ngay trước khi chạy (tệp trong thư mục đệm có thể bị
//! đổi giữa hai bước), rồi khởi chạy tiến trình tách rời - app thoát ngay sau đó để bộ cài thay tệp.
//!
//! Không mạng, không `unsafe`: kênh nhận biết theo đường dẫn chương trình (gói MSIX luôn chạy từ thư mục `WindowsApps`,
//! Scoop từ `scoop\apps\<tên>\`), không gọi API Win32.

use super::update::{Package, Target, UpdateError, verify_file};
use super::{Channel, PRODUCT};
use std::path::{Path, PathBuf};

/// Tham số dòng lệnh của bộ cài NSIS ở chế độ cập nhật (ADR-0011 mục 2.1).
pub const INSTALLER_ARGS: &[&str] = &["/S", "/UPDATE", "/RELAUNCH"];
/// Tham số app nhận khi được bộ cài mở lại: mở lại màn hình đã lưu + dọn tệp tạm.
pub const AFTER_UPDATE_ARG: &str = "--after-update";
/// Thời gian chờ app đóng trước khi `scoop update` (giây) - cùng trần với bộ cài NSIS.
pub const WAIT_EXIT_SECS: u32 = 60;

/// Cách cập nhật theo kênh cài thực tế của bản đang chạy.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallRoute {
    /// Bộ cài NSIS (tải từ GitHub hoặc cài bằng winget): tải gói + chạy `setup.exe /S /UPDATE /RELAUNCH`.
    Nsis,
    /// Scoop: chạy ẩn `scoop update tsutmylink` rồi mở lại - không tự ghi đè tệp Scoop quản lý.
    Scoop,
    /// Gói MSIX (Microsoft Store): mở trang sản phẩm Store - nền tảng tự cập nhật.
    Store,
    /// Không cập nhật tại chỗ được (nền tảng khác Windows, bản chạy từ thư mục dựng): **Tải thủ công**.
    Manual,
}

impl InstallRoute {
    /// Kênh bản kê mà cổng phiên bản phải đọc: đúng nơi tuyến này lấy bản mới. Scoop dùng chung tệp dựng kênh `github` nhưng
    /// cập nhật từ bucket, nên đọc `latest` của `scoop` - bucket chậm hơn Release thì không khoá (`APP_INTEGRITY.md` mục 2.1).
    /// Tuyến khác giữ kênh biết lúc dựng `built`.
    #[must_use]
    pub fn manifest_channel(self, built: Channel) -> Channel {
        match self {
            Self::Scoop => Channel::Scoop,
            Self::Nsis | Self::Store | Self::Manual => built,
        }
    }
}

/// Nhận biết kênh từ đường dẫn tệp chạy (ADR-0011 mục 2.2). Hàm thuần - test chạy trên mọi hệ điều hành.
#[must_use]
pub fn route_for_exe(exe: &str) -> InstallRoute {
    let p = exe.replace('/', "\\").to_ascii_lowercase();
    if p.contains("\\windowsapps\\") {
        InstallRoute::Store
    } else if p.contains(&format!("\\scoop\\apps\\{PRODUCT}\\")) {
        InstallRoute::Scoop
    } else if p.contains("\\build\\windows\\") {
        // Bản dựng của lập trình viên (`flutter run`/`flutter build`): không có bộ cài để thay.
        InstallRoute::Manual
    } else {
        InstallRoute::Nsis
    }
}

/// Kênh của bản đang chạy: chỉ Windows có cập nhật tại chỗ; nền tảng khác (Android làm ở Phase P9) ⇒ [`InstallRoute::Manual`].
#[must_use]
pub fn current_route() -> InstallRoute {
    if !cfg!(windows) {
        return InstallRoute::Manual;
    }
    std::env::current_exe().map_or(InstallRoute::Manual, |e| route_for_exe(&e.to_string_lossy()))
}

/// Kiểm lại gói `pkg` trong `dir` ngay trước khi chạy: tên tệp đúng mẫu của phiên bản (không có thành phần đường dẫn),
/// cỡ + SHA-256 trùng mô tả đã ký. Trả đường dẫn tệp được phép chạy.
pub fn checked_installer(dir: &Path, target: Target, pkg: &Package) -> Result<PathBuf, UpdateError> {
    let v_ok = !pkg.version.is_empty()
        && pkg.version.len() <= 32
        && pkg
            .version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    if !v_ok || pkg.asset != target.asset_name(&pkg.version) {
        return Err(UpdateError::Mismatch);
    }
    let path = dir.join(&pkg.asset);
    if path.parent() != Some(dir) {
        return Err(UpdateError::Mismatch);
    }
    verify_file(&path, pkg)?;
    Ok(path)
}

/// Kiểm lại gói rồi chạy bộ cài tách rời `setup.exe /S /UPDATE /RELAUNCH` (không cửa sổ, không UAC - bộ cài theo người
/// dùng). Thành công ⇒ người gọi PHẢI thoát app ngay: bộ cài chờ app đóng tối đa 60 giây.
pub fn launch_installer(dir: &Path, target: Target, pkg: &Package) -> Result<(), UpdateError> {
    let path = checked_installer(dir, target, pkg)?;
    spawn_detached(&path, INSTALLER_ARGS.iter().map(|s| (*s).to_owned()).collect())
}

/// Lệnh PowerShell chạy ẩn cho kênh Scoop: chờ tiến trình `pid` thoát, `scoop update`, mở lại app qua thư mục `current`
/// (ổn định giữa các phiên bản). `exe` vào lệnh trong chuỗi nháy đơn đã thoát.
#[must_use]
pub fn scoop_script(pid: u32, exe: &str) -> String {
    let relaunch = scoop_current_exe(exe).unwrap_or_else(|| exe.to_owned());
    let quoted = relaunch.replace('\'', "''");
    format!(
        "Wait-Process -Id {pid} -Timeout {WAIT_EXIT_SECS} -ErrorAction SilentlyContinue; \
         scoop update {PRODUCT}; \
         Start-Process -FilePath '{quoted}' -ArgumentList '{AFTER_UPDATE_ARG}'"
    )
}

/// `...\scoop\apps\tsutmylink\<phiên bản>\x.exe` ⇒ `...\scoop\apps\tsutmylink\current\x.exe`.
fn scoop_current_exe(exe: &str) -> Option<String> {
    let norm = exe.replace('/', "\\");
    let marker = format!("\\scoop\\apps\\{PRODUCT}\\");
    let at = norm.to_ascii_lowercase().find(&marker)? + marker.len();
    let rest = &norm[at..];
    let slash = rest.find('\\')?;
    Some(format!("{}current{}", &norm[..at], &rest[slash..]))
}

/// Chạy cập nhật Scoop tách rời rồi người gọi thoát app.
pub fn launch_scoop() -> Result<(), UpdateError> {
    let exe = std::env::current_exe().map_err(|_| UpdateError::Io)?;
    let script = scoop_script(std::process::id(), &exe.to_string_lossy());
    spawn_detached(
        Path::new("powershell.exe"),
        vec![
            "-NoProfile".into(),
            "-NonInteractive".into(),
            "-WindowStyle".into(),
            "Hidden".into(),
            "-Command".into(),
            script,
        ],
    )
}

#[cfg(windows)]
fn spawn_detached(program: &Path, args: Vec<String>) -> Result<(), UpdateError> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW: sống sau khi app thoát, không bật cửa sổ console.
    const FLAGS: u32 = 0x0000_0008 | 0x0000_0200 | 0x0800_0000;
    Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(FLAGS)
        .spawn()
        .map(drop)
        .map_err(|_| UpdateError::Io)
}

#[cfg(not(windows))]
fn spawn_detached(_program: &Path, _args: Vec<String>) -> Result<(), UpdateError> {
    // Chỉ Windows cập nhật tại chỗ (ADR-0011); nền tảng khác đi đường **Tải thủ công**.
    Err(UpdateError::Io)
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;
    use sha2::{Digest, Sha256};

    const V: &str = "26.12.1001";
    const T: Target = Target::WindowsX64;

    #[test]
    fn nhan_biet_kenh_theo_duong_dan() {
        let cases = [
            (
                r"C:\Program Files\WindowsApps\TsuMIND.TmyLINK_26.12.1001.0_x64__abc\tmylink.exe",
                InstallRoute::Store,
            ),
            (
                r"D:\WindowsApps\TsuMIND.TmyLINK_1\tmylink.exe",
                InstallRoute::Store,
            ),
            (
                r"C:\Users\an\scoop\apps\tsutmylink\26.12.0401\tmylink.exe",
                InstallRoute::Scoop,
            ),
            (
                r"C:\Users\an\scoop\apps\tsutmylink\current\tmylink.exe",
                InstallRoute::Scoop,
            ),
            (
                r"C:\Users\an\AppData\Local\Programs\TsuMIND\Tsu Tmy LINK\tmylink.exe",
                InstallRoute::Nsis,
            ),
            (
                r"C:\Users\an\AppData\Local\Tsu Tmy LINK\tmylink.exe",
                InstallRoute::Nsis,
            ),
            (
                r"C:\src\apps\tmylink\build\windows\x64\runner\Release\tmylink.exe",
                InstallRoute::Manual,
            ),
            // Scoop của sản phẩm khác không phải kênh Scoop của app này.
            (
                r"C:\Users\an\scoop\apps\tsutmylink-beta\1\tmylink.exe",
                InstallRoute::Nsis,
            ),
        ];
        for (exe, want) in cases {
            assert_eq!(route_for_exe(exe), want, "{exe}");
        }
    }

    #[test]
    fn chi_tuyen_scoop_doi_kenh_ban_ke() {
        let scoop = route_for_exe(r"C:\Users\an\scoop\apps\tsutmylink\current\tmylink.exe");
        assert_eq!(scoop.manifest_channel(Channel::Github), Channel::Scoop);
        for route in [InstallRoute::Nsis, InstallRoute::Store, InstallRoute::Manual] {
            for built in [Channel::Github, Channel::Play, Channel::MsStore] {
                assert_eq!(route.manifest_channel(built), built, "{route:?}");
            }
        }
    }

    #[test]
    fn lenh_scoop_mo_lai_qua_current_va_thoat_nhay() {
        let s = scoop_script(
            42,
            r"C:\Users\O'Hara\scoop\apps\tsutmylink\26.12.0401\tmylink.exe",
        );
        assert!(s.starts_with("Wait-Process -Id 42 -Timeout 60"));
        assert!(s.contains("scoop update tsutmylink;"));
        assert!(
            s.contains(r"'C:\Users\O''Hara\scoop\apps\tsutmylink\current\tmylink.exe'"),
            "{s}"
        );
        assert!(s.ends_with("-ArgumentList '--after-update'"));
        // Không tìm được đoạn phiên bản ⇒ giữ nguyên đường dẫn.
        assert!(scoop_script(1, r"C:\x\tmylink.exe").contains(r"'C:\x\tmylink.exe'"));
    }

    fn pkg_on_disk(dir: &Path, body: &[u8]) -> Package {
        let asset = T.asset_name(V);
        std::fs::write(dir.join(&asset), body).unwrap();
        let h = Sha256::digest(body);
        Package {
            version: V.into(),
            asset,
            size: body.len() as u64,
            sha256: super::super::update::to_hex(&h),
        }
    }

    #[test]
    fn kiem_lai_goi_truoc_khi_chay() {
        let dir = tempfile::tempdir().unwrap();
        let pkg = pkg_on_disk(dir.path(), b"setup");
        assert_eq!(
            checked_installer(dir.path(), T, &pkg).unwrap(),
            dir.path().join(&pkg.asset)
        );

        // Tệp bị đổi sau khi tải ⇒ từ chối.
        std::fs::write(dir.path().join(&pkg.asset), b"setuq").unwrap();
        assert_eq!(
            checked_installer(dir.path(), T, &pkg),
            Err(UpdateError::HashMismatch)
        );

        // Tên tệp lạ / có thành phần đường dẫn / phiên bản lạ ⇒ từ chối trước khi đọc tệp.
        for (version, asset) in [
            (V, "khac.exe".to_owned()),
            (V, format!("..\\{}", T.asset_name(V))),
            ("../1", T.asset_name("../1")),
            ("", T.asset_name("")),
        ] {
            let p = Package {
                version: version.into(),
                asset,
                ..pkg.clone()
            };
            assert_eq!(checked_installer(dir.path(), T, &p), Err(UpdateError::Mismatch));
        }
    }

    #[cfg(not(windows))]
    #[test]
    fn ngoai_windows_khong_chay_bo_cai() {
        let dir = tempfile::tempdir().unwrap();
        let pkg = pkg_on_disk(dir.path(), b"setup");
        assert_eq!(launch_installer(dir.path(), T, &pkg), Err(UpdateError::Io));
        assert_eq!(current_route(), InstallRoute::Manual);
    }
}
