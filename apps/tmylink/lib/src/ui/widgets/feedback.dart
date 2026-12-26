// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../data/directory_repository.dart';
import '../layout.dart';
import '../theme/app_theme.dart';

/// Thông báo lỗi đã dịch theo mã ổn định của lõi (`db.*`, `record.*`, `pack.*`), không lộ chi tiết nội bộ.
String describeError(AppLocalizations l, Object error) => describeErrorCode(l, errorCode(error));

String describeErrorCode(AppLocalizations l, String code) => switch (code) {
  'db.wrong_key' || 'db.key_unavailable' || 'db.bad_key_length' => l.errorDbKey,
  'db.schema_too_new' => l.errorDbTooNew,
  'db.missing' || 'db.wrong_cipher' || 'db.sqlite' => l.errorStorage,
  'record.not_found' => l.errorNotFound,
  'record.invalid' || 'record.broken_reference' => l.errorInvalidInput,
  'pack.too_large' => l.errorPackTooLarge,
  'pack.malformed' || 'pack.not_canonical' || 'pack.invalid' => l.errorPackMalformed,
  'pack.unsupported' => l.errorPackUnsupported,
  'pack.bad_key' || 'pack.bad_signature' => l.errorPackBadSignature,
  'pack.untrusted_key' => l.errorPackUntrustedKey,
  'pack.fingerprint_mismatch' => l.errorPackFingerprint,
  'pack.rollback' => l.errorPackRollback,
  'pack.equivocation' => l.errorPackEquivocation,
  'pack.expired' => l.errorPackExpired,
  'pack.not_yet_valid' => l.errorPackNotYetValid,
  'pack.not_installed' => l.errorPackNotInstalled,
  'pack.private_range_too_wide' => l.errorPackPrivateRange,
  'monitor.rate_limited' => l.errorMonitorRateLimited,
  'open.failed' => l.errorOpenFailed,
  'unit.mang' || 'unit.may_chu' || 'unit.ky_that_bai' => l.errorUnitUnreachable,
  'unit.da_dung' || 'unit.thu_hoi' => l.uwModeStopped,
  'directory.moved' => l.movedStale,
  'directory.unreachable' => l.errorDirectoryUnreachable,
  'directory.rejected' => l.errorDirectoryRejected,
  'attachment.too_large' => l.errorAttachmentTooLarge,
  'attachment.too_many' => l.errorAttachmentTooMany,
  'attachment.document_full' => l.errorAttachmentDocumentFull,
  'attachment.quota' => l.errorAttachmentQuota,
  'attachment.bad_type' => l.errorAttachmentBadType,
  'attachment.active_content' => l.errorAttachmentActiveContent,
  'attachment.bad_name' => l.errorAttachmentBadName,
  'attachment.confidential' => l.errorAttachmentConfidential,
  'attachment.empty' => l.errorAttachmentEmpty,
  'attachment.corrupt' => l.errorAttachmentCorrupt,
  'attachment.not_found' => l.errorAttachmentNotFound,
  'file.unreadable' => l.errorFileUnreadable,
  'file.unwritable' || 'export.failed' => l.errorFileUnwritable,
  'import.too_large' => l.errorImportTooLarge,
  'import.too_many_rows' => l.errorImportTooManyRows,
  'import.too_many_columns' => l.errorImportTooManyColumns,
  'import.encoding' => l.errorImportEncoding,
  'import.empty' => l.errorImportEmpty,
  'import.malformed' => l.errorImportMalformed,
  'import.summary_not_mapped' => l.errorImportSummaryNotMapped,
  'link.bad_qr' => l.syncErrBadQr,
  'link.public_address' => l.syncErrPublic,
  'link.expired' => l.syncErrExpired,
  'link.no_network' => l.syncErrNoNetwork,
  'link.network' || 'link.timeout' || 'link.tls' || 'link.protocol' => l.syncErrConnect,
  'link.locked' => l.syncErrLocked,
  'link.rejected' => l.syncErrRejected,
  'link.schema_mismatch' => l.syncErrSchema,
  'link.clock_skew' => l.syncErrClock,
  'link.bad_address' => l.syncErrAddress,
  'link.identity' || 'link.storage' => l.syncErrIdentity,
  'link.corrupt' => l.syncErrCorrupt,
  'link.storage_key' || 'link.storage_key_required' => l.syncErrStorageKey,
  'sync.clock_drift' => l.syncErrClock,
  'backup.not_tsubak' => l.errorBackupNotTsubak,
  'backup.newer_format' || 'backup.schema_newer' => l.errorBackupNewer,
  'backup.schema_older' => l.errorBackupOlder,
  'backup.wrong_app' => l.errorBackupWrongApp,
  'backup.too_large' => l.errorBackupTooLarge,
  'backup.damaged' => l.errorBackupDamaged,
  'backup.wrong_password' => l.errorBackupWrongPassword,
  'backup.weak_password' => l.errorBackupWeakPassword,
  _ => l.errorUnknown,
};

