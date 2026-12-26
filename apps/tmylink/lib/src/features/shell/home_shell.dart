import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../../services/app_lock.dart';
import '../../services/reminders.dart';
import '../../services/settings_store.dart';
import '../../services/tray_icon.dart';
import '../../services/unit_mode.dart';
import '../../services/unit_repository.dart';
import '../../ui/layout.dart';
import '../../ui/widgets/feedback.dart';
import '../dashboard/dashboard_page.dart';
import '../directory/command_palette.dart';
import '../directory/directory_page.dart';
import '../documents/document_form.dart';
import '../documents/documents_page.dart';
import '../settings/settings_page.dart';
import '../unit/unit_activation_page.dart';
import '../unit_work/unit_alerts.dart';
import '../unit_work/unit_documents.dart';
import '../unit_work/unit_home.dart';
import '../unit_work/unit_status.dart';
import '../unit_work/unit_work_controller.dart';
import '../unit_work/unit_work_model.dart';

/// Mốc bố cục (PLAN P4): < 600 thanh dưới; 600-1023 thanh trái thu gọn; >= 1024 ngăn điều hướng trái có nhãn.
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
  bool _draftTaken = false;

  /// Chế độ Đơn vị (TT4 mốc D): thẻ riêng, không lẫn với 4 thẻ Trên máy.
  int _unitIndex = 0;
  UnitRepository? _unitData;
  UnitProfile? _unitProfile;
  UnitWorkController? _unit;

  /// Thông báo cục bộ chế độ Đơn vị (TT5 B3) - sống cùng [_unit].
  UnitAlerts? _unitAlerts;
  Future<void> _alertsChain = Future.value();
  UnitPhase? _unitPhase;
  SettingsStore? _settings;
  TrayIcon? _tray;
  AppLockController? _lock;

  /// Đọc hồ sơ / mở đồng bộ lỗi tạm thời ⇒ thử lại, giãn dần.
  Timer? _unitRetry;
  AppLifecycleListener? _lifecycle;
  int _unitRetries = 0;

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
      final data = AppScope.of(context).platform.unitData;
      if (data != null) {
        _unitData = data..addListener(_onUnitStatus);
        unawaited(_loadUnitProfile());
        unawaited(_startUnit());
      } else {
        unawaited(_syncTray(active: false, quit: true));
      }
      _lifecycle = AppLifecycleListener(onResume: () => unawaited(_onResume()));
      _tray = AppScope.of(context).platform.tray..windowVisible.addListener(_onTrayWindow);
      _lock = AppScope.of(context).lock..addListener(_showRevoked);
      _settings = AppScope.of(context).settings..addListener(_onSettings);
      // Bị thu hồi lúc ẩn/khoá rồi app đóng trước khi kịp báo.
      WidgetsBinding.instance.addPostFrameCallback((_) => _showRevoked());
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

  void _select(int i) => setState(() => _unitOn ? (_unitIndex = _unitTabs[i]) : (_index = i));

  /// Các trang của chế độ Đơn vị theo vai trò: quản trị đơn vị không thấy văn bản (`quyen.json` `xem.van_ban`) nên không có mục Văn bản.
  List<int> get _unitTabs => _unitRole == UnitRole.admin ? const [0, 2, 3] : const [0, 1, 2, 3];
  UnitRole _unitRole = UnitRole.unknown;

  /// Vai trò đến sau ảnh chụp đầu tiên và đổi được khi quản trị đổi vai trò ⇒ dựng lại thanh điều hướng.
  void _onUnitSnapshot() {
    final role = _unit?.snapshot?.role ?? UnitRole.unknown;
    if (!mounted || role == _unitRole) return;
    setState(() {
      _unitRole = role;
      if (!_unitTabs.contains(_unitIndex)) _unitIndex = 0;
    });
  }

  /// Đang hiện chế độ Đơn vị: người dùng bật công tắc VÀ máy đã kích hoạt + xác nhận.
  bool get _unitOn => _unit != null && AppScope.of(context).settings.unitModeOn;

  void _onSettings() {
    if (!mounted) return;
    // Tắt chế độ (công tắc, thông báo, thu hồi, rời) ⇒ đóng trang đơn vị đang mở để không còn hiện dữ liệu đơn vị.
    if (!AppScope.of(context).settings.unitModeOn) _unit?.closePages();
    setState(() {});
  }

  /// Hồ sơ đọc lại khi trạng thái đồng bộ đổi pha (xác nhận, rời, thu hồi) - không đọc lại mỗi lần bản đệm đổi.
  void _onUnitStatus() {
    final data = _unitData;
    if (data == null || !mounted) return;
    final phase = data.status.phase;
    // Rời đơn vị: pha đã là `inactive` từ lúc dừng, hồ sơ xoá xong mới báo lần hai ⇒ còn giữ `_unit` thì đọc lại.
    if (phase == _unitPhase && !(phase == UnitPhase.inactive && _unit != null)) return;
    _unitPhase = phase;
    // Bản tạm đã giải mã của tệp đơn vị không ở lại sau khi bị thu hồi hoặc rời đơn vị.
    if (phase == UnitPhase.revoked || phase == UnitPhase.inactive) {
      unawaited(AppScope.of(context).platform.attachmentFiles.purge());
    }
    if (phase == UnitPhase.online) _unitRetries = 0;
    if (phase == UnitPhase.revoked) {
      unawaited(AppScope.of(context).settings.setUnitModeOn(false));
      unawaited(AppScope.of(context).settings.setUnitRevokedUnread(true, unsent: _unit?.snapshot?.unsent ?? 0));
      _showRevoked();
    }
    if (_temporary(data.status)) _retryUnit();
    final stopped = switch (phase) {
      UnitPhase.failed || UnitPhase.keyLost || UnitPhase.replaced || UnitPhase.authRequired => true,
      _ => false,
    };
    unawaited(AppScope.of(context).platform.tray.setStatus(stopped ? AppLocalizations.of(context).uwTrayStopped : ''));
    unawaited(_loadUnitProfile());
  }

  /// Báo thu hồi khi người dùng nhìn thấy được - không để thông báo tự hết trong cửa sổ ẩn hay sau màn khoá.
  void _showRevoked() {
    final lock = _lock;
    final settings = _settings;
    if (!mounted || lock == null || settings == null || lock.locked || !lock.windowVisible) return;
    if (!settings.unitRevokedUnread) return;
    final unsent = settings.unitRevokedUnsent;
    unawaited(settings.setUnitRevokedUnread(false));
    final l = AppLocalizations.of(context);
    showWarning(context, unsent > 0 ? l.uwRevokedNoticeUnsent(unsent) : l.uwRevokedNotice);
  }

  Future<void> _startUnit() async {
    try {
      await _unitData?.start();
    } on Object {
      _retryUnit();
    }
  }

  /// Android: lượt nền chưa nhả bản đệm ⇒ đọc lại hồ sơ + thử mở lại sau.
  static bool _temporary(UnitStatus s) => s.phase == UnitPhase.failed && s.code == 'unit.busy';

  void _retryUnit() {
    if (!mounted || (_unitRetry?.isActive ?? false)) return;
    final seconds = (5 << _unitRetries).clamp(5, 300);
    if (_unitRetries < 6) _unitRetries++;
    _unitRetry = Timer(Duration(seconds: seconds), () {
      if (!mounted) return;
      unawaited(_loadUnitProfile());
      // Chỉ khi chưa từng mở được: dừng có lý do (thu hồi, cần xác thực...) thì không tự mở lại.
      final data = _unitData;
      if (data == null || data.running) return;
      final phase = data.status.phase;
      if (phase == UnitPhase.inactive || phase == UnitPhase.connecting || _temporary(data.status)) {
        unawaited(_startUnit());
      }
    });
  }

  /// Khay + khởi động cùng Windows theo việc máy có ở chế độ Đơn vị hay không (kể cả khi đang xem Trên máy: đôn đốc vẫn phải tới).
  /// Ghi lại mục khởi động mỗi lần mở app: thư mục cài có thể đã đổi.
  Future<void> _syncTray({required bool active, bool quit = false}) async {
    final scope = AppScope.of(context);
    // Android: đồng bộ nền theo WorkManager khi app đóng (B3c). Lỗi lịch của hệ điều hành không được chặn chế độ Đơn vị.
    unawaited(scope.platform.unitBackground.setEnabled(active).onError((_, _) {}));
    final tray = scope.platform.tray;
    if (!tray.supported) return;
    await tray.setEnabled(active);
    await tray.setAutostart(active && scope.settings.unitAutostart);
    if (quit) await tray.quitIfNeverShown();
  }

  /// Quay lại app khi đồng bộ của giao diện KHÔNG chạy (vd. cần xác thực lại): tác vụ nền có thể đã ghi sổ thông báo, hoặc đã xử lý thu hồi.
  Future<void> _onResume() async {
    final data = _unitData;
    final settings = _settings;
    if (data == null || settings == null || data.running) return;
    final UnitProfile? profile;
    try {
      await settings.syncRevokedFromDisk();
      profile = await data.activator.current();
    } on Object {
      return;
    }
    if (!mounted) return;
    if (profile == null && _unit != null) {
      // Hồ sơ đã bị xoá ở lượt nền ⇒ đưa lớp dữ liệu về `inactive` rồi dọn giao diện đơn vị.
      await _startUnit();
      if (mounted) await _loadUnitProfile();
    } else if (profile != null && profile.confirmed && data.status.phase == UnitPhase.inactive) {
      // Bộ máy dừng mà không có lý do cần người dùng xử lý (vd. tiến trình bị đóng băng lúc đang mở) ⇒ mở lại.
      unawaited(_startUnit());
    }
    _showRevoked();
  }

  /// Lần đầu thu xuống khay ⇒ báo một lần để người dùng biết app còn chạy và cách tắt hẳn.
  void _onTrayWindow() {
    if (mounted && _tray!.windowVisible.value) unawaited(_restoreDraft());
    final settings = _settings;
    if (!mounted || settings == null || _tray!.windowVisible.value || settings.unitTrayExplained) return;
    final l = AppLocalizations.of(context);
    unawaited(settings.setUnitTrayExplained());
    unawaited(
      AppScope.of(context).platform.notifier
          .show(
            unitTrayNoticeId,
            l.uwTrayNoticeTitle,
            l.uwTrayNoticeBody,
            payload: unitPayloadHome,
            channel: NoticeChannel.reminders,
          )
          .onError((_, _) {}),
    );
  }

  Future<void> _loadUnitProfile() async {
    final unit = AppScope.of(context).platform.unit;
    final data = _unitData;
    if (unit == null || data == null) return;
    UnitProfile? profile;
    try {
      await unit.finishInterruptedWipe();
      profile = await unit.current();
    } on Object {
      // Lỗi đọc tạm thời KHÔNG phải đã rời đơn vị: giữ nguyên trang, thông báo, khay; thử lại sau.
      _retryUnit();
      return;
    }
    if (profile == null) {
      try {
        // Mở app đúng lúc lượt nền vừa xử lý thu hồi ⇒ nhận cờ để báo ngay.
        await _settings?.syncRevokedFromDisk();
      } on Object {
        // Không đọc được cờ thì vẫn dọn giao diện; báo ở lần quay lại app sau.
      }
    }
    if (!mounted) return;
    final p = profile != null && profile.confirmed ? profile : null;
    if (p != null && _unit != null && _unitProfile?.account == p.account) return;
    unawaited(_syncTray(active: p != null, quit: p == null && _unit == null && _unitPhase != UnitPhase.revoked));
    if (profile == null) _showRevoked();
    if (p == null && _unit == null) {
      // Thu hồi / rời đơn vị lúc app đóng: sổ + lịch nhắc cũ còn lại ⇒ dọn.
      final scope = AppScope.of(context);
      if (scope.settings.unitAlertLedger != null) {
        final store = SettingsUnitAlertStore(scope.settings);
        _alertsChain = _alertsChain.then((_) => clearUnitAlerts(scope.platform.notifier, store));
      }
      return;
    }
    _unit?.closePages();
    final scope = AppScope.of(context);
    final l = AppLocalizations.of(context);
    final old = _unitAlerts;
    final oldAccount = _unitProfile?.account;
    _unitAlerts = null;
    final store = SettingsUnitAlertStore(scope.settings);
    setState(() {
      _unit?.dispose();
      _unitProfile = p;
      _unit = p == null ? null : (UnitWorkController(repo: data, profile: p)..addListener(_onUnitSnapshot));
      _unitIndex = 0;
      _unitRole = _unit?.snapshot?.role ?? UnitRole.unknown;
    });
    final c = _unit;
    final next = c == null || p == null
        ? null
        : UnitAlerts(
            account: p.account,
            source: c,
            read: () => c.snapshot,
            notifier: scope.platform.notifier,
            store: store,
            localizations: l,
            now: scope.platform.now,
          );
    _unitAlerts = next;
    // Lượt cũ chạy dở phải xong TRƯỚC khi dọn (không lập lại lịch của đơn vị đã rời); rời / thu hồi / đổi tài khoản ⇒ huỷ lịch + sổ cũ.
    // Nối tiếp mọi lần đổi hồ sơ: lần dọn của lần trước không được chen sau khi lần sau đã gắn.
    _alertsChain = _alertsChain.then((_) async {
      await old?.close();
      if (p == null || (oldAccount != null && oldAccount != p.account)) {
        await clearUnitAlerts(scope.platform.notifier, store);
      }
      if (mounted && identical(_unitAlerts, next)) next?.attach();
    });
  }

  Future<void> _setUnitMode(bool on) async {
    await AppScope.of(context).settings.setUnitModeOn(on);
  }

  Future<void> _leaveUnit() async {
    final l = AppLocalizations.of(context);
    final data = _unitData;
    if (data == null) return;
    // Bộ máy dừng (khoá mất, cần xác thực) thì không đọc được hàng đợi ⇒ dùng số ở lần đọc cuối, chưa đọc lần nào thì nói chưa rõ.
    final unsent = await data.unsentWork() ?? _unit?.snapshot?.unsent;
    if (!mounted) return;
    final body = unitLeaveText(l, unsent);
    if (!await confirmDanger(context, title: l.unitLeaveTitle, body: body, action: l.unitLeave)) return;
    await data.leave();
    if (!mounted) return;
    await AppScope.of(context).settings.setUnitModeOn(false);
    if (mounted) showInfo(context, l.unitLeft);
  }

  /// Màn chính ⇒ Văn bản đơn vị đã lọc (thẻ 1); có `id` ⇒ mở luôn văn bản đó.
  void _openUnitDocs(UnitDocFilter filter, {String? dept, String? id}) {
    final c = _unit;
    if (c == null || !_unitTabs.contains(1)) return;
    c.setFilter(filter, dept: dept);
    setState(() => _unitIndex = 1);
    if (id != null) openUnitDoc(context, c, id);
  }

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
  ///
  /// App mở ẩn ở khay: để nháp nguyên trong kho tới khi cửa sổ hiện lần đầu - lấy ra sớm mà app bị thoát khi còn ẩn là mất nội dung.
  Future<void> _restoreDraft() async {
    if (!mounted || _draftTaken || !AppScope.of(context).platform.tray.windowVisible.value) return;
    _draftTaken = true;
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

  // Thông báo nhắc việc/giám sát thuộc dữ liệu Trên máy ⇒ về chế độ Trên máy.
  void _showDashboard() {
    if (!mounted) return;
    if (_unitOn) unawaited(_setUnitMode(false));
    if (_index != 2) setState(() => _index = 2);
  }

  void _showDocuments() {
    if (!mounted) return;
    if (_unitOn) unawaited(_setUnitMode(false));
    if (_index != 1) setState(() => _index = 1);
  }

  @override
  void dispose() {
    _openDocuments?.removeListener(_showDocuments);
    _openDashboard?.removeListener(_showDashboard);
    _lifecycle?.dispose();
    _unitData?.removeListener(_onUnitStatus);
    _settings?.removeListener(_onSettings);
    _tray?.windowVisible.removeListener(_onTrayWindow);
    _lock?.removeListener(_showRevoked);
    _unitRetry?.cancel();
    _unitAlerts?.dispose();
    _unit?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    AppScope.of(context).settings.shellTab = _index;
    final l = AppLocalizations.of(context);
    final width = MediaQuery.sizeOf(context).width;
    final unit = _unitOn ? _unit : null;
    final selected = unit != null ? _unitTabs.indexOf(_unitIndex) : _index;
    final destinations = unit != null
        ? [
            (Icons.flag_outlined, Icons.flag, unitHomeLabel(l, _unitRole)),
            if (_unitTabs.contains(1)) (Icons.folder_shared_outlined, Icons.folder_shared, l.uwNavDocuments),
            (Icons.apps_outlined, Icons.apps, l.navDirectory),
            (Icons.settings_outlined, Icons.settings, l.navSettings),
          ]
        : [
            (Icons.apps_outlined, Icons.apps, l.navDirectory),
            (Icons.description_outlined, Icons.description, l.navDocuments),
            (Icons.space_dashboard_outlined, Icons.space_dashboard, l.navDashboard),
            (Icons.settings_outlined, Icons.settings, l.navSettings),
          ];
    final Widget body;
    if (unit != null) {
      body = UnitWorkScope(
        controller: unit,
        child: Column(
          children: [
            UnitAlertBanner(onLeave: () => unawaited(_leaveUnit())),
            Expanded(
              child: IndexedStack(
                index: _unitIndex,
                children: [
                  UnitHomePage(onOpen: _openUnitDocs),
                  const UnitDocumentsPage(),
                  const DirectoryPage(),
                  SettingsPage(unitRole: _unitRole),
                ],
              ),
            ),
          ],
        ),
      );
    } else {
      body = IndexedStack(
        index: _index,
        children: [
          const DirectoryPage(),
          const DocumentsPage(),
          const DashboardPage(),
          SettingsPage(unitRole: _unitRole),
        ],
      );
    }
    final modeSwitch = _unit == null
        ? null
        : _ModeSwitch(
            unitOn: unit != null,
            unitName: _unitProfile?.unitName ?? '',
            onChanged: (on) => unawaited(_setUnitMode(on)),
          );
    final Widget scaffold;
    if (width < Breakpoints.compact) {
      scaffold = Scaffold(
        body: SafeArea(
          child: modeSwitch == null
              ? body
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                      child: Align(alignment: Alignment.centerLeft, child: modeSwitch),
                    ),
                    Expanded(child: body),
                  ],
                ),
        ),
        // Bốn mục chia đều bề ngang: nhãn phải nằm trên một dòng, xuống dòng là đè lên biểu tượng khi chữ to. Nhấn giữ vẫn hiện
        // nhãn đầy đủ theo cỡ chữ hệ thống.
        bottomNavigationBar: MediaQuery.withClampedTextScaling(
          maxScaleFactor: 1.1,
          child: NavigationBar(
            selectedIndex: selected,
            onDestinationSelected: _select,
            destinations: [
              for (final (icon, selected, label) in destinations)
                NavigationDestination(
                  icon: Icon(icon),
                  selectedIcon: Icon(selected),
                  label: label == l.uwNavDocuments ? l.navDocuments : label,
                  tooltip: label,
                ),
            ],
          ),
        ),
      );
    } else {
      final extended = width >= Breakpoints.expanded;
      // Điện thoại xoay ngang: bỏ logo và cho cuộn, không thì mục cuối (Cài đặt) nằm ngoài màn.
      final short = isShort(context);
      scaffold = Scaffold(
        body: SafeArea(
          child: Row(
            children: [
              NavigationRail(
                extended: extended,
                scrollable: short || textFactor(context) > 1.31,
                minExtendedWidth: 220,
                labelType: extended ? NavigationRailLabelType.none : NavigationRailLabelType.all,
                selectedIndex: selected,
                onDestinationSelected: _select,
                leading: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Column(
                    crossAxisAlignment: extended ? CrossAxisAlignment.start : CrossAxisAlignment.center,
                    children: [
                      if (!short) _Brand(extended: extended),
                      if (modeSwitch != null) ...[
                        if (!short) const SizedBox(height: 12),
                        SizedBox(width: extended ? 196 : null, child: modeSwitch.compact(!extended)),
                      ],
                    ],
                  ),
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
    // Bảng lệnh tìm trong Danh bạ: thẻ 0 ở Trên máy, thẻ 2 ở chế độ Đơn vị.
    if (_unitOn) {
      if (_unitIndex != 2) setState(() => _unitIndex = 2);
    } else if (_index != 0) {
      setState(() => _index = 0);
    }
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

/// Công tắc chế độ ở đầu thanh điều hướng (TT4 mốc D, phương án A): "Trên máy" | "Đơn vị: `tên`".
class _ModeSwitch extends StatelessWidget {
  const _ModeSwitch({required this.unitOn, required this.unitName, required this.onChanged, this.iconOnly = false});

  final bool unitOn;
  final String unitName;
  final ValueChanged<bool> onChanged;
  final bool iconOnly;

  _ModeSwitch compact(bool iconOnly) =>
      _ModeSwitch(unitOn: unitOn, unitName: unitName, onChanged: onChanged, iconOnly: iconOnly);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final label = unitOn ? l.uwModeUnitNamed(unitName) : l.uwModeLocal;
    final icon = unitOn ? Icons.apartment : Icons.smartphone;
    return PopupMenuButton<bool>(
      key: const ValueKey('unit-mode-switch'),
      tooltip: l.uwModeSwitch,
      initialValue: unitOn,
      onSelected: onChanged,
      itemBuilder: (_) => [
        CheckedPopupMenuItem(
          key: const ValueKey('unit-mode-local'),
          value: false,
          checked: !unitOn,
          child: Text(l.uwModeLocalLong),
        ),
        CheckedPopupMenuItem(
          key: const ValueKey('unit-mode-unit'),
          value: true,
          checked: unitOn,
          child: Text(l.uwModeUnitNamed(unitName)),
        ),
      ],
      child: iconOnly
          ? Padding(
              padding: const EdgeInsets.all(8),
              child: Icon(icon, semanticLabel: label),
            )
          : InputDecorator(
              decoration: const InputDecoration(
                isDense: true,
                contentPadding: EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(icon, size: 18),
                  const SizedBox(width: 8),
                  Flexible(child: Text(label, overflow: TextOverflow.ellipsis)),
                  const Icon(Icons.arrow_drop_down),
                ],
              ),
            ),
    );
  }
}
