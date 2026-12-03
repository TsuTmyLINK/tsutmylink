//! Sao lưu / khôi phục `.tsubak` (P7, ADR-0010): xuất mọi bản ghi đồng bộ của kho ra MỘT tệp, mã hoá mặc định bật;
//! khôi phục = hợp theo LWW (bản trên máy mới hơn được giữ) trong một giao dịch.
//!
//! - Tệp đi qua cầu dưới dạng byte: Dart lưu/mở qua hộp thoại hệ điều hành (Android `ACTION_CREATE_DOCUMENT`, không
//!   cần quyền bộ nhớ). Không gửi đi đâu (ADR-0008 bộ quy ước: dữ liệu ở thiết bị).
//! - Mật khẩu bị xoá khỏi bộ nhớ Rust ngay sau khi dùng; KHÔNG lưu ở đâu - quên mật khẩu là mất bản sao lưu.
//! - Lỗi trả mã ổn định `backup.*`; chi tiết KHÔNG kèm nội dung bản ghi.

use zeroize::Zeroizing;

use tmylink_link::backup::{self, BackupError};
use tsulink::tsubak::Fault;

use super::directory::DirectoryHandle;
use super::error::{ApiError, ApiResult};

/// Cỡ tệp `.tsubak` lớn nhất app nhận khi khôi phục (Dart kiểm trước khi đọc vào bộ nhớ): 256 MiB - dư nhiều lần cho
/// sổ văn bản dạng chữ.
pub const MAX_BACKUP_BYTES: u64 = 256 * 1024 * 1024;

impl From<BackupError> for ApiError {
    fn from(e: BackupError) -> Self {
        use tsulink::Error as L;
        let (code, detail) = match e {
            BackupError::Link(L::Backup(f)) => match f {
                Fault::NotTsubak => ("backup.not_tsubak", "tệp không phải bản sao lưu .tsubak"),
                Fault::UnsupportedVersion => ("backup.newer_format", "bản sao lưu của phiên bản app mới hơn"),
                Fault::WrongApp => ("backup.wrong_app", "bản sao lưu của ứng dụng khác"),
                Fault::TooLarge => ("backup.too_large", "bản sao lưu quá lớn"),
                _ => ("backup.damaged", "bản sao lưu hỏng hoặc đã bị sửa"),
            },
            BackupError::Link(L::WrongPassword) => ("backup.wrong_password", "mật khẩu sao lưu không đúng"),
            BackupError::Link(L::WeakPassword) => ("backup.weak_password", "mật khẩu sao lưu quá ngắn"),
            BackupError::Link(other) => return other.into(),
            BackupError::SchemaMismatch { backup, local } if backup > local => {
                ("backup.schema_newer", "bản sao lưu của phiên bản app mới hơn")
            }
            BackupError::SchemaMismatch { .. } => ("backup.schema_older", "bản sao lưu của phiên bản app cũ"),
            BackupError::Format(_)
            | BackupError::Core(tmylink_core::Error::InvalidChange(_) | tmylink_core::Error::Json(_)) => {
                ("backup.damaged", "bản sao lưu hỏng hoặc đã bị sửa")
            }
            BackupError::Core(other) => return other.into(),
        };
        ApiError::new(code, detail)
    }
}

/// Bản sao lưu vừa tạo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BackupFile {
    /// Nội dung tệp `.tsubak`.
    pub bytes: Vec<u8>,
    /// Có mã hoá không.
    pub encrypted: bool,
    /// Bản ghi còn sống.
    pub records: u32,
    /// Dòng nhật ký thao tác.
    pub audit: u32,
}

/// Thông tin đọc được trước khi hỏi mật khẩu.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackupInfo {
    /// Có cần mật khẩu không.
    pub encrypted: bool,
}

/// Kết quả khôi phục.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RestoreResult {
    /// Bản ghi đã ghi (máy chưa có hoặc bản sao lưu mới hơn).
    pub applied: u32,
    /// Bản ghi giữ nguyên (máy đang có bản mới hơn hoặc trùng).
    pub skipped: u32,
}

