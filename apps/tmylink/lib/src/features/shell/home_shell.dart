import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../../ui/widgets/feedback.dart';
import '../dashboard/dashboard_page.dart';
import '../directory/command_palette.dart';
import '../directory/directory_page.dart';
import '../documents/document_form.dart';
import '../documents/documents_page.dart';
import '../settings/settings_page.dart';
import '../unit/unit_activation_page.dart';

/// Mốc bố cục (PLAN P4): < 600 thanh dưới; 600-1023 thanh trái thu gọn; >= 1024 ngăn điều hướng trái có nhãn.
abstract final class Breakpoints {
  static const compact = 600.0;
  static const expanded = 1024.0;
}

/// Khung app: điều hướng thích ứng + phím tắt toàn cục `Ctrl+K` (bảng lệnh).
class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;
  ValueNotifier<int>? _openDocuments;
  ValueNotifier<int>? _openDashboard;

  bool _resumed = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_resumed) {
      _resumed = true;
      // Mở lại sau cập nhật một chạm ⇒ về đúng thẻ đã lưu.
      final tab = AppScope.of(context).settings.takeResumeTab();
      if (tab != null && tab >= 0 && tab < 4) _index = tab;
      // Biểu mẫu đang sửa dở khi app tự cập nhật (APP_INTEGRITY 2.7 bước 4) ⇒ mở lại đúng nội dung.
      WidgetsBinding.instance.addPostFrameCallback((_) => _restoreDraft());
      // Liên kết kích hoạt chế độ Đơn vị (App Link, TT4): lúc mở app và khi app đang chạy.
      if (AppScope.of(context).platform.unit != null) {
        AppScope.of(context).platform.unitLinks.listen(() => unawaited(_openUnitLink()));
        WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(_openUnitLink()));
      }
      // Đồng bộ chế độ Đơn vị (TT4 mốc C): chỉ chạy khi máy đã kích hoạt VÀ đã xác nhận; chưa thì không làm gì.
      unawaited(AppScope.of(context).platform.unitData?.start());
    }
    // Bấm thông báo nhắc việc ⇒ sang Sổ văn bản (màn khoá app, nếu bật, vẫn che phía trên).
    final next = AppScope.of(context).reminders.openDocuments;
    if (!identical(next, _openDocuments)) {
      _openDocuments?.removeListener(_showDocuments);
      _openDocuments = next..addListener(_showDocuments);
      if (next.value > 0) _index = 1;
    }
    // Bấm thông báo giám sát truy cập ⇒ sang Tổng quan.
    final dash = AppScope.of(context).reminders.openDashboard;
    if (!identical(dash, _openDashboard)) {
      _openDashboard?.removeListener(_showDashboard);
      _openDashboard = dash..addListener(_showDashboard);
      if (dash.value > 0) _index = 2;
    }
  }

  void _select(int i) => setState(() => _index = i);

  Future<void> _openUnitLink() async {
    if (!mounted) return;
    final platform = AppScope.of(context).platform;
    final unit = platform.unit;
    final link = await platform.unitLinks.take();
    if (unit == null || link == null || !mounted) return;
    final code = unit.parseCode(link);
    if (code == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => UnitActivationPage(unit: unit, initialCode: code, canScan: true),
      ),
    );
  }

  /// Nháp đọc một lần: bỏ qua (Huỷ) thì mất, giống đóng biểu mẫu chưa lưu.
  Future<void> _restoreDraft() async {
    if (!mounted) return;
    final documents = AppScope.of(context).documents;
    final String? raw;
    try {
      raw = await documents.takeDraft(documentFormDraftSlot);
    } on Object {
      return;
    }
    final draft = raw == null ? null : DocumentDraft.fromJson(raw);
    if (draft == null || !mounted) return;
    DocumentDto? existing;
    if (draft.id case final id?) {
      try {
        existing = await documents.get(id);
      } on Object {
        if (mounted) showWarning(context, AppLocalizations.of(context).docsDraftLost);
        return;
      }
    }
    if (!mounted) return;
    setState(() => _index = 1);
    final saved = await showDocumentForm(context, existing: existing, draft: draft);
    if (saved != null && mounted) showDocumentSaved(context, saved);
  }

  void _showDashboard() {
    if (mounted && _index != 2) setState(() => _index = 2);
  }

  void _showDocuments() {
    if (mounted && _index != 1) setState(() => _index = 1);
  }

  @override
  void dispose() {
    _openDocuments?.removeListener(_showDocuments);
    _openDashboard?.removeListener(_showDashboard);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    AppScope.of(context).settings.shellTab = _index;
    final l = AppLocalizations.of(context);
    final width = MediaQuery.sizeOf(context).width;
    final destinations = [
      (Icons.apps_outlined, Icons.apps, l.navDirectory),
      (Icons.description_outlined, Icons.description, l.navDocuments),
      (Icons.space_dashboard_outlined, Icons.space_dashboard, l.navDashboard),
      (Icons.settings_outlined, Icons.settings, l.navSettings),
    ];
    final body = IndexedStack(
      index: _index,
      children: const [DirectoryPage(), DocumentsPage(), DashboardPage(), SettingsPage()],
    );
    final Widget scaffold;
    if (width < Breakpoints.compact) {
      scaffold = Scaffold(
        body: SafeArea(child: body),
        bottomNavigationBar: NavigationBar(
          selectedIndex: _index,
          onDestinationSelected: _select,
          destinations: [
            for (final (icon, selected, label) in destinations)
              NavigationDestination(icon: Icon(icon), selectedIcon: Icon(selected), label: label),
          ],
        ),
      );
    } else {
      final extended = width >= Breakpoints.expanded;
      scaffold = Scaffold(
        body: SafeArea(
          child: Row(
            children: [
              NavigationRail(
                extended: extended,
                minExtendedWidth: 220,
                labelType: extended ? NavigationRailLabelType.none : NavigationRailLabelType.all,
                selectedIndex: _index,
                onDestinationSelected: _select,
                leading: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: _Brand(extended: extended),
                ),
                destinations: [
                  for (final (icon, selected, label) in destinations)
                    NavigationRailDestination(icon: Icon(icon), selectedIcon: Icon(selected), label: Text(label)),
                ],
              ),
              VerticalDivider(width: 1, color: Theme.of(context).dividerColor),
              Expanded(child: body),
            ],
          ),
        ),
      );
    }
    return CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.keyK, control: true): () => _palette(context),
        const SingleActivator(LogicalKeyboardKey.keyK, meta: true): () => _palette(context),
      },
      child: Focus(autofocus: true, child: scaffold),
    );
  }

  void _palette(BuildContext context) {
    if (_index != 0) setState(() => _index = 0);
    showCommandPalette(context);
  }
}

class _Brand extends StatelessWidget {
  const _Brand({required this.extended});
  final bool extended;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    // Logo sản phẩm (nền trong suốt, sinh bởi site/scripts/brand-assets.mjs - BRAND_ASSETS mục 15.1): bản mặc định cho
    // nền Tối, bản -light (màu đậm hơn, đủ tương phản) cho nền Sáng.
    final light = Theme.of(context).brightness == Brightness.light;
    final mark = ExcludeSemantics(
      child: Image(
        image: AssetImage(light ? 'assets/brand/tmylink-mark-light.png' : 'assets/brand/tmylink-mark.png'),
        width: 28,
        height: 28,
        filterQuality: FilterQuality.medium,
      ),
    );
    if (!extended) return mark;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        mark,
        const SizedBox(width: 8),
        Text(AppLocalizations.of(context).appTitle, style: t.titleMedium),
      ],
    );
  }
}
