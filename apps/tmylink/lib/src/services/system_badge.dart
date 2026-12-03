import 'package:flutter/services.dart';

import '../bridge/generated/api/integrity.dart';

/// Huy hiệu "bản cũ" ở nơi hệ điều hành vẽ biểu tượng app (`APP_INTEGRITY.md` mục 2.6): Windows = overlay nút thanh tác vụ
/// (`ITaskbarList3::SetOverlayIcon`) + biểu tượng cửa sổ đã ghép huy hiệu - runner `windows/runner/update_badge.cpp`.
/// Nền tảng không có chỗ đó (Android launcher tĩnh, web, test) ⇒ bản rỗng. Lỗi kênh không bao giờ chặn app.
abstract interface class SystemBadge {
  /// [label] = nhãn trợ năng (chuỗi mô tả overlay); bỏ qua khi [badge] là `none` (gỡ huy hiệu).
  Future<void> show(UpdateBadge badge, String label);
}

final class NoSystemBadge implements SystemBadge {
  const NoSystemBadge();
  @override
  Future<void> show(UpdateBadge badge, String label) async {}
}

/// Kênh `tmylink/update_badge`, phương thức `set` {level: none|warning|critical, label}. Chỉ gửi khi đổi mức/nhãn.
final class ChannelSystemBadge implements SystemBadge {
  ChannelSystemBadge([this._channel = const MethodChannel('tmylink/update_badge')]);
  final MethodChannel _channel;
  (UpdateBadge, String)? _last;

  @override
  Future<void> show(UpdateBadge badge, String label) async {
    final next = (badge, badge == UpdateBadge.none ? '' : label);
    if (next == _last) return;
    _last = next;
    try {
      await _channel.invokeMethod<void>('set', {'level': badge.name, 'label': next.$2});
    } on PlatformException {
      _last = null;
    } on MissingPluginException {
      _last = null;
    }
  }
}
