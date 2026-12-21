import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../bootstrap/platform.dart';
import '../../services/data_backup.dart';
import '../../services/table_files.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../documents/document_attachments.dart' show formatBytes;

/// Mục "Sao lưu dữ liệu" ở Cài đặt (P7, ADR-0010): xuất `.tsubak` (mã hoá mặc định BẬT) và khôi phục (gộp theo bản
/// mới hơn). Tệp đi qua hộp thoại lưu/mở của hệ điều hành - không gửi đi đâu.
class BackupSection extends StatefulWidget {
  const BackupSection({required this.backup, super.key});

  final DataBackup backup;

  @override
  State<BackupSection> createState() => _BackupSectionState();
}

class _BackupSectionState extends State<BackupSection> {
  bool _busy = false;

  /// Số tệp + dung lượng tệp đính kèm (ADR-0021) - đọc lại sau khôi phục.
  Future<(int, int)>? _usage;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _usage ??= AppScope.of(context).documents.attachmentUsage();
  }

  Future<void> _run(Future<void> Function() job) async {
    if (_busy) return;
    setState(() => _busy = true);
    try {
      await job();
    } on Object catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _export() async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final choice = await askBackupExport(context);
    if (choice == null || !mounted) return;
    await _run(() async {
      final records = await writeBackupFile(widget.backup, scope.platform, choice);
      if (records != null && mounted) showInfo(context, l.backupSaved(records));
    });
  }

  Future<void> _restore() async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    PickedPath? picked;
    var locked = false;
    await _run(() async {
      final got = await scope.platform.tableFiles.pickBackup(typeLabel: l.backupFileType);
      if (got == null) return;
      picked = got;
      locked = await widget.backup.needsPassword(got.path);
    });
    final file = picked;
    if (file == null) return;
    try {
      await _restoreFrom(file.path, locked);
    } finally {
      if (file.temporary) await deleteQuietly(file.path);
    }
  }

  Future<void> _restoreFrom(String path, bool locked) async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    if (!mounted) return;
    String? password;
    if (locked) {
      password = await showDialog<String>(context: context, builder: (_) => const BackupUnlockDialog());
      if (password == null || !mounted) return;
    }
    final ok = await confirmDanger(
      context,
      title: l.backupRestoreTitle,
      body: l.backupRestoreBody,
      action: l.backupRestoreAction,
    );
    if (!ok || !mounted) return;
    await _run(() async {
      final r = await widget.backup.restore(path, password: password);
      scope.documentChanges.bump();
      await scope.directoryReplaced();
      if (!mounted) return;
      setState(() => _usage = scope.documents.attachmentUsage());
      showInfo(
        context,
        [
          l.backupRestored(r.applied, r.skipped),
          if (r.filesStored > 0) l.backupFilesStored(r.filesStored),
          if (r.filesSkipped > 0) l.backupFilesSkipped(r.filesSkipped),
        ].join(' '),
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ListTile(
          key: const ValueKey('backup-export'),
          enabled: !_busy,
          leading: const Icon(Icons.save_alt),
          title: Text(l.backupExport),
          subtitle: Text(l.backupExportHelp),
          onTap: _export,
        ),
        ListTile(
          key: const ValueKey('backup-restore'),
          enabled: !_busy,
          leading: const Icon(Icons.settings_backup_restore),
          title: Text(l.backupRestore),
          subtitle: Text(l.backupRestoreHelp),
          onTap: _restore,
        ),
        FutureBuilder<(int, int)>(
          future: _usage,
          builder: (context, snap) => switch (snap.data) {
            (final n, final bytes) => ListTile(
              key: const ValueKey('attachment-usage'),
              leading: const Icon(Icons.attach_file),
              title: Text(l.settingsAttachmentUsage(n, formatBytes(bytes))),
            ),
            null => const SizedBox.shrink(),
          },
        ),
        if (_busy)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
            child: Semantics(
              liveRegion: true,
              child: Row(
                children: [
                  const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                  const SizedBox(width: TsSpace.s3),
                  Expanded(child: Text(l.backupWorking)),
                ],
              ),
            ),
          ),
      ],
    );
  }
}

/// Lựa chọn khi xuất: `password` = `null` ⇒ người dùng chủ động tắt mã hoá.
final class BackupExportChoice {
  const BackupExportChoice(this.password);
  final String? password;
}

/// Hộp thoại chọn mã hoá + mật khẩu; `null` khi huỷ.
Future<BackupExportChoice?> askBackupExport(BuildContext context) =>
    showDialog<BackupExportChoice>(context: context, builder: (_) => const BackupExportDialog());

