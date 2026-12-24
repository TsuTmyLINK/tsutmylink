import '../data/directory_repository.dart';
import '../data/document_repository.dart';
import '../services/app_lock.dart';
import '../services/app_updater.dart';
import '../services/app_window.dart';
import '../services/attachment_files.dart';
import '../services/data_backup.dart';
import '../services/device_guard.dart';
import '../services/device_sync.dart';
import '../services/key_storage.dart';
import '../services/monitor_service.dart';
import '../services/pack_picker.dart';
import '../services/reminders.dart';
import '../services/system_badge.dart';
import '../services/system_directory.dart';
import '../services/table_files.dart';
import '../services/tray_icon.dart';
import '../services/unit_background.dart';
import '../services/unit_mode.dart';
import '../services/unit_repository.dart';
import '../services/update_gate.dart';
import '../services/url_opener.dart';

/// Kết quả mở kho.
sealed class DirectoryOpenResult {
  const DirectoryOpenResult();
}

final class DirectoryReady extends DirectoryOpenResult {
  const DirectoryReady(this.repository, this.documents, {this.sync, this.backup});
  final DirectoryRepository repository;
  final DocumentRepository documents;

  /// Đồng bộ thiết bị (P7); `null` khi nền tảng không hỗ trợ (web, test).
  final DeviceSync? sync;

  /// Sao lưu / khôi phục `.tsubak` (P7); `null` khi không có lõi Rust.
  final DataBackup? backup;
}

/// Có tệp kho nhưng kho bí mật của máy không còn khoá (cài lại hệ điều hành, khôi phục sao lưu sang máy khác...).
/// Dữ liệu cũ KHÔNG mở được - người dùng chọn tạo kho mới (ADR-0006 mục 3).
final class DirectoryKeyMissing extends DirectoryOpenResult {
  const DirectoryKeyMissing();
}

final class DirectoryFailed extends DirectoryOpenResult {
  const DirectoryFailed(this.error);
  final Object error;
}

/// Phần phụ thuộc nền tảng; test thay bằng bản giả.
abstract interface class PlatformBindings {
  KeyStorage get storage;
  PinCrypto get pin;
  BiometricAuth get biometric;
  UrlOpener get urls;

  /// Thông báo nhắc việc của hệ điều hành.
  ReminderNotifier get notifier;

  /// Lịch giám sát nền của hệ điều hành (Android WorkManager; máy tính: không có).
  MonitorBackground get monitorBackground;
  String get coreVersion;

  /// Giờ địa phương hiện tại (test cố định để "hôm nay", quá hạn, golden ổn định).
  DateTime now();
  Future<DirectoryOpenResult> openDirectory();

  /// Xoá kho + khoá cũ, tạo kho trống mới.
  Future<DirectoryOpenResult> resetDirectory();

  /// Chọn tệp gói cấu hình `.tmypack`; `null` khi người dùng huỷ.
  PackFilePicker get packPicker;

  /// Chọn tệp CSV/XLSX để nhập sổ văn bản + lưu tệp xuất.
  TableFiles get tableFiles;

  /// Chọn tệp đính kèm + mở tệp đã đính kèm qua thư mục tạm riêng (ADR-0016).
  AttachmentFiles get attachmentFiles;

  /// Cổng phiên bản (P8, `APP_INTEGRITY.md` mục 2.2): bản kê có chữ ký, đệm ở thư mục hỗ trợ của app.
  UpdateChecker get updates;

  /// Danh bạ hệ thống (QT4): bản phát có chữ ký, bản tốt cuối giữ trong thư mục hỗ trợ của app.
  SystemDirectorySource get systemDirectory;

  /// Cập nhật một chạm (DP-0003, `APP_INTEGRITY.md` mục 2.7): tải, kiểm, cài ngầm, mở lại.
  AppUpdater get updater;

  /// Huy hiệu "bản cũ" ở biểu tượng hệ điều hành vẽ (Windows: overlay thanh tác vụ - mục 2.6).
  SystemBadge get systemBadge;

  /// Chống chụp màn hình + tự kiểm bản chính thức (P11; chỉ Android có, nơi khác bản rỗng).
  DeviceGuard get guard;

  /// Lối ra khi modal cập nhật/không chính thức đang hiện: Quay lại ⇒ đưa app xuống nền (Android; nơi khác bản rỗng).
  AppWindow get window;

  /// Khay hệ thống + khởi động cùng Windows (TT5 B3b; nơi khác bản rỗng).
  TrayIcon get tray;

  /// Đồng bộ nền chế độ Đơn vị khi app đóng (TT5 B3c; chỉ Android, nơi khác bản rỗng).
  UnitBackground get unitBackground;

  /// Kích hoạt chế độ Đơn vị (TT4); `null` khi bản dựng không bật (`TMY_UNIT`) hoặc nền tảng không có kho khoá thiết bị.
  UnitActivator? get unit;

  /// Dữ liệu + đồng bộ chế độ Đơn vị (TT4 mốc C); `null` khi [unit] là `null`.
  UnitRepository? get unitData;

  /// Liên kết kích hoạt mở app từ ngoài (Android App Link); nơi khác bản rỗng.
  UnitLinkSource get unitLinks;
}
