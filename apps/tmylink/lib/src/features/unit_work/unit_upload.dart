// "Đưa văn bản lên đơn vị" (TT7 mốc A): chọn văn bản ở chế độ Trên máy ⇒ lệnh `tao_van_ban` thường (máy chủ kiểm quyền). Giữ
// nguyên mã văn bản (UUIDv7) ⇒ đưa lên lần hai, hoặc từ máy thứ hai từng ghép đôi, không tạo bản trùng. Bản trên máy không bị sửa/xoá.
//
// Không lưu trạng thái riêng: việc còn lại luôn tính từ hai kho (văn bản chưa có, tệp chưa có) ⇒ đóng app giữa chừng vẫn làm tiếp được.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart' show ApiError;
import '../../data/document_repository.dart';
import '../../services/unit_mode.dart';
import '../../services/unit_repository.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../utils/vi_text.dart';
import '../documents/document_labels.dart';
import 'unit_documents.dart' show unitDate;
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

enum UploadState {
  ready,

  /// Đơn vị (hoặc một dòng phía trên) đã có văn bản cùng chiều, số và ngày: không chọn sẵn, người dùng tự quyết.
  duplicate,

  /// Lệnh tạo đang chờ gửi.
  waiting,

  /// Máy chủ đã có đúng văn bản này.
  onUnit,

  /// Có dấu hiệu văn bản mật: không bao giờ gửi.
  confidential;

  bool get selectable => this == ready || this == duplicate;
}

@immutable
final class UploadItem {
  const UploadItem({required this.doc, required this.data, required this.state, required this.clipped});

  final DocumentDto doc;

  /// `du_lieu` của lệnh `tao_van_ban` (chưa gồm phần theo vai trò - [UnitPermissions.createExtras]).
  final Map<String, Object?> data;
  final UploadState state;

  /// Trích yếu hoặc ghi chú vượt trần máy chủ nên bị cắt.
  final bool clipped;

  bool get finished => doc.status == DocStatus.done || doc.status == DocStatus.cancelled;
}

/// Khoá trùng: chiều + số ký hiệu (không dấu, không khoảng trắng, không phân biệt hoa thường) + ngày ban hành. Thiếu số hoặc ngày ⇒ null
/// (không đủ căn cứ để coi là trùng).
String? uploadKey({required bool incoming, required String number, required String? issuedOn}) {
  final n = viNormalize(number).replaceAll(RegExp(r'\s+'), '');
  if (n.isEmpty || issuedOn == null || issuedOn.isEmpty) return null;
  return '${incoming ? 'den' : 'di'}|$n|$issuedOn';
}

/// Cắt theo điểm mã (đúng cách đếm của máy chủ).
(String, bool) _clip(String s, int max) {
  final t = s.trim();
  if (t.runes.length <= max) return (t, false);
  return ('${String.fromCharCodes(t.runes.take(max - 1)).trimRight()}…', true);
}

/// Trường sổ của lệnh tạo. Người xử lý, bộ phận, hạn... ở chế độ Trên máy là chữ tự do, không ghép chắc chắn được với tài khoản đơn vị ⇒
/// ghi vào ghi chú sổ, không tự giao việc.
(Map<String, Object?>, bool) uploadData(AppLocalizations l, DocumentDto d) {
  final (summary, c1) = _clip(d.summary, 2000);
  final old = [
    (l.docsColStatus, d.status == DocStatus.new_ ? '' : statusLabel(l, d.status)),
    (l.docsColDoneOn, unitDate(d.doneOn)),
    (l.docsColLeader, d.leader),
    (l.docsColDepartment, d.department),
    (l.docsColAssignee, d.assignee),
    (l.docsColCoDepartments, d.coDepartments),
    (l.docsColDueOn, unitDate(d.dueOn)),
    (l.docsColExpectedOutput, d.expectedOutput),
  ];
  final (note, c2) = _clip(
    [
      for (final (k, v) in old)
        if (v.trim().isNotEmpty) '$k: ${v.trim()}',
      if (d.remark.trim().isNotEmpty) d.remark.trim(),
    ].join('\n'),
    4000,
  );
  final all = <String, Object?>{
    'chieu': d.direction == DocDirection.incoming ? 'den' : 'di',
    'so_ky_hieu': d.number.trim(),
    'co_quan_ban_hanh': d.issuer.trim(),
    'ngay_ban_hanh': d.issuedOn,
    'ngay_den': d.receivedOn,
    'trich_yeu': summary,
    'do_khan': d.priority.clamp(0, 2),
    'ghi_chu_so': note,
  };
  return (
    {
      for (final e in all.entries)
        if (e.value != null && e.value != '') e.key: e.value,
    },
    c1 || c2,
  );
}

