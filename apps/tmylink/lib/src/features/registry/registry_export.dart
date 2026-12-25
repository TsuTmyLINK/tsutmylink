// Xuất sổ đăng ký văn bản đến, đi theo Phụ lục IV Nghị định 30/2020/NĐ-CP (VB3, ADR-0025). Dùng chung cho hai chế độ: nơi gọi đưa các dòng của mình.

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show Uint8List, rootBundle;

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../../services/table_files.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../documents/document_labels.dart' show displayDate;

/// Các dòng đưa vào sổ, theo chiều.
typedef RegistryRows = Map<DocDirection, List<RegistryRow>>;

/// Lựa chọn trong hộp thoại: tuỳ chọn của sổ và dạng tệp.
typedef RegistryChoice = ({RegistryExport options, bool pdf});

/// Mở hộp thoại; nơi gọi ở chế độ Đơn vị truyền cách mở riêng (hộp đóng theo khi bị thu hồi).
typedef ShowRegistryDialog = Future<RegistryChoice?> Function(WidgetBuilder builder);

/// Ngày xếp sổ của một dòng: sổ đến theo ngày đến, sổ đi theo ngày văn bản.
String? registryDate(RegistryRow r, DocDirection d) => d == DocDirection.incoming ? r.receivedOn : r.issuedOn;

/// Các dòng nằm trong khoảng ngày của [o]. Không có khoảng (đã chọn từng dòng) ⇒ lấy hết.
List<RegistryRow> registryRowsIn(RegistryRows rows, RegistryExport o) => [
  for (final r in rows[o.direction] ?? const <RegistryRow>[])
    if (o.from == null || o.to == null)
      r
    else if (registryDate(r, o.direction) case final d? when d.compareTo(o.from!) >= 0 && d.compareTo(o.to!) <= 0)
      r,
];

/// Hỏi chiều và khoảng ngày rồi lưu tệp qua hộp thoại của hệ điều hành. [picked]: [rows] là đúng các văn bản người dùng đã chọn ⇒ không hỏi khoảng ngày.
Future<void> exportRegistryBook(
  BuildContext context, {
  required RegistryRows rows,
  required String unitName,
  DocDirection direction = DocDirection.incoming,
  bool picked = false,
  ShowRegistryDialog? show,
}) async {
  final l = AppLocalizations.of(context);
  final scope = AppScope.of(context);
  Widget dialog(BuildContext _) =>
      RegistryDialog(rows: rows, unitName: unitName, direction: direction, picked: picked, now: scope.platform.now());
  final choice = await (show == null ? showDialog<RegistryChoice>(context: context, builder: dialog) : show(dialog));
  if (choice == null || !context.mounted) return;
  final (options: o, :pdf) = choice;
  try {
    final picked = registryRowsIn(rows, o);
    final bytes = pdf
        ? await scope.documents.exportRegistryPdf(picked, o, regular: await _font('Regular'), bold: await _font('Bold'))
        : await scope.documents.exportRegistry(picked, o);
    final dir = o.direction == DocDirection.outgoing ? 'di' : 'den'; // l10n-ok - tên tệp ASCII
    final saved = await scope.platform.tableFiles.save(
      suggestedName: 'so-dang-ky-van-ban-$dir-${civilDate(scope.platform.now())}.${pdf ? 'pdf' : 'xlsx'}', // l10n-ok - tên tệp ASCII
      mimeType: pdf ? pdfMime : xlsxMime,
      bytes: bytes,
    );
    if (saved && context.mounted) showInfo(context, l.registryDone);
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  }
}

Future<Uint8List> _font(String weight) async =>
    Uint8List.sublistView(await rootBundle.load('assets/fonts/Inter-$weight.ttf'));

class RegistryDialog extends StatefulWidget {
  const RegistryDialog({
    super.key,
    required this.rows,
    required this.unitName,
    required this.direction,
    required this.picked,
    required this.now,
  });

  final RegistryRows rows;
  final String unitName;
  final DocDirection direction;
  final bool picked;
  final DateTime now;

  @override
  State<RegistryDialog> createState() => _RegistryDialogState();
}

