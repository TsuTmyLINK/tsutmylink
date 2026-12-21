import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../../services/table_files.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';

/// Số dòng lỗi hiện tối đa (phần còn lại gộp "... và N dòng khác").
const _maxIssuesShown = 100;

/// Số dòng xem trước hiện trong bảng.
const _previewRows = 10;

String fieldLabel(AppLocalizations l, DocField f) => switch (f) {
  DocField.direction => l.docsDirection,
  DocField.number => l.docsColNumber,
  DocField.issuedOn => l.docsColIssuedOn,
  DocField.receivedOn => l.docsColReceivedOn,
  DocField.issuer => l.importFieldIssuer,
  DocField.summary => l.docsColSummary,
  DocField.assignee => l.docsColAssignee,
  DocField.department => l.docsColDepartment,
  DocField.dueOn => l.docsColDueOn,
  DocField.status => l.docsColStatus,
  DocField.priority => l.docsColUrgency,
  DocField.doneOn => l.docsColDoneOn,
  DocField.leader => l.docsColLeader,
  DocField.coDepartments => l.docsColCoDepartments,
  DocField.expectedOutput => l.docsColExpectedOutput,
  DocField.remark => l.docsColRemark,
};

/// Tên trường lõi (`due_on`...) ⇒ nhãn.
String _fieldNameLabel(AppLocalizations l, String? name) {
  for (final f in DocField.values) {
    if (_coreName(f) == name) return fieldLabel(l, f);
  }
  return name ?? '';
}

String _coreName(DocField f) => switch (f) {
  DocField.direction => 'direction',
  DocField.number => 'number',
  DocField.issuedOn => 'issued_on',
  DocField.receivedOn => 'received_on',
  DocField.issuer => 'issuer',
  DocField.summary => 'summary',
  DocField.assignee => 'assignee',
  DocField.department => 'department',
  DocField.dueOn => 'due_on',
  DocField.status => 'status',
  DocField.priority => 'priority',
  DocField.doneOn => 'done_on',
  DocField.leader => 'leader',
  DocField.coDepartments => 'co_departments',
  DocField.expectedOutput => 'expected_output',
  DocField.remark => 'remark',
};

String issueText(AppLocalizations l, ImportIssue i) {
  final field = _fieldNameLabel(l, i.field);
  return switch (i.kind) {
    ImportIssueKind.empty => l.importIssueEmpty(field),
    ImportIssueKind.tooLong => l.importIssueTooLong(field, i.max ?? 0),
    ImportIssueKind.format => l.importIssueFormat(field),
    ImportIssueKind.outOfRange => l.importIssueOutOfRange(field),
    ImportIssueKind.confidential => l.importIssueConfidential,
    ImportIssueKind.duplicate => l.importIssueDuplicate,
  };
}

/// Luồng nhập: cảnh báo văn bản mật (luôn hiện) → chọn tệp → màn ghép cột/xem trước/kiểm → ghi. Trả số văn bản đã
/// nhập (`null` khi huỷ).
Future<int?> importDocuments(BuildContext context, {required DocDirection direction}) async {
  final l = AppLocalizations.of(context);
  final scope = AppScope.of(context);
  final go = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      key: const ValueKey('import-secret'),
      icon: Icon(Icons.warning_amber_outlined, color: ctx.palette.warning),
      title: Text(l.importSecretTitle),
      content: Text(l.importSecretBody),
      actions: [
        TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: Text(l.actionCancel)),
        FilledButton.icon(
          key: const ValueKey('import-pick'),
          onPressed: () => Navigator.of(ctx).pop(true),
          icon: const Icon(Icons.file_open_outlined),
          label: Text(l.importPickFile),
        ),
      ],
    ),
  );
  if (go != true || !context.mounted) return null;
  final DocumentImport draft;
  try {
    final bytes = await scope.platform.tableFiles.pick(typeLabel: l.importFileType);
    if (bytes == null) return null;
    draft = await scope.documents.openImport(bytes);
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
    return null;
  }
  if (!context.mounted) {
    draft.dispose();
    return null;
  }
  final narrow = MediaQuery.sizeOf(context).width < 720;
  final page = ImportDocumentsPage(draft: draft, direction: direction);
  final n = await showDialog<int>(
    context: context,
    barrierDismissible: false,
    builder: (_) => narrow
        ? Dialog.fullscreen(child: page)
        : Dialog(
            child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 960, maxHeight: 860), child: page),
          ),
  );
  draft.dispose();
  if (n != null && n > 0) scope.documentChanges.bump();
  return n;
}

