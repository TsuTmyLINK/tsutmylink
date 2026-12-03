import 'dart:typed_data';

import '../bridge/generated/api/backup.dart';
import '../bridge/generated/api/directory.dart' show DirectoryHandle;

export '../bridge/generated/api/backup.dart' show BackupFile, RestoreResult;

/// Cỡ tệp `.tsubak` lớn nhất app nhận khi khôi phục - khớp `backup::MAX_BACKUP_BYTES` của cầu Rust.
const maxBackupBytes = 256 * 1024 * 1024;

/// Độ dài tối thiểu mật khẩu sao lưu (ký tự) - khớp `tsubak::MIN_PASSWORD_LENGTH`.
const minBackupPasswordLength = 10;

/// Sao lưu / khôi phục `.tsubak` (P7, ADR-0010). `null` trên web/test không có lõi Rust ⇒ ẩn mục sao lưu.
abstract interface class DataBackup {
  /// Tạo bản sao lưu toàn bộ dữ liệu; `password` = `null` ⇒ KHÔNG mã hoá (người dùng chủ động tắt).
  Future<BackupFile> export({String? password});

  /// Tệp có cần mật khẩu không (đồng thời kiểm đúng app, đúng phiên bản dữ liệu khi không mã hoá).
  Future<bool> needsPassword(Uint8List bytes);

  /// Khôi phục: hợp theo bản mới hơn - bản trên máy mới hơn được giữ; lỗi ⇒ dữ liệu trên máy không đổi.
  Future<RestoreResult> restore(Uint8List bytes, {String? password});
}

/// Bản thật trên lõi Rust.
final class RustDataBackup implements DataBackup {
  const RustDataBackup(this._directory);

  final DirectoryHandle _directory;

  @override
  Future<BackupFile> export({String? password}) => _directory.backupExport(password: password);

  @override
  Future<bool> needsPassword(Uint8List bytes) async => (await backupInspect(bytes: bytes)).encrypted;

  @override
  Future<RestoreResult> restore(Uint8List bytes, {String? password}) =>
      _directory.backupRestore(bytes: bytes, password: password);
}
