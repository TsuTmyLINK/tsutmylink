import 'dart:ui' show SemanticsRole;

import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_version.dart';
import '../../services/link_policy.dart';
import '../../services/url_opener.dart';
import '../../ui/theme/app_theme.dart';

/// Lối ra của chính app (mẫu `UNG_HO_VA_MO_NGOAI_APP.md` mục 3).
enum ExternalTarget { support, download, store }

/// Bản dựng có nút "Ủng hộ" không: bản phân phối qua Google Play / App Store KHÔNG có (ADR-0030 mục 3.3). Hằng lúc dựng
/// ⇒ trình biên dịch bỏ hẳn nhánh nút khi `TMY_CHANNEL=play|appstore`.
bool supportEnabledFor(String channel) => channel != 'play' && channel != 'appstore';

/// Theo kênh của bản đang chạy (hằng lúc dựng - cùng điều kiện với [supportEnabledFor]).
const bool supportEnabled = appChannel != 'play' && appChannel != 'appstore';

/// Kiểm danh sách trắng ghim, hiện modal xác nhận, chỉ mở khi người dùng bấm "Mở". Trượt danh sách trắng ⇒ không hiện
/// modal, không mở, ghi một dòng log cục bộ (mẫu mục 3 điểm 6). Trả `true` khi đã mở được.
///
/// [onRejected] chạy khi URL trượt hoặc hệ điều hành không mở được (để nơi gọi báo lỗi); Huỷ không gọi.
Future<bool> openExternal(
  BuildContext context,
  UrlOpener opener,
  String raw, {
  required ExternalTarget target,
  VoidCallback? onRejected,
}) async {
  final uri = allowedAppLink(raw);
  if (uri == null) {
    debugPrint(rejectedLinkLog(raw));
    onRejected?.call();
    return false;
  }
  final ok = await showDialog<bool>(
    context: context,
    builder: (_) => ExternalLinkDialog(uri: uri, target: target),
  );
  if (ok != true) return false;
  final opened = await opener.launch(uri, LaunchKind.external);
  if (!opened) onRejected?.call();
  return opened;
}

/// "trang cửa hàng" khi đích nằm ở cửa hàng (scheme cửa hàng hoặc trang cửa hàng của app), còn lại "trang tải về".
ExternalTarget targetForDownloadUrl(String raw) {
  final u = allowedAppLink(raw);
  if (u == null) return ExternalTarget.download;
  final ownSite = u.host == 'tsumind.com' || u.host.endsWith('.tsumind.com') || u.host == 'github.com';
  return u.scheme == 'https' && ownSite ? ExternalTarget.download : ExternalTarget.store;
}

/// Đích là cửa hàng (scheme cửa hàng) ⇒ tên cửa hàng thay "trình duyệt"; `null` ⇒ trình duyệt.
String? _storeName(Uri uri) => switch (uri.scheme) {
  'market' => 'Google Play',
  'ms-windows-store' => 'Microsoft Store',
  _ => null,
};

