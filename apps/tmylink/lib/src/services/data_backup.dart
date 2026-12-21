import '../bridge/generated/api/backup.dart';
import '../bridge/generated/api/directory.dart' show DirectoryHandle;

export '../bridge/generated/api/backup.dart' show BackupFile, RestoreResult;

/// Cỡ tệp `.tsubak` lớn nhất app nhận khi khôi phục - khớp `backup::MAX_BACKUP_BYTES` của cầu Rust (đọc theo luồng,
/// không nạp vào bộ nhớ - ADR-0021 mục 2.3).
const maxBackupBytes = 3 * 1024 * 1024 * 1024;

/// Độ dài tối thiểu mật khẩu sao lưu (ký tự) - khớp `tsubak::MIN_PASSWORD_LENGTH`.
const minBackupPasswordLength = 10;

/// Sao lưu / khôi phục `.tsubak` (P7, ADR-0010). `null` trên web/test không có lõi Rust ⇒ ẩn mục sao lưu.
abstract interface class DataBackup {
  /// Tạo bản sao lưu toàn bộ dữ liệu (kể cả nội dung tệp đính kèm) và ghi ra tệp [path]; `password` = `null` ⇒ KHÔNG
  /// mã hoá (người dùng chủ động tắt).
  Future<BackupFile> export({required String path, String? password});

  /// Tệp [path] có cần mật khẩu không (đồng thời kiểm đúng app, đúng phiên bản dữ liệu khi không mã hoá).
  Future<bool> needsPassword(String path);

  /// Khôi phục từ tệp [path]: hợp theo bản mới hơn - bản trên máy mới hơn được giữ; lỗi ⇒ bản ghi trên máy không đổi.
  Future<RestoreResult> restore(String path, {String? password});
}

/// Bản thật trên lõi Rust.
final class RustDataBackup implements DataBackup {
  const RustDataBackup(this._directory);

  final DirectoryHandle _directory;

  @override
  Future<BackupFile> export({required String path, String? password}) =>
      _directory.backupExport(path: path, password: password);

  @override
  Future<bool> needsPassword(String path) async => (await backupInspect(path: path)).encrypted;

  @override
  Future<RestoreResult> restore(String path, {String? password}) =>
      _directory.backupRestore(path: path, password: password);
}
