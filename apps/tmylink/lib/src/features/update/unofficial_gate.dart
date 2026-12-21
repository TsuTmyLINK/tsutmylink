import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../l10n/app_localizations.dart';
import '../../bootstrap/platform.dart';
import '../../services/data_backup.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../external/open_external.dart';
import '../settings/backup_section.dart';

/// Trang tải bản chính thức (nút chính của modal - `APP_INTEGRITY.md` 2.3).
const String officialDownloadUrl = 'https://tmylink.tsumind.com/tai-ve';

/// Modal "Phiên bản không chính thức" (`APP_INTEGRITY.md` 2.3, P11): gói đang chạy ký bằng chứng thư khác vân tay ghim lúc dựng
/// (Android) ⇒ phủ vùng của app (không overlay hệ thống, Quay lại đưa app xuống nền - v2.8.0 mục 2.2), đúng hai nút.
/// Chỉ hiện khi kiểm trả `false`; `null` (không kiểm được) không bao giờ khoá.
/// Đặt DƯỚI màn khoá app như modal cập nhật: **Xuất dữ liệu** không vượt PIN.
class UnofficialGate extends StatefulWidget {
  const UnofficialGate({super.key, required this.platform, required this.backup, required this.child});
  final PlatformBindings platform;
  final DataBackup? backup;
  final Widget child;

  @override
  State<UnofficialGate> createState() => _UnofficialGateState();
}

class _UnofficialGateState extends State<UnofficialGate> {
  bool _unofficial = false;
  final _modalNavigator = GlobalKey<NavigatorState>();

  @override
  void initState() {
    super.initState();
    unawaited(
      widget.platform.guard.official().then((ok) {
        if (ok == false && mounted) setState(() => _unofficial = true);
      }),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        ExcludeFocus(
          excluding: _unofficial,
          child: ExcludeSemantics(excluding: _unofficial, child: widget.child),
        ),
        if (_unofficial)
          Positioned.fill(
            // Quay lại đi vào Navigator riêng (đóng hộp thoại phía trên); ở modal ⇒ đưa app xuống nền.
            child: NestedNavigatorBack(
              navigatorKey: _modalNavigator,
              onRootBack: widget.platform.window.moveToBackground,
              child: ScaffoldMessenger(
                child: HeroControllerScope.none(
                  child: Navigator(
                    key: _modalNavigator,
                    onGenerateRoute: (_) => PageRouteBuilder<void>(
                      pageBuilder: (_, _, _) => UnofficialModal(platform: widget.platform, backup: widget.backup),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class UnofficialModal extends StatefulWidget {
  const UnofficialModal({super.key, required this.platform, required this.backup});
  final PlatformBindings platform;
  final DataBackup? backup;

  @override
  State<UnofficialModal> createState() => _UnofficialModalState();
}

class _UnofficialModalState extends State<UnofficialModal> {
  bool _busy = false;

  Future<void> _download() async {
    final l = AppLocalizations.of(context);
    await openExternal(
      context,
      widget.platform.urls,
      officialDownloadUrl,
      target: ExternalTarget.download,
      onRejected: () {
        if (mounted) showWarning(context, l.unofficialOpenFailed);
      },
    );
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
    final title = l.unofficialTitle;
    return PopScope(
      canPop: false,
      child: Shortcuts(
        shortcuts: const {SingleActivator(LogicalKeyboardKey.escape): DoNothingAndStopPropagationIntent()},
        child: FocusScope(
          autofocus: true,
          child: Scaffold(
            key: const ValueKey('unofficial-lock'),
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
                          Icon(Icons.gpp_bad_outlined, size: 48, color: Theme.of(context).colorScheme.error),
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
                          Text(l.unofficialBody, textAlign: TextAlign.center),
                          const SizedBox(height: TsSpace.s6),
                          FilledButton(
                            key: const ValueKey('unofficial-download'),
                            autofocus: true,
                            onPressed: _download,
                            child: Text(l.unofficialDownload),
                          ),
                          const SizedBox(height: TsSpace.s2),
                          OutlinedButton(
                            key: const ValueKey('unofficial-export'),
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
    );
  }
}
