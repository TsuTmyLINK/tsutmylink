// Tệp đính kèm của văn bản đơn vị (TT6 mốc C): tệp máy chủ đã nhận + tệp ở máy này chờ gửi/bị từ chối; thêm, mở, lưu ra máy, xoá.
// Nội dung giữ trong bản đệm mã hoá; mở ⇒ bản tạm như ADR-0016 (dọn khi khoá app, mở app, thu hồi).

import 'dart:async';
import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart' show ApiError;
import '../../services/attachment_files.dart';
import '../../services/unit_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../documents/document_attachments.dart' show attachmentIcon, formatBytes;
import 'unit_status.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

class UnitAttachments extends StatefulWidget {
  const UnitAttachments({super.key, required this.doc, required this.snap});
  final UnitDoc doc;
  final UnitSnapshot snap;

  @override
  State<UnitAttachments> createState() => _UnitAttachmentsState();
}

class _UnitAttachmentsState extends State<UnitAttachments> {
  UnitRepository? _repo;
  late UnitWorkController _unit;
  List<UnitAttachment> _files = const [];
  int _loaded = -1;
  bool _adding = false;

  /// Tệp đang tải để mở/lưu.
  String? _opening;

  /// Người dùng đã bấm "Thôi tải": lõi chưa kịp nghe lệnh huỷ thì kết quả tới sau cũng không được mở.
  bool _cancelled = false;

