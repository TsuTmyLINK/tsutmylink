// Đôn đốc + nhắc việc (TT5 mốc B2): hộp Đôn đốc (chọn người nhận + lời nhắn), bảng biên nhận phương án A (chủ dự án chốt 23/12/2026:
// mỗi dòng một người nhận, cột Tới / Xem / Phản hồi ghi giờ, "Chưa nhận" xếp đầu và tô đỏ, màn hẹp gập thành danh sách), thẻ đôn đốc gửi
// cho mình (Đã xem / Phản hồi) và thẻ "Nhắc việc" ở màn chính. Hợp đồng: `docs/api/dong-bo.md` mục 5.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../services/unit_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_sensitive.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

/// Thời điểm tuyệt đối theo đồng hồ của app (giả được trong test) - so với `gui_luc`/`toi_luc` của máy chủ.
DateTime unitNow(BuildContext context) => AppScope.of(context).platform.now();

String _two(int n) => n.toString().padLeft(2, '0');

/// Giờ Việt Nam `HH:mm dd/MM` của dấu thời gian máy chủ; trống ⇒ "—".
String unitTime(DateTime? t) {
  if (t == null) return '—';
  final v = vietnamWallClock(t);
  return '${_two(v.hour)}:${_two(v.minute)} ${_two(v.day)}/${_two(v.month)}';
}

String unitReminderLabel(AppLocalizations l, UnitReminderMark m) => switch (m) {
  UnitReminderMark.threeDays => l.uwMarkThreeDays,
  UnitReminderMark.oneDay => l.uwMarkOneDay,
  UnitReminderMark.dueToday => l.uwMarkDueToday,
  UnitReminderMark.overdue => l.uwMarkOverdue,
  UnitReminderMark.summary || UnitReminderMark.other => l.uwMarkOther,
};

/// Chạy thao tác ghi; chế độ Đơn vị dừng giữa chừng (thu hồi, rời) ⇒ báo thay vì lỗi không ai bắt. `false` ⇒ lệnh KHÔNG được xếp.
Future<bool> _guarded(BuildContext context, Future<void> Function() run) async {
  final l = AppLocalizations.of(context);
  final host = Navigator.of(context, rootNavigator: true).context;
  try {
    await run();
    if (context.mounted) showInfo(context, l.uwQueued);
    return true;
  } on StateError {
    final at = context.mounted ? context : host;
    if (at.mounted) showWarning(at, l.uwModeStopped);
    return false;
  }
}

/// Vẽ lại đúng lúc một đôn đốc chuyển sang "Chưa nhận" (không có sự kiện nào từ máy chủ báo mốc 2 giờ).
class UnitRecheck extends StatefulWidget {
  const UnitRecheck({super.key, required this.next, required this.builder});

  /// Mốc tuyệt đối kế tiếp cần vẽ lại, tính tại `now`; null ⇒ không hẹn.
  final DateTime? Function(DateTime now) next;
  final WidgetBuilder builder;

  @override
  State<UnitRecheck> createState() => _UnitRecheckState();
}

class _UnitRecheckState extends State<UnitRecheck> {
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    _timer?.cancel();
    _timer = null;
    final now = unitNow(context);
    final at = widget.next(now);
    if (at != null && at.isAfter(now)) {
      _timer = Timer(at.difference(now) + const Duration(seconds: 1), () {
        if (mounted) setState(() {});
      });
    }
    return widget.builder(context);
  }
}

// ---- Hộp Đôn đốc ----

/// Mở hộp Đôn đốc văn bản `doc`; trả người nhận + lời nhắn, hoặc null khi huỷ.
Future<({List<String> to, String message})?> showUnitNudgeDialog(
  BuildContext context,
  UnitWorkController c, {
  required UnitDoc doc,
  required UnitSnapshot snap,
}) => showUnitDialog<({List<String> to, String message})>(
  context,
  c,
  builder: (_) => _NudgeDialog(doc: doc, snap: snap, now: unitNow(context)),
);