/// Modal "Mở {dich} trên {mien}?" - focus mặc định ở Huỷ; Esc/quay lại/chạm ngoài = Huỷ; không "Đừng hỏi lại".
class ExternalLinkDialog extends StatelessWidget {
  const ExternalLinkDialog({super.key, required this.uri, required this.target});
  final Uri uri;
  final ExternalTarget target;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final store = _storeName(uri);
    final domain = store ?? uri.host;
    final dich = switch (target) {
      ExternalTarget.support => l.externalTargetSupport,
      ExternalTarget.download => l.externalTargetDownload,
      ExternalTarget.store => l.externalTargetStore,
    };
    final title = l.externalTitle(dich, domain);
    final body = store == null ? l.externalBodyBrowser : l.externalBodyStore(store);
    final url = uri.toString();
    final mono = TextStyle(
      fontFamily: 'monospace',
      fontFamilyFallback: const ['Consolas', 'Menlo'],
      color: Theme.of(context).colorScheme.onSurface,
    );
    // Tên miền in đậm trong dòng địa chỉ.
    final hostAt = uri.host.isEmpty ? -1 : url.indexOf(uri.host);
    final address = hostAt < 0
        ? TextSpan(text: url, style: mono)
        : TextSpan(
            style: mono,
            children: [
              TextSpan(text: url.substring(0, hostAt)),
              TextSpan(
                text: uri.host,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              TextSpan(text: url.substring(hostAt + uri.host.length)),
            ],
          );
    // Vai trò `alertdialog`, nhãn = tiêu đề (qua `semanticLabel`), mô tả nằm trong nội dung (mẫu mục 3 điểm 3).
    return Semantics(
      role: SemanticsRole.alertDialog,
      explicitChildNodes: true,
      child: AlertDialog(
        key: const ValueKey('external-dialog'),
        semanticLabel: title,
        title: Text(title),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(body),
            const SizedBox(height: TsSpace.s3),
            SelectableText.rich(address, key: const ValueKey('external-url')),
          ],
        ),
        actions: [
          TextButton(
            key: const ValueKey('external-cancel'),
            autofocus: true,
            style: TextButton.styleFrom(minimumSize: const Size(44, 44)),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l.externalCancel),
          ),
          FilledButton(
            key: const ValueKey('external-open'),
            style: FilledButton.styleFrom(minimumSize: const Size(44, 44)),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l.externalOpen(dich)),
          ),
        ],
      ),
    );
  }
}

/// Modal "Ủng hộ tính năng mới" (nguyên văn mẫu mục 2). "Mở trang ủng hộ" mở tiếp modal xác nhận mục 3.
Future<void> showSupportDialog(BuildContext context, UrlOpener opener) async {
  final open = await showDialog<bool>(
    context: context,
    builder: (context) {
      final l = AppLocalizations.of(context);
      return AlertDialog(
        key: const ValueKey('support-dialog'),
        title: Text(l.supportTitle),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(l.supportBody1),
              const SizedBox(height: TsSpace.s3),
              Text(l.supportBody2),
              const SizedBox(height: TsSpace.s3),
              Text(l.supportBody3),
            ],
          ),
        ),
        actions: [
          TextButton(
            key: const ValueKey('support-close'),
            style: TextButton.styleFrom(minimumSize: const Size(44, 44)),
            onPressed: () => Navigator.of(context).pop(false),
            child: Text(l.supportClose),
          ),
          FilledButton(
            key: const ValueKey('support-open'),
            style: FilledButton.styleFrom(minimumSize: const Size(44, 44)),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l.supportOpen),
          ),
        ],
      );
    },
  );
  if (open != true || !context.mounted) return;
  await openExternal(context, opener, supportUrl, target: ExternalTarget.support);
}

/// Nút quay lại của hệ điều hành cho một Navigator riêng nằm NGOÀI Navigator gốc (lớp modal khoá trong `Stack`): đóng hộp
/// thoại trên cùng của Navigator đó (vd. modal xác nhận mở ngoài = Huỷ). Trang đầu (modal khoá) không pop được ⇒ gọi
/// [onRootBack] (modal khoá: đưa app xuống nền - `APP_INTEGRITY.md` v2.8.0 mục 2.2, không giữ người dùng trong app);
/// không có [onRootBack] thì để hệ thống xử lý như cũ.
class NestedNavigatorBack extends StatefulWidget {
  const NestedNavigatorBack({super.key, required this.navigatorKey, this.onRootBack, required this.child});
  final GlobalKey<NavigatorState> navigatorKey;

  /// Quay lại khi Navigator riêng chỉ còn trang đầu; `null` ⇒ hệ thống xử lý.
  final Future<void> Function()? onRootBack;
  final Widget child;

  @override
  State<NestedNavigatorBack> createState() => _NestedNavigatorBackState();
}

class _NestedNavigatorBackState extends State<NestedNavigatorBack> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Future<bool> didPopRoute() async {
    final nav = widget.navigatorKey.currentState;
    if (nav != null && nav.canPop()) {
      nav.pop();
      return true;
    }
    final onRootBack = widget.onRootBack;
    if (onRootBack == null) return false;
    await onRootBack();
    return true;
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
