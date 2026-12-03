import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_version.dart';
import '../../bootstrap/platform.dart';
import '../../services/data_backup.dart';
import '../../services/update_gate.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../settings/backup_section.dart';

/// Phủ modal khoá cập nhật (`APP_INTEGRITY.md` mục 2.2) lên TOÀN BỘ Navigator gốc khi bản kê có chữ ký cho biết có bản
/// mới hơn. Phần bên dưới bị loại khỏi cây ngữ nghĩa + focus (bẫy focus), bấm nền không tới được (modal đục, toàn màn).
///
/// Đặt DƯỚI màn khoá app: app đang khoá PIN thì người dùng mở khoá trước - nút **Xuất dữ liệu** không được vượt PIN.
class UpdateGateLayer extends StatelessWidget {
  const UpdateGateLayer({
    super.key,
    required this.controller,
    required this.platform,
    required this.backup,
    required this.child,
  });

  final UpdateGateController controller;
  final PlatformBindings platform;

  /// `null` khi kho chưa mở được ⇒ nút **Xuất dữ liệu** vẫn hiện nhưng vô hiệu (không có gì để xuất).
  final DataBackup? backup;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: controller,
      builder: (context, child) {
        final locked = controller.locked;
        return Stack(
          children: [
            ExcludeFocus(
              excluding: locked,
              child: ExcludeSemantics(excluding: locked, child: child!),
            ),
            if (locked)
              Positioned.fill(
                child: _UpdateLockHost(controller: controller, platform: platform, backup: backup),
              ),
          ],
        );
      },
      child: child,
    );
  }
}

/// Navigator riêng cho modal: hộp thoại xuất dữ liệu (mật khẩu) mở được PHÍA TRÊN modal, Navigator gốc nằm dưới.
class _UpdateLockHost extends StatelessWidget {
  const _UpdateLockHost({required this.controller, required this.platform, required this.backup});
  final UpdateGateController controller;
  final PlatformBindings platform;
  final DataBackup? backup;

  @override
  Widget build(BuildContext context) {
    return ScaffoldMessenger(
      child: HeroControllerScope.none(
        child: Navigator(
          onGenerateRoute: (_) => PageRouteBuilder<void>(
            pageBuilder: (_, _, _) => UpdateLockModal(controller: controller, platform: platform, backup: backup),
          ),
        ),
      ),
    );
  }
}

/// Modal khoá: không đóng được (Quay lại/Esc vô hiệu), đúng hai nút, nội dung nguyên văn vi/en.
class UpdateLockModal extends StatefulWidget {
  const UpdateLockModal({super.key, required this.controller, required this.platform, required this.backup});

  /// Đọc trạng thái mới nhất (route của Navigator riêng chỉ dựng một lần).
  final UpdateGateController controller;
  final PlatformBindings platform;
  final DataBackup? backup;

  @override
  State<UpdateLockModal> createState() => _UpdateLockModalState();
}

class _UpdateLockModalState extends State<UpdateLockModal> {
  bool _busy = false;

  Future<void> _update() async {
    final l = AppLocalizations.of(context);
    final ok = await widget.platform.urls.open(widget.controller.status.updateUrl);
    if (!ok && mounted) showWarning(context, l.updateOpenFailed);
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
                            FilledButton(
                              key: const ValueKey('update-now'),
                              autofocus: true,
                              onPressed: _update,
                              child: Text(l.updateNow),
                            ),
                            const SizedBox(height: TsSpace.s2),
                            OutlinedButton(
                              key: const ValueKey('update-export'),
                              onPressed: widget.backup == null || _busy ? null : _export,
                              child: Text(l.updateExportData),
                            ),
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

/// Huy hiệu "bản cũ" trong app (mục 2.6): bộ PNG chung `templates/update-badge/`, bản `-hc` khi tương phản cao; nhãn
/// trợ năng + tooltip bắt buộc. `k` = 0 ⇒ không vẽ gì.
class UpdateBadgeIcon extends StatelessWidget {
  const UpdateBadgeIcon({super.key, required this.badge, this.size = 24});
  final UpdateBadge badge;
  final double size;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final (level, label) = switch (badge) {
      UpdateBadge.none => (null, ''),
      UpdateBadge.warning => ('warning', l.updateBadgeWarning),
      UpdateBadge.critical => ('critical', l.updateBadgeCritical),
    };
    if (level == null) return const SizedBox.shrink();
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
