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
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../utils/vi_text.dart';
import '../documents/document_labels.dart';
import 'unit_documents.dart' show unitDate;
import 'unit_status.dart' show unitRejectReason;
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

  /// Lần gửi trước bị máy chủ từ chối: không chọn sẵn, gửi lại được.
  rejected,

  /// Có dấu hiệu văn bản mật: không bao giờ gửi.
  confidential;

  bool get selectable => this == ready || this == duplicate || this == rejected;
}

/// Số văn bản đưa lên một lần mà từ đó phải báo trước là gửi trong nhiều ngày: máy chủ nhận tối đa 3.000 thay đổi mỗi ngày từ một máy
/// (`TRAN_LENH`, ADR-0026), chừa phần cho việc trong ngày.
const uploadSlowFrom = 2500;

@visibleForTesting
String uploadConfirmBody(AppLocalizations l, String unit, int count) =>
    count > uploadSlowFrom ? '${l.upConfirmBody(unit)}\n\n${l.upConfirmSlow}' : l.upConfirmBody(unit);

@immutable
final class UploadItem {
  const UploadItem({
    required this.doc,
    required this.data,
    required this.state,
    required this.clipped,
    this.rejections = const [],
    this.twin = false,
  });

  final DocumentDto doc;

  /// `du_lieu` của lệnh `tao_van_ban` (chưa gồm phần theo vai trò - [UnitPermissions.createExtras]).
  final Map<String, Object?> data;
  final UploadState state;

  /// Trích yếu hoặc ghi chú vượt trần máy chủ nên bị cắt.
  final bool clipped;

  /// Lệnh tạo cũ của văn bản này bị từ chối (bỏ đi khi gửi lại).
  final List<UnitRejection> rejections;

