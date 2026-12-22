import 'dart:convert';
import 'dart:io' show Directory, File, Platform;

import 'package:flutter/services.dart';

import '../bridge/generated/api/directory.dart' as rust_dir;
import '../bridge/generated/api/unit_sync.dart' as rust;
import 'device_key.dart';
import 'key_storage.dart';

/// Chế độ Đơn vị (ADR-0022) CHỈ bật ở bản dựng `--dart-define=TMY_UNIT=staging` (máy chủ thử, dữ liệu giả) tới khi phiếu
/// bộ quy ước `XD-0088` trả lời (miền API production + `network-egress.json`). Bản phát hành: `null` ⇒ ẩn mọi lối vào.
rust.UnitEnv? unitBuildEnv([String flag = const String.fromEnvironment('TMY_UNIT')]) =>
    flag == 'staging' ? rust.UnitEnv.staging : null;

/// Tên khoá trong kho bí mật của chế độ Đơn vị (tách hẳn khỏi kho chế độ Trên máy).
abstract final class UnitSecretKeys {
  /// Khoá bản đệm SQLCipher 32 byte (base64).
  static const dbKey = 'tmylink.unit_db_key.v1';

  /// Hồ sơ đã kích hoạt (JSON: thiết bị, tài khoản, đơn vị, họ tên, tên đơn vị) - dữ liệu cá nhân nên để kho bí mật.
  static const profile = 'tmylink.unit_profile.v1';
}

/// Thiết bị đã kích hoạt.
final class UnitProfile {
  const UnitProfile({
    required this.device,
    required this.account,
    required this.unit,
    required this.fullName,
    required this.unitName,
    required this.hardwareKey,
  });

  final String device;
  final String account;
  final String unit;
  final String fullName;
  final String unitName;

  /// Khoá thiết bị nằm trong phần cứng bảo mật.
  final bool hardwareKey;

  Map<String, Object> toJson() => {
    'v': 1,
    'device': device,
    'account': account,
    'unit': unit,
    'fullName': fullName,
    'unitName': unitName,
    'hardwareKey': hardwareKey,
  };

  static UnitProfile? fromJson(Object? j) {
    if (j is! Map || j['v'] != 1) return null;
    final s = [j['device'], j['account'], j['unit'], j['fullName'], j['unitName']];
    if (s.any((x) => x is! String)) return null;
    return UnitProfile(
      device: s[0]! as String,
      account: s[1]! as String,
      unit: s[2]! as String,
      fullName: s[3]! as String,
      unitName: s[4]! as String,
      hardwareKey: j['hardwareKey'] == true,
    );
  }
}

/// Gọi `unit_activate` của lõi (test thay bằng bản giả).
typedef UnitActivateFn = Future<rust.UnitActivation> Function({
  required rust.UnitEnv env,
  required String cachePath,
  required List<int> dbKey,
  required String code,
  required List<int> publicKeySpki,
  required String deviceName,
  required String platform,
});

/// Kích hoạt / rời đơn vị trên máy này.
abstract interface class UnitActivator {
  /// Rút mã kích hoạt đã chuẩn hoá từ chữ gõ/dán hoặc liên kết kích hoạt; `null` khi sai khuôn.
  String? parseCode(String input);

  /// Hồ sơ đã kích hoạt; `null` khi chưa.
  Future<UnitProfile?> current();

  /// Kích hoạt bằng mã đã chuẩn hoá (`unitActivationCode`). Lỗi: `ApiError` (`unit.*`) hoặc [DeviceKeyException]; khi lỗi
  /// mọi thứ vừa tạo (khoá thiết bị, khoá bản đệm, tệp bản đệm) đã được dọn.
  Future<UnitProfile> activate(String code);

  /// Xoá dữ liệu đơn vị trên máy này (bản đệm, khoá bản đệm, khoá thiết bị, hồ sơ). Máy chủ vẫn giữ thiết bị tới khi
  /// quản trị đơn vị thu hồi.
  Future<void> leave();
}

final class RustUnitActivator implements UnitActivator {
  RustUnitActivator({
    required this.env,
    required this.keys,
    required this.storage,
    required this.cachePath,
    UnitActivateFn? activateFn,
    Future<Uint8List> Function()? newDbKey,
    Future<void> Function(String path)? wipe,
  }) : _activate = activateFn ?? rust.unitActivate,
       _newDbKey = newDbKey ?? rust_dir.generateDbKey,
       _wipe = wipe ?? _wipeFile;

