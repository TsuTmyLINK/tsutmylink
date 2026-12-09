import 'dart:io' show Platform;

import 'package:flutter/services.dart';

/// Bảo vệ ở mức thiết bị (P11) - chỉ Android có:
/// - chặn chụp/ghi màn hình + che ảnh xem trước trong danh sách app gần đây (`FLAG_SECURE`, MASVS PLATFORM-3); BẬT mặc định
///   (chủ dự án chốt 09/12/2026), người dùng tắt được ở Cài đặt;
/// - tự kiểm chứng thư ký của chính gói đang chạy (`APP_INTEGRITY.md` 2.3, modal "Phiên bản không chính thức").
abstract interface class DeviceGuard {
  /// Nền tảng có công tắc chụp màn hình (Android) - nơi khác ẩn mục Cài đặt.
  bool get captureControl;

  /// `null` = không đọc được (lỗi kênh) ⇒ màn Cài đặt vô hiệu công tắc thay vì hiện sai trạng thái.
  Future<bool?> captureAllowed();

  Future<void> setCaptureAllowed(bool allow);

  /// `true` chính thức, `false` gói bị ký lại/không đọc được chứng thư, `null` không kiểm (debug, kênh chưa ghim, nền tảng
  /// khác, lỗi kênh) - `null` KHÔNG BAO GIỜ khoá app.
  Future<bool?> official();
}

final class NoDeviceGuard implements DeviceGuard {
  const NoDeviceGuard();
  @override
  bool get captureControl => false;
  @override
  Future<bool?> captureAllowed() async => true;
  @override
  Future<void> setCaptureAllowed(bool allow) async {}
  @override
  Future<bool?> official() async => null;
}

final class ChannelDeviceGuard implements DeviceGuard {
  ChannelDeviceGuard([this._channel = const MethodChannel('com.tsumind.tmylink/guard')]);
  final MethodChannel _channel;

  static DeviceGuard forPlatform() => Platform.isAndroid ? ChannelDeviceGuard() : const NoDeviceGuard();

  @override
  bool get captureControl => true;

  @override
  Future<bool?> captureAllowed() async {
    try {
      return await _channel.invokeMethod<bool>('captureAllowed');
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }

  /// Lỗi ghi ⇒ ném lại để màn Cài đặt báo (không giả vờ đã đổi).
  @override
  Future<void> setCaptureAllowed(bool allow) async {
    await _channel.invokeMethod<bool>('setCaptureAllowed', {'allow': allow});
  }

  @override
  Future<bool?> official() async {
    try {
      return await _channel.invokeMethod<bool>('official');
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }
}
