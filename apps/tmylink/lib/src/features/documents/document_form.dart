import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart' show ApiError;
import '../../data/document_repository.dart';
import '../../services/attachment_files.dart';
import '../../services/unsaved_work.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'document_attachments.dart';
import 'document_labels.dart';

/// Độ dài tối đa - khớp lõi (`model.rs`: SHORT 100, NAME 200, LONG 4000).
abstract final class DocLimits {
  static const number = 100;
  static const name = 200;
  static const summary = 4000;
}

/// Ô nháp của biểu mẫu văn bản trong kho (`DocumentRepository.putDraft`).
const documentFormDraftSlot = 'document_form';

/// Nội dung biểu mẫu văn bản đang sửa dở, ghi trước khi app tự cập nhật (`APP_INTEGRITY.md` 2.7 bước 4) và mở lại sau
/// đó. Ngày giữ nguyên chữ người dùng gõ (kể cả chưa hợp lệ) - mở lại đúng như lúc dừng.
final class DocumentDraft {
  const DocumentDraft({
    this.id,
    required this.direction,
    required this.status,
    required this.priority,
    required this.texts,
  });

  /// Phiên bản định dạng nháp (đổi trường ⇒ tăng; bản lạ ⇒ bỏ nháp). v2 (lược đồ v6, ADR-0016): `priority` là độ khẩn
  /// Thường/Khẩn/Hoả tốc; nháp v1 do bản cũ ghi trước khi cập nhật mang nghĩa Thường/Cao/Khẩn ⇒ 2 đổi về 1 như migration 0006.
  static const version = 2;

  /// Tên các ô chữ (khớp khoá `doc-<tên>` của biểu mẫu).
  /// Thêm ô mới KHÔNG cần tăng [version]: [fromJson] bỏ qua ô thiếu, nên nháp do bản cũ ghi trước khi cập nhật vẫn mở lại được.
  static const fields = [
    'number',
    'issuer',
    'summary',
    'assignee',
    'department',
    'issued',
    'received',
    'due',
    'done',
    'leader',
    'co_departments',
    'expected_output',
    'remark',
  ];

  /// Id văn bản đang sửa; `null` = đang thêm mới.
  final String? id;
  final DocDirection direction;
  final DocStatus status;
  final int priority;
  final Map<String, String> texts;

  String toJson() => jsonEncode({
    'v': version,
    'id': id,
    'direction': direction.name,
    'status': status.name,
    'priority': priority,
    'texts': texts,
  });

  /// Nháp hỏng/lạ ⇒ `null` (bỏ qua, không làm hỏng lần mở app).
  static DocumentDraft? fromJson(String raw) {
    try {
      final m = jsonDecode(raw);
      if (m is! Map<String, Object?>) return null;
      final v = m['v'];
      if (v != version && v != 1) return null;
      final texts = m['texts'];
      if (texts is! Map<String, Object?>) return null;
      final id = m['id'];
      final priority = m['priority'];
      return DocumentDraft(
        id: id is String ? id : null,
        direction: DocDirection.values.byName(m['direction']! as String),
        status: DocStatus.values.byName(m['status']! as String),
        priority: priority is int && priority >= 0 && priority <= 2 ? (v == 1 && priority == 2 ? 1 : priority) : 0,
        texts: {
          for (final f in fields)
            if (texts[f] case final String v) f: v,
        },
      );
    } on Object {
      return null;
    }
  }
}

/// Kết quả lưu biểu mẫu: bản ghi + số tệp chờ không đính kèm được (văn bản vẫn đã lưu).
typedef DocumentSaved = ({DocumentDto doc, int failedFiles});

/// Báo kết quả lưu: "Đã lưu" hoặc cảnh báo khi có tệp không đính kèm được (một thông báo - cái sau không đè cái trước).
void showDocumentSaved(BuildContext context, DocumentSaved r) {
  final l = AppLocalizations.of(context);
  if (r.failedFiles > 0) {
    showWarning(context, l.attachmentsSomeFailed(r.failedFiles));
  } else {
    showInfo(context, l.docsSaved);
  }
}

