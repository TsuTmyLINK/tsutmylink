import 'dart:io' show Platform;

import 'package:url_launcher/url_launcher.dart';

/// Mở hệ thống bằng trình duyệt của hệ điều hành (ADR-0002): app KHÔNG nhúng WebView, không giữ cookie/mật khẩu.
abstract interface class UrlOpener {
  /// Trả `false` khi địa chỉ không hợp lệ hoặc hệ điều hành không mở được.
  Future<bool> open(String url);
}

/// Chỉ chấp nhận `https://` có tên máy chủ, không thông tin đăng nhập trong URL (THREAT_MODEL T8) - kiểm lại ở đây dù
/// lõi đã kiểm, phòng dữ liệu cũ/hỏng.
Uri? safeHttpsUri(String url) {
  final u = Uri.tryParse(url.trim());
  if (u == null || u.scheme != 'https' || u.host.isEmpty || u.userInfo.isNotEmpty) return null;
  return u;
}

final class SystemUrlOpener implements UrlOpener {
  const SystemUrlOpener();

  @override
  Future<bool> open(String url) async {
    final uri = safeHttpsUri(url);
    if (uri == null) return false;
    try {
      // Android: Custom Tabs (trình duyệt mặc định, chung phiên đăng nhập SSO/VNeID); máy tính: trình duyệt mặc định.
      return await launchUrl(
        uri,
        mode: Platform.isAndroid ? LaunchMode.inAppBrowserView : LaunchMode.externalApplication,
      );
    } on Object {
      return false;
    }
  }
}