class _NudgeDialog extends StatefulWidget {
  const _NudgeDialog({required this.doc, required this.snap, required this.now});
  final UnitDoc doc;
  final UnitSnapshot snap;
  final DateTime now;

  @override
  State<_NudgeDialog> createState() => _NudgeDialogState();
}

class _NudgeDialogState extends State<_NudgeDialog> {
  late final List<UnitPerson> _targets = widget.snap.nudgeTargets(widget.doc);
  late final Map<String, UnitNudge> _recent = {
    for (final p in _targets) p.id: ?widget.snap.recentNudge(widget.doc.id, p.id, widget.now),
  };

  // Mặc định chọn người chủ trì (người chịu trách nhiệm chính) nếu chưa bị đôn đốc trong 60 phút.
  late final Set<String> _picked = {
    if (widget.doc.leadPerson case final id? when _targets.any((p) => p.id == id) && !_recent.containsKey(id)) id,
  };
  final _message = TextEditingController();

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    return AppDialog(
      title: Text(l.uwNudgeTitle),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(widget.doc.number.isEmpty ? widget.doc.summary : widget.doc.number, style: t.bodyMedium),
              const SizedBox(height: TsSpace.s3),
              Text(l.uwNudgeRecipients, style: t.labelLarge),
              const SizedBox(height: TsSpace.s1),
              if (_targets.isEmpty)
                Text(l.uwNudgeNoTarget, style: t.bodySmall?.copyWith(color: p.textMuted))
              else
                for (final person in _targets)
                  CheckboxListTile(
                    key: ValueKey('unit-nudge-to-${person.id}'),
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    value: _picked.contains(person.id),
                    // Máy chủ nhận tối đa 20 người một lệnh ⇒ đủ 20 thì khoá ô chưa chọn (không cắt im lặng).
                    onChanged:
                        _recent.containsKey(person.id) ||
                            (!_picked.contains(person.id) && _picked.length >= unitNudgeMaxRecipients)
                        ? null
                        : (on) => setState(() => on == true ? _picked.add(person.id) : _picked.remove(person.id)),
                    title: Text(
                      [person.name, person.id == widget.doc.leadPerson ? l.uwNudgeLead : l.uwNudgeSupport].join(' · '),
                    ),
                    subtitle: _recent[person.id] == null
                        ? null
                        : Text(
                            l.uwNudgeRecent(unitTime(_recent[person.id]!.sentAt)),
                            style: t.bodySmall?.copyWith(color: p.textMuted),
                          ),
                  ),
              const SizedBox(height: TsSpace.s2),
              UnitTextField(
                key: const ValueKey('unit-nudge-message'),
                controller: _message,
                maxLength: unitNudgeTextMax,
                minLines: 2,
                maxLines: 4,
                label: l.uwNudgeMessage,
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        UnitSubmitButton(
          key: const ValueKey('unit-nudge-send'),
          fields: [_message],
          onPressed: _picked.isEmpty
              ? null
              : () => Navigator.of(context).pop((
                  // Giữ thứ tự hiển thị (chủ trì trước) để lệnh ổn định.
                  to: [
                    for (final p in _targets)
                      if (_picked.contains(p.id)) p.id,
                  ],
                  message: _message.text.trim(),
                )),
          child: Text(l.uwNudgeSend),
        ),
      ],
    );
  }
}

/// Xếp lệnh `don_doc` (không mã bản ghi, không `base_version`: máy chủ tạo một bản ghi mỗi người nhận).
Future<void> runUnitNudge(BuildContext context, UnitWorkController c, UnitDoc doc, UnitSnapshot snap) async {
  final r = await showUnitNudgeDialog(context, c, doc: doc, snap: snap);
  if (r == null || !context.mounted) return;
  await _guarded(
    context,
    () => c.repo.send(
      UnitAction.nudge.command,
      data: {'van_ban': doc.id, 'nguoi_nhan': r.to, if (r.message.isNotEmpty) 'loi_nhan': r.message},
    ),
  );
}