/// Mở biểu mẫu thêm (khi [existing] `null`) hoặc sửa văn bản. Trả về kết quả lưu, `null` khi huỷ. [draft] (mở lại
/// sau cập nhật) đè nội dung ban đầu.
Future<DocumentSaved?> showDocumentForm(
  BuildContext context, {
  DocumentDto? existing,
  DocDirection? direction,
  DocumentDraft? draft,
}) {
  final narrow = MediaQuery.sizeOf(context).width < 600;
  final form = DocumentForm(
    existing: existing,
    direction: draft?.direction ?? direction ?? existing?.direction ?? DocDirection.incoming,
    draft: draft,
  );
  return showDialog<DocumentSaved>(
    context: context,
    barrierDismissible: false,
    builder: (_) => narrow
        ? Dialog.fullscreen(child: form)
        : Dialog(
            child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 720, maxHeight: 820), child: form),
          ),
  );
}

class DocumentForm extends StatefulWidget {
  const DocumentForm({super.key, this.existing, required this.direction, this.draft});
  final DocumentDto? existing;
  final DocDirection direction;

  /// Nội dung sửa dở trước khi app cập nhật (đè [existing]); hiện dải báo "chưa được lưu".
  final DocumentDraft? draft;

  @override
  State<DocumentForm> createState() => _DocumentFormState();
}

class _DocumentFormState extends State<DocumentForm> {
  final _form = GlobalKey<FormState>();
  late DocDirection _direction;
  late DocStatus _status;
  late int _priority;
  late final _number = _controller('number', widget.existing?.number);
  late final _issuer = _controller('issuer', widget.existing?.issuer);
  late final _summary = _controller('summary', widget.existing?.summary);
  late final _assignee = _controller('assignee', widget.existing?.assignee);
  late final _department = _controller('department', widget.existing?.department);
  late final _leader = _controller('leader', widget.existing?.leader);
  late final _coDepartments = _controller('co_departments', widget.existing?.coDepartments);
  late final _expectedOutput = _controller('expected_output', widget.existing?.expectedOutput);
  late final _remark = _controller('remark', widget.existing?.remark);
  late final _issued = _controller('issued', displayDate(widget.existing?.issuedOn));
  late final _received = _controller('received', displayDate(widget.existing?.receivedOn));
  late final _due = _controller('due', displayDate(widget.existing?.dueOn));
  late final _done = _controller('done', displayDate(widget.existing?.doneOn));

  TextEditingController _controller(String field, String? saved) =>
      TextEditingController(text: widget.draft?.texts[field] ?? saved);

  Map<String, TextEditingController> get _texts => {
    'number': _number,
    'issuer': _issuer,
    'summary': _summary,
    'assignee': _assignee,
    'department': _department,
    'leader': _leader,
    'co_departments': _coDepartments,
    'expected_output': _expectedOutput,
    'remark': _remark,
    'issued': _issued,
    'received': _received,
    'due': _due,
    'done': _done,
  };

  /// Nội dung lúc mở ⇒ so để biết có sửa dở không (không có gì đổi thì không ghi nháp).
  late final String _initial;
  UnsavedWork? _unsaved;
  DocumentRepository? _repo;

  /// Lỗi lõi trả về theo tên trường (`record.invalid` + `field`) - hiện ngay dưới đúng ô.
  final _serverErrors = <String, String>{};
  bool _saving = false;

  /// Tệp chọn khi thêm văn bản mới - ghi sau khi văn bản được tạo (ADR-0016).
  final _pendingFiles = <PickedAttachment>[];

  @override
  void initState() {
    super.initState();
    _direction = widget.direction;
    _status = widget.draft?.status ?? widget.existing?.status ?? DocStatus.new_;
    _priority = widget.draft?.priority ?? widget.existing?.priority ?? 0;
    // Mở lại từ nháp ⇒ coi như đang sửa dở (cập nhật tiếp lần nữa vẫn giữ).
    _initial = widget.draft == null ? _snapshot().toJson() : '';
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final scope = AppScope.maybeOf(context);
    if (_unsaved == null && scope != null) {
      _repo = scope.documents;
      _unsaved = scope.unsaved..register(this, save: _saveDraft, discard: _discardDraft);
    }
  }

  DocumentDraft _snapshot() => DocumentDraft(
    id: widget.existing?.id,
    direction: _direction,
    status: _status,
    priority: _priority,
    texts: {for (final e in _texts.entries) e.key: e.value.text},
  );