/// Xếp loại mọi văn bản trên máy so với [unit].
Future<List<UploadItem>> planUpload(AppLocalizations l, DocumentRepository local, UnitSnapshot unit) async {
  final docs = await allLocalDocuments(local);
  final data = [for (final d in docs) uploadData(l, d)];
  final secret = await local.looksConfidential([
    // Ngăn bằng xuống dòng: cụm mật không ghép nhầm qua hai trường.
    for (final (m, _) in data) m.values.whereType<String>().join('\n.\n'),
  ]);
  final onUnit = {for (final d in unit.docs) d.id: d};
  final keys = {for (final d in unit.live) ?uploadKey(incoming: d.incoming, number: d.number, issuedOn: d.issuedOn)};
  return [
    for (final (i, d) in docs.indexed)
      UploadItem(
        doc: d,
        data: data[i].$1,
        clipped: data[i].$2,
        state: () {
          final there = onUnit[d.id];
          if (there != null) return there.item.localOnly ? UploadState.waiting : UploadState.onUnit;
          if (secret[i]) return UploadState.confidential;
          final k = uploadKey(incoming: d.direction == DocDirection.incoming, number: d.number, issuedOn: d.issuedOn);
          return k == null || keys.add(k) ? UploadState.ready : UploadState.duplicate;
        }(),
      ),
  ];
}

/// Mọi văn bản trên máy, mới ban hành trước (đọc theo trang của lõi).
Future<List<DocumentDto>> allLocalDocuments(DocumentRepository local) async {
  final out = <DocumentDto>[];
  for (var page = 1; ; page++) {
    final p = await local.query(
      DocumentQuery(
        statuses: const [],
        noDue: false,
        sort: DocSort.issuedOn,
        descending: true,
        page: page,
        pageSize: pageSizes.last,
      ),
    );
    out.addAll(p.items);
    if (p.items.isEmpty || out.length >= p.total) return out;
  }
}

/// Tệp ở máy của văn bản đã có trên đơn vị mà đơn vị chưa có (so tên + cỡ, gồm cả tệp đang chờ gửi hoặc bị từ chối).
Future<List<AttachmentDto>> missingFiles(DocumentRepository local, UnitRepository repo, UnitSnapshot unit) async {
  final docs = [
    for (final d in unit.docs)
      if (UnitPermissions.canAddFile(unit.me, d)) d,
  ];
  final counts = await local.attachmentCounts([for (final d in docs) d.id]);
  final out = <AttachmentDto>[];
  for (final d in docs) {
    if ((counts[d.id] ?? 0) == 0) continue;
    final there = {
      for (final f in await repo.files(d.id)) (f.file.name, f.file.size),
      for (final f in d.item.outgoing) (f.name, f.size),
    };
    for (final a in await local.attachments(d.id)) {
      if (!there.contains((a.name, a.size.toInt()))) out.add(a);
    }
  }
  return out;
}

class UnitUploadPage extends StatefulWidget {
  const UnitUploadPage({super.key, required this.repo, required this.profile});

  final UnitRepository repo;
  final UnitProfile profile;

  @override
  State<UnitUploadPage> createState() => _UnitUploadPageState();
}

class _UnitUploadPageState extends State<UnitUploadPage> {
  late final _unit = UnitWorkController(repo: widget.repo, profile: widget.profile);
  UnitSnapshot? _seen;
  List<UploadItem>? _items;
  List<AttachmentDto> _files = const [];
  Object? _error;
  final _selected = <String>{};

  /// Đã chọn sẵn văn bản đang làm (một lần, để không chọn lại thứ người dùng vừa bỏ).
  bool _preselected = false;
  bool _busy = false;
  int _run = 0;