  /// Trùng số ký hiệu và ngày với văn bản khác (hiện kèm cả khi trạng thái chính là "bị từ chối").
  final bool twin;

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

/// Ngày máy chủ nhận (`laNgay`: năm 1900-2200); lõi trên máy nhận rộng hơn.
bool _serverDate(String? d) => d == null || (d.compareTo('1900') >= 0 && d.compareTo('2201') < 0);

/// Trường sổ của lệnh tạo. Người xử lý, bộ phận, hạn... ở chế độ Trên máy là chữ tự do, không ghép chắc chắn được với tài khoản đơn vị ⇒
/// ghi vào ghi chú sổ, không tự giao việc.
(Map<String, Object?>, bool) uploadData(AppLocalizations l, DocumentDto d) {
  final (summary, c1) = _clip(d.summary, 2000);
  final old = [
    if (!_serverDate(d.issuedOn)) (l.docsColIssuedOn, unitDate(d.issuedOn)),
    if (!_serverDate(d.receivedOn)) (l.docsColReceivedOn, unitDate(d.receivedOn)),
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
    'ngay_ban_hanh': _serverDate(d.issuedOn) ? d.issuedOn : null,
    'ngay_den': _serverDate(d.receivedOn) ? d.receivedOn : null,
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
  final secret = await _confidential(local, docs);
  final rejected = <String, List<UnitRejection>>{};
  for (final r in unit.rejections) {
    if (r.action == 'tao_van_ban' && r.id != null) (rejected[r.id!] ??= []).add(r);
  }
  final onUnit = {for (final d in unit.docs) d.id: d};
  final keys = {for (final d in unit.live) ?uploadKey(incoming: d.incoming, number: d.number, issuedOn: d.issuedOn)};
  final out = <UploadItem>[];
  for (final (i, d) in docs.indexed) {
    final there = onUnit[d.id];
    final open = there == null && !secret.contains(d.id);
    final k = open
        ? uploadKey(incoming: d.direction == DocDirection.incoming, number: d.number, issuedOn: d.issuedOn)
        : null;
    // Giữ chỗ số ký hiệu cả khi lần trước bị từ chối: bản nhập lặp phía dưới vẫn là nghi trùng.
    final twin = k != null && !keys.add(k);
    out.add(
      UploadItem(
        doc: d,
        data: data[i].$1,
        clipped: data[i].$2,
        rejections: rejected[d.id] ?? const [],
        twin: twin,
        state: there != null
            ? (there.item.localOnly ? UploadState.waiting : UploadState.onUnit)
            : !open
            ? UploadState.confidential
            : rejected.containsKey(d.id)
            ? UploadState.rejected
            : twin
            ? UploadState.duplicate
            : UploadState.ready,
      ),
    );
  }
  return out;
}

/// Mã các văn bản có dấu hiệu mật. Xét NGUYÊN VĂN mọi trường chữ trên máy (không phải bản đã cắt theo trần máy chủ - dấu hiệu nằm ở phần
/// bị cắt thì máy chủ cũng không thấy) và tên tệp đính kèm.
Future<Set<String>> _confidential(DocumentRepository local, List<DocumentDto> docs) async {
  final counts = await local.attachmentCounts([for (final d in docs) d.id]);
  final texts = <String>[];
  for (final d in docs) {
    texts.add(
      [
        d.number,
        d.issuer,
        d.summary,
        d.assignee,
        d.department,
        d.leader,
        d.coDepartments,
        d.expectedOutput,
        d.remark, //
        if ((counts[d.id] ?? 0) > 0)
          for (final a in await local.attachments(d.id)) a.name,
      ].join('\n'),
    );
  }
  final marks = await local.looksConfidential(texts);
  return {
    for (final (i, d) in docs.indexed)
      if (marks[i]) d.id,
  };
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

/// Tệp ở máy của văn bản đã có trên đơn vị mà đơn vị chưa có (so nội dung bằng SHA-256, gồm cả tệp đang chờ gửi hoặc bị từ chối).
/// `blocked`: số tệp không mời gửi vì văn bản trên máy hoặc tên tệp của nó có dấu hiệu mật (có thể vừa sửa sau khi đưa lên).
Future<({List<AttachmentDto> files, int blocked})> missingFiles(
  DocumentRepository local,
  UnitRepository repo,
  UnitSnapshot unit,
) async {
  final docs = [
    for (final d in unit.docs)
      if (UnitPermissions.canAddFile(unit.me, d)) d,
  ];
  final counts = await local.attachmentCounts([for (final d in docs) d.id]);
  // Đọc thẳng hàng gửi, không dùng ảnh chụp: tệp vừa xếp phải tính ngay.
  final outgoing = await repo.pendingFiles();
  final out = <AttachmentDto>[];
  for (final d in docs) {
    if ((counts[d.id] ?? 0) == 0) continue;
    final there = {
      for (final f in await repo.files(d.id)) f.file.sha256,
      for (final f in outgoing)
        if (f.document == d.id) f.sha256,
    };
    for (final a in await local.attachments(d.id)) {
      if (there.add(a.sha256)) out.add(a);
    }
  }
  final current = <DocumentDto>[];
  for (final id in {for (final a in out) a.documentId}) {
    try {
      current.add(await local.get(id));
    } on Object {
      // Văn bản vừa bị xoá (hoặc không đọc được để xét dấu hiệu mật) ⇒ không mời gửi tệp của nó.
      out.removeWhere((a) => a.documentId == id);
    }
  }
  final secret = await _confidential(local, current);
  final files = [
    for (final a in out)
      if (!secret.contains(a.documentId)) a,
  ];
  return (files: files, blocked: out.length - files.length);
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
  int _blockedFiles = 0;
  Object? _error;
  final _selected = <String>{};

  /// Đã chọn sẵn văn bản đang làm (một lần, để không chọn lại thứ người dùng vừa bỏ).
  bool _preselected = false;
  bool _busy = false;
  Future<void>? _planning;
  bool _again = false;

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
      unawaited(_plan());
    }
    setState(() {});
  }

  /// Tính lại danh sách; gọi chồng ⇒ chạy thêm đúng một lượt sau lượt đang chạy (đọc cả sổ, không chạy song song).
  Future<void> _plan() {
    if (_planning case final p?) {
      _again = true;
      return p;
    }
    return _planning = _planLoop();
  }

  Future<void> _planLoop() async {
    // `_planOnce` có thể xong ngay (chưa có ảnh chụp) ⇒ nhường một nhịp để `_plan` gán `_planning` trước khi bỏ ở dưới.
    await null;
    try {
      do {
        _again = false;
        await _planOnce();
      } while (_again && mounted);
    } finally {
      // Bỏ ngay trong cùng nhịp với lần kiểm `_again` cuối: không khe nào để một lần gọi bị bỏ sót.
      _planning = null;
    }
  }

  /// Danh sách đã phản ánh mọi lệnh/tệp vừa xếp.
  Future<void> _settle() async {
    await _unit.settled();
    if (mounted) await _plan();
  }

  Future<void> _planOnce() async {
    final s = _seen;
    if (s == null || !mounted) return;
    final l = AppLocalizations.of(context);
    final local = AppScope.of(context).documents;
    try {
      if (!UnitPermissions.canCreate(s.role)) return;
      final items = await planUpload(l, local, s);
      final files = await missingFiles(local, widget.repo, s);
      if (!mounted) return;
      setState(() {
        _items = items;
        _files = files.files;
        _blockedFiles = files.blocked;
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
      if (mounted) setState(() => _error = e);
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
      builder: (c) => AppDialog(
        title: Text(l.upConfirmTitle(n)),
        content: SizedBox(width: 440, child: Text(uploadConfirmBody(l, s.unitName, n))),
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
    var left = 0;
    Object? first;
    try {
      // Tính lại ngay trước khi gửi: hộp hỏi mở lâu, đơn vị có thể vừa có văn bản đó.
      await _unit.settled();
      final now = _unit.snapshot ?? s;
      if (!mounted) return;
      final items = await planUpload(l, AppScope.of(context).documents, now);
      for (final i in items) {
        if (!_selected.contains(i.doc.id) || !i.state.selectable) continue;
        try {
          await widget.repo.send(
            'tao_van_ban',
            id: i.doc.id,
            data: {...i.data, ...UnitPermissions.createExtras(now.me)},
          );
          sent++;
        } on ApiError catch (e) {
          // Một văn bản không xếp được không chặn văn bản khác.
          first ??= e;
          left++;
          continue;
        }
        try {
          for (final r in i.rejections) {
            await widget.repo.discard(r.key);
          }
        } on ApiError {
          // Lệnh hỏng cũ chưa bỏ được: vẫn nằm ở danh sách việc bị từ chối, người dùng bỏ ở đó; văn bản này đã xếp xong.
        }
      }
      if (!mounted) return;
      if (first == null) {
        showInfo(context, l.upQueued(sent));
      } else {
        showWarning(context, l.upPartial(sent, left, describeError(l, first)));
      }
    } on Object catch (e) {
      _fail(e);
    } finally {
      // Nút chỉ sáng lại khi danh sách đã thấy các lệnh vừa xếp.
      await _settle();
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendFiles(UnitSnapshot s) async {
    if (_busy) return;
    final l = AppLocalizations.of(context);
    final scope = AppScope.of(context);
    final names = {for (final i in _items ?? const <UploadItem>[]) i.doc.id: i.doc};
    final chosen = await showDialog<Set<String>>(
      context: context,
      builder: (_) => _FilesDialog(files: _files, docs: names),
    );
    if (chosen == null || chosen.isEmpty || !mounted || _busy) return;
    setState(() => _busy = true);
    var total = chosen.length;
    var added = 0;
    Object? first;
    try {
      // Tính lại: trong lúc hộp mở, tệp có thể đã lên bằng đường khác.
      await _unit.settled();
      final files = [
        for (final a in (await missingFiles(scope.documents, widget.repo, _unit.snapshot ?? s)).files)
          if (chosen.contains(a.id)) a,
      ];
      total = files.length;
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
      await _settle();
      if (mounted) setState(() => _busy = false);
    }
    if (!mounted) return;
    if (added < total) {
      final why = switch (first) {
        null => l.upFilesLocked,
        StateError() => l.uwModeStopped,
        final e => describeError(l, e),
      };
      showWarning(context, l.upFilesPartial(added, total - added, why));
    } else if (added > 0) {
      showInfo(context, l.upFilesQueued(added));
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
            Expanded(
              child: HeaderList(
                header: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(TsSpace.s4, TsSpace.s4, TsSpace.s4, TsSpace.s2),
                      child: Text([l.upIntro(s.unitName), if (s.me.oversees.isNotEmpty) l.upLimitedScope].join('\n')),
                    ),
                    if (_files.isNotEmpty)
                      ListTile(
                        key: const ValueKey('upload-files'),
                        leading: const Icon(Icons.attach_file),
                        title: Text(l.upFilesTitle(_files.length, {for (final f in _files) f.documentId}.length)),
                        subtitle: Text(l.upFilesHelp),
                        trailing: OutlinedButton(
                          key: const ValueKey('upload-files-send'),
                          onPressed: _busy ? null : () => unawaited(_sendFiles(s)),
                          child: Text(l.upFilesPick),
                        ),
                      ),
                    if (_blockedFiles > 0)
                      ListTile(
                        key: const ValueKey('upload-files-blocked'),
                        leading: Icon(Icons.gpp_maybe_outlined, color: context.palette.danger),
                        title: Text(l.upFilesBlocked(_blockedFiles)),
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
                  ],
                ),
                body: ListView.builder(
                  itemCount: items.length,
                  itemBuilder: (context, i) => _row(context, l, items[i]),
                ),
              ),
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
      UploadState.rejected => (
        l.upRejected(switch (i.rejections.first.code) {
          'du_lieu_sai' => l.upRejectedKnown,
          final code => unitRejectReason(l, code),
        }),
        p.warning,
      ),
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
          if (i.twin && i.state == UploadState.rejected) Text(l.upDuplicate, style: TextStyle(color: p.warning)),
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

/// Danh sách tệp sắp rời máy: người dùng thấy tên từng tệp, bỏ chọn được, đọc lời nhắc văn bản mật.
class _FilesDialog extends StatefulWidget {
  const _FilesDialog({required this.files, required this.docs});

  final List<AttachmentDto> files;
  final Map<String, DocumentDto> docs;

  @override
  State<_FilesDialog> createState() => _FilesDialogState();
}

class _FilesDialogState extends State<_FilesDialog> {
  late final _chosen = {for (final f in widget.files) f.id};

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      title: Text(l.upFilesDialogTitle),
      content: SizedBox(
        width: 560,
        height: (MediaQuery.sizeOf(context).height * 0.6).clamp(200.0, 480.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.uwFileWarnBody),
            const SizedBox(height: TsSpace.s2),
            Text(l.upFilesDialogHelp),
            const SizedBox(height: TsSpace.s2),
            Expanded(
              child: ListView.builder(
                itemCount: widget.files.length,
                itemBuilder: (context, i) {
                  final f = widget.files[i];
                  return CheckboxListTile(
                    key: ValueKey('upload-file-${f.id}'),
                    controlAffinity: ListTileControlAffinity.leading,
                    contentPadding: EdgeInsets.zero,
                    title: Text(f.name, maxLines: 2, overflow: TextOverflow.ellipsis),
                    subtitle: Text(
                      widget.docs[f.documentId]?.summary ?? '',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    value: _chosen.contains(f.id),
                    onChanged: (v) => setState(() => v ?? false ? _chosen.add(f.id) : _chosen.remove(f.id)),
                  );
                },
              ),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(
          key: const ValueKey('upload-files-confirm'),
          onPressed: _chosen.isEmpty ? null : () => Navigator.of(context).pop(_chosen),
          child: Text(l.upFilesSend(_chosen.length)),
        ),
      ],
    );
  }
}
