import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../app_version.dart';
import '../../bootstrap/platform.dart';
import '../../services/app_updater.dart';
import '../../services/data_backup.dart';
import '../../services/link_policy.dart';
import '../../services/system_badge.dart';
import '../../services/unsaved_work.dart';
import '../../services/update_gate.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../external/open_external.dart';
import '../settings/backup_section.dart';

/// Phủ modal khoá cập nhật (`APP_INTEGRITY.md` mục 2.2) lên Navigator gốc khi bản kê có chữ ký cho biết có bản mới hơn.
/// Phần bên dưới bị loại khỏi cây ngữ nghĩa + focus (bẫy focus), bấm nền không tới được (modal đục, phủ vùng của app).
///
/// Chỉ khoá vùng giao diện của CHÍNH app (v2.8.0, HD-0207): modal nằm trong cửa sổ thường của app - không toàn màn, không
/// luôn-trên-cùng, không overlay hệ thống; thu nhỏ/đóng cửa sổ bằng nút hệ điều hành vẫn được; Quay lại (Android) đưa app
/// xuống nền ([AppWindow]). App không có biểu tượng khay ⇒ X/Alt+F4 đóng hẳn app (không giữ người dùng lại).
///
/// Đặt DƯỚI màn khoá app: app đang khoá PIN thì người dùng mở khoá trước - nút **Xuất dữ liệu** không được vượt PIN.
class UpdateGateLayer extends StatelessWidget {
  const UpdateGateLayer({
    super.key,
    required this.controller,
    required this.platform,
    required this.backup,
    this.unsaved,
    required this.child,
  });

  final UpdateGateController controller;
  final PlatformBindings platform;

  /// `null` khi kho chưa mở được ⇒ nút **Xuất dữ liệu** vẫn hiện nhưng vô hiệu (không có gì để xuất).
  final DataBackup? backup;

  /// Biểu mẫu sửa dở cần ghi nháp trước khi chạy bộ cài; `null` khi kho chưa mở (không có biểu mẫu nào).
  final UnsavedWork? unsaved;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, child) {
        final locked = controller.locked;
        final stack = Stack(
          children: [
            ExcludeFocus(
              excluding: locked,
              child: ExcludeSemantics(excluding: locked, child: child!),
            ),
            if (locked)
              Positioned.fill(
                child: _UpdateLockHost(controller: controller, platform: platform, backup: backup, unsaved: unsaved),
              ),
          ],
        );
        return SystemBadgeSync(badge: controller.badge, sink: platform.systemBadge, child: stack);
      },
      child: child,
    );
  }
}

/// Navigator riêng cho modal: hộp thoại xuất dữ liệu (mật khẩu) mở được PHÍA TRÊN modal, Navigator gốc nằm dưới.
class _UpdateLockHost extends StatefulWidget {
  const _UpdateLockHost({required this.controller, required this.platform, required this.backup, this.unsaved});
  final UpdateGateController controller;
  final PlatformBindings platform;
  final DataBackup? backup;
  final UnsavedWork? unsaved;

  @override
  State<_UpdateLockHost> createState() => _UpdateLockHostState();
}

class _UpdateLockHostState extends State<_UpdateLockHost> {
  final _navigator = GlobalKey<NavigatorState>();

