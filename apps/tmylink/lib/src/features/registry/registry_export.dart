// Xuất sổ đăng ký văn bản đến, đi theo Phụ lục IV Nghị định 30/2020/NĐ-CP (VB3, ADR-0025). Dùng chung cho hai chế độ: nơi gọi đưa các dòng của mình.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show Uint8List, rootBundle;

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../../services/table_files.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../documents/document_labels.dart' show displayDate;

/// Các dòng đưa vào sổ, theo chiều.
typedef RegistryRows = Map<DocDirection, List<RegistryRow>>;

/// Dữ liệu của sổ. [unsent]: số văn bản theo chiều chưa có trên máy chủ nên không vào sổ (chế độ Đơn vị).
typedef RegistryData = ({RegistryRows rows, String unitName, Map<DocDirection, int> unsent});

/// Đọc dữ liệu HIỆN TẠI; `null` khi không còn được xuất (thu hồi, đổi vai trò).
typedef ReadRegistry = RegistryData? Function();

/// Kết quả của hộp thoại: những ký tự phông không in được (chỉ PDF).
typedef RegistrySaved = ({List<String> missing});

/// Mở hộp thoại; nơi gọi ở chế độ Đơn vị truyền cách mở riêng (hộp đóng theo khi bị thu hồi).
typedef ShowRegistryDialog = Future<RegistrySaved?> Function(WidgetBuilder builder);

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

/// Hỏi chiều và khoảng ngày rồi lưu tệp qua hộp thoại của hệ điều hành. [picked]: dữ liệu là đúng các văn bản người dùng đã chọn ⇒ không hỏi khoảng ngày.
/// [changes] báo khi dữ liệu hoặc quyền đổi. [today]: ngày hôm nay theo cách tính của chế độ gọi.
Future<void> exportRegistryBook(
  BuildContext context, {
  required ReadRegistry read,
  required DateTime today,
  Listenable? changes,
  DocDirection direction = DocDirection.incoming,
  bool picked = false,
  ShowRegistryDialog? show,
}) async {
  final l = AppLocalizations.of(context);
  Widget dialog(BuildContext _) =>
      RegistryDialog(read: read, changes: changes, direction: direction, picked: picked, today: today);
  final done = await (show == null ? showDialog<RegistrySaved>(context: context, builder: dialog) : show(dialog));
  if (done == null || !context.mounted) return;
  if (done.missing.isEmpty) return showInfo(context, l.registryDone);
  final more = done.missing.length - _missingShown;
  await showDialog<void>(
    context: context,
    builder: (c) => AppDialog(
      title: Text(l.registryDone),
      content: Text(
        [
          l.registryMissing(done.missing.take(_missingShown).join(' ')),
          if (more > 0) l.registryMissingMore(more),
        ].join(' '),
      ),
      actions: [TextButton(onPressed: () => Navigator.of(c).pop(), child: Text(l.uwClose))],
    ),
  );
}

const _missingShown = 20;

Future<Uint8List> _font(String weight) async =>
    Uint8List.sublistView(await rootBundle.load('assets/fonts/Inter-$weight.ttf'));

class RegistryDialog extends StatefulWidget {
  const RegistryDialog({
    super.key,
    required this.read,
    required this.direction,
    required this.picked,
    required this.today,
    this.changes,
  });

  final ReadRegistry read;
  final Listenable? changes;
  final DocDirection direction;
  final bool picked;
  final DateTime today;

  @override
  State<RegistryDialog> createState() => _RegistryDialogState();
}

class _RegistryDialogState extends State<RegistryDialog> {
  late DocDirection _direction = widget.direction;
  // Sổ đóng theo năm ⇒ mặc định từ đầu năm tới hôm nay.
  late DateTime _from = DateTime(widget.today.year);
  late DateTime _to = DateTime(widget.today.year, widget.today.month, widget.today.day);
  late RegistryData? _data = widget.read();
  bool _busy = false;
  Object? _error;

  @override
  void initState() {
    super.initState();
    widget.changes?.addListener(_changed);
    // Các dòng đã chọn chỉ có một chiều ⇒ mở đúng chiều đó.
    if (widget.picked && _count(_direction) == 0 && _count(_other) > 0) _direction = _other;
  }

  @override
  void dispose() {
    widget.changes?.removeListener(_changed);
    super.dispose();
  }

  DocDirection get _other => _direction == DocDirection.incoming ? DocDirection.outgoing : DocDirection.incoming;

  void _changed() {
    if (!_open) return;
    final data = widget.read();
    // Không còn được xuất ⇒ đóng hộp; tệp đang dựng dở bị bỏ.
    if (data == null) return _close();
    setState(() => _data = data);
  }

  /// Hộp còn trong ngăn trang. `mounted` chưa đủ: vẫn đúng trong lúc hộp chạy hiệu ứng đóng.
  bool get _open => mounted && (ModalRoute.of(context)?.isActive ?? false);

