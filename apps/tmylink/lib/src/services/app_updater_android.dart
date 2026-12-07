import 'dart:async';
import 'dart:io';

import 'package:flutter/services.dart';

import '../bridge/generated/api/error.dart';
import '../bridge/generated/api/update.dart' as api;
import 'app_updater.dart';

/// Cầu Kotlin `UpdateBridge` (mỗi flavor một bản, ADR-0012); test thay bằng bản giả.
abstract interface class AndroidUpdateChannel {
  /// `arm64` / `universal` (kênh `github`).
  Future<String> arch();

  /// Giao APK đã kiểm cho `PackageInstaller`. Chỉ trả về khi KHÔNG cài (ném [PlatformException] mã `update.*`).
  Future<void> install(String path);

  /// In-App Updates `IMMEDIATE` (kênh `play`).
  Future<void> play();
}

final class MethodAndroidUpdateChannel implements AndroidUpdateChannel {
  const MethodAndroidUpdateChannel([this._c = const MethodChannel('com.tsumind.tmylink/update')]);
  final MethodChannel _c;

  @override
  Future<String> arch() async => await _c.invokeMethod<String>('arch') ?? 'universal';

  @override
  Future<void> install(String path) => _c.invokeMethod<void>('install', {'path': path});

  @override
  Future<void> play() => _c.invokeMethod<void>('play');
}

/// Cập nhật một chạm Android (ADR-0012): kênh `github` tải + kiểm APK bằng lõi Rust (như Windows) rồi `PackageInstaller`; kênh
/// `play` giao hẳn cho In-App Updates. Tệp tạm ở `<cacheDir>/update` (thư mục riêng của app).
final class AndroidAppUpdater implements AppUpdater {
  AndroidAppUpdater({
    required this.current,
    required this.channel,
    required this.tempDir,
    this.bridge = const MethodAndroidUpdateChannel(),
    UpdateCore? core,
  }) : _core = core ?? RustUpdateCore();

  /// `<cacheDir>/update` - phải trùng thư mục Kotlin chấp nhận (`File(cacheDir, "update")`).
  static String tempDirFor(String cacheDir) => '$cacheDir${Platform.pathSeparator}update';

  final String current;
  final String channel;
  final String tempDir;
  final AndroidUpdateChannel bridge;
  final UpdateCore _core;
  api.UpdateTarget? _target;

  @override
  UpdateRoute get route => channel == 'play' ? UpdateRoute.play : UpdateRoute.apk;

  @override
  Stream<UpdateProgressEvent> download(String latest) async* {
    final api.UpdateTarget target;
    try {
      target = _target = await bridge.arch() == 'arm64'
          ? api.UpdateTarget.androidArm64
          : api.UpdateTarget.androidUniversal;
    } on Object {
      throw const UpdateFailure('update.io');
    }
    yield* _core.download(tempDir, latest, current, target);
  }

  @override
  void cancel() => _core.cancel();

  @override
  Future<void> install(UpdatePackage? package) async {
    try {
      if (route == UpdateRoute.play) {
        await bridge.play();
        return;
      }
      final target = _target;
      if (package == null || target == null) throw const UpdateFailure('update.io');
      final path = _core.checkedPath(tempDir, target, package);
      await bridge.install(path);
    } on PlatformException catch (e) {
      throw UpdateFailure(e.code.startsWith('update.') ? e.code : 'update.io');
    } on MissingPluginException {
      // Flavor và `TMY_CHANNEL` lệch nhau lúc dựng (vd. bản play thiếu dart-define) ⇒ cầu không có phương thức.
      throw const UpdateFailure('update.io');
    }
  }

  @override
  void clean() => _core.clean(tempDir);

  /// Android: hệ điều hành tự dừng app khi thay gói - không tự thoát (thoát giữa màn xác nhận sẽ huỷ phiên cài).
  @override
  Future<void> quit() async {}
}

/// Phần lõi Rust dùng cho Android (test thay bằng bản giả).
abstract interface class UpdateCore {
  /// Tải + kiểm gói `target`; lỗi/huỷ ⇒ [UpdateFailure].
  Stream<UpdateProgressEvent> download(String dir, String latest, String current, api.UpdateTarget target);

  /// Huỷ lượt tải đang chạy.
  void cancel();

  String checkedPath(String dir, api.UpdateTarget target, UpdatePackage package);
  void clean(String dir);
}

final class RustUpdateCore implements UpdateCore {
  api.UpdateCancel? _cancel;

  @override
  void cancel() => _cancel?.cancel();

  @override
  Stream<UpdateProgressEvent> download(String dir, String latest, String current, api.UpdateTarget target) => api
      .updateDownload(
        tempDir: dir,
        latest: latest,
        current: current,
        target: target,
        cancel: _cancel = api.UpdateCancel(),
      )
      .map((e) => UpdateProgressEvent(e.received.toInt(), e.total.toInt(), e.package))
      .handleError((Object e) => throw UpdateFailure(e is ApiError ? e.code : 'update.io'));

  @override
  String checkedPath(String dir, api.UpdateTarget target, UpdatePackage package) {
    try {
      return api.updateCheckedPath(tempDir: dir, target: target, package: package);
    } on ApiError catch (e) {
      throw UpdateFailure(e.code);
    }
  }

  @override
  void clean(String dir) => api.updateClean(tempDir: dir);
}
