import 'package:flutter/services.dart';

/// Lối ra của người dùng khi modal yêu cầu cập nhật / "Phiên bản không chính thức" đang hiện (`APP_INTEGRITY.md` v2.8.0 mục 2.2,
/// phiếu HD-0207): modal chỉ khoá vùng giao diện của app, KHÔNG giữ người dùng trong app. Nút Quay lại của Android ⇒ đưa app
/// xuống nền (`Activity.moveTaskToBack`) - người dùng về màn trước đó/màn chính, mở lại app thì modal vẫn còn. Máy tính không có
/// nút Quay lại: cửa sổ thường (không luôn-trên-cùng, không toàn màn) thu nhỏ/đóng bằng nút của hệ điều hành.
abstract interface class AppWindow {
  Future<void> moveToBackground();
}

final class NoAppWindow implements AppWindow {
  const NoAppWindow();
  @override
  Future<void> moveToBackground() async {}
}

/// Kênh `com.tsumind.tmylink/window`, phương thức `moveToBack` (Android `MainActivity`). Lỗi kênh không bao giờ chặn app.
final class ChannelAppWindow implements AppWindow {
  const ChannelAppWindow([this._channel = const MethodChannel('com.tsumind.tmylink/window')]);
  final MethodChannel _channel;

  @override
  Future<void> moveToBackground() async {
    try {
      await _channel.invokeMethod<void>('moveToBack');
    } on PlatformException {
      // Không đưa xuống nền được: modal giữ nguyên, người dùng vẫn dùng nút Màn hình chính của hệ điều hành.
    } on MissingPluginException {
      // Như trên.
    }
  }
}
