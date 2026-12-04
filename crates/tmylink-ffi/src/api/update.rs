//! Cập nhật một chạm (DP-0003 M2, ADR-0011): nhận biết kênh cài, tải + kiểm gói có tiến trình/huỷ, chạy bộ cài tách rời.
//!
//! Luồng giao diện: [`update_route`] ⇒ `nsis`: [`update_download`] (luồng tiến trình) ⇒ [`update_install`] ⇒ thoát app;
//! `scoop`: [`update_install_scoop`] ⇒ thoát app; `store`/`manual`: mở trang (giới hạn nền tảng) / **Tải thủ công**.
//! Lỗi trả mã ổn định `update.*` để giao diện hiện một câu + **Thử lại** + **Tải thủ công**.

use super::error::{ApiError, ApiResult};
use crate::frb_generated::StreamSink;
use flutter_rust_bridge::frb;
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tmylink_core::integrity::install::{self, InstallRoute};
use tmylink_core::integrity::update::{self, Package, Target, UpdateError};

/// Bước tối thiểu giữa hai sự kiện tiến trình (byte) - tránh dội hàng nghìn sự kiện qua cầu.
const PROGRESS_STEP: u64 = 256 * 1024;

/// Cách cập nhật theo kênh cài thực tế (ADR-0011 mục 2.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdateRoute {
    /// Bộ cài NSIS (GitHub, winget): tải + cài ngầm.
    Nsis,
    /// Scoop: `scoop update` chạy ẩn.
    Scoop,
    /// Microsoft Store: mở trang sản phẩm.
    Store,
    /// Không cập nhật tại chỗ được: **Tải thủ công**.
    Manual,
}

/// Kênh của bản đang chạy (đọc đường dẫn tệp chạy, không mạng).
#[frb(sync)]
#[must_use]
pub fn update_route() -> UpdateRoute {
    match install::current_route() {
        InstallRoute::Nsis => UpdateRoute::Nsis,
        InstallRoute::Scoop => UpdateRoute::Scoop,
        InstallRoute::Store => UpdateRoute::Store,
        InstallRoute::Manual => UpdateRoute::Manual,
    }
}

/// Sự kiện của lượt tải: tiến trình, rồi một sự kiện cuối có [`UpdateEvent::package`]. Lỗi/huỷ là lỗi của luồng
/// (`ApiError` mã `update.*`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdateEvent {
    /// Số byte đã tải.
    pub received: u64,
    /// Tổng số byte (từ mô tả gói đã ký).
    pub total: u64,
    /// Có ở sự kiện cuối: gói đã tải + kiểm xong, chờ [`update_install`].
    pub package: Option<UpdatePackage>,
}

/// Gói đã tải + kiểm, chờ cài.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdatePackage {
    /// Phiên bản gói.
    pub version: String,
    /// Tên tệp gói trong thư mục tạm.
    pub asset: String,
    /// Số byte.
    pub size: u64,
    /// SHA-256 (hex) theo mô tả đã ký - kiểm lại ngay trước khi chạy.
    pub sha256: String,
}

impl From<Package> for UpdatePackage {
    fn from(p: Package) -> Self {
        Self {
            version: p.version,
            asset: p.asset,
            size: p.size,
            sha256: p.sha256,
        }
    }
}

impl From<UpdatePackage> for Package {
    fn from(p: UpdatePackage) -> Self {
        Self {
            version: p.version,
            asset: p.asset,
            size: p.size,
            sha256: p.sha256,
        }
    }
}

/// Nút **Huỷ** cho một lượt tải.
#[frb(opaque)]
#[derive(Debug, Clone, Default)]
pub struct UpdateCancel(Arc<AtomicBool>);

impl UpdateCancel {
    /// Nút mới.
    #[frb(sync)]
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Huỷ (gọi nhiều lần không sao): lượt tải dừng ở khối kế tiếp, xoá tệp tạm, trả `update.cancelled`.
    #[frb(sync)]
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Relaxed);
    }
}

fn api_err(e: UpdateError) -> ApiError {
    let code = match e {
        UpdateError::NotNewer => "update.not_newer",
        UpdateError::Network => "update.network",
        UpdateError::TooLarge => "update.too_large",
        UpdateError::BadSignature => "update.bad_signature",
        UpdateError::Mismatch => "update.mismatch",
        UpdateError::HashMismatch => "update.hash_mismatch",
        UpdateError::Cancelled => "update.cancelled",
        UpdateError::Io => "update.io",
    };
    ApiError::new(code, e.to_string())
}

/// Tải + kiểm gói Windows x64 của `latest` vào `temp_dir` (thư mục bộ đệm `...\Cache\update`), đẩy sự kiện qua
/// `events`: tiến trình (thưa, mỗi 256 KiB) rồi sự kiện cuối kèm gói. Lỗi/huỷ ⇒ lỗi luồng, không còn tệp tạm.
pub fn update_download(
    temp_dir: String,
    latest: String,
    current: String,
    cancel: &UpdateCancel,
    events: StreamSink<UpdateEvent>,
) -> ApiResult<()> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|_| api_err(UpdateError::Io))?;
    let mut last: Option<u64> = None;
    let mut report = |received: u64, total: u64| {
        if last.is_none_or(|l| received >= l + PROGRESS_STEP || received == total) {
            last = Some(received);
            // Phía Dart đã thôi nghe ⇒ bỏ qua; nút Huỷ mới là đường dừng.
            let _ = events.add(UpdateEvent {
                received,
                total,
                package: None,
            });
        }
    };
    let (_, pkg) = rt
        .block_on(update::fetch_verified(
            Path::new(&temp_dir),
            Target::WindowsX64,
            &latest,
            &current,
            &cancel.0,
            &mut report,
        ))
        .map_err(api_err)?;
    let _ = events.add(UpdateEvent {
        received: pkg.size,
        total: pkg.size,
        package: Some(pkg.into()),
    });
    Ok(())
}

/// Kiểm lại gói rồi chạy bộ cài tách rời (`/S /UPDATE /RELAUNCH`). `Ok` ⇒ giao diện lưu `resume_route` (đã lưu trước khi
/// gọi) và thoát app ngay.
pub fn update_install(temp_dir: String, package: UpdatePackage) -> ApiResult<()> {
    install::launch_installer(Path::new(&temp_dir), Target::WindowsX64, &package.into()).map_err(api_err)
}

/// Kênh Scoop: chạy ẩn `scoop update tsutmylink` (chờ app thoát) rồi mở lại. `Ok` ⇒ thoát app ngay.
pub fn update_install_scoop() -> ApiResult<()> {
    install::launch_scoop().map_err(api_err)
}

/// Dọn tệp tạm cập nhật (sau huỷ/lỗi, và ở lần mở đầu tiên với `--after-update`).
#[frb(sync)]
pub fn update_clean(temp_dir: String) {
    update::clean(Path::new(&temp_dir));
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    #[test]
    fn ma_loi_on_dinh() {
        assert_eq!(api_err(UpdateError::Cancelled).code, "update.cancelled");
        assert_eq!(api_err(UpdateError::BadSignature).code, "update.bad_signature");
        assert_eq!(api_err(UpdateError::HashMismatch).code, "update.hash_mismatch");
    }

    #[test]
    fn ngoai_windows_la_tai_thu_cong() {
        if !cfg!(windows) {
            assert_eq!(update_route(), UpdateRoute::Manual);
        }
    }

    #[test]
    fn huy_dat_co() {
        let c = UpdateCancel::new();
        c.cancel();
        assert!(c.0.load(Ordering::Relaxed));
    }
}