  final rust.UnitEnv env;
  final DeviceKeyStore keys;
  final KeyStorage storage;

  /// Tệp bản đệm SQLCipher của chế độ Đơn vị (khác tệp kho chế độ Trên máy).
  final String cachePath;
  final UnitActivateFn _activate;
  final Future<Uint8List> Function() _newDbKey;
  final Future<void> Function(String path) _wipe;

  static Future<void> _wipeFile(String path) async {
    await Directory(File(path).parent.path).create(recursive: true);
    await rust.unitWipeCache(cachePath: path);
  }

  @override
  String? parseCode(String input) => rust.unitActivationCode(input: input);

  @override
  Future<UnitProfile?> current() async {
    final raw = await storage.read(UnitSecretKeys.profile);
    if (raw == null) return null;
    try {
      return UnitProfile.fromJson(jsonDecode(raw));
    } on FormatException {
      return null;
    }
  }

  @override
  Future<UnitProfile> activate(String code) async {
    if (await current() != null) throw StateError('đã kích hoạt');
    try {
      // Bản đệm cũ dở dang (lần kích hoạt trước hỏng giữa chừng) ⇒ xoá trước: lõi chỉ kích hoạt bản đệm MỚI.
      await _wipe(cachePath);
      final key = await keys.create();
      final dbKey = await _newDbKey();
      await storage.write(UnitSecretKeys.dbKey, base64Encode(dbKey));
      final r = await _activate(
        env: env,
        cachePath: cachePath,
        dbKey: dbKey,
        code: code,
        publicKeySpki: key.publicKeySpki,
        deviceName: key.deviceName,
        platform: keys.platform,
      );
      final p = UnitProfile(
        device: r.device,
        account: r.account,
        unit: r.unit,
        fullName: r.fullName,
        unitName: r.unitName,
        hardwareKey: key.hardware,
      );
      await storage.write(UnitSecretKeys.profile, jsonEncode(p.toJson()));
      return p;
    } on Object {
      await _cleanup();
      rethrow;
    }
  }

  @override
  Future<void> leave() => _cleanup(strict: true);

  /// Dọn theo thứ tự hồ sơ ⇒ bản đệm ⇒ khoá. `strict`: báo lỗi bước đầu tiên hỏng (vẫn làm các bước sau).
  Future<void> _cleanup({bool strict = false}) async {
    Object? first;
    for (final step in <Future<void> Function()>[
      () => storage.delete(UnitSecretKeys.profile),
      () => _wipe(cachePath),
      () => storage.delete(UnitSecretKeys.dbKey),
      keys.delete,
    ]) {
      try {
        await step();
      } on Object catch (e) {
        first ??= e;
      }
    }
    if (strict && first != null) throw first;
  }
}

/// Thư mục + tệp bản đệm chế độ Đơn vị cạnh kho chế độ Trên máy.
String unitCachePath(String storePath) {
  final sep = Platform.pathSeparator;
  return '${File(storePath).parent.path}${sep}don-vi${sep}ban-dem.db';
}

/// Liên kết kích hoạt mở app từ ngoài (Android App Link). Nơi khác không có.
abstract interface class UnitLinkSource {
  /// Lấy (và xoá) liên kết đang chờ.
  Future<String?> take();

  /// Báo khi có liên kết mới lúc app đang chạy.
  void listen(VoidCallback onLink);
}

final class ChannelUnitLinkSource implements UnitLinkSource {
  ChannelUnitLinkSource([this._c = const MethodChannel('com.tsumind.tmylink/unit_link')]);

  final MethodChannel _c;

  @override
  Future<String?> take() async {
    try {
      return await _c.invokeMethod<String>('take');
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  @override
  void listen(VoidCallback onLink) => _c.setMethodCallHandler((call) async {
    if (call.method == 'onLink') onLink();
  });
}

final class NoUnitLinks implements UnitLinkSource {
  const NoUnitLinks();

  @override
  Future<String?> take() async => null;

  @override
  void listen(VoidCallback onLink) {}
}