/// Toast lỗi (6 giây, kèm icon - màu trạng thái không đứng một mình).
void showError(BuildContext context, Object error) {
  final l = AppLocalizations.of(context);
  final p = context.palette;
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        duration: const Duration(seconds: 6),
        backgroundColor: p.bgSurface,
        content: Row(
          children: [
            Icon(Icons.error_outline, color: p.danger),
            const SizedBox(width: TsSpace.s2),
            Expanded(
              child: Text(describeError(l, error), style: TextStyle(color: p.textPrimary)),
            ),
          ],
        ),
      ),
    );
}

/// Toast cảnh báo (6 giây).
void showWarning(BuildContext context, String message) =>
    _toast(context, message, Icons.warning_amber_outlined, context.palette.warning, const Duration(seconds: 6));

/// Toast thông tin (4 giây).
void showInfo(BuildContext context, String message) =>
    _toast(context, message, Icons.check_circle_outline, context.palette.success, const Duration(seconds: 4));

/// Toast kèm nút hoàn tác (8 giây).
void showUndo(BuildContext context, String message, {required String label, required VoidCallback onUndo}) => _toast(
  context,
  message,
  Icons.delete_outline,
  context.palette.textSecondary,
  const Duration(seconds: 8),
  action: SnackBarAction(label: label, textColor: context.palette.primary, onPressed: onUndo),
);

void _toast(
  BuildContext context,
  String message,
  IconData icon,
  Color color,
  Duration duration, {
  SnackBarAction? action,
}) {
  final p = context.palette;
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        duration: duration,
        // Mặc định của Flutter giữ thanh có nút tới khi bấm. Chỉ giữ khi đang dùng trình đọc màn hình: vài giây không đủ để tới nút.
        persist: action != null && MediaQuery.accessibleNavigationOf(context),
        action: action,
        backgroundColor: p.bgSurface,
        content: Row(
          children: [
            Icon(icon, color: color),
            const SizedBox(width: TsSpace.s2),
            Expanded(
              child: Text(message, style: TextStyle(color: p.textPrimary)),
            ),
          ],
        ),
      ),
    );
}

/// Hộp thoại xác nhận thao tác nguy hiểm (nút Xóa màu danger, nằm ngoài cùng bên phải).
Future<bool> confirmDanger(
  BuildContext context, {
  required String title,
  required String body,
  String? action,

  /// Cách mở hộp thoại (chế độ Đơn vị: `showUnitDialog`, để hộp tự đóng khi máy bị thu hồi).
  Future<bool?> Function(WidgetBuilder builder)? show,
}) async {
  final l = AppLocalizations.of(context);
  final p = context.palette;
  Widget dialog(BuildContext c) => AppDialog(
    title: Text(title),
    content: SizedBox(width: 440, child: Text(body)),
    actions: [
      TextButton(onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
      FilledButton(
        style: dangerButtonStyle(p),
        onPressed: () => Navigator.of(c).pop(true),
        child: Text(action ?? l.actionDelete),
      ),
    ],
  );
  final ok = await (show == null ? showDialog<bool>(context: context, builder: dialog) : show(dialog));
  return ok ?? false;
}

/// Trạng thái rỗng có icon + tiêu đề + mô tả + hành động.
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.body, this.action});
  final IconData icon;
  final String title;
  final String? body;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 480),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(TsSpace.s6),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 48, color: p.textMuted),
              const SizedBox(height: TsSpace.s4),
              Text(title, style: t.titleMedium, textAlign: TextAlign.center),
              if (body != null) ...[
                const SizedBox(height: TsSpace.s2),
                Text(
                  body!,
                  style: t.bodyMedium?.copyWith(color: p.textSecondary),
                  textAlign: TextAlign.center,
                ),
              ],
              if (action != null) ...[const SizedBox(height: TsSpace.s6), action!],
            ],
          ),
        ),
      ),
    );
  }
}
