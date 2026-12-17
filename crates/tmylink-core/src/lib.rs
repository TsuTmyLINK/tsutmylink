//! Lõi nghiệp vụ Tsu Tmy LINK (ADR-0001, ADR-0004).
//!
//! - [`store::Store`]: CSDL trên thiết bị, mã hoá SQLCipher v4 (SQLite3MC), khoá 256-bit từ [`key::KeyProvider`].
//! - [`model`]: lược đồ v1 - đơn vị, nhóm, hệ thống, văn bản, nhắc việc, ghi chú, cài đặt, nhật ký thao tác.
//! - [`hlc`] + [`sync`]: đồng hồ logic lai, LWW + bia mộ cho mọi bảng đồng bộ.
//! - [`attachment`]: tệp đính kèm của văn bản, nội dung trong kho mã hoá (ADR-0016).
//! - [`draft`]: nháp biểu mẫu sửa dở lưu trước khi tự cập nhật (APP_INTEGRITY 2.7 bước 4).
//! - [`tabular`] (tính năng `tabular`): nhập/xuất sổ văn bản CSV/XLSX có giới hạn (THREAT_MODEL T21).
//! - [`text`] + [`query`]: tìm kiếm tiếng Việt có/không dấu (FTS5), lọc/sắp/phân trang.
#![forbid(unsafe_code)]

pub mod attachment;
pub mod directory;
pub mod draft;
pub mod error;
pub mod hlc;
pub mod integrity;
pub mod key;
pub mod model;
pub mod monitor;
pub mod netrange;
pub mod pack;
pub mod pack_store;
pub mod query;
pub mod store;
pub mod sync;
#[cfg(feature = "tabular")]
pub mod tabular;
pub mod text;

pub use error::{Error, Invalid, Result};
pub use key::{DbKey, KeyProvider, MemoryKeyProvider};
pub use model::{
    CivilDate, Content, Direction, Document, Entity, Group, Note, Reminder, Status, Stored, System, Unit,
};
pub use query::{
    DocumentColumn, DocumentFilter, DocumentSort, DocumentStats, MAX_DISTINCT_VALUES, Page, PageResult,
    StatusCounts,
};
pub use store::Store;
pub use sync::{AUDIT_TABLE, ApplyReport, AuditEntry, Change, LogRow, SyncCursor};