// ---- Đôn đốc nhiều văn bản ----

/// Mỗi văn bản một lệnh `don_doc` (quá [unitNudgeMaxRecipients] người thì thêm lệnh), xếp theo lô. Người dùng huỷ ⇒ không gửi gì, lựa chọn giữ nguyên.
Future<void> runUnitBulkNudge(BuildContext context, UnitWorkController c, UnitSnapshot snap, List<UnitDoc> docs) async {
  final l = AppLocalizations.of(context);
  final host = Navigator.of(context, rootNavigator: true).context;
  final now = unitNow(context);
  final r = await showUnitDialog<({bool support, String message})>(
    context,
    c,
    builder: (_) => _BulkNudgeDialog(docs: docs, snap: snap, now: now),
  );
  if (r == null) return;
  final drafts = <UnitDraft>[];
  var sent = 0;
  for (final d in docs) {
    final to = snap.bulkNudgeTargets(d, now, support: r.support);
    if (to.isNotEmpty) sent++;
    for (var i = 0; i < to.length; i += unitNudgeMaxRecipients) {
      drafts.add((
        action: UnitAction.nudge.command,
        id: null,
        baseVersion: null,
        data: {
          'van_ban': d.id,
          'nguoi_nhan': to.skip(i).take(unitNudgeMaxRecipients).toList(),
          if (r.message.isNotEmpty) 'loi_nhan': r.message,
        },
      ));
    }
  }
  try {
    for (var i = 0; i < drafts.length; i += unitBatchMax) {
      await c.repo.sendAll(drafts.skip(i).take(unitBatchMax).toList());
    }
    c.stopPicking();
    if (host.mounted) showInfo(host, l.uwBulkQueued(sent));
  } on StateError {
    if (host.mounted) showWarning(host, l.uwModeStopped);
  } on Object catch (e) {
    if (host.mounted) showError(host, e);
  }
}

class _BulkNudgeDialog extends StatefulWidget {
  const _BulkNudgeDialog({required this.docs, required this.snap, required this.now});
  final List<UnitDoc> docs;
  final UnitSnapshot snap;
  final DateTime now;

  @override
  State<_BulkNudgeDialog> createState() => _BulkNudgeDialogState();
}

class _BulkNudgeDialogState extends State<_BulkNudgeDialog> {
  // Không văn bản nào còn người chủ trì nhận được ⇒ chọn sẵn người phối hợp, thay vì mở ra một hộp không gửi được gì.
  late bool _support = !widget.docs.any((d) => widget.snap.bulkNudgeTargets(d, widget.now, support: false).isNotEmpty);
  final _message = TextEditingController();

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final to = [for (final d in widget.docs) widget.snap.bulkNudgeTargets(d, widget.now, support: _support)]
        .where((x) => x.isNotEmpty)
        .toList();
    final skipped = widget.docs.length - to.length;
    var resting = 0;
    for (final d in widget.docs) {
      if (widget.snap.bulkNudgeTargets(d, widget.now, support: _support).isEmpty) continue;
      resting += widget.snap.bulkNudgeResting(d, widget.now, support: _support);
    }
    final note = t.bodySmall?.copyWith(color: context.palette.textMuted);
    return AppDialog(
      title: Text(l.uwNudgeTitle),
      content: SizedBox(
        width: 480,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(l.uwBulkNudgeScope(to.expand((x) => x).toSet().length, to.length)),
              if (skipped > 0) ...[
                const SizedBox(height: TsSpace.s1),
                Text(l.uwBulkNudgeSkipped(skipped), style: note),
              ],
              if (resting > 0) ...[
                const SizedBox(height: TsSpace.s1),
                Text(l.uwBulkNudgeResting(resting), style: note),
              ],
              CheckboxListTile(
                key: const ValueKey('unit-bulk-nudge-support'),
                dense: true,
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: _support,
                onChanged: (on) => setState(() => _support = on ?? false),
                title: Text(l.uwBulkNudgeSupport),
              ),
              const SizedBox(height: TsSpace.s2),
              UnitTextField(
                key: const ValueKey('unit-nudge-message'),
                controller: _message,
                maxLength: unitNudgeTextMax,
                minLines: 2,
                maxLines: 4,
                label: l.uwNudgeMessage,
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        UnitSubmitButton(
          key: const ValueKey('unit-nudge-send'),
          fields: [_message],
          onPressed: to.isEmpty
              ? null
              : () => Navigator.of(context).pop((support: _support, message: _message.text.trim())),
          child: Text(l.uwNudgeSend),
        ),
      ],
    );
  }
}

