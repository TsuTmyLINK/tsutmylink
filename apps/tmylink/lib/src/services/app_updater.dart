import 'dart:async';
import 'dart:io';

import '../bridge/generated/api/error.dart';
import '../bridge/generated/api/update.dart' as api;
import '../bridge/generated/api/update.dart' show UpdatePackage, UpdateRoute;

export '../bridge/generated/api/update.dart' show UpdatePackage, UpdateRoute, UpdateTarget;

/// Tiến trình tải gói (`APP_INTEGRITY.md` mục 2.7 bước 1).
final class UpdateProgressEvent {
  const UpdateProgressEvent(this.received, this.total, [this.package]);
  final int received;
  final int total;

  /// Có ở sự kiện cuối: gói đã tải + kiểm xong.
  final UpdatePackage? package;
}

/// Lỗi cập nhật một chạm - mã ổn định `update.*` của lõi (`api/update.rs`).
final class UpdateFailure implements Exception {
  const UpdateFailure(this.code);
  final String code;

  bool get cancelled => code == 'update.cancelled';

  @override
  String toString() => 'UpdateFailure($code)';
}

/// Cập nhật một chạm (DP-0003, ADR-0011); test thay bằng bản giả.
abstract interface class AppUpdater {
  /// Kênh cài thực tế của bản đang chạy.
  UpdateRoute get route;

  /// Tải + kiểm gói của `latest`. Lỗi/huỷ ⇒ luồng báo [UpdateFailure], không còn tệp tạm.
  Stream<UpdateProgressEvent> download(String latest);

  /// Huỷ lượt tải đang chạy (luồng kết thúc bằng `update.cancelled`).
  void cancel();

  /// Kiểm lại gói + chạy bộ cài tách rời (`nsis`) hoặc `scoop update` ẩn (`scoop`). Xong ⇒ gọi [quit].
  Future<void> install(UpdatePackage? package);

  /// Dọn tệp tạm (sau huỷ/lỗi và lần mở đầu tiên sau cập nhật).
  void clean();

  /// Thoát app để bộ cài thay tệp.
  Future<void> quit();
}

/// Thư mục bộ đệm chuẩn trên Windows `%LOCALAPPDATA%\TsuMIND\Tsu Tmy LINK\Cache\<name>`; nền tảng khác `null`.
String? windowsCacheDir(String name) {
  final local = Platform.isWindows ? Platform.environment['LOCALAPPDATA'] : null;
  if (local == null || local.isEmpty) return null;
  return [local, 'TsuMIND', 'Tsu Tmy LINK', 'Cache', name].join(Platform.pathSeparator);
}

/// Bản thật trên lõi Rust. Tệp tạm ở `%LOCALAPPDATA%\TsuMIND\Tsu Tmy LINK\Cache\update` (`INSTALL_LOCATIONS.md` mục 2).
final class RustAppUpdater implements AppUpdater {
  RustAppUpdater({required this.current, required this.tempDir});

  /// Thư mục tạm chuẩn trên Windows; nền tảng khác `null` (đi đường **Tải thủ công**).
  static String? defaultTempDir() => windowsCacheDir('update');

  final String current;
  final String? tempDir;
  api.UpdateCancel? _cancel;

  @override
  UpdateRoute get route => tempDir == null ? UpdateRoute.manual : api.updateRoute();

  @override
  Stream<UpdateProgressEvent> download(String latest) {
    final dir = tempDir;
    if (dir == null) return Stream.error(const UpdateFailure('update.io'));
    final cancel = _cancel = api.UpdateCancel();
    return api
        .updateDownload(
          tempDir: dir,
          latest: latest,
          current: current,
          target: api.UpdateTarget.windowsX64,
          cancel: cancel,
        )
        .map((e) => UpdateProgressEvent(e.received.toInt(), e.total.toInt(), e.package))
        .handleError((Object e) => throw UpdateFailure(e is ApiError ? e.code : 'update.io'));
  }

  @override
  void cancel() => _cancel?.cancel();

  @override
  Future<void> install(UpdatePackage? package) async {
    try {
      if (route == UpdateRoute.scoop) {
        await api.updateInstallScoop();
      } else {
        final dir = tempDir;
        if (dir == null || package == null) throw const UpdateFailure('update.io');
        await api.updateInstall(tempDir: dir, package: package);
      }
    } on ApiError catch (e) {
      throw UpdateFailure(e.code);
    }
  }

  @override
  void clean() {
    final dir = tempDir;
    if (dir != null) api.updateClean(tempDir: dir);
  }

  @override
  Future<void> quit() async => exit(0);
}
