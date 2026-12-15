//! Lỗi có kiểu của lõi. Lõi KHÔNG trả chuỗi hiển thị (ADR-0001 mục 2.8): giao diện dịch theo [`Error::code`].

use crate::model::Entity;

/// Kết quả của lõi.
pub type Result<T, E = Error> = std::result::Result<T, E>;

/// Lý do một giá trị không hợp lệ.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Invalid {
    /// Trường bắt buộc đang rỗng.
    Empty,
    /// Dài hơn giới hạn (số ký tự Unicode).
    TooLong {
        /// Giới hạn.
        max: usize,
    },
    /// Sai định dạng (ngày, URL, HLC...).
    Format,
    /// Ngoài miền giá trị cho phép.
    OutOfRange,
}

/// Lỗi của lõi.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum Error {
    /// Sai khoá, hoặc tệp không phải CSDL của app (kể cả tệp SQLite không mã hoá).
    #[error("sai khoá hoặc tệp không phải cơ sở dữ liệu")]
    WrongKeyOrNotDatabase,
    /// Tệp chưa tồn tại và không được phép tạo mới.
    #[error("không tìm thấy cơ sở dữ liệu")]
    DatabaseMissing,
    /// Thuật toán mã hoá của tệp khác lược đồ đã chốt (ADR-0004).
    #[error("thuật toán mã hoá không đúng: {0}")]
    WrongCipher(String),
    /// CSDL do bản app mới hơn tạo; không hạ cấp.
    #[error("lược đồ {found} mới hơn bản app hỗ trợ ({supported})")]
    SchemaTooNew {
        /// Phiên bản trong tệp.
        found: i64,
        /// Phiên bản cao nhất bản này hiểu.
        supported: i64,
    },
    /// Kho khoá nền tảng không cấp được khoá.
    #[error("không lấy được khoá cơ sở dữ liệu")]
    KeyUnavailable,
    /// Không có bản ghi (hoặc đã xoá).
    #[error("không tìm thấy {entity:?} {id}")]
    NotFound {
        /// Loại bản ghi.
        entity: Entity,
        /// Mã bản ghi.
        id: String,
    },
    /// Giá trị một trường không hợp lệ.
    #[error("trường {field} không hợp lệ: {reason:?}")]
    Invalid {
        /// Tên trường (khớp tên cột).
        field: &'static str,
        /// Lý do.
        reason: Invalid,
    },
    /// Trường tham chiếu trỏ tới bản ghi không có hoặc đã xoá.
    #[error("trường {field} trỏ tới bản ghi không tồn tại")]
    BrokenReference {
        /// Tên trường tham chiếu.
        field: &'static str,
    },
    /// Đồng hồ thiết bị khác lệch quá ngưỡng cho phép (ADR-0004 mục 4).
    #[error("đồng hồ lệch {drift_ms} ms")]
    ClockDrift {
        /// Độ lệch so với đồng hồ máy này.
        drift_ms: u64,
    },
    /// Thay đổi đồng bộ nhận được không hợp lệ.
    #[error("thay đổi đồng bộ không hợp lệ: {0}")]
    InvalidChange(&'static str),
    /// "Kiểm ngay" khi hệ thống vừa được kiểm chưa đủ 5 phút (ADR-0005 T6).
    #[error("vừa kiểm, thử lại sau {retry_ms} ms")]
    MonitorRateLimited {
        /// Còn bao lâu mới được kiểm lại.
        retry_ms: i64,
    },
    /// Gói cấu hình đơn vị bị từ chối (ADR-0005).
    #[error(transparent)]
    Pack(crate::pack::PackError),
    /// Tệp nhập/xuất CSV/XLSX bị từ chối (P5).
    #[cfg(feature = "tabular")]
    #[error(transparent)]
    Table(crate::tabular::TableError),
    /// Tệp đính kèm bị từ chối (ADR-0016).
    #[error(transparent)]
    Attachment(crate::attachment::AttachmentError),
    /// Không có tệp đính kèm (đã xoá, hoặc văn bản đã xoá).
    #[error("không tìm thấy tệp đính kèm")]
    AttachmentNotFound,
    /// Nội dung tệp đính kèm không khớp SHA-256 đã ghi.
    #[error("tệp đính kèm bị hỏng")]
    AttachmentCorrupt,
    /// Lỗi SQLite.
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    /// Lỗi chuyển đổi bản ghi.
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

impl Error {
    /// Mã lỗi ổn định để giao diện dịch (ARB) - không đổi giữa các phiên bản.
    #[must_use]
    pub fn code(&self) -> &'static str {
        match self {
            Self::WrongKeyOrNotDatabase => "db.wrong_key",
            Self::DatabaseMissing => "db.missing",
            Self::WrongCipher(_) => "db.wrong_cipher",
            Self::SchemaTooNew { .. } => "db.schema_too_new",
            Self::KeyUnavailable => "db.key_unavailable",
            Self::NotFound { .. } => "record.not_found",
            Self::Invalid { .. } => "record.invalid",
            Self::BrokenReference { .. } => "record.broken_reference",
            Self::ClockDrift { .. } => "sync.clock_drift",
            Self::InvalidChange(_) => "sync.invalid_change",
            Self::MonitorRateLimited { .. } => "monitor.rate_limited",
            Self::Pack(e) => e.code(),
            #[cfg(feature = "tabular")]
            Self::Table(e) => e.code(),
            Self::Attachment(e) => e.code(),
            Self::AttachmentNotFound => "attachment.not_found",
            Self::AttachmentCorrupt => "attachment.corrupt",
            Self::Sqlite(_) => "db.sqlite",
            Self::Json(_) => "internal.json",
        }
    }

    pub(crate) fn invalid(field: &'static str, reason: Invalid) -> Self {
        Self::Invalid { field, reason }
    }
}

#[cfg(feature = "tabular")]
impl From<crate::tabular::TableError> for Error {
    fn from(e: crate::tabular::TableError) -> Self {
        Self::Table(e)
    }
}
