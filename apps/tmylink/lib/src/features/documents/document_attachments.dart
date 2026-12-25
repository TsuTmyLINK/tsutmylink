// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart' show ApiError;
import '../../data/document_repository.dart';
import '../../services/attachment_files.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';

/// Khu "Tệp đính kèm" của biểu mẫu văn bản (ADR-0016). Văn bản đã có ⇒ thêm/xoá ghi thẳng vào kho; văn bản mới ⇒ giữ
/// tạm trong [pending], biểu mẫu ghi sau khi tạo văn bản.
class DocumentAttachments extends StatefulWidget {
  const DocumentAttachments({super.key, required this.documentId, required this.pending, this.onPendingChanged});

  /// `null` khi đang thêm văn bản mới.
  final String? documentId;

  /// Tệp chờ ghi của văn bản mới (danh sách do biểu mẫu sở hữu).
  final List<PickedAttachment> pending;
  final VoidCallback? onPendingChanged;

  @override
  State<DocumentAttachments> createState() => _DocumentAttachmentsState();
}

class _DocumentAttachmentsState extends State<DocumentAttachments> {
  List<AttachmentDto> _saved = const [];
  bool _busy = false;
  bool _loaded = false;

  /// Hộp nhắc văn bản mật hiện một lần mỗi lần mở biểu mẫu.
  bool _warned = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (widget.documentId != null && !_loaded) {
      _loaded = true;
      _reload();
    }
  }

  Future<void> _reload() async {
    final id = widget.documentId;
    if (id == null) return;
    final repo = AppScope.of(context).documents;
    try {
      final list = await repo.attachments(id);
      if (mounted) setState(() => _saved = list);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<bool> _confirmWarning(AppLocalizations l) async {
    if (_warned) return true;
    final p = context.palette;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AppDialog(
        icon: Icon(Icons.warning_amber_outlined, color: p.warning),
        title: Text(l.attachmentWarnTitle),
        content: Text(l.attachmentWarnBody),
        actions: [
          TextButton(autofocus: true, onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
          FilledButton(
            key: const ValueKey('attachment-warn-continue'),
            onPressed: () => Navigator.of(c).pop(true),
            child: Text(l.attachmentWarnContinue),
          ),
        ],
      ),
    );
    _warned = ok ?? false;
    return _warned;
  }

  Future<void> _add() async {
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    if (!await _confirmWarning(l)) return;
    final List<PickedAttachment> picked;
    try {
      picked = await scope.platform.attachmentFiles.pick(typeLabel: l.attachmentsFileType);
    } on Object catch (e) {
      if (mounted) showError(context, e);
      return;
    }
    if (picked.isEmpty || !mounted) return;
    // Giới hạn số tệp ngay ở app (lõi vẫn kiểm lại): không giữ cả loạt tệp lớn trong bộ nhớ chờ Lưu.
    if (_saved.length + widget.pending.length + picked.length > maxAttachmentsPerDocument) {
      showError(context, const ApiError(code: 'attachment.too_many', detail: 'quá số tệp của một văn bản'));
      return;
    }
    final id = widget.documentId;
    if (id == null) {
      setState(() => widget.pending.addAll(picked));
      widget.onPendingChanged?.call();
      return;
    }
    setState(() => _busy = true);
    Object? firstError;
    var added = 0;
    for (final f in picked) {
      try {
        await scope.documents.addAttachment(id, f.name, f.bytes);
        added++;
      } on Object catch (e) {
        firstError ??= e;
      }
    }
    if (!mounted) return;
    setState(() => _busy = false);
    await _reload();
    if (!mounted) return;
    if (firstError != null) {
      showError(context, firstError);
    } else {
      showInfo(context, l.attachmentAdded(added));
    }
  }

  Future<AttachmentContent?> _read(AttachmentDto a) async {
    try {
      return await AppScope.of(context).documents.readAttachment(a.id);
    } on Object catch (e) {
      if (mounted) showError(context, e);
      return null;
    }
  }

  Future<void> _open(AttachmentDto a) async {
    final files = AppScope.of(context).platform.attachmentFiles;
    final c = await _read(a);
    if (c == null) return;
    try {
      await files.open(a.name, a.mime, c.data);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _saveAs(AttachmentDto a) async {
    final files = AppScope.of(context).platform.tableFiles;
    final c = await _read(a);
    if (c == null) return;
    try {
      await files.save(suggestedName: a.name, mimeType: a.mime, bytes: c.data);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  Future<void> _delete(AttachmentDto a) async {
    final l = AppLocalizations.of(context);
    final repo = AppScope.of(context).documents;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AppDialog(
        title: Text(l.attachmentDelete),
        content: Text(l.attachmentDeleteConfirm(a.name)),
        actions: [
          TextButton(autofocus: true, onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
          FilledButton(
            key: const ValueKey('attachment-delete-confirm'),
            onPressed: () => Navigator.of(c).pop(true),
            child: Text(l.attachmentDelete),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await repo.deleteAttachment(a.id);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
    if (mounted) await _reload();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final rows = <Widget>[
      for (final a in _saved)
        _AttachmentRow(
          key: ValueKey('attachment-${a.id}'),
          name: a.name,
          size: a.size.toInt(),
          actions: [
            IconButton(tooltip: l.attachmentOpen, icon: const Icon(Icons.open_in_new), onPressed: () => _open(a)),
            IconButton(
              tooltip: l.attachmentSaveAs,
              icon: const Icon(Icons.download_outlined),
              onPressed: () => _saveAs(a),
            ),
            IconButton(
              tooltip: l.attachmentDelete,
              icon: Icon(Icons.delete_outline, color: p.danger),
              onPressed: () => _delete(a),
            ),
          ],
        ),
      for (final (i, f) in widget.pending.indexed)
        _AttachmentRow(
          key: ValueKey('attachment-pending-$i'),
          name: f.name,
          size: f.bytes.length,
          actions: [
            IconButton(
              tooltip: l.attachmentDelete,
              icon: Icon(Icons.delete_outline, color: p.danger),
              onPressed: () {
                setState(() => widget.pending.removeAt(i));
                widget.onPendingChanged?.call();
              },
            ),
          ],
        ),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Icon(Icons.attach_file, size: 20, color: p.textMuted),
            const SizedBox(width: TsSpace.s2),
            Expanded(child: Text(l.attachmentsTitle, style: t.titleSmall)),
            OutlinedButton.icon(
              key: const ValueKey('attachment-upload'),
              onPressed: _busy ? null : _add,
              icon: _busy
                  ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                  : const Icon(Icons.upload_file),
              label: Text(l.attachmentsUpload),
            ),
          ],
        ),
        const SizedBox(height: TsSpace.s1),
        Text(l.attachmentsHint, style: t.bodySmall?.copyWith(color: p.textMuted)),
        const SizedBox(height: TsSpace.s2),
        if (rows.isEmpty)
          Text(l.attachmentsEmpty, style: t.bodySmall?.copyWith(color: p.textMuted))
        else
          DecoratedBox(
            decoration: BoxDecoration(
              border: Border.all(color: p.border),
              borderRadius: BorderRadius.circular(TsRadius.md),
            ),
            child: Column(children: rows),
          ),
        if (widget.pending.isNotEmpty) ...[
          const SizedBox(height: TsSpace.s1),
          Text(l.attachmentsPending, style: t.bodySmall?.copyWith(color: p.textMuted)),
        ],
      ],
    );
  }
}

class _AttachmentRow extends StatelessWidget {
  const _AttachmentRow({super.key, required this.name, required this.size, required this.actions});
  final String name;
  final int size;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return ListTile(
      dense: true,
      leading: Icon(attachmentIcon(name), color: p.accent),
      title: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text(formatBytes(size)),
      trailing: Row(mainAxisSize: MainAxisSize.min, children: actions),
    );
  }
}

/// Kẹp giấy + số tệp đính kèm của một văn bản (ADR-0021); trình đọc màn hình đọc câu đầy đủ.
class AttachmentMark extends StatelessWidget {
  const AttachmentMark({required this.count, super.key});
  final int count;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    return Tooltip(
      message: l.docsAttachmentCount(count),
      child: Semantics(
        label: l.docsAttachmentCount(count),
        excludeSemantics: true,
        child: Padding(
          padding: const EdgeInsets.only(left: TsSpace.s1),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.attach_file, size: 16, color: p.textSecondary),
              Text(
                '$count',
                style: TextStyle(fontSize: TsFontSize.xs, color: p.textSecondary),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Biểu tượng theo đuôi tệp.
IconData attachmentIcon(String name) => switch (name.split('.').last.toLowerCase()) {
  'pdf' => Icons.picture_as_pdf_outlined,
  'doc' || 'docx' || 'odt' || 'txt' => Icons.description_outlined,
  'xls' || 'xlsx' || 'ods' => Icons.table_chart_outlined,
  'ppt' || 'pptx' => Icons.slideshow_outlined,
  'jpg' || 'jpeg' || 'png' => Icons.image_outlined,
  _ => Icons.insert_drive_file_outlined,
};

/// Cỡ tệp kiểu Việt: dấu phẩy thập phân, đơn vị KB/MB (cơ số 1024).
String formatBytes(int n) {
  if (n < 1024) return '$n B'; // l10n-ok - đơn vị đo
  final kb = n / 1024;
  if (kb < 1024) return '${kb.toStringAsFixed(kb < 10 ? 1 : 0).replaceAll('.', ',')} KB'; // l10n-ok
  final mb = kb / 1024;
  return '${mb.toStringAsFixed(1).replaceAll('.', ',')} MB'; // l10n-ok
}

/// Ghi các tệp chờ của văn bản vừa tạo; trả số tệp lỗi (văn bản vẫn giữ - người dùng thêm lại sau). Bắt MỌI lỗi: văn
/// bản đã tạo, lỗi lọt ra ngoài sẽ để biểu mẫu ở chế độ thêm mới và lần bấm Lưu kế tạo văn bản trùng.
Future<int> uploadPending(DocumentRepository repo, String documentId, List<PickedAttachment> pending) async {
  var failed = 0;
  for (final f in pending) {
    try {
      await repo.addAttachment(documentId, f.name, f.bytes);
    } on Object {
      failed++;
    }
  }
  return failed;
}