class ImportDocumentsPage extends StatefulWidget {
  const ImportDocumentsPage({super.key, required this.draft, required this.direction});
  final DocumentImport draft;
  final DocDirection direction;

  @override
  State<ImportDocumentsPage> createState() => _ImportDocumentsPageState();
}

class _ImportDocumentsPageState extends State<ImportDocumentsPage> {
  late final List<DocField?> _mapping = [...widget.draft.preview.mapping];
  late DocDirection _direction = widget.direction;
  ImportCheck? _check;
  Object? _error;
  bool _checking = false;
  bool _saving = false;
  int _request = 0;

  ImportPreview get _p => widget.draft.preview;

  /// Trang tính được nhập (chỉ số trong `_p.sheets`). Mặc định mọi trang, trừ trang "Tổng hợp" khi còn trang khác - mẫu
  /// đơn vị có trang tổng hợp chép lại dòng của các trang cán bộ (gom từ GV1).
  late final Set<int> _sheets = _defaultSheets(_p.sheets);

  static Set<int> _defaultSheets(List<String> names) {
    final all = {for (var i = 0; i < names.length; i++) i};
    bool summary(String n) {
      final k = n.toLowerCase();
      return k.contains('tổng hợp') || k.contains('tong hop');
    }

    final kept = all.where((i) => !summary(names[i])).toSet();
    return kept.isEmpty ? all : kept;
  }

  List<int> get _picked => _p.sheets.length > 1 ? (_sheets.toList()..sort()) : const [];

  /// Số dòng dữ liệu của các trang được chọn (CSV/một trang: tổng của tệp).
  int get _pickedRows {
    if (_p.sheets.length <= 1 || _p.sheetRows.length != _p.sheets.length) return _p.rowCount;
    return _sheets.fold(0, (n, i) => n + _p.sheetRows[i]);
  }

  void _toggleSheet(int i, bool on) {
    if (!on && _sheets.length == 1) return;
    setState(() => on ? _sheets.add(i) : _sheets.remove(i));
    _recheck();
  }

  @override
  void initState() {
    super.initState();
    _recheck();
  }

  Future<void> _recheck() async {
    final id = ++_request;
    setState(() {
      _checking = true;
      _error = null;
    });
    try {
      final c = await widget.draft.check([..._mapping], _direction, sheets: _picked);
      if (!mounted || id != _request) return;
      setState(() {
        _check = c;
        _checking = false;
      });
    } on Object catch (e) {
      if (!mounted || id != _request) return;
      setState(() {
        _check = null;
        _error = e;
        _checking = false;
      });
    }
  }

  /// Một trường chỉ gán cho một cột: chọn trường đã dùng ở cột khác ⇒ cột kia về "bỏ qua".
  void _assign(int column, DocField? f) {
    setState(() {
      if (f != null) {
        for (var i = 0; i < _mapping.length; i++) {
          if (_mapping[i] == f) _mapping[i] = null;
        }
      }
      _mapping[column] = f;
    });
    _recheck();
  }

