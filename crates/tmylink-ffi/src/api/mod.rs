//! Bề mặt API cho Dart. Mọi kiểu ở đây là DTO thuần (chuỗi, số, byte); Dart chỉ giữ một đối tượng mờ
//! [`directory::DirectoryHandle`] bọc kho.
#![forbid(unsafe_code)]

pub mod attachments;
pub mod backup;
pub mod dashboard;
pub mod device_key;
pub mod directory;
pub mod documents;
pub mod error;
pub mod integrity;
pub mod link;
pub mod monitor;
pub mod pin;
pub mod system_directory;
pub mod table_io;
pub mod unit_sync;
pub mod update;

/// Khởi tạo cầu nối (flutter_rust_bridge gọi một lần khi Dart nạp thư viện).
#[flutter_rust_bridge::frb(init)]
pub fn init_app() {
    flutter_rust_bridge::setup_default_user_utils();
}

/// Phiên bản lõi Rust (hiển thị ở màn Giới thiệu).
#[flutter_rust_bridge::frb(sync)]
#[must_use]
pub fn core_version() -> String {
    env!("CARGO_PKG_VERSION").to_owned()
}
