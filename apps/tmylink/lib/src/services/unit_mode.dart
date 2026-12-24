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

  /// Có mặt ⇒ đang dọn dữ liệu đơn vị (rời/thu hồi); còn lại lúc mở app ⇒ lượt dọn trước bị cắt giữa chừng.
  static const wiping = 'tmylink.unit_wiping.v1';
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
    this.confirmed = false,
  });

  final String device;
  final String account;
  final String unit;
  final String fullName;
  final String unitName;

  /// Khoá thiết bị nằm trong phần cứng bảo mật.
  final bool hardwareKey;

  /// Người dùng đã xác nhận họ tên + đơn vị đúng là mình (`docs/api/dong-bo.md` mục 2.3). Chưa xác nhận ⇒ chưa dùng chế độ
  /// Đơn vị; giao diện mở lại màn xác nhận.
  final bool confirmed;

  UnitProfile copyWith({bool? confirmed}) => UnitProfile(
    device: device,
    account: account,
    unit: unit,
    fullName: fullName,
    unitName: unitName,
    hardwareKey: hardwareKey,
    confirmed: confirmed ?? this.confirmed,
  );

  Map<String, Object> toJson() => {
    'v': 1,
    'device': device,
    'account': account,
    'unit': unit,
    'fullName': fullName,
    'unitName': unitName,
    'hardwareKey': hardwareKey,
    'confirmed': confirmed,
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
      confirmed: j['confirmed'] == true,
    );
  }
}

/// Máy chủ ĐÃ kích hoạt (mã đã dùng, thiết bị đã ghi) nhưng máy này không lưu được hồ sơ ⇒ đã dọn ở máy; thiết bị trên máy
/// chủ cần quản trị thu hồi rồi cấp mã mới.
final class UnitSavedOnServerOnly implements Exception {
  const UnitSavedOnServerOnly();
}

/// Chưa bật khoá app (PIN) - chế độ Đơn vị bắt buộc (T53).
final class UnitLockRequired implements Exception {
  const UnitLockRequired();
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
  required bool hardwareKey,
});

/// Kích hoạt / rời đơn vị trên máy này.
abstract interface class UnitActivator {
  /// Rút mã kích hoạt đã chuẩn hoá từ chữ gõ/dán hoặc liên kết kích hoạt; `null` khi sai khuôn.
  String? parseCode(String input);

  /// Hồ sơ đã kích hoạt (kể cả chưa xác nhận - xem [UnitProfile.confirmed]); `null` khi chưa.
  Future<UnitProfile?> current();

  /// Máy còn dữ liệu chế độ Đơn vị (hồ sơ HOẶC khoá bản đệm) - kể cả khi hồ sơ hỏng. Dùng để chặn tắt khoá app.
  Future<bool> hasLocalData();

  /// Dọn nốt khi lượt dọn trước (rời/thu hồi) bị cắt giữa chừng. Chỉ dựa vào dấu [UnitSecretKeys.wiping], KHÔNG suy từ việc hồ sơ đọc
  /// ra rỗng: kho khoá lỗi tạm thời không được làm mất dữ liệu còn tốt.
  Future<void> finishInterruptedWipe();

  /// Người dùng xác nhận họ tên + đơn vị.
  Future<UnitProfile> confirm();

  /// Kích hoạt bằng mã đã chuẩn hoá (`unitActivationCode`). Lỗi: `ApiError` (`unit.*`) hoặc [DeviceKeyException]; khi lỗi
  /// mọi thứ vừa tạo (khoá thiết bị, khoá bản đệm, tệp bản đệm) đã được dọn. Chưa bật khoá app ⇒ [UnitLockRequired]; máy chủ
  /// đã nhận mà máy không lưu được ⇒ [UnitSavedOnServerOnly].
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
    required this.lockEnabled,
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

  /// Khoá app (PIN) đang bật - kiểm lại ở đây, không chỉ ở giao diện.
  final Future<bool> Function() lockEnabled;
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
  Future<bool> hasLocalData() async =>
      await storage.read(UnitSecretKeys.profile) != null || await storage.read(UnitSecretKeys.dbKey) != null;