  @override
  Widget build(BuildContext context) {
    // Nút quay lại của hệ điều hành đi vào Navigator riêng: đóng hộp thoại phía trên (vd. modal xác nhận mở ngoài = Huỷ);
    // ở trang gốc (modal khoá) ⇒ đưa app xuống nền, modal giữ nguyên khi mở lại (v2.8.0 mục 2.2).
    return NestedNavigatorBack(
      navigatorKey: _navigator,
      onRootBack: widget.platform.window.moveToBackground,
      child: ScaffoldMessenger(
        child: HeroControllerScope.none(
          child: Navigator(
            key: _navigator,
            onGenerateRoute: (_) => PageRouteBuilder<void>(
              pageBuilder: (_, _, _) => UpdateLockModal(
                controller: widget.controller,
                platform: widget.platform,
                backup: widget.backup,
                unsaved: widget.unsaved,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Modal khoá: không bỏ qua được (Esc vô hiệu, Quay lại chỉ đưa app xuống nền), đúng hai nút, nội dung nguyên văn vi.
class UpdateLockModal extends StatefulWidget {
  const UpdateLockModal({
    super.key,
    required this.controller,
    required this.platform,
    required this.backup,
    this.unsaved,
  });

  /// Đọc trạng thái mới nhất (route của Navigator riêng chỉ dựng một lần).
  final UpdateGateController controller;
  final PlatformBindings platform;
  final DataBackup? backup;
  final UnsavedWork? unsaved;

  @override
  State<UpdateLockModal> createState() => _UpdateLockModalState();
}

/// Bước của luồng cập nhật một chạm trong modal (`APP_INTEGRITY.md` mục 2.7).
enum _Step { idle, downloading, installing, failed }

class _UpdateLockModalState extends State<UpdateLockModal> {
  bool _busy = false;
  _Step _step = _Step.idle;
  int _received = 0;
  int _total = 0;
  String? _error;
  StreamSubscription<UpdateProgressEvent>? _sub;

  AppUpdater get _updater => widget.platform.updater;

  @override
  void dispose() {
    unawaited(_sub?.cancel());
    super.dispose();
  }

  /// **Cập nhật ngay**: NSIS/APK ⇒ tải + kiểm + cài (APK: một xác nhận của Android); Scoop ⇒ `scoop update` ẩn; Play ⇒ In-App
  /// Updates; Store/không cài tại chỗ được ⇒ mở trang
  /// (giới hạn nền tảng - mục 2.7 bảng kênh).
  Future<void> _update() async {
    switch (_updater.route) {
      case UpdateRoute.nsis || UpdateRoute.apk:
        _download();
      case UpdateRoute.scoop || UpdateRoute.play:
        await _install(null);
      case UpdateRoute.store || UpdateRoute.manual:
        await _manual();
    }
  }

  void _download() {
    final latest = widget.controller.status.latest;
    if (latest == null || _step == _Step.downloading) return;
    setState(() {
      _step = _Step.downloading;
      _received = 0;
      _total = 0;
      _error = null;
    });
    _sub = _updater
        .download(latest)
        .listen(
          (e) {
            if (!mounted) return;
            setState(() {
              _received = e.received;
              _total = e.total;
            });
            final pkg = e.package;
            if (pkg != null) unawaited(_install(pkg));
          },
          onError: (Object e) {
            if (!mounted) return;
            final code = e is UpdateFailure ? e.code : 'update.io';
            // Huỷ ⇒ về modal (vẫn khoá), không báo lỗi.
            setState(() {
              _step = code == 'update.cancelled' ? _Step.idle : _Step.failed;
              _error = code;
            });
          },
          cancelOnError: true,
        );
  }

  void _cancel() {
    _updater.cancel();
  }

  Future<void> _install(UpdatePackage? pkg) async {
    setState(() => _step = _Step.installing);
    final unsaved = widget.unsaved;
    final settings = AppScope.maybeOf(context)?.settings;
    try {
      // Bước 4 (TRƯỚC bước 3): ghi nháp biểu mẫu đang sửa dở (modal che biểu mẫu nên người dùng không tự lưu được) +
      // màn hình đang mở. Không ghi được nháp ⇒ KHÔNG chạy bộ cài.
      try {
        await unsaved?.saveAll();
      } on Object {
        throw const UpdateFailure('update.draft');
      }
      await settings?.saveResumeTab();
      await _updater.install(pkg);
      await widget.platform.tray.remove();
      await _updater.quit();
    } on Object catch (e) {
      _updater.clean();
      // Bản đang chạy chạy tiếp với biểu mẫu còn mở ⇒ nháp vừa ghi thành cũ, bỏ để lần mở sau không mở lại bản cũ.
      await unsaved?.discardSaved();
      if (mounted) {
        final code = e is UpdateFailure ? e.code : 'update.io';
        setState(() {
          // Người dùng từ chối ở màn xác nhận của hệ điều hành/cửa hàng ⇒ về modal, không báo lỗi.
          _step = code == 'update.cancelled' || code == 'update.busy' ? _Step.idle : _Step.failed;
          _error = code;
        });
      }
    }
  }

  /// **Tải thủ công** (và kênh không cài tại chỗ được): trang Tải về trên website/cửa hàng trên trình duyệt.
  Future<void> _manual() async {
    final l = AppLocalizations.of(context);
    final raw = widget.controller.status.updateUrl;
    // Lõi lọc lỏng hơn danh sách trắng của app ⇒ URL trượt thì lùi về trang Tải về, không để người dùng kẹt ở modal khoá.
    final url = allowedAppLink(raw) != null ? raw : defaultUpdateUrl;
    await openExternal(
      context,
      widget.platform.urls,
      url,
      target: targetForDownloadUrl(url),
      onRejected: () {
        if (mounted) showWarning(context, l.updateOpenFailed);
      },
    );
  }

  String _errorText(AppLocalizations l) => switch (_error) {
    'update.network' => l.updateErrorNetwork,
    'update.io' => l.updateErrorIo,
    'update.not_newer' => l.updateErrorNotNewer,
    'update.draft' => l.updateErrorDraft,
    'update.permission' => l.updateErrorPermission,
    'update.store_pending' => l.updateErrorStorePending,
    _ => l.updateErrorVerify,
  };

  String _size(BuildContext context, int bytes) {
    final f = NumberFormat('0.0', Localizations.localeOf(context).languageCode);
    return '${f.format(bytes / (1024 * 1024))} MB';
  }

  List<Widget> _actions(BuildContext context, AppLocalizations l) {
    final export = OutlinedButton(
      key: const ValueKey('update-export'),
      onPressed: widget.backup == null || _busy ? null : _export,
      child: Text(l.updateExportData),
    );
    const gap = SizedBox(height: TsSpace.s2);
    switch (_step) {
      case _Step.idle:
        return [
          FilledButton(
            key: const ValueKey('update-now'),
            autofocus: true,
            onPressed: _update,
            child: Text(l.updateNow),
          ),
          gap,
          export,
        ];
      case _Step.downloading:
        final value = _total > 0 ? _received / _total : null;
        final percent = value == null ? 0 : (value * 100).floor();
        return [
          LinearProgressIndicator(key: const ValueKey('update-progress'), value: value),
          const SizedBox(height: TsSpace.s2),
          Semantics(
            liveRegion: true,
            child: Text(
              l.updateDownloading(percent, _size(context, _received), _size(context, _total)),
              textAlign: TextAlign.center,
            ),
          ),
          const SizedBox(height: TsSpace.s4),
          OutlinedButton(
            key: const ValueKey('update-cancel'),
            autofocus: true,
            onPressed: _cancel,
            child: Text(l.updateCancel),
          ),
        ];
      case _Step.installing:
        return [
          const LinearProgressIndicator(key: ValueKey('update-installing')),
          const SizedBox(height: TsSpace.s2),
          Semantics(
            liveRegion: true,
            // Android 15+ chặn tự mở lại sau cài đè (LO-0041) ⇒ không hứa chắc như Windows.
            child: Text(
              _updater.route == UpdateRoute.apk ? l.updateInstallingAndroid : l.updateInstalling,
              textAlign: TextAlign.center,
            ),
          ),
        ];
      case _Step.failed:
        return [
          Semantics(
            liveRegion: true,
            child: Text(
              _errorText(l),
              key: const ValueKey('update-error'),
              textAlign: TextAlign.center,
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          ),
          const SizedBox(height: TsSpace.s4),
          FilledButton(
            key: const ValueKey('update-retry'),
            autofocus: true,
            onPressed: _update,
            child: Text(l.updateRetry),
          ),
          gap,
          TextButton(key: const ValueKey('update-manual'), onPressed: _manual, child: Text(l.updateManualDownload)),
          gap,
          export,
        ];
    }
  }

  Future<void> _export() async {
    final backup = widget.backup;
    if (backup == null || _busy) return;
    final l = AppLocalizations.of(context);
    final choice = await askBackupExport(context);
    if (choice == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final records = await writeBackupFile(backup, widget.platform, choice);
      if (records != null && mounted) showInfo(context, l.backupSaved(records));
    } on Object catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final title = l.updateRequiredTitle;
    return ListenableBuilder(
      listenable: widget.controller,
      builder: (context, _) => PopScope(
        canPop: false,
        child: Shortcuts(
          shortcuts: const {SingleActivator(LogicalKeyboardKey.escape): DoNothingAndStopPropagationIntent()},
          child: FocusScope(
            autofocus: true,
            child: Scaffold(
              key: const ValueKey('update-lock'),
              body: SafeArea(
                child: Center(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(TsSpace.s6),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 480),
                      child: Semantics(
                        scopesRoute: true,
                        namesRoute: true,
                        explicitChildNodes: true,
                        label: title,
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Icon(Icons.system_update_alt, size: 48, color: p.warning),
                            const SizedBox(height: TsSpace.s4),
                            Semantics(
                              header: true,
                              child: Text(
                                title,
                                textAlign: TextAlign.center,
                                style: Theme.of(context).textTheme.headlineSmall,
                              ),
                            ),
                            const SizedBox(height: TsSpace.s3),
                            Text(
                              l.updateRequiredBody(widget.controller.status.latest ?? '', appVersion),
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: TsSpace.s6),
                            ..._actions(context, l),
                            if (_busy) ...[
                              const SizedBox(height: TsSpace.s3),
                              Semantics(liveRegion: true, child: Text(l.backupWorking, textAlign: TextAlign.center)),
                            ],
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Nhãn trợ năng bắt buộc của huy hiệu (mục 2.6) - dùng chung cho huy hiệu trong app và overlay thanh tác vụ.
String updateBadgeLabel(AppLocalizations l, UpdateBadge badge) => switch (badge) {
  UpdateBadge.none => '',
  UpdateBadge.warning => l.updateBadgeWarning,
  UpdateBadge.critical => l.updateBadgeCritical,
};

/// Đẩy mức huy hiệu + nhãn (theo ngôn ngữ đang dùng) ra biểu tượng hệ điều hành vẽ; gỡ ngay khi `k` = 0.
class SystemBadgeSync extends StatefulWidget {
  const SystemBadgeSync({super.key, required this.badge, required this.sink, required this.child});
  final UpdateBadge badge;
  final SystemBadge sink;
  final Widget child;

  @override
  State<SystemBadgeSync> createState() => _SystemBadgeSyncState();
}

class _SystemBadgeSyncState extends State<SystemBadgeSync> {
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _push();
  }

  @override
  void didUpdateWidget(SystemBadgeSync old) {
    super.didUpdateWidget(old);
    if (old.badge != widget.badge || old.sink != widget.sink) _push();
  }

  void _push() => widget.sink.show(widget.badge, updateBadgeLabel(AppLocalizations.of(context), widget.badge));

  @override
  Widget build(BuildContext context) => widget.child;
}

/// Huy hiệu "bản cũ" trong app (mục 2.6): bộ PNG chung `templates/update-badge/`, bản `-hc` khi tương phản cao; nhãn
/// trợ năng + tooltip bắt buộc. `k` = 0 ⇒ không vẽ gì.
class UpdateBadgeIcon extends StatelessWidget {
  const UpdateBadgeIcon({super.key, required this.badge, this.size = 24});
  final UpdateBadge badge;
  final double size;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    if (badge == UpdateBadge.none) return const SizedBox.shrink();
    final level = badge.name;
    final label = updateBadgeLabel(l, badge);
    final hc = MediaQuery.highContrastOf(context) ? '-hc' : '';
    final px = size <= 24 ? 24 : 48;
    return Tooltip(
      message: label,
      child: Semantics(
        label: label,
        image: true,
        child: Image.asset(
          'assets/update-badge/badge-update-$level$hc-$px.png',
          key: ValueKey('update-badge-$level'),
          width: size,
          height: size,
          excludeFromSemantics: true,
        ),
      ),
    );
  }
}