  void _close() {
    final route = ModalRoute.of(context);
    if (route == null || !route.isActive) return;
    // Gỡ cả hộp chọn ngày đang mở phía trên.
    route.navigator
      ?..popUntil((r) => r == route)
      ..removeRoute(route);
  }

  int _count(DocDirection d) => _data?.rows[d]?.length ?? 0;

  RegistryExport _options(RegistryData data) => RegistryExport(
    direction: _direction,
    unitName: data.unitName,
    from: widget.picked ? null : civilDate(_from),
    to: widget.picked ? null : civilDate(_to),
  );

  Future<void> _export({required bool pdf}) async {
    final data = _data;
    if (data == null || _busy) return;
    final scope = AppScope.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final o = _options(data);
      final rows = registryRowsIn(data.rows, o);
      final RegistryPdf out;
      if (pdf) {
        final (regular, bold) = (await _font('Regular'), await _font('Bold'));
        out = await scope.documents.exportRegistryPdf(rows, o, regular: regular, bold: bold);
      } else {
        out = RegistryPdf(bytes: await scope.documents.exportRegistry(rows, o), missing: const []);
      }
      // Đã đóng hộp, app đã khoá, hoặc hết quyền trong lúc dựng ⇒ không ghi bản rõ ra đĩa.
      if (!_open || scope.lock.locked || widget.read() == null) return;
      final dir = o.direction == DocDirection.outgoing ? 'di' : 'den'; // l10n-ok - tên tệp ASCII
      final saved = await scope.platform.tableFiles.save(
        suggestedName: 'so-dang-ky-van-ban-$dir-${civilDate(widget.today)}.${pdf ? 'pdf' : 'xlsx'}', // l10n-ok
        mimeType: pdf ? pdfMime : xlsxMime,
        bytes: out.bytes,
      );
      if (saved && mounted && _open) Navigator.of(context).pop((missing: out.missing));
    } on Object catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pick({required bool from}) async {
    final first = DateTime(2000);
    final last = DateTime(widget.today.year + 1, 12, 31);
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
    final data = _data;
    if (data == null) return const SizedBox.shrink();
    final n = registryRowsIn(data.rows, _options(data)).length;
    final undated = widget.picked
        ? 0
        : (data.rows[_direction] ?? const []).where((r) => registryDate(r, _direction) == null).length;
    final unsent = data.unsent[_direction] ?? 0;
    final other = widget.picked ? _count(_other) : 0;
    final error = _error;
    Widget note(String key, String text) => Padding(
      padding: const EdgeInsets.only(top: TsSpace.s1),
      child: Text(
        text,
        key: ValueKey(key),
        style: t.bodyMedium?.copyWith(color: p.warning),
      ),
    );
    Widget date(String key, String label, DateTime v, {required bool from}) => SizedBox(
      width: 200,
      child: OutlinedButton.icon(
        key: ValueKey(key),
        onPressed: _busy ? null : () => _pick(from: from),
        icon: const Icon(Icons.event_outlined),
        label: Text('$label ${displayDate(civilDate(v))}'), // l10n-ok
      ),
    );
    return AppDialog(
      title: Text(l.registryTitle),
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
                ButtonSegment(value: DocDirection.incoming, label: SegmentLabel(l.docsTabIncoming)),
                ButtonSegment(value: DocDirection.outgoing, label: SegmentLabel(l.docsTabOutgoing)),
              ],
              selected: {_direction},
              onSelectionChanged: _busy ? null : (v) => setState(() => _direction = v.first),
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
            if (undated > 0)
              note('registry-undated', incoming ? l.registryNoReceived(undated) : l.registryNoIssued(undated)),
            if (unsent > 0) note('registry-unsent', l.registryUnsent(unsent)),
            if (other > 0)
              note('registry-other', incoming ? l.registryOtherOutgoing(other) : l.registryOtherIncoming(other)),
            const SizedBox(height: TsSpace.s3),
            Text(
              incoming ? l.registryBlankIncoming : l.registryBlankOutgoing,
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
            if (_busy)
              Padding(
                padding: const EdgeInsets.only(top: TsSpace.s3),
                child: Row(
                  key: const ValueKey('registry-busy'),
                  children: [
                    const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2)),
                    const SizedBox(width: TsSpace.s2),
                    Expanded(child: Text(l.registryBusy)),
                  ],
                ),
              ),
            if (error != null) note('registry-error', describeError(l, error)),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        OutlinedButton(
          key: const ValueKey('registry-export-pdf'),
          onPressed: n == 0 || _busy ? null : () => unawaited(_export(pdf: true)),
          child: Text(l.registryExportPdf),
        ),
        FilledButton(
          key: const ValueKey('registry-export'),
          onPressed: n == 0 || _busy ? null : () => unawaited(_export(pdf: false)),
          child: Text(l.registryExport),
        ),
      ],
    );
  }
}