  @override
  void initState() {
    super.initState();
    _unit.addListener(_onUnit);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _onUnit();
  }

  @override
  void dispose() {
    _unit
      ..removeListener(_onUnit)
      ..dispose();
    super.dispose();
  }

  void _onUnit() {
    if (!mounted) return;
    final s = _unit.snapshot;
    if (s != null && !identical(s, _seen)) {
      _seen = s;
      unawaited(_plan(s));
    }
    setState(() {});
  }

  Future<void> _plan(UnitSnapshot s) async {
    final run = ++_run;
    final l = AppLocalizations.of(context);
    final local = AppScope.of(context).documents;
    try {
      if (!UnitPermissions.canCreate(s.role)) return;
      final items = await planUpload(l, local, s);
      final files = await missingFiles(local, widget.repo, s);
      if (!mounted || run != _run) return;
      setState(() {
        _items = items;
        _files = files;
        _error = null;
        if (!_preselected) {
          _preselected = true;
          _selected.addAll([
            for (final i in items)
              if (i.state == UploadState.ready && !i.finished) i.doc.id,
          ]);
        }
        final ok = {
          for (final i in items)
            if (i.state.selectable) i.doc.id,
        };
        _selected.retainWhere(ok.contains);
      });
    } on StateError {
      // Bộ máy vừa dừng: `build` hiện trạng thái dừng.
      if (mounted) setState(() {});
    } on Object catch (e) {
      if (mounted && run == _run) setState(() => _error = e);
    }
  }

  void _fail(Object e) {
    if (!mounted) return;
    final l = AppLocalizations.of(context);
    showWarning(context, e is StateError ? l.uwModeStopped : describeError(l, e));
  }

