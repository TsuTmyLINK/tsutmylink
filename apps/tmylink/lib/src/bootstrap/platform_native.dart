import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:local_auth/local_auth.dart';
import 'package:local_auth_android/local_auth_android.dart';
import 'package:path_provider/path_provider.dart';

import '../app_version.dart';
import '../bridge/generated/api.dart' as api;
import '../bridge/generated/api/directory.dart' show DirectoryHandle, generateDbKey, storeExists;
import '../bridge/generated/api/pin.dart' as pin_api;
import '../bridge/generated/frb_generated.dart';
import '../data/directory_repository.dart';
import '../data/document_repository.dart';
import '../services/app_lock.dart';
import '../services/app_updater.dart';
import '../services/app_updater_android.dart';
import '../services/app_window.dart';
import '../services/attachment_files.dart';
import '../services/data_backup.dart';
import '../services/device_guard.dart';
import '../services/device_key.dart';
import '../services/device_sync.dart';
import '../services/key_storage.dart';
import '../services/monitor_background_native.dart';
import '../services/monitor_service.dart';
import '../services/pack_picker.dart';
import '../services/reminder_notifier_native.dart';
import '../services/reminders.dart';
import '../services/system_badge.dart';
import '../services/system_directory.dart';
import '../services/table_files.dart';
import '../services/tray_icon.dart';
import '../services/unit_background.dart';
import '../services/unit_background_native.dart';
import '../services/unit_mode.dart';
import '../services/unit_repository.dart';
import '../services/update_gate.dart';
import '../services/url_opener.dart';
import 'platform.dart';

/// [startedHidden]: Windows mở app lúc đăng nhập, cửa sổ đang ẩn ở khay ([trayStartArg]).
Future<PlatformBindings> loadPlatform({bool startedHidden = false}) async {
  await RustLib.init();
  final db = await dbPath();
  final updates = RustUpdateChecker(
    // Bản kê đã kiểm chữ ký + chữ ký: bộ đệm, không nằm trong kho đồng bộ. Windows ở %LOCALAPPDATA% (INSTALL_LOCATIONS.md
    // mục 2; bản đệm cũ ở %APPDATA% bỏ được, lần kiểm sau tải lại); nền tảng khác trong hộp cát của app.
    cacheDir: windowsCacheDir('integrity') ?? '${File(db).parent.path}${Platform.pathSeparator}integrity',
    current: appVersion,
    channel: appChannel,
    platform: Platform.isAndroid ? 'android' : Platform.operatingSystem,
  );
  // Android (ADR-0012): `<cacheDir>/update` - Kotlin chỉ nhận APK trong đúng thư mục này. Windows: %LOCALAPPDATA% (ADR-0011).
  final AppUpdater updater = Platform.isAndroid
      ? AndroidAppUpdater(
          current: appVersion,
          channel: appChannel,
          tempDir: AndroidAppUpdater.tempDirFor((await getApplicationCacheDirectory()).path),
        )
      : RustAppUpdater(current: appVersion, tempDir: RustAppUpdater.defaultTempDir());
  // Bản tốt cuối của Danh bạ hệ thống: dữ liệu bền (mất thì mất cả mức chống hạ phiên bản, `store.rs`) nhưng của TỪNG máy, không
  // theo hồ sơ roaming ⇒ Windows ở %LOCALAPPDATA% ngoài `Cache`; nền tảng khác cạnh kho trong hộp cát của app.
  final systemDirectory = RustSystemDirectorySource(dir: systemDirectoryDir(File(db).parent.path));
  final TrayIcon tray = Platform.isWindows ? ChannelTrayIcon(startedHidden: startedHidden) : const NoTrayIcon();
  return _NativeBindings(SecureKeyStorage(), db, updates, updater, systemDirectory, tray);
}

/// Thư mục bản tốt cuối Danh bạ hệ thống: Windows `%LOCALAPPDATA%\TsuMIND\Tsu Tmy LINK\danhba`; nơi khác `<thư mục kho>/danhba`.
String systemDirectoryDir(String storeDir) {
  final local = Platform.isWindows ? Platform.environment['LOCALAPPDATA'] : null;
  if (local != null && local.isNotEmpty) {
    return [local, 'TsuMIND', 'Tsu Tmy LINK', 'danhba'].join(Platform.pathSeparator);
  }
  return '$storeDir${Platform.pathSeparator}danhba';
}

final class _NativeBindings implements PlatformBindings {
  _NativeBindings(this.storage, this._path, this.updates, this.updater, this.systemDirectory, this.tray);

  @override
  final KeyStorage storage;
  final String _path;
  @override
  final PinCrypto pin = const _RustPin();
  @override
  final BiometricAuth biometric = _LocalBiometric();
  @override
  final UrlOpener urls = const SystemUrlOpener();
  @override
  final ReminderNotifier notifier = LocalReminderNotifier();
  @override
  final MonitorBackground monitorBackground = Platform.isAndroid
      ? WorkManagerMonitorBackground()
      : const InAppMonitorBackground();
  @override
  final PackFilePicker packPicker = const SystemPackFilePicker();
  @override
  final TableFiles tableFiles = const SystemTableFiles();
  @override
  final AttachmentFiles attachmentFiles = const SystemAttachmentFiles();
  @override
  final UpdateChecker updates;
  @override
  final AppUpdater updater;
  @override
  final RustSystemDirectorySource systemDirectory;
  @override
  final TrayIcon tray;
  @override
  final SystemBadge systemBadge = Platform.isWindows ? ChannelSystemBadge() : const NoSystemBadge();
  @override
  final DeviceGuard guard = ChannelDeviceGuard.forPlatform();
  @override
  final AppWindow window = Platform.isAndroid ? const ChannelAppWindow() : const NoAppWindow();
  @override
  final UnitBackground unitBackground = platformUnitBackground();
  @override
  late final UnitActivator? unit = switch ((_unitActivator, unitData)) {
    (final a?, final d?) => UnitSyncActivator(a, d),
    _ => null,
  };
  @override
  late final UnitRepository? unitData = _unitData();
  @override
  final UnitLinkSource unitLinks = Platform.isAndroid && unitBuildEnv() != null
      ? ChannelUnitLinkSource()
      : const NoUnitLinks();