  /// Kích hoạt, rời, dọn nốt chạy lần lượt: lượt dọn muộn không được xoá khoá của lần kích hoạt vừa bắt đầu.
  Future<void> _queue = Future.value();
  Future<T> _serial<T>(Future<T> Function() run) {
    final r = _queue.then((_) => run());
    _queue = r.then((_) {}, onError: (Object _) {});
    return r;
  }

  @override
  Future<void> finishInterruptedWipe() => _serial(() async {
    if (await storage.read(UnitSecretKeys.wiping) != null) await _cleanup(resume: true);
  });

  @override
  Future<UnitProfile> confirm() async {
    final p = await current();
    if (p == null) throw StateError('chưa kích hoạt');
    final c = p.copyWith(confirmed: true);
    await storage.write(UnitSecretKeys.profile, jsonEncode(c.toJson()));
    return c;
  }

  @override
  Future<UnitProfile> activate(String code) => _serial(() => _activateOnce(code));

  Future<UnitProfile> _activateOnce(String code) async {
    if (await storage.read(UnitSecretKeys.profile) != null) throw StateError('đã kích hoạt');
    if (!await lockEnabled()) throw const UnitLockRequired();
    try {
      // Bản đệm cũ dở dang (lần kích hoạt trước hỏng, hoặc app bị giết giữa lúc dọn khi rời/thu hồi: hồ sơ đã xoá mà khoá còn - khoá
      // được sinh mới và ghi đè bên dưới) ⇒ xoá trước: lõi chỉ kích hoạt bản đệm MỚI.
      await _wipe(cachePath);
      await storage.delete(UnitSecretKeys.wiping);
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
        hardwareKey: key.hardware,
      );
      final p = UnitProfile(
        device: r.device,
        account: r.account,
        unit: r.unit,
        fullName: r.fullName,
        unitName: r.unitName,
        hardwareKey: key.hardware,
      );
      // Từ đây máy chủ ĐÃ kích hoạt: ghi hỏng thì thử lại một lần, vẫn hỏng ⇒ dọn ở máy + báo lỗi riêng.
      final json = jsonEncode(p.toJson());
      try {
        await storage.write(UnitSecretKeys.profile, json);
      } on Object {
        try {
          await storage.write(UnitSecretKeys.profile, json);
        } on Object {
          throw const UnitSavedOnServerOnly();
        }
      }
      return p;
    } on Object {
      await _cleanup();
      rethrow;
    }
  }

  @override
  Future<void> leave() => _serial(() => _cleanup(strict: true));

  /// Dọn theo thứ tự dấu ⇒ hồ sơ ⇒ bản đệm ⇒ khoá ⇒ gỡ dấu (chỉ khi mọi bước xong; còn dấu thì lần mở app sau dọn nốt). `strict`: báo lỗi bước đầu tiên hỏng (vẫn làm các bước sau).
  /// `resume` (dọn nốt): lượt nền Android ở isolate khác nên [_serial] không chặn được kích hoạt mới ở giao diện ⇒ đọc lại dấu trước TỪNG
  /// bước, dấu mất (kích hoạt mới đã bắt đầu) thì dừng.
  Future<void> _cleanup({bool strict = false, bool resume = false}) async {
    Object? first;
    try {
      if (!resume) await storage.write(UnitSecretKeys.wiping, '1');
    } on Object {
      // Không ghi được dấu vẫn phải xoá.
    }
    for (final step in <Future<void> Function()>[
      () => storage.delete(UnitSecretKeys.profile),
      () => _wipe(cachePath),
      () => storage.delete(UnitSecretKeys.dbKey),
      keys.delete,
    ]) {
      try {
        if (resume && await storage.read(UnitSecretKeys.wiping) == null) return;
        await step();
      } on Object catch (e) {
        first ??= e;
      }
    }
    if (first == null) {
      try {
        await storage.delete(UnitSecretKeys.wiping);
      } on Object {
        // Còn dấu ⇒ lần sau dọn lại, vô hại.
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