  /// Nhắc văn bản mật một lần mỗi lần mở ngăn chi tiết.
  bool _warned = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // [UnitWorkScope] báo mỗi khi bản đệm đổi ⇒ đọc lại danh sách.
    _unit = UnitWorkScope.of(context);
    final repo = _repo = _unit.repo;
    if (repo.running && repo.revision != _loaded) unawaited(_load(repo));
  }

  Future<void> _load(UnitRepository repo) async {
    final want = _loaded = repo.revision;
    try {
      final f = await repo.files(widget.doc.id);
      // Lượt đọc cũ về muộn không đè lượt mới.
      if (mounted && want == _loaded) setState(() => _files = f);
    } on Object {
      // Bộ máy vừa dừng, hoặc văn bản vừa rời máy ⇒ ngăn chi tiết sẽ đổi theo; còn mở thì lần vẽ kế đọc lại.
      if (want == _loaded) _loaded = -1;
    }
  }

  @override
  void dispose() {
    // Đóng ngăn chi tiết ⇒ thôi tải: không để tệp bật lên khi người dùng đã sang việc khác.
    if (_opening != null) _repo?.cancelOpen();
    super.dispose();
  }

  void _report(Object e) {
    if (!mounted) return;
    if (e is StateError) {
      showWarning(context, AppLocalizations.of(context).uwModeStopped);
    } else if (!(e is ApiError && e.code == 'unit.cancelled')) {
      showError(context, e);
    }
  }

  Future<bool> _confirmWarning(AppLocalizations l) async {
    if (_warned) return true;
    final ok = await showUnitDialog<bool>(
      context,
      _unit,
      builder: (c) => AppDialog(
        icon: Icon(Icons.warning_amber_outlined, color: context.palette.warning),
        title: Text(l.attachmentWarnTitle),
        content: Text('${l.uwFileWarnBody}\n\n${l.uwFileHint}'), // l10n-ok
        actions: [
          TextButton(autofocus: true, onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
          FilledButton(
            key: const ValueKey('unit-file-warn-continue'),
            onPressed: () => Navigator.of(c).pop(true),
            child: Text(l.attachmentWarnContinue),
          ),
        ],
      ),
    );
    return _warned = ok ?? false;
  }

  Future<void> _add(UnitRepository repo) async {
    final l = AppLocalizations.of(context);
    final picker = AppScope.of(context).platform.attachmentFiles;
    if (!await _confirmWarning(l) || !mounted) return;
    setState(() => _adding = true);
    var added = 0;
    Object? firstError;
    var failed = <String>[];
    try {
      final picked = await picker.pick(typeLabel: l.attachmentsFileType);
      if (widget.doc.fileCount + picked.length > maxAttachmentsPerDocument) {
        throw const ApiError(code: 'attachment.too_many', detail: 'quá số tệp của một văn bản');
      }
      for (final (i, f) in picked.indexed) {
        try {
          await repo.addFile(widget.doc.id, f.name, f.bytes);
          added++;
        } on ApiError catch (e) {
          firstError ??= e;
          failed.add(f.name);
        } on StateError catch (e) {
          // Đồng bộ vừa dừng ⇒ các tệp còn lại cũng không vào được.
          firstError ??= e;
          failed = [...failed, for (final r in picked.skip(i)) r.name];
          break;
        }
      }
    } on Object catch (e) {
      firstError ??= e;
    }
    if (!mounted) return;
    setState(() => _adding = false);
    if (firstError != null && added > 0) {
      showWarning(
        context,
        l.uwFilePartial(
          added,
          failed.join(', '),
          firstError is StateError ? l.uwModeStopped : describeError(l, firstError),
        ),
      );
    } else if (firstError != null) {
      _report(firstError);
    } else if (added > 0) {
      showInfo(context, l.uwFileQueued(added));
    }
  }

  Future<void> _use(UnitRepository repo, UnitAttachment a, Future<void> Function(Uint8List data) then) async {
    final lock = AppScope.of(context).lock;
    _cancelled = false;
    setState(() => _opening = a.file.id);
    try {
      final data = await repo.openFile(widget.doc.id, a.file.id);
      // Đã đóng ngăn, thôi tải, app đã khoá, hoặc thu hồi trong lúc tải ⇒ không ghi bản rõ ra đĩa. Tệp vẫn nằm trong bản đệm mã hoá.
      if (!mounted || !repo.running || _cancelled || lock.locked) return;
      // Tên chụp lúc bấm có thể khác tên lõi vừa kiểm (văn bản đổi trong lúc tải).
      checkAttachmentBeforeRead(a.file.name, data.length);
      await then(data);
    } on Object catch (e) {
      _report(e);
    } finally {
      if (mounted) setState(() => _opening = null);
    }
  }

  Future<void> _delete(UnitRepository repo, UnitAttachment a) async {
    final l = AppLocalizations.of(context);
    if (!await confirmDanger(
      context,
      title: l.attachmentDelete,
      body: l.uwFileDeleteBody(a.file.name),
      action: l.attachmentDelete,
      show: (b) => showUnitDialog(context, _unit, builder: b),
    )) {
      return;
    }
    try {
      await repo.send('xoa_tep', id: a.file.id);
    } on Object catch (e) {
      _report(e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final repo = UnitWorkScope.of(context).repo;
    final platform = AppScope.of(context).platform;
    final canAdd = UnitPermissions.canAddFile(widget.snap.me, widget.doc);
    final outgoing = widget.doc.item.outgoing;
    if (!canAdd && _files.isEmpty && outgoing.isEmpty) return const SizedBox.shrink();
    final now = platform.now();
    Widget sent(UnitAttachment a) {
      final f = a.file;
      final who = widget.snap.personName(f.uploader);
      final busy = _opening == f.id;
      return ListTile(
        key: ValueKey('unit-file-${f.id}'),
        dense: true,
        contentPadding: EdgeInsets.zero,
        leading: Icon(attachmentIcon(f.name), color: p.accent),
        title: Text(f.name, maxLines: 2, overflow: TextOverflow.ellipsis),
        subtitle: Text(
          [
            formatBytes(f.size),
            if (who.isNotEmpty) who,
            if (a.deleting) l.uwFileDeleting else if (f.downloaded) l.uwFileOnDevice,
          ].join(' · '),
        ),
        trailing: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (busy)
              IconButton(
                tooltip: l.uwFileCancelOpen,
                onPressed: () {
                  _cancelled = true;
                  repo.cancelOpen();
                },
                icon: const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)),
              )
            else ...[
              IconButton(
                key: ValueKey('unit-file-open-${f.id}'),
                tooltip: l.attachmentOpen,
                icon: const Icon(Icons.open_in_new),
                onPressed: _opening != null
                    ? null
                    : () => unawaited(_use(repo, a, (d) => platform.attachmentFiles.open(f.name, f.mime, d))),
              ),
              PopupMenuButton<VoidCallback>(
                key: ValueKey('unit-file-menu-${f.id}'),
                onSelected: (run) => run(),
                itemBuilder: (_) => [
                  PopupMenuItem(
                    key: const ValueKey('unit-file-save'),
                    enabled: _opening == null,
                    value: () => unawaited(
                      _use(repo, a, (d) => platform.tableFiles.save(suggestedName: f.name, mimeType: f.mime, bytes: d)),
                    ),
                    child: Text(l.attachmentSaveAs),
                  ),
                  if (!a.deleting &&
                      UnitPermissions.canDeleteFile(
                        widget.snap.me,
                        widget.doc,
                        uploader: f.uploader,
                        uploadedAtMs: f.uploadedAtMs,
                        now: now,
                      ))
                    PopupMenuItem(
                      key: const ValueKey('unit-file-delete'),
                      value: () => unawaited(_delete(repo, a)),
                      child: Text(l.attachmentDelete),
                    ),
                ],
              ),
            ],
          ],
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: TsSpace.s4),
      child: Column(
        key: const ValueKey('unit-files'),
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(l.attachmentsTitle, style: t.titleSmall)),
              if (canAdd)
                TextButton.icon(
                  key: const ValueKey('unit-file-add'),
                  onPressed: _adding ? null : () => unawaited(_add(repo)),
                  icon: const Icon(Icons.attach_file, size: 18),
                  label: Text(l.uwFileAdd),
                ),
            ],
          ),
          for (final a in _files) sent(a),
          for (final f in outgoing)
            ListTile(
              key: ValueKey('unit-file-out-${f.id}'),
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                f.code == null ? Icons.schedule_send_outlined : Icons.error_outline,
                color: f.code == null ? p.warning : p.danger,
              ),
              title: Text(f.name, maxLines: 2, overflow: TextOverflow.ellipsis),
              subtitle: Text(
                '${formatBytes(f.size)} · ${f.code == null ? l.uwFileWaiting : unitRejectReason(l, f.code!)}', // l10n-ok
              ),
              trailing: UnitOutgoingActions(file: f),
            ),
        ],
      ),
    );
  }
}