  Future<void> _commit() async {
    setState(() => _saving = true);
    try {
      final n = await widget.draft.commit([..._mapping], _direction, sheets: _picked);
      if (mounted) Navigator.of(context).pop(n);
    } on Object catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final valid = _check?.valid ?? 0;
    final kind = _p.kind == TableKind.xlsx ? 'XLSX' : 'CSV'; // l10n-ok - tên định dạng tệp
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(TsSpace.s6, TsSpace.s4, TsSpace.s2, TsSpace.s2),
          child: Row(
            children: [
              Expanded(
                child: Semantics(header: true, child: Text(l.importTitle, style: t.titleLarge)),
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
                _Banner(icon: Icons.warning_amber_outlined, color: p.warning, text: l.importSecretBody),
                const SizedBox(height: TsSpace.s3),
                Text(l.importFileInfo(kind, _pickedRows), key: const ValueKey('import-info'), style: t.bodyMedium),
                if (_p.sheets.length > 1) ...[
                  const SizedBox(height: TsSpace.s4),
                  Semantics(header: true, child: Text(l.importSheets, style: t.titleMedium)),
                  const SizedBox(height: TsSpace.s1),
                  Text(l.importSheetsHint, style: t.bodySmall?.copyWith(color: p.textSecondary)),
                  const SizedBox(height: TsSpace.s2),
                  Wrap(
                    spacing: TsSpace.s2,
                    runSpacing: TsSpace.s2,
                    children: [
                      for (var i = 0; i < _p.sheets.length; i++)
                        FilterChip(
                          key: ValueKey('import-sheet-$i'),
                          label: Text(l.importSheetChip(_p.sheets[i], i < _p.sheetRows.length ? _p.sheetRows[i] : 0)),
                          selected: _sheets.contains(i),
                          onSelected: _saving ? null : (on) => _toggleSheet(i, on),
                        ),
                    ],
                  ),
                ],
                const SizedBox(height: TsSpace.s4),
                Text(l.importDefaultDirection, style: t.labelLarge),
                const SizedBox(height: TsSpace.s2),
                Align(
                  alignment: Alignment.centerLeft,
                  child: SegmentedButton<DocDirection>(
                    key: const ValueKey('import-direction'),
                    showSelectedIcon: false,
                    segments: [
                      ButtonSegment(value: DocDirection.incoming, label: Text(l.docsTabIncoming)),
                      ButtonSegment(value: DocDirection.outgoing, label: Text(l.docsTabOutgoing)),
                    ],
                    selected: {_direction},
                    onSelectionChanged: (v) {
                      setState(() => _direction = v.first);
                      _recheck();
                    },
                  ),
                ),
                const SizedBox(height: TsSpace.s4),
                Semantics(header: true, child: Text(l.importMapping, style: t.titleMedium)),
                const SizedBox(height: TsSpace.s1),
                Text(l.importMappingHint, style: t.bodySmall?.copyWith(color: p.textSecondary)),
                const SizedBox(height: TsSpace.s2),
                for (var i = 0; i < _p.headers.length; i++) _mappingRow(context, l, i),
                const SizedBox(height: TsSpace.s4),
                Semantics(
                  header: true,
                  child: Text(l.importPreview(_p.sample.length.clamp(0, _previewRows)), style: t.titleMedium),
                ),
                const SizedBox(height: TsSpace.s2),
                _previewTable(context, l),
                const SizedBox(height: TsSpace.s4),
                _result(context, l),
              ],
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.all(TsSpace.s4),
          child: Wrap(
            alignment: WrapAlignment.end,
            spacing: TsSpace.s2,
            runSpacing: TsSpace.s2,
            children: [
              TextButton(onPressed: _saving ? null : () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
              FilledButton.icon(
                key: const ValueKey('import-commit'),
                onPressed: _saving || _checking || _check == null || valid == 0 ? null : _commit,
                icon: _saving
                    ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.upload_file_outlined),
                label: Text(l.importCommit(valid)),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _mappingRow(BuildContext context, AppLocalizations l, int i) {
    final header = _p.headers[i].isEmpty ? '#${i + 1}' : _p.headers[i]; // l10n-ok - số thứ tự cột không tiêu đề
    final sample = _p.sample.map((r) => r[i]).firstWhere((v) => v.isNotEmpty, orElse: () => '');
    return Padding(
      padding: const EdgeInsets.only(bottom: TsSpace.s3),
      child: Align(
        alignment: Alignment.centerLeft,
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560),
          child: DropdownButtonFormField<DocField?>(
            key: ValueKey('import-map-$i'),
            initialValue: _mapping[i],
            isExpanded: true,
            decoration: InputDecoration(
              labelText: header,
              helperText: sample.isEmpty ? null : l.importColumnSample(sample),
              helperMaxLines: 1,
            ),
            items: [
              DropdownMenuItem(value: null, child: Text(l.importSkipColumn)),
              for (final f in DocField.values) DropdownMenuItem(value: f, child: Text(fieldLabel(l, f))),
            ],
            onChanged: _saving ? null : (f) => _assign(i, f),
          ),
        ),
      ),
    );
  }

  Widget _previewTable(BuildContext context, AppLocalizations l) {
    final t = Theme.of(context).textTheme;
    final rows = _p.sample.take(_previewRows).toList();
    final shown = [
      for (var i = 0; i < _mapping.length; i++)
        if (_mapping[i] != null) i,
    ];
    return SingleChildScrollView(
      key: const ValueKey('import-preview'),
      scrollDirection: Axis.horizontal,
      child: DataTable(
        headingTextStyle: t.labelLarge,
        columns: [
          DataColumn(label: Text(l.importLineHeader)),
          for (final i in shown) DataColumn(label: Text(fieldLabel(l, _mapping[i]!))),
        ],
        rows: [
          for (var r = 0; r < rows.length; r++)
            DataRow(
              cells: [
                DataCell(Text('${_p.sampleLines[r]}')),
                for (final i in shown)
                  DataCell(
                    ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 280),
                      child: Text(rows[r][i], maxLines: 2, overflow: TextOverflow.ellipsis),
                    ),
                  ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _result(BuildContext context, AppLocalizations l) {
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    if (_checking && _check == null) {
      return Row(
        children: [
          const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)),
          const SizedBox(width: TsSpace.s2),
          Text(l.importChecking),
        ],
      );
    }
    if (_error case final e?) {
      return _Banner(
        key: const ValueKey('import-error'),
        icon: Icons.error_outline,
        color: p.danger,
        text: describeError(l, e),
      );
    }
    final c = _check;
    if (c == null) return const SizedBox.shrink();
    final issues = c.issues;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Banner(
          key: const ValueKey('import-summary'),
          icon: issues.isEmpty ? Icons.check_circle_outline : Icons.info_outline,
          color: issues.isEmpty ? p.success : p.info,
          text: l.importSummary(c.valid, issues.length),
        ),
        if (issues.isNotEmpty) ...[
          const SizedBox(height: TsSpace.s3),
          Semantics(header: true, child: Text(l.importIssues, style: t.titleSmall)),
          const SizedBox(height: TsSpace.s1),
          for (final i in issues.take(_maxIssuesShown))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 88,
                    // Tên trang tính lấy từ tệp (không tin cậy): số dòng luôn hiện đủ, tên cắt 2 dòng; trình đọc màn hình nghe nhãn đầy đủ.
                    child: Semantics(
                      label: i.sheet.isEmpty ? l.importLine(i.line) : l.importSheetLine(i.sheet, i.line),
                      excludeSemantics: true,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(l.importLine(i.line), style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                          if (i.sheet.isNotEmpty)
                            Text(i.sheet, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.bodySmall),
                        ],
                      ),
                    ),
                  ),
                  Expanded(child: Text(issueText(l, i), style: t.bodyMedium)),
                ],
              ),
            ),
          if (issues.length > _maxIssuesShown)
            Text(l.importMoreIssues(issues.length - _maxIssuesShown), style: t.bodyMedium),
        ],
      ],
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({super.key, required this.icon, required this.color, required this.text});
  final IconData icon;
  final Color color;
  final String text;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(TsSpace.s3),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(TsRadius.md),
      border: Border.all(color: color),
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(icon, color: color),
        const SizedBox(width: TsSpace.s2),
        Expanded(child: Text(text, style: Theme.of(context).textTheme.bodyMedium)),
      ],
    ),
  );
}

