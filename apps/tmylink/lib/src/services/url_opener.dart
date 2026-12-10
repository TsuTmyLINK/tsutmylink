import 'dart:io' show Platform;

import 'package:flutter/foundation.dart';
import 'package:url_launcher/url_launcher.dart';

import 'link_policy.dart';

/// Cách mở một [Uri] ĐÃ qua `link_policy.dart`.
enum LaunchKind {
  /// Liên kết danh bạ: Android dùng Custom Tabs (chung phiên đăng nhập SSO/VNeID, ADR-0002), máy tính mở trình duyệt.
  directory,

  /// Lối ra của chính app (sau modal xác nhận): luôn app ngoài - trình duyệt hoặc cửa hàng (mẫu mục 4).
  external,
}

/// Mở bằng trình duyệt/cửa hàng của hệ điều hành (ADR-0002): app KHÔNG nhúng WebView, không giữ cookie/mật khẩu.
/// Chỉ nhận [Uri] đã kiểm - không bao giờ nhận chuỗi thô.
abstract interface class UrlOpener {
  /// Trả `false` khi hệ điều hành không mở được.
  Future<bool> launch(Uri uri, LaunchKind kind);
}

/// Mở một liên kết danh bạ (ADR-0014): kiểm cú pháp chặt rồi mở chuỗi tuần tự hoá lại. Trả `false` khi trượt.
Future<bool> openDirectoryLink(UrlOpener opener, String raw) async {
  final uri = allowedDirectoryLink(raw);
  if (uri == null) {
    debugPrint(rejectedLinkLog(raw));
    return false;
  }
  return opener.launch(uri, LaunchKind.directory);
}

final class SystemUrlOpener implements UrlOpener {
  const SystemUrlOpener();

  @override
  Future<bool> launch(Uri uri, LaunchKind kind) async {
    try {
      return await launchUrl(
        uri,
        mode: kind == LaunchKind.directory && Platform.isAndroid
            ? LaunchMode.inAppBrowserView
            : LaunchMode.externalApplication,
      );
    } on Object {
      return false;
    }
  }
}
