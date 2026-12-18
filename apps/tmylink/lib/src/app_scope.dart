import 'package:flutter/widgets.dart';

import 'bootstrap/platform.dart';
import 'data/directory_repository.dart';
import 'data/document_repository.dart';
import 'services/app_lock.dart';
import 'services/data_backup.dart';
import 'services/device_sync.dart';
import 'services/monitor_service.dart';
import 'services/reminders.dart';
import 'services/settings_store.dart';
import 'services/system_directory.dart';
import 'services/unsaved_work.dart';
import 'services/update_gate.dart';

/// Phụ thuộc dùng chung của app, truyền xuống cây widget.
class AppScope extends InheritedWidget {
  const AppScope({
    super.key,
    required this.platform,
    required this.settings,
    required this.lock,
    required this.repository,
    required this.documents,
    required this.changes,
    required this.documentChanges,
    required this.reminders,
    required this.monitor,
    this.sync,
    this.backup,
    required this.updates,
    required this.systemDirectory,
    required this.unsaved,
    required super.child,
  });

  final PlatformBindings platform;
  final SettingsStore settings;
  final AppLockController lock;
  final DirectoryRepository repository;

  /// Sổ văn bản đến/đi.
  final DocumentRepository documents;

  /// Tăng mỗi khi danh bạ đổi (cài/gỡ gói, ghim) ⇒ các màn đang mở tải lại.
  final DirectoryChanges changes;

  /// Tăng mỗi khi sổ văn bản đổi (thêm/sửa/xoá/nhập tệp).
  final DirectoryChanges documentChanges;

  /// Lịch nhắc việc (thông báo hệ điều hành).
  final ReminderScheduler reminders;

  /// Lịch giám sát truy cập (công tắc tổng + hẹn giờ/lịch nền).
  final MonitorScheduler monitor;

  /// Đồng bộ thiết bị TsuLink (P7); `null` trên web/test ⇒ ẩn mục đồng bộ.
  final DeviceSync? sync;

  /// Sao lưu / khôi phục `.tsubak` (P7); `null` trên web/test không có lõi Rust ⇒ ẩn mục sao lưu.
  final DataBackup? backup;

  /// Cổng phiên bản + huy hiệu "bản cũ" (P8, `APP_INTEGRITY.md` mục 2.2, 2.6).
  final UpdateGateController updates;

  /// Danh bạ hệ thống (QT4) + lịch kiểm bản phát.
  final SystemDirectoryController systemDirectory;

  /// Biểu mẫu đang sửa dở - modal cập nhật ghi nháp trước khi chạy bộ cài (`APP_INTEGRITY.md` 2.7 bước 4).
  final UnsavedWork unsaved;

  /// Sau khôi phục hoặc đồng bộ: ghép mục gói vừa tới với Danh bạ hệ thống rồi báo các màn tải lại.
  Future<void> directoryReplaced() async {
    try {
      await repository.applySystemDirectory();
    } on Object {
      // Dữ liệu vừa nhận vẫn dùng được; lần mở app kế tiếp ghép lại.
    }
    changes.bump();
  }

  /// `null` khi kho chưa mở được (modal cập nhật vẫn hiện khi kho hỏng).
  static AppScope? maybeOf(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>();

  static AppScope of(BuildContext context) {
    final s = context.dependOnInheritedWidgetOfExactType<AppScope>();
    assert(s != null, 'AppScope chưa được đặt ở gốc cây widget');
    return s!;
  }

  @override
  bool updateShouldNotify(AppScope old) =>
      repository != old.repository ||
      documents != old.documents ||
      settings != old.settings ||
      lock != old.lock ||
      reminders != old.reminders ||
      monitor != old.monitor ||
      sync != old.sync ||
      backup != old.backup ||
      updates != old.updates ||
      systemDirectory != old.systemDirectory ||
      unsaved != old.unsaved;
}

/// Bộ đếm thay đổi danh bạ.
class DirectoryChanges extends ChangeNotifier implements DirectoryChangesLike {
  int _rev = 0;
  int get revision => _rev;

  @override
  void bump() {
    _rev++;
    notifyListeners();
  }
}