/// Xuất mọi văn bản khớp bộ lọc hiện tại (bỏ phân trang) ra CSV/XLSX qua hộp lưu của hệ điều hành.
Future<void> exportDocuments(BuildContext context, {required DocumentQuery query, required TableKind kind}) async {
  final l = AppLocalizations.of(context);
  final scope = AppScope.of(context);
  final today = civilDate(scope.platform.now());
  final dir = query.direction == DocDirection.outgoing ? 'di' : 'den'; // l10n-ok - tên tệp ASCII
  final ext = kind == TableKind.xlsx ? 'xlsx' : 'csv'; // l10n-ok - đuôi tệp
  try {
    final bytes = await scope.documents.export(query, kind);
    final saved = await scope.platform.tableFiles.save(
      suggestedName: 'so-van-ban-$dir-$today.$ext', // l10n-ok - tên tệp ASCII
      mimeType: kind == TableKind.xlsx ? xlsxMime : csvMime,
      bytes: bytes,
    );
    if (saved && context.mounted) showInfo(context, l.docsExported);
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  }
}

/// Xuất "Bảng theo dõi, đôn đốc thực hiện văn bản giao việc" đúng mẫu đơn vị: chọn kỳ (tháng/quý/năm) rồi lưu `.xlsx`.
Future<void> exportTracking(BuildContext context, {required DocumentQuery query}) async {
  final l = AppLocalizations.of(context);
  final scope = AppScope.of(context);
  final now = scope.platform.now();
  final picked = await showDialog<TrackingExport>(
    context: context,
    builder: (_) => _TrackingDialog(now: now),
  );
  if (picked == null || !context.mounted) return;
  try {
    final bytes = await scope.documents.exportTracking(query, picked);
    final saved = await scope.platform.tableFiles.save(
      suggestedName: 'bang-theo-doi-don-doc-${civilDate(now)}.xlsx', // l10n-ok - tên tệp ASCII
      mimeType: xlsxMime,
      bytes: bytes,
    );
    if (saved && context.mounted) showInfo(context, l.docsExported);
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  }
}

