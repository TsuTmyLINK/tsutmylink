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

/// Cỡ tệp `.tsubak` lớn nhất app nhận khi khôi phục (Dart/kênh Android kiểm trước khi chép): 3 GiB - trên trần 2 GiB
/// bản rõ của `tsubak` cộng phần mã hoá + tiêu đề zip (ADR-0021 mục 2.3). Tệp được đọc theo luồng, không nạp vào bộ nhớ.
pub const MAX_BACKUP_BYTES: u64 = 3 * 1024 * 1024 * 1024;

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

/// Bản sao lưu vừa tạo (đã ghi ra tệp do app chỉ định).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct BackupFile {
    /// Có mã hoá không.
    pub encrypted: bool,
    /// Bản ghi còn sống.
    pub records: u32,
    /// Dòng nhật ký thao tác.
    pub audit: u32,
    /// Nội dung tệp đính kèm trong bản sao lưu.
    pub files: u32,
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
    /// Nội dung tệp đính kèm đã nhận.
    pub files_stored: u32,
    /// Nội dung tệp bị bỏ qua (không khớp bản ghi, sai loại, vượt trần).
    pub files_skipped: u32,
}

fn n32(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Xem tệp trước khi khôi phục: đúng app, có cần mật khẩu. Tệp không mã hoá khác phiên bản dữ liệu ⇒ báo ngay. Chỉ đọc
/// phần đầu tệp.
pub fn backup_inspect(path: String) -> ApiResult<BackupInfo> {
    let path = std::path::PathBuf::from(path);
    check_size(&path)?;
    let info = backup::inspect_backup_file(&path)?;
    Ok(BackupInfo {
        encrypted: info.encrypted,
    })
}

fn check_size(path: &std::path::Path) -> ApiResult<()> {
    let len = std::fs::metadata(path)
        .map_err(|_| ApiError::new("file.unreadable", "không đọc được tệp"))?
        .len();
    if len > MAX_BACKUP_BYTES {
        return Err(ApiError::new("backup.too_large", "bản sao lưu quá lớn"));
    }
    Ok(())
}

impl DirectoryHandle {
    /// Tạo bản sao lưu và ghi theo luồng ra `path` (ghi nguyên tử, lỗi ⇒ không để lại tệp dở; app đặt `path` trong thư
    /// mục tạm riêng rồi chép tới nơi người dùng chọn). `password` = `None` ⇒ không mã hoá (giao diện chỉ cho khi người
    /// dùng chủ động tắt, có cảnh báo). Mật khẩu < 10 ký tự ⇒ `backup.weak_password`. Argon2id mất vài giây.
    pub fn backup_export(&self, path: String, password: Option<String>) -> ApiResult<BackupFile> {
        let password = password.map(Zeroizing::new);
        let store = self.lock()?;
        let sum = backup::export_backup_file(
            &store,
            std::path::Path::new(&path),
            password.as_deref().map(String::as_str),
            now_secs(),
            &mut tsulink::tsubak::Control::default(),
        )?;
        Ok(BackupFile {
            encrypted: password.is_some(),
            records: n32(sum.records),
            audit: n32(sum.audit),
            files: n32(sum.files),
        })
    }

    /// Khôi phục từ tệp `path`, đọc theo luồng: kiểm toàn tệp rồi hợp mọi bản ghi theo LWW trong MỘT giao dịch (lỗi ⇒ kho
    /// không đổi); sau đó nhận nội dung tệp đính kèm, mỗi tệp một giao dịch (ADR-0021 mục 2.3). Bản ghi được ghi lại sẽ
    /// tới các thiết bị đã ghép đôi ở lần đồng bộ kế.
    pub fn backup_restore(&self, path: String, password: Option<String>) -> ApiResult<RestoreResult> {
        let path = std::path::PathBuf::from(path);
        check_size(&path)?;
        let password = password.map(Zeroizing::new);
        let mut store = self.lock()?;
        let r = backup::restore_backup_file(
            &mut store,
            &path,
            password.as_deref().map(String::as_str),
            &mut tsulink::tsubak::Control::default(),
        )?;
        Ok(RestoreResult {
            applied: n32(r.applied),
            skipped: n32(r.skipped),
            files_stored: n32(r.files_stored),
            files_skipped: n32(r.files_skipped),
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
        let (d1, a) = open();
        a.lock().unwrap().set_setting("ui.theme", "dark").unwrap();
        let out = d1.path().join("sao-luu.tsubak").to_string_lossy().into_owned();
        let file = a
            .backup_export(out.clone(), Some("mat-khau-gia-test".into()))
            .unwrap();
        assert!(file.encrypted);
        assert_eq!((file.records, file.files), (1, 0));
        assert!(backup_inspect(out.clone()).unwrap().encrypted);

        let (_d2, b) = open();
        assert_eq!(
            b.backup_restore(out.clone(), Some("sai-mat-khau-gia".into()))
                .unwrap_err()
                .code,
            "backup.wrong_password"
        );
        let r = b.backup_restore(out, Some("mat-khau-gia-test".into())).unwrap();
        assert_eq!((r.applied, r.skipped), (1, 0));
        assert_eq!(
            b.lock().unwrap().setting("ui.theme").unwrap().as_deref(),
            Some("dark")
        );

        let ngan = d1.path().join("ngan.tsubak").to_string_lossy().into_owned();
        assert_eq!(
            a.backup_export(ngan.clone(), Some("ngan".into()))
                .unwrap_err()
                .code,
            "backup.weak_password"
        );
        assert!(!std::path::Path::new(&ngan).exists(), "lỗi không để lại tệp dở");
        let rac = d1.path().join("rac.tsubak");
        std::fs::write(&rac, b"khong phai zip").unwrap();
        assert_eq!(
            backup_inspect(rac.to_string_lossy().into_owned())
                .unwrap_err()
                .code,
            "backup.not_tsubak"
        );
        assert_eq!(
            backup_inspect(d1.path().join("khong-co").to_string_lossy().into_owned())
                .unwrap_err()
                .code,
            "file.unreadable"
        );
    }
}