fn n32(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Xem tệp trước khi khôi phục: đúng app, có cần mật khẩu. Tệp không mã hoá khác phiên bản dữ liệu ⇒ báo ngay.
pub fn backup_inspect(bytes: Vec<u8>) -> ApiResult<BackupInfo> {
    check_size(&bytes)?;
    let info = backup::inspect_backup(&bytes)?;
    Ok(BackupInfo {
        encrypted: info.encrypted,
    })
}

fn check_size(bytes: &[u8]) -> ApiResult<()> {
    if u64::try_from(bytes.len()).unwrap_or(u64::MAX) > MAX_BACKUP_BYTES {
        return Err(ApiError::new("backup.too_large", "bản sao lưu quá lớn"));
    }
    Ok(())
}

impl DirectoryHandle {
    /// Tạo bản sao lưu. `password` = `None` ⇒ không mã hoá (giao diện chỉ cho khi người dùng chủ động tắt, có cảnh
    /// báo). Mật khẩu < 10 ký tự ⇒ `backup.weak_password`. Argon2id mất vài giây - Dart hiện vòng chờ.
    pub fn backup_export(&self, password: Option<String>) -> ApiResult<BackupFile> {
        let password = password.map(Zeroizing::new);
        let store = self.lock()?;
        let (bytes, sum) =
            backup::export_backup(&store, password.as_deref().map(String::as_str), now_secs())?;
        Ok(BackupFile {
            bytes,
            encrypted: password.is_some(),
            records: n32(sum.records),
            audit: n32(sum.audit),
        })
    }

    /// Khôi phục: hợp mọi bản ghi theo LWW trong MỘT giao dịch - lỗi ⇒ kho không đổi. Bản ghi được ghi lại sẽ tới
    /// các thiết bị đã ghép đôi ở lần đồng bộ kế.
    pub fn backup_restore(&self, bytes: Vec<u8>, password: Option<String>) -> ApiResult<RestoreResult> {
        check_size(&bytes)?;
        let password = password.map(Zeroizing::new);
        // Giải mã + kiểm khuôn TRƯỚC khi khoá kho: Argon2id vài giây không chặn màn khác đọc kho.
        let parsed = backup::parse_backup(&bytes, password.as_deref().map(String::as_str))?;
        drop(bytes);
        let (r, _) = self
            .lock()?
            .restore(&parsed.changes, &parsed.audit)
            .map_err(BackupError::Core)?;
        Ok(RestoreResult {
            applied: n32(r.applied),
            skipped: n32(r.skipped),
        })
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::*;
    use crate::api::directory::generate_db_key;

    fn open() -> (tempfile::TempDir, DirectoryHandle) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db").to_string_lossy().into_owned();
        let h = DirectoryHandle::open(path, generate_db_key().unwrap(), true).unwrap();
        (dir, h)
    }

    #[test]
    fn khu_hoi_qua_cau_va_ma_loi() {
        let (_d1, a) = open();
        a.lock().unwrap().set_setting("ui.theme", "dark").unwrap();
        let file = a.backup_export(Some("mat-khau-gia-test".into())).unwrap();
        assert!(file.encrypted);
        assert_eq!(file.records, 1);
        assert!(backup_inspect(file.bytes.clone()).unwrap().encrypted);

        let (_d2, b) = open();
        assert_eq!(
            b.backup_restore(file.bytes.clone(), Some("sai-mat-khau-gia".into()))
                .unwrap_err()
                .code,
            "backup.wrong_password"
        );
        let r = b
            .backup_restore(file.bytes, Some("mat-khau-gia-test".into()))
            .unwrap();
        assert_eq!((r.applied, r.skipped), (1, 0));
        assert_eq!(
            b.lock().unwrap().setting("ui.theme").unwrap().as_deref(),
            Some("dark")
        );

        assert_eq!(
            a.backup_export(Some("ngan".into())).unwrap_err().code,
            "backup.weak_password"
        );
        assert_eq!(
            backup_inspect(b"khong phai zip".to_vec()).unwrap_err().code,
            "backup.not_tsubak"
        );
    }
}