  Future<void> _send(UnitSnapshot s) async {
    final l = AppLocalizations.of(context);
    final n = _selected.length;
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(l.upConfirmTitle(n)),
        content: SizedBox(width: 440, child: Text(l.upConfirmBody(s.unitName))),
        actions: [
          TextButton(onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
          FilledButton(
            key: const ValueKey('upload-confirm'),
            onPressed: () => Navigator.of(c).pop(true),
            child: Text(l.upSend),
          ),
        ],
      ),
    );
    if (ok != true || !mounted || _busy) return;
    setState(() => _busy = true);
    var sent = 0;
    try {
      // Tính lại ngay trước khi gửi: hộp hỏi mở lâu, đơn vị có thể vừa có văn bản đó.
      await _unit.settled();
      final now = _unit.snapshot ?? s;
      if (!mounted) return;
      final items = await planUpload(l, AppScope.of(context).documents, now);
      for (final i in items) {
        if (!_selected.contains(i.doc.id) || !i.state.selectable) continue;
        await widget.repo.send('tao_van_ban', id: i.doc.id, data: {...i.data, ...UnitPermissions.createExtras(now.me)});
        sent++;
      }
      if (mounted) showInfo(context, l.upQueued(sent));
    } on Object catch (e) {
      _fail(e);
    } finally {
      // Nút chỉ sáng lại khi danh sách đã thấy các lệnh vừa xếp.
      await _unit.settled();
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendFiles() async {
    if (_busy) return;
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final files = _files;
    setState(() => _busy = true);
    var added = 0;
    Object? first;
    try {
      for (final a in files) {
        // App đã khoá hoặc trang đã đóng ⇒ thôi giải mã tệp; mở lại trang thì làm tiếp phần còn lại.
        if (!mounted || scope.lock.locked) break;
        try {
          final c = await scope.documents.readAttachment(a.id);
          await widget.repo.addFile(a.documentId, a.name, c.data);
          added++;
        } on ApiError catch (e) {
          // Một tệp hỏng hoặc sai loại không chặn tệp khác; hàng gửi đầy thì mọi tệp sau cũng vậy.
          first ??= e;
          if (e.code == 'attachment.quota') break;
        }
      }
    } on Object catch (e) {
      first ??= e;
    } finally {
      await _unit.settled();
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) return;
    if (first == null) {
      if (added > 0) showInfo(context, l.upFilesQueued(added));
    } else {
      final why = first is StateError ? l.uwModeStopped : describeError(l, first);
      showWarning(context, l.upFilesPartial(added, files.length - added, why));
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l.upTitle)),
      body: SafeArea(child: _body(context, l)),
    );
  }

  Widget _body(BuildContext context, AppLocalizations l) {
    final s = _unit.snapshot;
    if (!widget.repo.running) return EmptyState(icon: Icons.pause_circle_outline, title: l.upStopped);
    if ((_error ?? _unit.error) case final e?) {
      return EmptyState(icon: Icons.error_outline, title: describeError(l, e));
    }
    if (s == null) return const Center(child: CircularProgressIndicator());
    if (!UnitPermissions.canCreate(s.role)) return EmptyState(icon: Icons.lock_outline, title: l.upNoRight);
    final items = _items;
    if (items == null) return const Center(child: CircularProgressIndicator());
    if (items.isEmpty) return EmptyState(icon: Icons.article_outlined, title: l.upEmpty);
    final ready = [
      for (final i in items)
        if (i.state == UploadState.ready) i.doc.id,
    ];
    final allOn = ready.isNotEmpty && _selected.containsAll(ready);
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 960),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(TsSpace.s4, TsSpace.s4, TsSpace.s4, TsSpace.s2),
              child: Text(l.upIntro(s.unitName)),
            ),
            if (_files.isNotEmpty)
              ListTile(
                key: const ValueKey('upload-files'),
                leading: const Icon(Icons.attach_file),
                title: Text(l.upFilesTitle(_files.length, {for (final f in _files) f.documentId}.length)),
                subtitle: Text(l.upFilesHelp),
                trailing: OutlinedButton(
                  key: const ValueKey('upload-files-send'),
                  onPressed: _busy ? null : () => unawaited(_sendFiles()),
                  child: Text(l.upFilesSend),
                ),
              ),
            CheckboxListTile(
              key: const ValueKey('upload-all'),
              controlAffinity: ListTileControlAffinity.leading,
              title: Text(l.upSelectAll),
              value: allOn,
              onChanged: _busy || ready.isEmpty
                  ? null
                  : (v) => setState(() => v ?? false ? _selected.addAll(ready) : _selected.clear()),
            ),
            const Divider(height: 1),
            Expanded(
              child: ListView.builder(itemCount: items.length, itemBuilder: (context, i) => _row(context, l, items[i])),
            ),
            const Divider(height: 1),
            Padding(
              padding: const EdgeInsets.all(TsSpace.s4),
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: TsSpace.s3,
                runSpacing: TsSpace.s2,
                children: [
                  Text(l.upSelected(_selected.length)),
                  FilledButton.icon(
                    key: const ValueKey('upload-send'),
                    onPressed: _busy || _selected.isEmpty ? null : () => unawaited(_send(s)),
                    icon: const Icon(Icons.drive_folder_upload_outlined),
                    label: Text(l.upSend),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _row(BuildContext context, AppLocalizations l, UploadItem i) {
    final p = context.palette;
    final d = i.doc;
    final (note, color) = switch (i.state) {
      UploadState.ready => (null, null),
      UploadState.duplicate => (l.upDuplicate, p.warning),
      UploadState.waiting => (l.upWaiting, p.info),
      UploadState.onUnit => (l.upOnUnit, p.success),
      UploadState.confidential => (l.upConfidential, p.danger),
    };
    final line = [
      d.number.isEmpty ? l.docsNoNumber : d.number,
      if (d.issuedOn != null) unitDate(d.issuedOn),
      statusLabel(l, d.status),
    ].join(' · ');
    return CheckboxListTile(
      key: ValueKey('upload-${d.id}'),
      controlAffinity: ListTileControlAffinity.leading,
      title: Text(d.summary, maxLines: 2, overflow: TextOverflow.ellipsis),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(line),
          if (note != null) Text(note, style: TextStyle(color: color)),
          if (i.clipped && i.state.selectable) Text(l.upClipped, style: TextStyle(color: p.warning)),
        ],
      ),
      value: _selected.contains(d.id),
      onChanged: _busy || !i.state.selectable
          ? null
          : (v) => setState(() => v ?? false ? _selected.add(d.id) : _selected.remove(d.id)),
    );
  }
}