  /// Ghi nháp khi có sửa dở (modal cập nhật gọi ngay trước khi chạy bộ cài).
  Future<void> _saveDraft() async {
    final now = _snapshot().toJson();
    if (now == _initial) return;
    await _repo!.putDraft(documentFormDraftSlot, now);
  }

  Future<void> _discardDraft() => _repo!.clearDraft(documentFormDraftSlot);

  @override
  void dispose() {
    _unsaved?.unregister(this);
    for (final c in _texts.values) {
      c.dispose();
    }
    super.dispose();
  }

  String? _civil(TextEditingController c) {
    try {
      return civilFromDisplay(c.text);
    } on FormatException {
      return null;
    }
  }

  String? Function(String?) _text(AppLocalizations l, String field, int max, {bool required = false}) => (v) {
    final t = (v ?? '').trim();
    if (required && t.isEmpty) return l.formRequired;
    if (t.runes.length > max) return l.formTooLong(max);
    return _serverErrors[field];
  };

  String? Function(String?) _date(AppLocalizations l, String field, {bool afterIssued = true}) => (v) {
    String? civil;
    try {
      civil = civilFromDisplay(v ?? '');
    } on FormatException {
      return l.formDateInvalid;
    }
    final issued = _civil(_issued);
    if (afterIssued && civil != null && issued != null && civil.compareTo(issued) < 0) return l.formDateBeforeIssued;
    return _serverErrors[field];
  };