// ---- Bảng biên nhận (phương án A) ----

/// Máy hẹp hơn mức này ⇒ bảng gập thành danh sách.
const _receiptTableMinWidth = 560.0;

class UnitReceipts extends StatelessWidget {
  const UnitReceipts({super.key, required this.doc, required this.snap});
  final UnitDoc doc;
  final UnitSnapshot snap;

  @override
  Widget build(BuildContext context) => UnitRecheck(
    next: (now) => snap.nextNotArrived(now, doc: doc.id),
    builder: (context) {
      final rows = snap.receipts(doc.id, unitNow(context));
      if (rows.isEmpty) return const SizedBox.shrink();
      final l = AppLocalizations.of(context);
      final t = Theme.of(context).textTheme;
      return Padding(
        key: ValueKey('unit-receipts-${doc.id}'),
        padding: const EdgeInsets.only(bottom: TsSpace.s4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(l.uwReceiptsTitle, style: t.titleSmall),
            const SizedBox(height: TsSpace.s1),
            LayoutBuilder(
              builder: (context, c) => Card(
                margin: EdgeInsets.zero,
                child: c.maxWidth >= _receiptTableMinWidth
                    ? Column(
                        children: [
                          const _ReceiptHeader(),
                          for (final r in rows) ...[const Divider(height: 1), _ReceiptRow(row: r, snap: snap)],
                        ],
                      )
                    : Column(
                        children: [
                          for (final (i, r) in rows.indexed) ...[
                            if (i > 0) const Divider(height: 1),
                            _ReceiptTile(row: r, snap: snap),
                          ],
                        ],
                      ),
              ),
            ),
          ],
        ),
      );
    },
  );
}

const _timeColumn = 104.0;

class _ReceiptHeader extends StatelessWidget {
  const _ReceiptHeader();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final s = Theme.of(context).textTheme.labelMedium?.copyWith(color: context.palette.textMuted);
    Widget cell(String text) => SizedBox(
      width: _timeColumn,
      child: Text(text, style: s),
    );
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s3, vertical: TsSpace.s2),
      child: Row(
        children: [
          Expanded(child: Text(l.uwReceiptPerson, style: s)),
          cell(l.uwReceiptSent),
          cell(l.uwReceiptArrived),
          cell(l.uwReceiptSeen),
          cell(l.uwReceiptReplied),
        ],
      ),
    );
  }
}

/// Dòng phụ dưới tên: số lần, người gửi (khi không phải mình), lời nhắn, nội dung phản hồi.
List<String> _receiptNotes(AppLocalizations l, UnitReceiptRow r, UnitSnapshot snap) => [
  if (r.count > 1) l.uwReceiptCount(r.count),
  if (r.latest.sender != snap.me.id && snap.personName(r.latest.sender).isNotEmpty)
    l.uwReceiptBy(snap.personName(r.latest.sender)),
  ?r.latest.message,
];

