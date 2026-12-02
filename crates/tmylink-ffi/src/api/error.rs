//! Lỗi trả về Dart: mã ổn định của lõi (`db.*`, `record.*`, `pack.*`, `pin.*`) để giao diện dịch sang vi/en (ARB),
//! không lộ chi tiết nội bộ (đường dẫn, câu SQL, khoá).

/// Lỗi trả về Dart.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiError {
    /// Mã ổn định, vd. `pack.bad_signature` - Dart tra bảng dịch; mã lạ hiện thông báo chung.
    pub code: String,
    /// Mô tả ngắn tiếng Việt cho nhật ký gỡ lỗi; KHÔNG chứa nội dung bản ghi, đường dẫn hay khoá.
    pub detail: String,
    /// Tên trường lỗi với `record.invalid` / `record.broken_reference` (khớp tên cột, vd. `due_on`) - biểu mẫu
    /// đánh dấu đúng ô; `None` với lỗi khác.
    pub field: Option<String>,
}

impl ApiError {
    pub(crate) fn new(code: &str, detail: impl Into<String>) -> Self {
        Self {
            code: code.to_owned(),
            detail: detail.into(),
            field: None,
        }
    }
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.detail)
    }
}

impl std::error::Error for ApiError {}

impl From<tmylink_core::Error> for ApiError {
    fn from(e: tmylink_core::Error) -> Self {
        // Lỗi SQLite/JSON có thể kèm câu lệnh hoặc nội dung ⇒ chỉ giữ mã.
        let detail = match &e {
            tmylink_core::Error::Sqlite(_) => "lỗi CSDL".to_owned(),
            tmylink_core::Error::Json(_) => "lỗi chuyển đổi bản ghi".to_owned(),
            other => other.to_string(),
        };
        let field = match &e {
            tmylink_core::Error::Invalid { field, .. } | tmylink_core::Error::BrokenReference { field } => {
                Some((*field).to_owned())
            }
            _ => None,
        };
        Self {
            field,
            ..Self::new(e.code(), detail)
        }
    }
}

impl From<tmylink_core::pack::PackError> for ApiError {
    fn from(e: tmylink_core::pack::PackError) -> Self {
        Self::new(e.code(), e.to_string())
    }
}

/// Kết quả API.
pub type ApiResult<T> = Result<T, ApiError>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loi_sqlite_khong_lo_cau_lenh() {
        let e: ApiError = tmylink_core::Error::Sqlite(rusqlite_err()).into();
        assert_eq!(e.code, "db.sqlite");
        assert_eq!(e.detail, "lỗi CSDL");
        assert_eq!(e.to_string(), "db.sqlite: lỗi CSDL");
    }

    #[test]
    fn loi_goi_giu_ma_on_dinh() {
        let e: ApiError = tmylink_core::pack::PackError::BadSignature.into();
        assert_eq!(e.code, "pack.bad_signature");
        let e: ApiError = tmylink_core::Error::Pack(tmylink_core::pack::PackError::Expired).into();
        assert_eq!(e.code, "pack.expired");
    }

    #[test]
    fn loi_truong_ghi_ten_truong() {
        let bad = tmylink_core::Document {
            priority: 9,
            ..tmylink_core::Document::default()
        };
        let e: ApiError = tmylink_core::Content::check(&bad).unwrap_err().into();
        assert_eq!(
            (e.code.as_str(), e.field.as_deref()),
            ("record.invalid", Some("priority"))
        );
        let e: ApiError = tmylink_core::Error::DatabaseMissing.into();
        assert_eq!(e.field, None);
    }

    fn rusqlite_err() -> rusqlite::Error {
        rusqlite::Error::InvalidQuery
    }
}