class _RegistryDialogState extends State<RegistryDialog> {
  late DocDirection _direction = widget.direction;
  // Sổ đóng theo năm ⇒ mặc định từ đầu năm tới hôm nay.
  late DateTime _from = DateTime(widget.now.year);
  late DateTime _to = DateTime(widget.now.year, widget.now.month, widget.now.day);

  @override
  void initState() {
    super.initState();
    // Các dòng đã chọn chỉ có một chiều ⇒ mở đúng chiều đó.
    if (widget.picked && _count(_direction) == 0) {
      _direction = _direction == DocDirection.incoming ? DocDirection.outgoing : DocDirection.incoming;
    }
  }

  int _count(DocDirection d) => widget.rows[d]?.length ?? 0;

  RegistryExport get _options => RegistryExport(
    direction: _direction,
    unitName: widget.unitName,
    from: widget.picked ? null : civilDate(_from),
    to: widget.picked ? null : civilDate(_to),
  );

  Future<void> _pick({required bool from}) async {
    final first = DateTime(2000);
    final last = DateTime(widget.now.year + 1, 12, 31);
    final d = await showDatePicker(context: context, initialDate: from ? _from : _to, firstDate: first, lastDate: last);
    if (d == null || !mounted) return;
    setState(() {
      if (from) {
        _from = d;
        if (_to.isBefore(d)) _to = d;
      } else {
        _to = d;
        if (_from.isAfter(d)) _from = d;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final incoming = _direction == DocDirection.incoming;
    final n = registryRowsIn(widget.rows, _options).length;
    final undated = widget.picked
        ? 0
        : (widget.rows[_direction] ?? const []).where((r) => registryDate(r, _direction) == null).length;
    Widget date(String key, String label, DateTime v, {required bool from}) => SizedBox(
      width: 200,
      child: OutlinedButton.icon(
        key: ValueKey(key),
        onPressed: () => _pick(from: from),
        icon: const Icon(Icons.event_outlined),
        label: Text('$label ${displayDate(civilDate(v))}'), // l10n-ok
      ),
    );
    return AlertDialog(
      title: Text(l.registryTitle),
      scrollable: true,
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SegmentedButton<DocDirection>(
              key: const ValueKey('registry-direction'),
              showSelectedIcon: false,
              segments: [
                ButtonSegment(value: DocDirection.incoming, label: Text(l.docsTabIncoming)),
                ButtonSegment(value: DocDirection.outgoing, label: Text(l.docsTabOutgoing)),
              ],
              selected: {_direction},
              onSelectionChanged: (v) => setState(() => _direction = v.first),
            ),
            if (!widget.picked) ...[
              const SizedBox(height: TsSpace.s4),
              Text(incoming ? l.registryByReceived : l.registryByIssued, style: t.bodyMedium),
              const SizedBox(height: TsSpace.s2),
              Wrap(
                spacing: TsSpace.s2,
                runSpacing: TsSpace.s2,
                children: [
                  date('registry-from', l.registryFrom, _from, from: true),
                  date('registry-to', l.registryTo, _to, from: false),
                ],
              ),
            ],
            const SizedBox(height: TsSpace.s4),
            Semantics(
              liveRegion: true,
              child: Text(l.registryCount(n), key: const ValueKey('registry-count'), style: t.titleSmall),
            ),
            if (undated > 0) ...[
              const SizedBox(height: TsSpace.s1),
              Text(
                incoming ? l.registryNoReceived(undated) : l.registryNoIssued(undated),
                key: const ValueKey('registry-undated'),
                style: t.bodyMedium?.copyWith(color: p.warning),
              ),
            ],
            const SizedBox(height: TsSpace.s3),
            Text(
              incoming ? l.registryBlankIncoming : l.registryBlankOutgoing,
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        OutlinedButton(
          key: const ValueKey('registry-export-pdf'),
          onPressed: n == 0 ? null : () => Navigator.of(context).pop((options: _options, pdf: true)),
          child: Text(l.registryExportPdf),
        ),
        FilledButton(
          key: const ValueKey('registry-export'),
          onPressed: n == 0 ? null : () => Navigator.of(context).pop((options: _options, pdf: false)),
          child: Text(l.registryExport),
        ),
      ],
    );
  }
}