/// Xuất toàn bộ dữ liệu rồi lưu qua hộp thoại của hệ điều hành; trả số bản ghi khi đã lưu, `null` khi người dùng huỷ
/// hộp thoại lưu. Dùng ở Cài đặt và ở modal khoá cập nhật (`APP_INTEGRITY.md` mục 2.2, nút **Xuất dữ liệu**).
Future<int?> writeBackupFile(DataBackup backup, PlatformBindings platform, BackupExportChoice choice) async {
  final now = platform.now();
  String two(int n) => n.toString().padLeft(2, '0');
  final name = 'tmylink-${now.year}${two(now.month)}${two(now.day)}-${two(now.hour)}${two(now.minute)}.tsubak';
  // Ghi theo luồng vào thư mục tạm riêng của app (kho lớn không qua bộ nhớ Dart - ADR-0021), rồi chép tới nơi người dùng
  // chọn; bản tạm bị xoá ở mọi nhánh.
  final tmp = await platform.tableFiles.backupTempPath(name);
  try {
    final file = await backup.export(path: tmp, password: choice.password);
    final saved = await platform.tableFiles.saveFile(suggestedName: name, mimeType: backupMime, path: tmp);
    return saved ? file.records : null;
  } finally {
    await deleteQuietly(tmp);
  }
}

/// Hộp thoại xuất: mã hoá mặc định BẬT, mật khẩu nhập hai lần (≥ 10 ký tự); tắt mã hoá hiện cảnh báo.
class BackupExportDialog extends StatefulWidget {
  const BackupExportDialog({super.key});

  @override
  State<BackupExportDialog> createState() => _BackupExportDialogState();
}

class _BackupExportDialogState extends State<BackupExportDialog> {
  final _a = TextEditingController();
  final _b = TextEditingController();
  bool _encrypt = true;
  String? _error;

  @override
  void dispose() {
    _a.dispose();
    _b.dispose();
    super.dispose();
  }

  void _submit() {
    final l = AppLocalizations.of(context);
    if (!_encrypt) {
      Navigator.of(context).pop(const BackupExportChoice(null));
      return;
    }
    if (_a.text.runes.length < minBackupPasswordLength) {
      setState(() => _error = l.backupPasswordShort);
      return;
    }
    if (_a.text != _b.text) {
      setState(() => _error = l.backupPasswordMismatch);
      return;
    }
    Navigator.of(context).pop(BackupExportChoice(_a.text));
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    return AlertDialog(
      title: Text(l.backupExport),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              SwitchListTile(
                key: const ValueKey('backup-encrypt'),
                contentPadding: EdgeInsets.zero,
                value: _encrypt,
                title: Text(l.backupEncrypt),
                onChanged: (v) => setState(() {
                  _encrypt = v;
                  _error = null;
                }),
              ),
              if (_encrypt) ...[
                Text(l.backupPasswordHelp),
                const SizedBox(height: TsSpace.s3),
                TextField(
                  key: const ValueKey('backup-password'),
                  controller: _a,
                  autofocus: true,
                  obscureText: true,
                  enableSuggestions: false,
                  autocorrect: false,
                  decoration: InputDecoration(labelText: l.backupPassword),
                ),
                const SizedBox(height: TsSpace.s3),
                TextField(
                  key: const ValueKey('backup-password-confirm'),
                  controller: _b,
                  obscureText: true,
                  enableSuggestions: false,
                  autocorrect: false,
                  decoration: InputDecoration(labelText: l.backupPasswordConfirm, errorText: _error),
                  onSubmitted: (_) => _submit(),
                ),
              ] else
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Icon(Icons.warning_amber_outlined, color: p.warning),
                    const SizedBox(width: TsSpace.s2),
                    Expanded(child: Text(l.backupEncryptOff)),
                  ],
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(key: const ValueKey('backup-create'), onPressed: _submit, child: Text(l.backupCreate)),
      ],
    );
  }
}

/// Hộp thoại nhập mật khẩu khi khôi phục bản sao lưu có mã hoá. Trả mật khẩu, `null` khi huỷ.
class BackupUnlockDialog extends StatefulWidget {
  const BackupUnlockDialog({super.key});

  @override
  State<BackupUnlockDialog> createState() => _BackupUnlockDialogState();
}

class _BackupUnlockDialogState extends State<BackupUnlockDialog> {
  final _pw = TextEditingController();

  @override
  void dispose() {
    _pw.dispose();
    super.dispose();
  }

  void _submit() {
    if (_pw.text.isEmpty) return;
    Navigator.of(context).pop(_pw.text);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AlertDialog(
      title: Text(l.backupUnlockTitle),
      content: SizedBox(
        width: 400,
        child: TextField(
          key: const ValueKey('backup-unlock'),
          controller: _pw,
          autofocus: true,
          obscureText: true,
          enableSuggestions: false,
          autocorrect: false,
          decoration: InputDecoration(labelText: l.backupPassword),
          onSubmitted: (_) => _submit(),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(key: const ValueKey('backup-unlock-ok'), onPressed: _submit, child: Text(l.backupRestoreAction)),
      ],
    );
  }
}