class _ReceiptRow extends StatelessWidget {
  const _ReceiptRow({required this.row, required this.snap});
  final UnitReceiptRow row;
  final UnitSnapshot snap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final n = row.latest;
    final notes = _receiptNotes(l, row, snap);
    final name = row.person.name.isEmpty ? l.uwUnknownPerson : row.person.name;
    Widget cell(Widget child) => SizedBox(width: _timeColumn, child: child);
    Widget time(DateTime? v) => Text(unitTime(v), style: t.bodySmall);
    return Container(
      key: ValueKey('unit-receipt-${row.person.id}'),
      color: row.notArrived ? p.danger.withValues(alpha: 0.08) : null,
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s3, vertical: TsSpace.s2),
      child: MergeSemantics(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(name, style: t.bodyMedium?.copyWith(color: row.notArrived ? p.danger : null)),
                      if (notes.isNotEmpty) Text(notes.join(' · '), style: t.bodySmall?.copyWith(color: p.textMuted)),
                    ],
                  ),
                ),
                cell(time(n.sentAt)),
                cell(
                  row.notArrived
                      ? Text(
                          l.uwReceiptNotArrived,
                          style: t.bodySmall?.copyWith(color: p.danger, fontWeight: FontWeight.w600),
                        )
                      : time(n.arrivedAt),
                ),
                cell(time(n.seenAt)),
                cell(time(n.repliedAt)),
              ],
            ),
            if (n.reply case final reply?)
              Padding(
                padding: const EdgeInsets.only(top: TsSpace.s1),
                child: Text('${l.uwReceiptReplied}: $reply', style: t.bodySmall), // l10n-ok
              ),
          ],
        ),
      ),
    );
  }
}

class _ReceiptTile extends StatelessWidget {
  const _ReceiptTile({required this.row, required this.snap});
  final UnitReceiptRow row;
  final UnitSnapshot snap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final n = row.latest;
    final notes = _receiptNotes(l, row, snap);
    final name = row.person.name.isEmpty ? l.uwUnknownPerson : row.person.name;
    return Container(
      key: ValueKey('unit-receipt-${row.person.id}'),
      color: row.notArrived ? p.danger.withValues(alpha: 0.08) : null,
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s3, vertical: TsSpace.s2),
      child: MergeSemantics(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(name, style: t.bodyMedium?.copyWith(color: row.notArrived ? p.danger : null)),
                ),
                if (row.notArrived)
                  Text(
                    l.uwReceiptNotArrived,
                    style: t.bodySmall?.copyWith(color: p.danger, fontWeight: FontWeight.w600),
                  ),
              ],
            ),
            Text(l.uwReceiptLine(unitTime(n.sentAt), unitTime(n.arrivedAt), unitTime(n.seenAt)), style: t.bodySmall),
            if (notes.isNotEmpty) Text(notes.join(' · '), style: t.bodySmall?.copyWith(color: p.textMuted)),
            if (n.reply case final reply?)
              Text('${l.uwReceiptReplied} ${unitTime(n.repliedAt)}: $reply', style: t.bodySmall), // l10n-ok
          ],
        ),
      ),
    );
  }
}

// ---- Đôn đốc gửi cho mình (ngăn chi tiết) ----

class UnitNudgesToMe extends StatelessWidget {
  const UnitNudgesToMe({super.key, required this.doc, required this.snap});
  final UnitDoc doc;
  final UnitSnapshot snap;

  @override
  Widget build(BuildContext context) {
    final list = snap.nudgesToMe(doc: doc.id).take(3).toList();
    if (list.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: TsSpace.s3),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        // Khoá theo mã: đôn đốc mới chen lên đầu không được thừa hưởng trạng thái "đã bấm Đã xem" của thẻ cũ (rà độc lập lượt 2).
        children: [for (final n in list) _NudgeCard(key: ValueKey('unit-nudge-card-${n.id}'), nudge: n, snap: snap)],
      ),
    );
  }
}

class _NudgeCard extends StatefulWidget {
  const _NudgeCard({super.key, required this.nudge, required this.snap});
  final UnitNudge nudge;
  final UnitSnapshot snap;

  @override
  State<_NudgeCard> createState() => _NudgeCardState();
}

class _NudgeCardState extends State<_NudgeCard> {
  /// Đã bấm Đã xem: ẩn nút ngay, không chờ ảnh chụp nạp lại (tránh xếp hai lệnh).
  bool _seenSent = false;