  late final DeviceKeyStore? _unitKeys = unitBuildEnv() == null ? null : platformDeviceKeyStore();

  late final RustUnitActivator? _unitActivator = _activator();

  RustUnitActivator? _activator() {
    final env = unitBuildEnv();
    final keys = _unitKeys;
    if (env == null || keys == null) return null;
    return RustUnitActivator(
      env: env,
      keys: keys,
      storage: storage,
      cachePath: unitCachePath(_path),
      lockEnabled: () => AppLockController.readEnabled(storage),
    );
  }

  UnitRepository? _unitData() {
    final a = _unitActivator;
    final keys = _unitKeys;
    if (a == null || keys == null) return null;
    return UnitRepository(env: a.env, activator: a, keys: keys, storage: storage, cachePath: a.cachePath);
  }

  @override
  String get coreVersion => api.coreVersion();
  @override
  DateTime now() => DateTime.now();

  @override
  Future<DirectoryOpenResult> openDirectory() async {
    try {
      if (storeExists(path: _path)) {
        final stored = await storage.read(SecretKeys.dbKey);
        if (stored == null) return const DirectoryKeyMissing();
        final h = await DirectoryHandle.open(path: _path, dbKey: base64Decode(stored), create: false);
        return _ready(h);
      }
      return await _create();
    } on ApiError catch (e) {
      return e.code == 'db.wrong_key' ? const DirectoryKeyMissing() : DirectoryFailed(e);
    } on Object catch (e) {
      return DirectoryFailed(e);
    }
  }

  String get _linkDir => '${File(_path).parent.path}${Platform.pathSeparator}tsulink';

  DirectoryReady _ready(DirectoryHandle h) => DirectoryReady(
    RustDirectoryRepository(h, systemDirectoryDir: systemDirectory.dir),
    RustDocumentRepository(h),
    // Kho đồng bộ (danh sách thiết bị đã ghép đôi, mã hoá bằng khoá kho - HD-0020) cạnh kho; khoá kho + danh tính thiết
    // bị trong kho bí mật.
    sync: RustDeviceSync(h, storage, _linkDir),
    backup: RustDataBackup(h),
  );

  Future<DirectoryOpenResult> _create() async {
    // Ghi khoá vào kho bí mật TRƯỚC khi tạo kho: ghi lỗi thì chưa có dữ liệu nào bị mã hoá bằng khoá mất.
    final key = await generateDbKey();
    await storage.write(SecretKeys.dbKey, base64Encode(key));
    key.fillRange(0, key.length, 0);
    final stored = await storage.read(SecretKeys.dbKey);
    if (stored == null) throw StateError('kho bí mật không lưu được khoá');
    final h = await DirectoryHandle.open(path: _path, dbKey: base64Decode(stored), create: true);
    return _ready(h);
  }

  @override
  Future<DirectoryOpenResult> resetDirectory() async {
    try {
      // SQLite có thể còn tệp -wal/-shm cạnh tệp chính.
      for (final suffix in ['', '-wal', '-shm', '-journal']) {
        final f = File('$_path$suffix');
        if (f.existsSync()) await f.delete();
      }
      await storage.delete(SecretKeys.dbKey);
      // Kho đồng bộ cũ đi cùng kho vừa xoá: bỏ cả thư mục lẫn khoá kho - nếu không, kho mã hoá mồ côi chặn mở đồng bộ.
      final link = Directory(_linkDir);
      if (link.existsSync()) await link.delete(recursive: true);
      await storage.delete(SecretKeys.linkStorageKey);
      return await _create();
    } on Object catch (e) {
      return DirectoryFailed(e);
    }
  }
}

final class _RustPin implements PinCrypto {
  const _RustPin();
  @override
  Future<String> createVerifier(String pin) => pin_api.pinCreateVerifier(pin: pin);
  @override
  Future<bool> verify(String pin, String verifier) async {
    try {
      return await pin_api.pinVerify(pin: pin, verifier: verifier);
    } on ApiError {
      return false;
    }
  }

  @override
  int lockoutSeconds(int failures) => pin_api.pinLockoutSeconds(failures: failures);
}

/// Windows Hello (local_auth_windows) / sinh trắc Android.
final class _LocalBiometric implements BiometricAuth {
  final _auth = LocalAuthentication();

  // local_auth chưa có bản Linux (GĐ2 chỉ có PIN).
  bool get _platformHasPlugin => !Platform.isLinux;

  @override
  Future<bool> available() async {
    if (!_platformHasPlugin) return false;
    try {
      return await _auth.isDeviceSupported() && (await _auth.getAvailableBiometrics()).isNotEmpty;
    } on PlatformException {
      return false;
    }
  }

  @override
  Future<bool> authenticate(BiometricText text) async {
    if (!_platformHasPlugin) return false;
    try {
      return await _auth.authenticate(
        localizedReason: text.reason,
        biometricOnly: true,
        authMessages: [AndroidAuthMessages(signInTitle: text.title, signInHint: text.hint, cancelButton: text.cancel)],
      );
    } on PlatformException {
      return false;
    } on LocalAuthException {
      return false;
    }
  }
}
