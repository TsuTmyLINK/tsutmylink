// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../data/document_repository.dart';
import '../../ui/theme/app_theme.dart';

String statusLabel(AppLocalizations l, DocStatus s) => switch (s) {
  DocStatus.new_ => l.statusNew,
  DocStatus.inProgress => l.statusInProgress,
  DocStatus.done => l.statusDone,
  DocStatus.cancelled => l.statusCancelled,
};

String urgencyLabel(AppLocalizations l, int p) => switch (p) {
  2 => l.urgencyFlash,
  1 => l.urgencyUrgent,
  _ => l.urgencyNormal,
};

/// `YYYY-MM-DD` ⇒ `dd/mm/yyyy` (cách viết ngày của văn bản hành chính); rỗng ⇒ ''.
String displayDate(String? civil) {
  final d = parseCivilDate(civil);
  if (d == null) return '';
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(d.day)}/${two(d.month)}/${d.year}';
}

/// `dd/mm/yyyy` (chấp nhận `d/m/yyyy`, dấu `-` hoặc `.`) ⇒ `YYYY-MM-DD`; rỗng ⇒ `null`; sai ⇒ ném [FormatException].
String? civilFromDisplay(String text) {
  final t = text.trim();
  if (t.isEmpty) return null;
  final m = RegExp(r'^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$').firstMatch(t);
  if (m == null) throw const FormatException('date');
  final civil = '${m[3]}-${m[2]!.padLeft(2, '0')}-${m[1]!.padLeft(2, '0')}';
  final d = parseCivilDate(civil);
  if (d == null || d.year < 1900) throw const FormatException('date');
  return civil;
}

/// Nhãn hạn xử lý so với hôm nay; `null` khi không cần nhấn (không hạn, đã xong/huỷ, còn xa).
String? dueLabel(AppLocalizations l, DocumentDto d, DateTime today) {
  final due = parseCivilDate(d.dueOn);
  if (due == null) return null;
  final days = due.difference(DateTime(today.year, today.month, today.day)).inDays;
  return switch (dueState(d, today)) {
    DueState.overdue => l.dueOverdue(-days),
    DueState.soon => days == 0 ? l.dueToday : l.dueSoon(days),
    DueState.none || DueState.normal => null,
  };
}

/// Nhãn nhỏ có icon + chữ - màu không đứng một mình (ACCESSIBILITY.md).
class StatusChip extends StatelessWidget {
  const StatusChip({super.key, required this.label, required this.color, required this.icon});
  final String label;
  final Color color;
  final IconData icon;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.12),
      borderRadius: BorderRadius.circular(TsRadius.sm),
      border: Border.all(color: color.withValues(alpha: 0.5)),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 14, color: color),
        const SizedBox(width: 4),
        Flexible(
          child: Text(
            label,
            style: TextStyle(fontSize: TsFontSize.xs, color: context.palette.textPrimary, fontWeight: FontWeight.w500),
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ],
    ),
  );
}

class DocStatusChip extends StatelessWidget {
  const DocStatusChip(this.status, {super.key});
  final DocStatus status;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final (color, icon) = switch (status) {
      DocStatus.new_ => (p.info, Icons.radio_button_unchecked),
      DocStatus.inProgress => (p.warning, Icons.timelapse),
      DocStatus.done => (p.success, Icons.check_circle_outline),
      DocStatus.cancelled => (p.textMuted, Icons.block),
    };
    return StatusChip(label: statusLabel(AppLocalizations.of(context), status), color: color, icon: icon);
  }
}

/// Hạn xử lý: ngày + nhãn quá hạn/sắp tới hạn (nếu có).
class DueCell extends StatelessWidget {
  const DueCell({super.key, required this.doc, required this.today});
  final DocumentDto doc;
  final DateTime today;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final label = dueLabel(l, doc, today);
    final state = dueState(doc, today);
    final date = Text(displayDate(doc.dueOn), style: const TextStyle(fontSize: TsFontSize.sm));
    if (label == null) return date;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        date,
        const SizedBox(height: 2),
        StatusChip(
          label: label,
          color: state == DueState.overdue ? p.danger : p.warning,
          icon: state == DueState.overdue ? Icons.error_outline : Icons.schedule,
        ),
      ],
    );
  }
}