  UnitNudge get nudge => widget.nudge;
  UnitSnapshot get snap => widget.snap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final c = UnitWorkScope.of(context);
    final n = nudge;
    final sender = snap.personName(n.sender);
    return Card(
      key: ValueKey('unit-nudge-${n.id}'),
      margin: const EdgeInsets.only(bottom: TsSpace.s2),
      child: Padding(
        padding: const EdgeInsets.all(TsSpace.s3),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(Icons.campaign_outlined, size: 20, color: n.seen ? p.textMuted : p.warning),
                const SizedBox(width: TsSpace.s2),
                Expanded(
                  child: Text(
                    l.uwNudgeFrom(sender.isEmpty ? l.uwUnknownPerson : sender, unitTime(n.sentAt)),
                    style: t.titleSmall,
                  ),
                ),
              ],
            ),
            if (n.message case final m?) ...[const SizedBox(height: TsSpace.s1), Text(m, style: t.bodyMedium)],
            if (n.reply case final r?) ...[
              const SizedBox(height: TsSpace.s1),
              Text(l.uwNudgeYourReply(r), style: t.bodySmall?.copyWith(color: p.textMuted)),
            ],
            const SizedBox(height: TsSpace.s2),
            Wrap(
              spacing: TsSpace.s2,
              runSpacing: TsSpace.s2,
              children: [
                if (!n.seen && !_seenSent)
                  FilledButton(
                    key: ValueKey('unit-nudge-seen-${n.id}'),
                    onPressed: () => unawaited(_markSeen(context, c, n)),
                    child: Text(l.uwActSeen),
                  ),
                OutlinedButton(
                  key: ValueKey('unit-nudge-reply-${n.id}'),
                  onPressed: n.replyPending ? null : () => unawaited(_reply(context, c, n)),
                  child: Text(n.reply == null ? l.uwActReply : l.uwNudgeEditReply),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _markSeen(BuildContext context, UnitWorkController c, UnitNudge n) async {
    setState(() => _seenSent = true);
    final queued = await _guarded(context, () => c.repo.send('xac_nhan_da_xem', id: n.id));
    // Không xếp được (chế độ dừng) ⇒ trả lại nút.
    if (!queued && mounted) setState(() => _seenSent = false);
  }

  static Future<void> _reply(BuildContext context, UnitWorkController c, UnitNudge n) async {
    final text = await showUnitDialog<String>(context, c, builder: (_) => _ReplyDialog(initial: n.reply));
    if (text == null || !context.mounted) return;
    await _guarded(context, () => c.repo.send('phan_hoi_don_doc', id: n.id, data: {'phan_hoi': text}));
  }
}

class _ReplyDialog extends StatefulWidget {
  const _ReplyDialog({this.initial});
  final String? initial;

  @override
  State<_ReplyDialog> createState() => _ReplyDialogState();
}

class _ReplyDialogState extends State<_ReplyDialog> {
  late final _text = TextEditingController(text: widget.initial)..addListener(() => setState(() {}));

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final value = _text.text.trim();
    return AppDialog(
      title: Text(l.uwActReply),
      content: SizedBox(
        width: 420,
        child: UnitTextField(
          key: const ValueKey('unit-reply-text'),
          controller: _text,
          autofocus: true,
          maxLength: unitNudgeTextMax,
          minLines: 2,
          maxLines: 5,
          label: l.uwNudgeReplyHint,
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        UnitSubmitButton(
          key: const ValueKey('unit-reply-send'),
          fields: [_text],
          // Máy chủ: 1-500 ký tự, không rỗng.
          onPressed: value.isEmpty ? null : () => Navigator.of(context).pop(value),
          child: Text(l.uwActReply),
        ),
      ],
    );
  }
}

// ---- Thẻ "Nhắc việc" ở màn chính ----

/// Nhắc việc hôm nay, đôn đốc gửi cho mình chưa phản hồi, đôn đốc mình gửi mà "Chưa nhận". Trống ⇒ không hiện gì.
class UnitInboxCard extends StatelessWidget {
  const UnitInboxCard({super.key, required this.snap, required this.onOpenDoc, required this.onOpenOverdue});
  final UnitSnapshot snap;
  final void Function(String id) onOpenDoc;
  final VoidCallback onOpenOverdue;

  @override
  Widget build(BuildContext context) => UnitRecheck(
    next: (now) => snap.nextNotArrived(now),
    builder: (context) {
      final l = AppLocalizations.of(context);
      final t = Theme.of(context).textTheme;
      final p = context.palette;
      final now = unitNow(context);
      final today = UnitDay(vietnamWallClock(now));
      final box = snap.inbox(now);
      if (unitInboxEmpty(box)) return const SizedBox.shrink();
      final (:stale, :toMe, :reminders) = box;
      String docName(String id) {
        final d = snap.doc(id);
        if (d == null) return '';
        return d.number.isEmpty ? d.summary : d.number;
      }

      String who(String id) {
        final n = snap.personName(id);
        return n.isEmpty ? l.uwUnknownPerson : n;
      }

      final overdue = UnitStats.of(snap.homeScope, today).overdue;
      final tiles = <Widget>[
        for (final n in stale)
          ListTile(
            key: ValueKey('unit-inbox-late-${n.id}'),
            leading: Icon(Icons.report_gmailerrorred_outlined, color: p.danger),
            title: Text(l.uwInboxNotArrived(who(n.recipient), docName(n.doc)), style: TextStyle(color: p.danger)),
            subtitle: Text(l.uwInboxNotArrivedSub(unitTime(n.sentAt))),
            onTap: () => onOpenDoc(n.doc),
          ),
        for (final n in toMe)
          ListTile(
            key: ValueKey('unit-inbox-nudge-${n.id}'),
            leading: Icon(Icons.campaign_outlined, color: n.seen ? p.textMuted : p.warning),
            title: Text(l.uwInboxNudge(who(n.sender), docName(n.doc))),
            subtitle: Text([unitTime(n.sentAt), ?n.message].join(' · ')),
            trailing: n.seen ? null : Text(l.uwInboxNew, style: t.labelMedium?.copyWith(color: p.warning)),
            onTap: () => onOpenDoc(n.doc),
          ),
        for (final r in reminders)
          r.mark == UnitReminderMark.summary
              ? ListTile(
                  key: ValueKey('unit-inbox-reminder-${r.id}'),
                  leading: Icon(Icons.summarize_outlined, color: p.danger),
                  // Máy chưa đồng bộ đủ văn bản thì đếm được 0 dù máy chủ đã báo có quá hạn ⇒ không ghi số.
                  title: Text(overdue > 0 ? l.uwInboxSummary(overdue) : l.uwInboxSummaryNoCount),
                  onTap: onOpenOverdue,
                )
              : ListTile(
                  key: ValueKey('unit-inbox-reminder-${r.id}'),
                  leading: Icon(
                    Icons.alarm,
                    color: r.mark == UnitReminderMark.overdue || r.mark == UnitReminderMark.dueToday
                        ? p.danger
                        : p.warning,
                  ),
                  title: Text(docName(r.doc)),
                  subtitle: Text(unitReminderLabel(l, r.mark)),
                  onTap: () => onOpenDoc(r.doc),
                ),
      ];
      return Padding(
        key: const ValueKey('unit-inbox'),
        padding: const EdgeInsets.only(bottom: TsSpace.s6),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              '${l.uwInboxTitle} (${tiles.length})', // l10n-ok
              style: t.titleMedium,
            ),
            const SizedBox(height: TsSpace.s2),
            Card(
              margin: EdgeInsets.zero,
              child: Column(
                children: [
                  for (final (i, w) in tiles.indexed) ...[if (i > 0) const Divider(height: 1), w],
                ],
              ),
            ),
          ],
        ),
      );
    },
  );
}