class _TrackingDialog extends StatefulWidget {
  const _TrackingDialog({required this.now});

  final DateTime now;

  @override
  State<_TrackingDialog> createState() => _TrackingDialogState();
}

class _TrackingDialogState extends State<_TrackingDialog> {
  late TrackingPeriodKind _kind = TrackingPeriodKind.month;
  late int _year = widget.now.year;
  late int _month = widget.now.month;
  late int _quarter = (widget.now.month - 1) ~/ 3 + 1;

  TrackingExport _result() => TrackingExport(
    period: _kind,
    year: _year,
    index: switch (_kind) {
      TrackingPeriodKind.month => _month,
      TrackingPeriodKind.quarter => _quarter,
      TrackingPeriodKind.year => 0,
    },
    today: civilDate(widget.now),
    // "Đến hạn ≤ N ngày" của bảng (gồm hôm nay) ⇒ lõi tô vàng hạn trong [hôm nay, hôm nay + N - 1].
    dueSoonDays: dueSoonDays - 1,
  );

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final years = [for (var y = widget.now.year - 2; y <= widget.now.year + 1; y++) y];
    Widget drop(String key, String label, int value, List<(int, String)> items, void Function(int) set) => SizedBox(
      width: 160,
      child: DropdownButtonFormField<int>(
        key: ValueKey(key),
        initialValue: value,
        decoration: InputDecoration(isDense: true, labelText: label),
        items: [for (final (v, t) in items) DropdownMenuItem(value: v, child: Text(t))],
        onChanged: (v) => setState(() => set(v ?? value)),
      ),
    );
    return AlertDialog(
      title: Text(l.trackingTitle),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(l.trackingPeriod),
          const SizedBox(height: TsSpace.s2),
          SegmentedButton<TrackingPeriodKind>(
            key: const ValueKey('tracking-kind'),
            showSelectedIcon: false,
            segments: [
              ButtonSegment(value: TrackingPeriodKind.month, label: Text(l.trackingMonth)),
              ButtonSegment(value: TrackingPeriodKind.quarter, label: Text(l.trackingQuarter)),
              ButtonSegment(value: TrackingPeriodKind.year, label: Text(l.trackingYear)),
            ],
            selected: {_kind},
            onSelectionChanged: (v) => setState(() => _kind = v.first),
          ),
          const SizedBox(height: TsSpace.s3),
          Wrap(
            spacing: TsSpace.s2,
            runSpacing: TsSpace.s2,
            children: [
              if (_kind == TrackingPeriodKind.month)
                drop('tracking-month', l.trackingMonth, _month, [
                  for (var m = 1; m <= 12; m++) (m, l.trackingMonthValue(m)),
                ], (v) => _month = v),
              if (_kind == TrackingPeriodKind.quarter)
                drop('tracking-quarter', l.trackingQuarter, _quarter, [
                  for (var q = 1; q <= 4; q++) (q, l.trackingQuarterValue(q)),
                ], (v) => _quarter = v),
              drop('tracking-year', l.trackingYear, _year, [for (final y in years) (y, '$y')], (v) => _year = v),
            ],
          ),
          const SizedBox(height: TsSpace.s3),
          Text(
            l.trackingHint,
            style: TextStyle(color: context.palette.textSecondary, fontSize: TsFontSize.sm),
          ),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(
          key: const ValueKey('tracking-export'),
          onPressed: () => Navigator.of(context).pop(_result()),
          child: Text(l.trackingExport),
        ),
      ],
    );
  }
}
