import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Tham số Windows truyền khi tự mở app lúc đăng nhập (khớp `windows/runner/autostart.cpp`): app chạy ẩn ở khay.
const trayStartArg = '--tray';

/// Mục khởi động cùng Windows.
enum AutostartState {
  /// Nền tảng/kênh không có (Android, bản MSIX).
  unsupported,
  off,
  on,

  /// Đã đăng ký nhưng người dùng tắt trong Cài đặt Windows - app không tự bật lại.
  blocked,
}

/// Khay hệ thống Windows (TT5 B3b): ở chế độ Đơn vị, đóng cửa sổ chỉ ẩn app xuống khay để giữ kết nối nhận đôn đốc. Menu khay và nhãn
/// nằm ở runner (`windows/runner/tray_icon.cpp`) để còn dùng được khi phần Dart chưa chạy xong.
abstract interface class TrayIcon {
  bool get supported;

  /// Cửa sổ đang hiện (kể cả thu nhỏ); `false` khi ẩn ở khay.
  ValueListenable<bool> get windowVisible;

  /// Trạng thái mới nhất đã biết của mục khởi động cùng Windows.
  ValueListenable<AutostartState> get autostart;

  /// Bật ⇒ có biểu tượng khay, nút X ẩn cửa sổ. Tắt ⇒ nút X đóng app như thường.
  Future<void> setEnabled(bool on);
  Future<void> refreshAutostart();
  Future<void> setAutostart(bool on);

  /// Câu ngắn thêm vào chú thích của biểu tượng (vd. đồng bộ đã dừng); rỗng ⇒ bình thường.
  Future<void> setStatus(String text);

  /// Hiện cửa sổ, đưa ra trước.
  Future<void> show();

  /// App được mở ẩn mà không có việc gì để làm (máy không còn ở chế độ Đơn vị) ⇒ thoát; người dùng đã mở cửa sổ thì không làm gì.
  Future<void> quitIfNeverShown();

  /// Gỡ biểu tượng ngay trước khi tiến trình thoát (cập nhật) - không để lại biểu tượng chết.
  Future<void> remove();
}

final class NoTrayIcon implements TrayIcon {
  const NoTrayIcon();

  @override
  bool get supported => false;
  @override
  ValueListenable<bool> get windowVisible => const AlwaysStoppedNotifier(true);
  @override
  ValueListenable<AutostartState> get autostart => const AlwaysStoppedNotifier(AutostartState.unsupported);
  @override
  Future<void> setEnabled(bool on) async {}
  @override
  Future<void> refreshAutostart() async {}
  @override
  Future<void> setAutostart(bool on) async {}
  @override
  Future<void> setStatus(String text) async {}
  @override
  Future<void> show() async {}
  @override
  Future<void> quitIfNeverShown() async {}
  @override
  Future<void> remove() async {}
}

/// Giá trị không bao giờ đổi.
final class AlwaysStoppedNotifier<T> implements ValueListenable<T> {
  const AlwaysStoppedNotifier(this.value);
  @override
  final T value;
  @override
  void addListener(VoidCallback listener) {}
  @override
  void removeListener(VoidCallback listener) {}
}

/// Kênh `tmylink/tray` của runner Windows. Lỗi kênh không bao giờ chặn app.
final class ChannelTrayIcon implements TrayIcon {
  ChannelTrayIcon({required bool startedHidden, this._channel = const MethodChannel('tmylink/tray')})
    : _visible = ValueNotifier(!startedHidden) {
    _channel.setMethodCallHandler((call) async {
      switch (call.method) {
        case 'hidden':
          _visible.value = false;
        case 'shown':
          _visible.value = true;
      }
    });
  }

  final MethodChannel _channel;
  final ValueNotifier<bool> _visible;
  final _autostart = ValueNotifier(AutostartState.unsupported);

  @override
  bool get supported => true;
  @override
  ValueListenable<bool> get windowVisible => _visible;
  @override
  ValueListenable<AutostartState> get autostart => _autostart;

  Future<String?> _call(String method, [Object? args]) async {
    try {
      return await _channel.invokeMethod<String>(method, args);
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }

  Future<void> _autostartCall(String method, [Object? args]) async {
    _autostart.value = AutostartState.values.asNameMap()[await _call(method, args)] ?? AutostartState.unsupported;
  }

  @override
  Future<void> setEnabled(bool on) => _call('setEnabled', on);
  @override
  Future<void> refreshAutostart() => _autostartCall('autostart');
  @override
  Future<void> setAutostart(bool on) => _autostartCall('setAutostart', on);
  @override
  Future<void> setStatus(String text) => _call('setStatus', text);
  @override
  Future<void> show() => _call('show');
  @override
  Future<void> quitIfNeverShown() => _call('quitIfNeverShown');
  @override
  Future<void> remove() => _call('remove');
}