  Future<void> _save() async {
    if (_saving) return;
    _serverErrors.clear();
    if (!_form.currentState!.validate()) return;
    final scope = AppScope.of(context);
    final today = civilDate(scope.platform.now());
    final input = DocumentInput(
      direction: _direction,
      number: _number.text,
      issuedOn: _civil(_issued),
      receivedOn: _civil(_received),
      issuer: _issuer.text,
      summary: _summary.text,
      assignee: _assignee.text,
      department: _department.text,
      dueOn: _civil(_due),
      status: _status,
      priority: _priority,
      // Đánh dấu xong mà chưa ghi ngày ⇒ hôm nay (giờ địa phương).
      doneOn: _status == DocStatus.done ? (_civil(_done) ?? today) : null,
      leader: _leader.text,
      coDepartments: _coDepartments.text,
      expectedOutput: _expectedOutput.text,
      remark: _remark.text,
    );
    setState(() => _saving = true);
    try {
      final repo = scope.documents;
      final saved = widget.existing == null ? await repo.create(input) : await repo.update(widget.existing!.id, input);
      final failed = _pendingFiles.isEmpty ? 0 : await uploadPending(repo, saved.id, _pendingFiles);
      scope.documentChanges.bump();
      if (!mounted) return;
      Navigator.of(context).pop((doc: saved, failedFiles: failed));
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      final l = AppLocalizations.of(context);
      if (e.code == 'record.invalid' && e.field != null) {
        _serverErrors[e.field!] = switch (e.field!) {
          'summary' => l.formRequired,
          'received_on' || 'due_on' || 'done_on' => l.formDateBeforeIssued,
          'issued_on' => l.formDateInvalid,
          _ => describeError(l, e),
        };
        _form.currentState!.validate();
      } else {
        showError(context, e);
      }
    } on Object catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final wide = MediaQuery.sizeOf(context).width >= 600;
    Widget pair(Widget a, Widget b) => wide
        ? Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(child: a),
              const SizedBox(width: TsSpace.s4),
              Expanded(child: b),
            ],
          )
        : Column(
            children: [
              a,
              const SizedBox(height: TsSpace.s4),
              b,
            ],
          );
    TextFormField field(
      String key,
      TextEditingController c,
      String label,
      String? Function(String?) validator, {
      int maxLines = 1,
      int? maxLength,
    }) => TextFormField(
      key: ValueKey('doc-$key'),
      controller: c,
      maxLines: maxLines,
      minLines: 1,
      maxLength: maxLength,
      textInputAction: maxLines > 1 ? TextInputAction.newline : TextInputAction.next,
      decoration: InputDecoration(labelText: label, counterText: maxLength == null ? null : ''),
      validator: validator,
    );
    Widget date(String key, TextEditingController c, String label, String? Function(String?) validator) => _DateField(
      fieldKey: ValueKey('doc-$key'),
      controller: c,
      label: label,
      validator: validator,
      today: AppScope.of(context).platform.now(),
    );

    final title = widget.existing == null ? l.docsAdd : l.docsEdit;
    return Form(
      key: _form,
      autovalidateMode: AutovalidateMode.onUserInteraction,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(TsSpace.s6, TsSpace.s4, TsSpace.s2, TsSpace.s2),
            child: Row(
              children: [
                Expanded(
                  child: Semantics(header: true, child: Text(title, style: t.titleLarge)),
                ),
                IconButton(
                  tooltip: l.actionCancel,
                  onPressed: _saving ? null : () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
          ),
          Flexible(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: TsSpace.s6, vertical: TsSpace.s2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Cảnh báo cố định (PLAN P5, THREAT_MODEL T12): app không phải nơi lưu văn bản mật.
                  Container(
                    key: const ValueKey('doc-secret-warning'),
                    padding: const EdgeInsets.all(TsSpace.s3),
                    decoration: BoxDecoration(
                      color: p.warning.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(TsRadius.md),
                      border: Border.all(color: p.warning),
                    ),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Icon(Icons.warning_amber_outlined, color: p.warning),
                        const SizedBox(width: TsSpace.s2),
                        Expanded(child: Text(l.docsSecretWarning, style: t.bodyMedium)),
                      ],
                    ),
                  ),
                  if (widget.draft != null) ...[
                    const SizedBox(height: TsSpace.s3),
                    Semantics(
                      liveRegion: true,
                      child: Container(
                        key: const ValueKey('doc-draft-restored'),
                        padding: const EdgeInsets.all(TsSpace.s3),
                        decoration: BoxDecoration(
                          color: p.info.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(TsRadius.md),
                          border: Border.all(color: p.info),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(Icons.restore, color: p.info),
                            const SizedBox(width: TsSpace.s2),
                            Expanded(child: Text(l.docsDraftRestored, style: t.bodyMedium)),
                          ],
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: TsSpace.s4),
                  Text(l.docsDirection, style: t.labelLarge),
                  const SizedBox(height: TsSpace.s2),
                  SegmentedButton<DocDirection>(
                    key: const ValueKey('doc-direction'),
                    segments: [
                      ButtonSegment(value: DocDirection.incoming, label: Text(l.docsTabIncoming)),
                      ButtonSegment(value: DocDirection.outgoing, label: Text(l.docsTabOutgoing)),
                    ],
                    selected: {_direction},
                    onSelectionChanged: (v) => setState(() => _direction = v.first),
                  ),
                  const SizedBox(height: TsSpace.s4),
                  pair(
                    field(
                      'number',
                      _number,
                      l.docsColNumber,
                      _text(l, 'number', DocLimits.number),
                      maxLength: DocLimits.number,
                    ),
                    date('issued', _issued, l.docsColIssuedOn, _date(l, 'issued_on', afterIssued: false)),
                  ),
                  const SizedBox(height: TsSpace.s4),
                  pair(
                    field(
                      'issuer',
                      _issuer,
                      _direction == DocDirection.incoming ? l.docsColIssuer : l.docsColRecipient,
                      _text(l, 'issuer', DocLimits.name),
                      maxLength: DocLimits.name,
                    ),
                    date('received', _received, l.docsColReceivedOn, _date(l, 'received_on')),
                  ),
                  const SizedBox(height: TsSpace.s4),
                  field(
                    'summary',
                    _summary,
                    '${l.docsColSummary} *',
                    _text(l, 'summary', DocLimits.summary, required: true),
                    maxLines: 4,
                    maxLength: DocLimits.summary,
                  ),
                  const SizedBox(height: TsSpace.s4),
                  pair(
                    field(
                      'leader',
                      _leader,
                      l.docsColLeader,
                      _text(l, 'leader', DocLimits.name),
                      maxLength: DocLimits.name,
                    ),
                    field(
                      'co_departments',
                      _coDepartments,
                      l.docsColCoDepartments,
                      _text(l, 'co_departments', DocLimits.summary),
                      maxLength: DocLimits.summary,
                    ),
                  ),
                  const SizedBox(height: TsSpace.s4),
                  pair(
                    field(
                      'assignee',
                      _assignee,
                      l.docsColAssignee,
                      _text(l, 'assignee', DocLimits.name),
                      maxLength: DocLimits.name,
                    ),
                    field(
                      'department',
                      _department,
                      l.docsColDepartment,
                      _text(l, 'department', DocLimits.name),
                      maxLength: DocLimits.name,
                    ),
                  ),
                  const SizedBox(height: TsSpace.s4),
                  pair(
                    date('due', _due, l.docsColDueOn, _date(l, 'due_on')),
                    DropdownButtonFormField<int>(
                      key: const ValueKey('doc-priority'),
                      style: t.bodyLarge,
                      initialValue: _priority,
                      decoration: InputDecoration(labelText: l.docsColUrgency),
                      items: [
                        for (final v in const [0, 1, 2]) DropdownMenuItem(value: v, child: Text(urgencyLabel(l, v))),
                      ],
                      onChanged: (v) => setState(() => _priority = v ?? 0),
                    ),
                  ),
                  const SizedBox(height: TsSpace.s4),
                  pair(
                    DropdownButtonFormField<DocStatus>(
                      key: const ValueKey('doc-status'),
                      style: t.bodyLarge,
                      initialValue: _status,
                      decoration: InputDecoration(labelText: l.docsColStatus),
                      items: [
                        for (final s in DocStatus.values) DropdownMenuItem(value: s, child: Text(statusLabel(l, s))),
                      ],
                      onChanged: (v) => setState(() => _status = v ?? DocStatus.new_),
                    ),
                    _status == DocStatus.done
                        ? date('done', _done, l.docsColDoneOn, _date(l, 'done_on'))
                        : const SizedBox.shrink(),
                  ),
                  const SizedBox(height: TsSpace.s4),
                  field(
                    'expected_output',
                    _expectedOutput,
                    l.docsColExpectedOutput,
                    _text(l, 'expected_output', DocLimits.summary),
                    maxLength: DocLimits.summary,
                  ),
                  const SizedBox(height: TsSpace.s4),
                  field(
                    'remark',
                    _remark,
                    l.docsColRemark,
                    _text(l, 'remark', DocLimits.summary),
                    maxLines: 3,
                    maxLength: DocLimits.summary,
                  ),
                  const SizedBox(height: TsSpace.s4),
                  DocumentAttachments(
                    key: const ValueKey('doc-attachments'),
                    documentId: widget.existing?.id,
                    pending: _pendingFiles,
                  ),
                  const SizedBox(height: TsSpace.s4),
                ],
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(TsSpace.s6, TsSpace.s2, TsSpace.s6, TsSpace.s4),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton(onPressed: _saving ? null : () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
                const SizedBox(width: TsSpace.s2),
                FilledButton(
                  key: const ValueKey('doc-save'),
                  onPressed: _saving ? null : _save,
                  child: _saving
                      ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
                      : Text(l.actionSave),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Ô ngày gõ `dd/mm/yyyy` hoặc chọn từ lịch.
class _DateField extends StatelessWidget {
  const _DateField({
    required this.fieldKey,
    required this.controller,
    required this.label,
    required this.validator,
    required this.today,
  });
  final Key fieldKey;
  final TextEditingController controller;
  final String label;
  final String? Function(String?) validator;
  final DateTime today;

  Future<void> _pick(BuildContext context) async {
    DateTime? current;
    try {
      current = parseCivilDate(civilFromDisplay(controller.text));
    } on FormatException {
      current = null;
    }
    final picked = await showDatePicker(
      context: context,
      initialDate: current ?? today,
      firstDate: DateTime(1900),
      lastDate: DateTime(9999, 12, 31),
    );
    if (picked != null) controller.text = displayDate(civilDate(picked));
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return TextFormField(
      key: fieldKey,
      controller: controller,
      keyboardType: TextInputType.datetime,
      textInputAction: TextInputAction.next,
      decoration: InputDecoration(
        labelText: label,
        hintText: 'dd/mm/yyyy', // l10n-ok - mẫu định dạng ngày
        suffixIcon: IconButton(
          tooltip: l.formPickDate,
          icon: const Icon(Icons.calendar_today_outlined),
          onPressed: () => _pick(context),
        ),
      ),
      validator: validator,
    );
  }
}
