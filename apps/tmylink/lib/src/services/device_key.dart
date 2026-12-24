import 'dart:io' show Platform;

import 'package:flutter/services.dart';

import '../bridge/generated/api/device_key.dart' as rust;
import '../bridge/generated/api/error.dart';

/// Tên khoá thiết bị chế độ Đơn vị trong kho khoá nền tảng (Android Keystore alias / tên khoá CNG Windows).
const unitDeviceKeyName = 'tmylink.unit_device_key.v1';

/// Lỗi kho khoá với mã ổn định (`device_key.*`, xem `DeviceKey.kt` và `api/device_key.rs`).
final class DeviceKeyException implements Exception {
  const DeviceKeyException(this.code);

  /// `device_key.unsupported` | `no_lock_screen` | `auth_required` | `locked` | `invalidated` | `missing` | `bad_name` | `os`.
  final String code;

  @override
  String toString() => 'DeviceKeyException($code)';
}

/// Khoá vừa sinh.
final class DeviceKeyInfo {
  const DeviceKeyInfo({required this.publicKeySpki, required this.hardware, required this.deviceName});

  /// SPKI DER của khoá công khai P-256.
  final Uint8List publicKeySpki;

  /// Khoá nằm trong phần cứng bảo mật (TPM / TEE / StrongBox).
  final bool hardware;

  /// Tên máy gửi máy chủ (Android: hãng + kiểu; Windows: tên máy tính).
  final String deviceName;
}

/// Khoá thiết bị ES256 không xuất được (ADR-0022 mục 2.4, THREAT_MODEL T53). Khoá riêng KHÔNG BAO GIỜ vào Dart.
abstract interface class DeviceKeyStore {
  /// `android` | `windows` - gửi máy chủ khi kích hoạt.
  String get platform;

  /// Sinh khoá mới (xoá khoá cũ cùng tên).
  Future<DeviceKeyInfo> create();

  /// Ký ES256 ⇒ chữ ký DER hoặc thô 64 byte (lõi Rust đổi khuôn).
  Future<Uint8List> sign(Uint8List data);

  /// Xoá khoá (không có ⇒ vẫn thành công).
  Future<void> delete();

  /// Hỏi người dùng xác nhận màn khoá để làm mới hạn xác thực của khoá (sau `device_key.auth_required`). `true` ⇒ đã xác
  /// nhận, ký lại được. Nền tảng không ràng buộc xác thực (Windows) ⇒ `true` ngay.
  Future<bool> authenticate({required String title, required String reason});
}

/// Kho khoá của nền tảng đang chạy; `null` khi không có (web, Linux, macOS - ADR-0009 dừng các nền tảng này).
DeviceKeyStore? platformDeviceKeyStore() {
  if (Platform.isAndroid) return const ChannelDeviceKeyStore();
  if (Platform.isWindows) return RustDeviceKeyStore(deviceName: Platform.localHostname);
  return null;
}

/// Android Keystore qua kênh `com.tsumind.tmylink/device_key` (`DeviceKey.kt`).
final class ChannelDeviceKeyStore implements DeviceKeyStore {
  const ChannelDeviceKeyStore([this._c = const MethodChannel('com.tsumind.tmylink/device_key')]);

  final MethodChannel _c;

  @override
  String get platform => 'android';

  Future<T?> _call<T>(String method, [Map<String, Object?> args = const {}]) async {
    try {
      return await _c.invokeMethod<T>(method, {'alias': unitDeviceKeyName, ...args});
    } on PlatformException catch (e) {
      throw DeviceKeyException(e.code.startsWith('device_key.') ? e.code : 'device_key.os');
    } on MissingPluginException {
      throw const DeviceKeyException('device_key.unsupported');
    }
  }

  @override
  Future<DeviceKeyInfo> create() async {
    final m = await _call<Map<Object?, Object?>>('create');
    final spki = m?['publicKeySpki'];
    if (spki is! Uint8List) throw const DeviceKeyException('device_key.os');
    return DeviceKeyInfo(
      publicKeySpki: spki,
      hardware: m?['hardware'] == true,
      deviceName: (m?['deviceName'] as String?) ?? 'Android',
    );
  }

  @override
  Future<Uint8List> sign(Uint8List data) async =>
      await _call<Uint8List>('sign', {'data': data}) ?? (throw const DeviceKeyException('device_key.os'));

  @override
  Future<void> delete() => _call<void>('delete');

  @override
  Future<bool> authenticate({required String title, required String reason}) async =>
      await _call<bool>('authenticate', {'title': title, 'reason': reason}) ?? false;
}

/// Windows CNG (TPM ⇒ KSP) qua lõi Rust (`tmylink-khoa`).
final class RustDeviceKeyStore implements DeviceKeyStore {
  RustDeviceKeyStore({required String deviceName}) : _deviceName = _cleanName(deviceName, 'Windows');

  final String _deviceName;

  @override
  String get platform => 'windows';

  static Future<T> _wrap<T>(Future<T> Function() f) async {
    try {
      return await f();
    } on ApiError catch (e) {
      throw DeviceKeyException(e.code.startsWith('device_key.') ? e.code : 'device_key.os');
    }
  }

  @override
  Future<DeviceKeyInfo> create() => _wrap(() async {
    final k = await rust.deviceKeyCreate(name: unitDeviceKeyName);
    return DeviceKeyInfo(publicKeySpki: k.publicKeySpki, hardware: k.hardware, deviceName: _deviceName);
  });

  @override
  Future<Uint8List> sign(Uint8List data) => _wrap(() => rust.deviceKeySign(name: unitDeviceKeyName, data: data));

  @override
  Future<void> delete() => _wrap(() => rust.deviceKeyDelete(name: unitDeviceKeyName));

  // Khoá CNG không đặt chính sách giao diện (`tmylink-khoa`): ký không hỏi gì, nên không bao giờ `auth_required`.
  @override
  Future<bool> authenticate({required String title, required String reason}) async => true;
}

/// Tên máy: bỏ ký tự điều khiển, gộp khoảng trắng, tối đa 64 ký tự.
String _cleanName(String name, String fallback) {
  final s = name.replaceAll(RegExp(r'[\x00-\x1f\x7f]'), '').replaceAll(RegExp(r'\s+'), ' ').trim();
  final cut = s.runes.length > 64 ? String.fromCharCodes(s.runes.take(64)) : s;
  return cut.isEmpty ? fallback : cut;
}
