// Chi tiết văn bản đơn vị + nút hành động theo vai trò ở chân ngăn (TT4 mốc D). Mỗi thao tác xếp MỘT lệnh qua
// [UnitRepository.send]: trực tuyến ⇒ gửi ngay; ngoại tuyến ⇒ nằm "Chưa gửi" và hiện nhãn trên văn bản.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../data/document_repository.dart' show civilDate;
import '../../services/unit_repository.dart' show UnitItem;
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_attachments.dart';
import 'unit_bulk.dart';
import 'unit_doc_form.dart';
import 'unit_documents.dart';
import 'unit_history.dart';
import 'unit_nudge.dart';
import 'unit_sensitive.dart';
import 'unit_status.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

class UnitDocDetail extends StatelessWidget {
  const UnitDocDetail({super.key});

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final snap = c.snapshot;
    final doc = c.selectedDoc;
    final l = AppLocalizations.of(context);
    if (snap == null || doc == null) return EmptyState(icon: Icons.article_outlined, title: l.uwSelectHint);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final day = unitToday(context);
    final actions = {
      if (!doc.item.localOnly) ...UnitPermissions.of(snap.me, doc),
      if (UnitPermissions.canNudge(snap.me, doc) && snap.nudgeTargets(doc).isNotEmpty) UnitAction.nudge,
    };
    String people(List<String> ids) => ids.map(snap.personName).where((s) => s.isNotEmpty).join(', ');
    String depts(List<String> ids) => ids.map(snap.deptName).where((s) => s.isNotEmpty).join(', ');
    final overdue = doc.daysOverdue(day.date);
    return Column(
      key: ValueKey('unit-detail-${doc.id}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: ListView(
            padding: const EdgeInsets.all(TsSpace.s6),
            children: [
              Text(doc.number.isEmpty ? l.uwNoNumber : doc.number, style: t.titleLarge),
              const SizedBox(height: TsSpace.s1),
              Text(doc.summary, style: t.bodyLarge),
              const SizedBox(height: TsSpace.s2),
              Wrap(
                spacing: TsSpace.s2,
                runSpacing: TsSpace.s1,
                children: [
                  Chip(label: Text(unitStateLabel(l, doc.state)), visualDensity: VisualDensity.compact),
                  if (overdue > 0)
                    Chip(
                      label: Text(l.uwOverdueDays(overdue)),
                      labelStyle: TextStyle(color: p.danger),
                      visualDensity: VisualDensity.compact,
                    ),
                  if (doc.item.unsent) Chip(label: Text(l.uwUnsentTag), visualDensity: VisualDensity.compact),
                ],
              ),
              if (doc.item.localOnly) ...[
                const SizedBox(height: TsSpace.s2),
                Text(l.uwLocalOnlyNote, style: t.bodySmall?.copyWith(color: p.warning)),
              ],
              for (final r in doc.item.rejected)
                Padding(
                  padding: const EdgeInsets.only(top: TsSpace.s2),
                  child: Text(
                    '${unitActionName(l, r.action)}: ${unitRejectReason(l, r.code, action: r.action)}',
                    style: t.bodySmall?.copyWith(color: p.danger),
                  ),
                ),
              UnitNudgesToMe(doc: doc, snap: snap),
              const SizedBox(height: TsSpace.s4),
              _Section(l.uwSectionRegistry, [
                (l.uwFieldDirection, doc.incoming ? l.uwRegistryIncoming : l.uwRegistryOutgoing),
                (doc.incoming ? l.uwFieldIssuer : l.docsColRecipient, doc.issuer),
                (l.uwFieldIssued, unitDate(doc.issuedOn)),
                (l.uwFieldReceived, unitDate(doc.receivedOn)),
                (
                  l.uwUrgencyLabel,
                  switch (doc.urgency) {
                    2 => l.uwFlash,
                    1 => l.uwUrgent,
                    _ => l.uwUrgencyNormal,
                  },
                ),
              ]),
              _Section(l.uwSectionAssignment, [
                (l.uwFieldLeader, snap.personName(doc.directingLeader)),
                (l.uwFieldInstruction, doc.instruction ?? ''),
                (l.uwFieldLeadDept, snap.deptName(doc.leadDept)),
                (l.uwFieldLeadPerson, snap.personName(doc.leadPerson)),
                (l.uwFieldSupportDepts, depts(doc.supportDepts)),
                (l.uwFieldSupportPeople, people(doc.supportPeople)),
                (l.uwFieldDue, unitDate(doc.due)),
                (l.uwFieldExpected, doc.expectedResult ?? ''),
              ]),
              _Section(l.uwSectionProgress, [
                (l.uwFieldProgress, doc.progress > 0 || doc.state.open ? '${doc.progress}%' : ''), // l10n-ok
                (l.uwFieldProgressNote, doc.progressNote ?? ''),
                (l.uwFieldDoneOn, unitDate(doc.doneOn)),
                (l.uwFieldResult, doc.result ?? ''),
              ]),
              UnitAttachments(key: ValueKey('unit-files-${doc.id}'), doc: doc, snap: snap),
              UnitReceipts(doc: doc, snap: snap),
              if (doc.extensions.isNotEmpty) ...[
                Text(l.uwExtTitle, style: t.titleSmall),
                const SizedBox(height: TsSpace.s1),
                for (final e in doc.extensions.reversed)
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(switch (e.state) {
                      'dong_y' => Icons.check_circle_outline,
                      'tu_choi' => Icons.cancel_outlined,
                      _ => Icons.hourglass_top,
                    }),
                    title: Text(l.uwExtLine(snap.personName(e.requester), unitDate(e.until))),
                    subtitle: Text(
                      [
                        switch (e.state) {
                          'dong_y' => l.uwExtApproved,
                          'tu_choi' => l.uwExtRejected,
                          _ => l.uwExtWaiting,
                        },
                        ?e.reason,
                      ].join(' · '),
                    ),
                  ),
              ],
              if (UnitPermissions.canSeeHistory(snap.me, doc))
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: TextButton.icon(
                    key: const ValueKey('unit-history-open'),
                    onPressed: () => openUnitHistory(context, UnitWorkScope.of(context), doc.id),
                    icon: const Icon(Icons.history),
                    label: Text(l.uwHistTitle),
                  ),
                ),
            ],
          ),
        ),
        if (actions.isNotEmpty) _ActionBar(doc: doc, snap: snap, actions: actions),
      ],
    );
  }
}

class _Section extends StatelessWidget {
  const _Section(this.title, this.rows);
  final String title;
  final List<(String, String)> rows;

  @override
  Widget build(BuildContext context) {
    final shown = rows.where((r) => r.$2.trim().isNotEmpty).toList();
    if (shown.isEmpty) return const SizedBox.shrink();
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    return Padding(
      padding: const EdgeInsets.only(bottom: TsSpace.s4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: t.titleSmall),
          const SizedBox(height: TsSpace.s1),
          for (final (k, v) in shown)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: MergeSemantics(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      width: 150,
                      child: Text(k, style: t.bodySmall?.copyWith(color: p.textMuted)),
                    ),
                    Expanded(child: Text(v, style: t.bodyMedium)),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _ActionBar extends StatelessWidget {
  const _ActionBar({required this.doc, required this.snap, required this.actions});
  final UnitDoc doc;
  final UnitSnapshot snap;
  final Set<UnitAction> actions;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final c = UnitWorkScope.of(context);
    // Thứ tự: việc chính của vai trò trước, việc ít dùng sau.
    const order = [
      UnitAction.assign,
      UnitAction.distribute,
      UnitAction.delegate,
      UnitAction.nudge,
      UnitAction.progress,
      UnitAction.complete,
      UnitAction.reviewExtension,
      UnitAction.requestExtension,
      UnitAction.changeDue,
      UnitAction.reopen,
      UnitAction.register,
      UnitAction.cancel,
      UnitAction.trash,
    ];
    final shown = [
      for (final a in order)
        if (actions.contains(a)) a,
    ];
    Widget button(UnitAction a, {required bool main, bool oneLine = false}) {
      final key = ValueKey('unit-act-${a.name}');
      void run() => unawaited(runUnitAction(context, c, doc, snap, a));
      final label = Text(
        unitActionName(l, a.command),
        maxLines: oneLine ? 1 : null,
        overflow: oneLine ? TextOverflow.ellipsis : null,
      );
      return main
          ? FilledButton(key: key, onPressed: run, child: label)
          : OutlinedButton(key: key, onPressed: run, child: label);
    }

    return LayoutBuilder(
      builder: (context, box) {
        // Ngăn hẹp hoặc màn thấp: MỘT hàng, phần còn lại vào "Thao tác khác". Xếp đủ nút thì chúng chiếm tới 40% màn điện thoại và
        // che văn bản.
        final small = box.maxWidth / textFactor(context) < Breakpoints.compact || isShort(context);
        // Chữ to thì một hàng chỉ đủ chỗ cho một việc chính.
        final direct = textFactor(context) > 1.31 ? 1 : 2;
        final Widget bar;
        if (small && shown.length > direct) {
          final rest = shown.skip(direct).toList();
          bar = Row(
            children: [
              for (final (i, a) in shown.take(direct).indexed) ...[
                Expanded(child: button(a, main: i == 0, oneLine: true)),
                const SizedBox(width: TsSpace.s2),
              ],
              PopupMenuButton<UnitAction>(
                key: const ValueKey('unit-act-more'),
                tooltip: l.uwBulkMore,
                icon: const Icon(Icons.more_vert),
                onSelected: (a) => unawaited(runUnitAction(context, c, doc, snap, a)),
                itemBuilder: (_) => [
                  for (final a in rest)
                    PopupMenuItem(
                      key: ValueKey('unit-act-${a.name}'),
                      value: a,
                      child: Text(unitActionName(l, a.command)),
                    ),
                ],
              ),
            ],
          );
        } else {
          bar = Wrap(
            spacing: TsSpace.s2,
            runSpacing: TsSpace.s2,
            children: [for (final (i, a) in shown.indexed) button(a, main: i == 0)],
          );
        }
        return Material(
          color: Theme.of(context).colorScheme.surfaceContainer,
          child: SafeArea(
            top: false,
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: small ? TsSpace.s2 : TsSpace.s3),
              child: bar,
            ),
          ),
        );
      },
    );
  }
}

/// Mở hộp thao tác `a` rồi xếp lệnh. Người dùng huỷ ⇒ không gửi gì.
Future<void> runUnitAction(
  BuildContext context,
  UnitWorkController c,
  UnitDoc doc,
  UnitSnapshot snap,
  UnitAction a,
) async {
  final l = AppLocalizations.of(context);
  // Ngăn chi tiết có thể đã bị gỡ khi hộp thoại đóng (thu hồi) ⇒ báo qua Navigator gốc, vẫn còn trong cây.
  final host = Navigator.of(context, rootNavigator: true).context;
  try {
    await _runUnitAction(context, c, doc, snap, a);
  } on StateError {
    // Chế độ Đơn vị dừng (thu hồi, rời, tắt) trong lúc hộp thoại còn mở ⇒ kho từ chối ghi; báo thay vì lỗi không ai bắt (rà độc lập lượt 2).
    final at = context.mounted ? context : host;
    if (at.mounted) showWarning(at, l.uwModeStopped);
  } on Object catch (e) {
    final at = context.mounted ? context : host;
    if (at.mounted) showError(at, e);
  }
}

Future<void> _runUnitAction(
  BuildContext context,
  UnitWorkController c,
  UnitDoc doc,
  UnitSnapshot snap,
  UnitAction a,
) async {
  final l = AppLocalizations.of(context);
  if (a == UnitAction.nudge) {
    // Lệnh không mã bản ghi, không `base_version`; tự báo "Đã ghi thao tác".
    await runUnitNudge(context, c, doc, snap);
    return;
  }
  final repo = c.repo;
  final today = civilDate(unitToday(context).date);
  Future<void> send(Map<String, Object?> data) async {
    await repo.send(a.command, id: doc.id, baseVersion: doc.version, data: data);
  }

  Future<bool> confirm(String title, String body) => confirmDanger(
    context,
    title: title,
    body: body,
    action: title,
    show: (b) => showUnitDialog(context, c, builder: b),
  );

  switch (a) {
    case UnitAction.register:
      await showUnitDocForm(context, c, existing: doc);
      return;
    case UnitAction.reopen:
      if (!await confirm(l.uwActReopen, l.uwReopenBody)) return;
      await send({'trang_thai': 'dang_xu_ly', 'ngay_hoan_thanh': null});
    case UnitAction.cancel:
      if (!await confirm(l.uwActCancel, l.uwCancelBody)) return;
      await send({'trang_thai': 'huy'});
    case UnitAction.reviewExtension:
      final ext = doc.waitingExtension;
      if (ext == null) return;
      final ok = await showUnitDialog<bool>(
        context,
        c,
        builder: (ctx) => AppDialog(
          title: Text(l.uwActReviewExt),
          content: Text(
            [
              l.uwExtLine(snap.personName(ext.requester), unitDate(ext.until)),
              if (doc.due != null) l.uwExtCurrentDue(unitDate(doc.due)),
              ?ext.reason,
            ].join('\n'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(), child: Text(l.uwCancelAction)),
            OutlinedButton(
              key: const ValueKey('unit-ext-reject'),
              onPressed: () => Navigator.of(ctx).pop(false),
              child: Text(l.uwExtReject),
            ),
            FilledButton(
              key: const ValueKey('unit-ext-approve'),
              onPressed: () => Navigator.of(ctx).pop(true),
              child: Text(l.uwExtApprove),
            ),
          ],
        ),
      );
      if (ok == null) return;
      await repo.send(a.command, id: ext.id, baseVersion: ext.version, data: {'dong_y': ok});
    case UnitAction.requestExtension:
      final r = await showUnitDialog<({String date, String reason})>(
        context,
        c,
        builder: (_) => _ExtensionDialog(after: doc.due ?? today),
      );
      if (r == null) return;
      await repo.send(
        a.command,
        id: newUnitId(),
        data: {'van_ban': doc.id, 'han_de_nghi': r.date, if (r.reason.isNotEmpty) 'ly_do': r.reason},
      );
    case UnitAction.changeDue:
      final d = await pickUnitDate(context, initial: doc.due ?? today, first: doc.receivedOn ?? today);
      if (d == null) return;
      await send({'han_xu_ly': d});
    case UnitAction.progress:
      final r = await showUnitDialog<({int percent, String note})>(
        context,
        c,
        builder: (_) => _ProgressDialog(doc: doc),
      );
      if (r == null) return;
      await send({'tien_do_phan_tram': r.percent, 'trang_thai': 'dang_xu_ly', 'ghi_chu_tien_do': r.note});
    case UnitAction.complete:
      final r = await showUnitDialog<({String date, String result})>(
        context,
        c,
        builder: (_) => _CompleteDialog(today: today),
      );
      if (r == null) return;
      await send({'trang_thai': 'hoan_thanh', 'ngay_hoan_thanh': r.date, if (r.result.isNotEmpty) 'ket_qua': r.result});
    case UnitAction.assign || UnitAction.distribute || UnitAction.delegate:
      final data = await showUnitDialog<Map<String, Object?>>(
        context,
        c,
        builder: (_) => _AssignDialog(doc: doc, snap: snap, action: a, today: today),
      );
      if (data == null) return;
      await send(data);
    case UnitAction.trash:
      await trashUnitDocs(context, c, [doc]);
      return;
    case UnitAction.nudge:
      return;
  }
  if (context.mounted) showInfo(context, l.uwQueued);
}

/// Hộp hoàn thành; `count` = số văn bản khi làm nhiều.
Future<({String date, String result})?> askUnitComplete(
  BuildContext context,
  UnitWorkController c,
  String today,
  int count,
) => showUnitDialog(
  context,
  c,
  builder: (_) => _CompleteDialog(today: today, count: count),
);

/// Hộp giao việc / phân phối cho `count` văn bản: chỉ trả trường người dùng đã điền (`nguoi_chu_tri` luôn có khi giao việc, vì đổi bộ
/// phận chủ trì thì người chủ trì cũ không còn hợp lệ).
Future<Map<String, Object?>?> askUnitAssign(
  BuildContext context,
  UnitWorkController c,
  UnitSnapshot snap,
  UnitAction action,
  String today,
  int count,
) async {
  const blank = UnitDoc(UnitItem(kind: 'van_ban', id: '', version: 0, data: {}));
  final data = await showUnitDialog<Map<String, Object?>>(
    context,
    c,
    builder: (_) => _AssignDialog(doc: blank, snap: snap, action: action, today: today, count: count),
  );
  if (data == null) return null;
  return {
    for (final MapEntry(:key, :value) in data.entries)
      if (key == 'nguoi_chu_tri' || !(value == null || value == '' || (value is List && value.isEmpty))) key: value,
  };
}

/// Chọn ngày (`YYYY-MM-DD`) trong khoảng [first, +3 năm].
/// `d` kẹp vào [first, last].
DateTime clampDate(DateTime d, DateTime first, DateTime last) =>
    d.isBefore(first) ? first : (d.isAfter(last) ? last : d);

Future<String?> pickUnitDate(BuildContext context, {required String initial, required String first}) async {
  final f = DateTime.tryParse(first) ?? DateTime.now();
  final last = DateTime(f.year + 3, 12, 31);
  // Kẹp ngày đang lưu vào khoảng chọn được (dữ liệu từ máy khác có thể ngoài khoảng ⇒ showDatePicker assert).
  final i = clampDate(DateTime.tryParse(initial) ?? f, f, last);
  final d = await showDatePicker(context: context, initialDate: i, firstDate: f, lastDate: last);
  return d == null ? null : civilDate(d);
}

class _DateField extends StatelessWidget {
  const _DateField({required this.label, required this.value, required this.onPick, this.fieldKey});
  final String label;
  final String? value;
  final VoidCallback onPick;
  final Key? fieldKey;

  @override
  Widget build(BuildContext context) => InkWell(
    key: fieldKey,
    onTap: onPick,
    child: InputDecorator(
      decoration: InputDecoration(labelText: label, suffixIcon: const Icon(Icons.event_outlined)),
      child: Text(value == null ? AppLocalizations.of(context).uwPickDate : unitDate(value)),
    ),
  );
}

class _ProgressDialog extends StatefulWidget {
  const _ProgressDialog({required this.doc});
  final UnitDoc doc;

  @override
  State<_ProgressDialog> createState() => _ProgressDialogState();
}

class _ProgressDialogState extends State<_ProgressDialog> {
  late double _percent = widget.doc.progress.toDouble();
  late final _note = TextEditingController(text: widget.doc.progressNote);

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      title: Text(l.uwActProgress),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Expanded(
                  child: Slider(
                    key: const ValueKey('unit-progress-slider'),
                    value: _percent,
                    max: 100,
                    divisions: 20,
                    label: '${_percent.round()}%', // l10n-ok
                    onChanged: (v) => setState(() => _percent = v),
                  ),
                ),
                SizedBox(width: 48, child: Text('${_percent.round()}%')), // l10n-ok
              ],
            ),
            UnitTextField(
              key: const ValueKey('unit-progress-note'),
              controller: _note,
              maxLength: 4000,
              minLines: 2,
              maxLines: 5,
              label: l.uwFieldProgressNote,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        UnitSubmitButton(
          key: const ValueKey('unit-dialog-save'),
          fields: [_note],
          onPressed: () => Navigator.of(context).pop((percent: _percent.round(), note: _note.text.trim())),
          child: Text(l.uwSave),
        ),
      ],
    );
  }
}

class _CompleteDialog extends StatefulWidget {
  const _CompleteDialog({required this.today, this.count});
  final String today;
  final int? count;

  @override
  State<_CompleteDialog> createState() => _CompleteDialogState();
}

class _CompleteDialogState extends State<_CompleteDialog> {
  late String _date = widget.today;
  final _result = TextEditingController();

  @override
  void dispose() {
    _result.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      title: Text(l.uwActComplete),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (widget.count case final n?) ...[Text(l.uwBulkApplies(n)), const SizedBox(height: TsSpace.s3)],
            _DateField(
              label: l.uwFieldDoneOn,
              value: _date,
              onPick: () async {
                // Ngày hoàn thành không sau hôm nay (máy chủ: `han_sai`).
                final t = DateTime.parse(widget.today);
                final d = await showDatePicker(
                  context: context,
                  initialDate: DateTime.parse(_date),
                  firstDate: DateTime(t.year - 1),
                  lastDate: t,
                );
                if (d != null) setState(() => _date = civilDate(d));
              },
            ),
            const SizedBox(height: TsSpace.s3),
            UnitTextField(
              key: const ValueKey('unit-complete-result'),
              controller: _result,
              maxLength: 4000,
              minLines: 2,
              maxLines: 5,
              label: l.uwFieldResult,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        UnitSubmitButton(
          key: const ValueKey('unit-dialog-save'),
          fields: [_result],
          onPressed: () => Navigator.of(context).pop((date: _date, result: _result.text.trim())),
          child: Text(l.uwActComplete),
        ),
      ],
    );
  }
}

class _ExtensionDialog extends StatefulWidget {
  const _ExtensionDialog({required this.after});

  /// Hạn hiện tại: hạn đề nghị phải SAU ngày này.
  final String after;

  @override
  State<_ExtensionDialog> createState() => _ExtensionDialogState();
}

class _ExtensionDialogState extends State<_ExtensionDialog> {
  String? _date;
  final _reason = TextEditingController();

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final first = DateTime.parse(widget.after).add(const Duration(days: 1));
    return AppDialog(
      title: Text(l.uwActRequestExt),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            _DateField(
              fieldKey: const ValueKey('unit-ext-date'),
              label: l.uwExtNewDue,
              value: _date,
              onPick: () async {
                final d = await pickUnitDate(context, initial: _date ?? civilDate(first), first: civilDate(first));
                if (d != null) setState(() => _date = d);
              },
            ),
            const SizedBox(height: TsSpace.s3),
            UnitTextField(
              key: const ValueKey('unit-ext-reason'),
              controller: _reason,
              maxLength: 2000,
              minLines: 2,
              maxLines: 4,
              label: l.uwExtReason,
            ),
          ],
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        UnitSubmitButton(
          key: const ValueKey('unit-dialog-save'),
          fields: [_reason],
          onPressed: _date == null
              ? null
              : () => Navigator.of(context).pop((date: _date!, reason: _reason.text.trim())),
          child: Text(l.uwActRequestExt),
        ),
      ],
    );
  }
}

/// Giao việc (lãnh đạo), phân phối (văn thư: không hạn, không người), phân công trong bộ phận (trưởng bộ phận: chỉ người).
class _AssignDialog extends StatefulWidget {
  const _AssignDialog({required this.doc, required this.snap, required this.action, required this.today, this.count});
  final UnitDoc doc;
  final UnitSnapshot snap;
  final UnitAction action;
  final String today;

  /// Số văn bản khi giao nhiều ([doc] rỗng).
  final int? count;

  @override
  State<_AssignDialog> createState() => _AssignDialogState();
}

class _AssignDialogState extends State<_AssignDialog> {
  // Lãnh đạo phụ trách: bộ phận chủ trì ngoài danh sách chọn được ⇒ bắt đầu trống (phải chọn lại), không ngầm gửi bộ phận cũ.
  late String? _leadDept = widget.doc.leadDept != null && _depts.any((d) => d.id == widget.doc.leadDept)
      ? widget.doc.leadDept
      : null;
  late String? _leadPerson = widget.doc.leadPerson;
  late final Set<String> _supportDepts = {...widget.doc.supportDepts};
  late final Set<String> _supportPeople = {...widget.doc.supportPeople};
  // Giao nhiều: để trống (giữ lãnh đạo chỉ đạo của từng văn bản), không tự điền mình - người đang chỉ đạo sẽ mất quyền xem.
  late String? _leader =
      widget.doc.directingLeader ??
      (widget.snap.role == UnitRole.leader && widget.count == null ? widget.snap.me.id : null);
  late String? _due = widget.doc.due;
  late final _instruction = TextEditingController(text: widget.doc.instruction);
  late final _expected = TextEditingController(text: widget.doc.expectedResult);

  bool get _assign => widget.action == UnitAction.assign;
  bool get _delegate => widget.action == UnitAction.delegate;
  String? get _myDept => widget.snap.me.dept;

  /// Trưởng bộ phận chỉ đổi người chủ trì khi bộ phận mình chủ trì.
  bool get _canPickLead => !_delegate || widget.doc.leadDept == _myDept;

  /// Văn thư không ghi được `nguoi_chu_tri` ⇒ đổi bộ phận chủ trì khi đã có người chủ trì sẽ bị máy chủ từ chối (`nguoi_khong_hop_le`).
  bool get _deptLocked => widget.action == UnitAction.distribute && widget.doc.leadPerson != null;

  /// Người phối hợp còn giữ khi giao việc: không trùng người chủ trì (máy chủ `kiemGiao` trả `nguoi_khong_hop_le`), và không thuộc bộ
  /// phận phối hợp vừa BỎ CHỌN trong hộp này (người đó rời theo bộ phận). Người phối hợp sẵn có ở bộ phận khác giữ nguyên.
  bool _supportOk(String id) {
    if (id == _leadPerson) return false;
    final d = widget.snap.people[id]?.dept;
    return d == null || d == _leadDept || _supportDepts.contains(d) || !widget.doc.supportDepts.contains(d);
  }

  @override
  void dispose() {
    _instruction.dispose();
    _expected.dispose();
    super.dispose();
  }

  List<UnitDept> get _depts {
    final me = widget.snap.me;
    // Lãnh đạo có phân công chỉ giao cho bộ phận mình phụ trách (máy chủ kiểm lại).
    if (_assign && me.oversees.isNotEmpty) {
      return [
        for (final d in widget.snap.depts)
          if (me.oversees.contains(d.id)) d,
      ];
    }
    return widget.snap.depts;
  }

  Map<String, Object?> _result() {
    final instruction = _instruction.text.trim();
    if (_delegate) {
      // Người phối hợp của bộ phận khác giữ nguyên (mục 3a).
      final others = [
        for (final id in widget.doc.supportPeople)
          if (widget.snap.people[id]?.dept != _myDept) id,
      ];
      return {
        if (_canPickLead && _leadPerson != null) 'nguoi_chu_tri': _leadPerson,
        'nguoi_phoi_hop': [
          ...others,
          for (final id in _supportPeople)
            if (widget.snap.people[id]?.dept == _myDept && id != _leadPerson) id,
        ],
      };
    }
    return {
      if (!_deptLocked) 'bo_phan_chu_tri': _leadDept,
      'bo_phan_phoi_hop': [
        for (final d in _supportDepts)
          if (d != _leadDept) d,
      ],
      'lanh_dao_chi_dao': _leader,
      // Trường chữ: máy chủ nhận chuỗi (rỗng = xoá), KHÔNG nhận null (`van-ban.ts` `chuoiCoTran`).
      'y_kien_chi_dao': instruction,
      if (_assign) ...{
        'nguoi_chu_tri': _leadPerson,
        'nguoi_phoi_hop': [
          for (final id in _supportPeople)
            if (_supportOk(id)) id,
        ],
        // Chỉ gửi hạn khi đổi: máy chủ kiểm hạn ≥ ngày đến (hoặc hôm nay) mỗi khi lệnh có `han_xu_ly` ⇒ gửi lại hạn cũ của văn bản
        // quá hạn sẽ bị `han_sai` dù người dùng không đổi hạn.
        if (_due != widget.doc.due) 'han_xu_ly': _due,
        'ket_qua_du_kien': _expected.text.trim(),
      },
    };
  }

  bool get _valid => _delegate ? true : _leadDept != null;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final snap = widget.snap;
    final title = unitActionName(l, widget.action.command);
    final personDept = _delegate ? _myDept : _leadDept;
    final leadCandidates = snap.peopleIn(personDept);
    final supportCandidates = _delegate
        ? snap.peopleIn(_myDept)
        : [
            for (final d in {?_leadDept, ..._supportDepts}) ...snap.peopleIn(d),
            // Người đang phối hợp ở bộ phận khác vẫn hiện để bỏ chọn được (không gửi ngầm người không thấy trên hộp).
            for (final id in _supportPeople)
              // Không có trong danh bạ đơn vị trên máy (vd. tài khoản vừa rời) vẫn hiện để bỏ chọn được.
              if (_supportOk(id) && !{?_leadDept, ..._supportDepts}.contains(snap.people[id]?.dept))
                snap.people[id] ?? UnitPerson(id: id, name: l.uwUnknownPerson, role: UnitRole.unknown),
          ];
    return AppDialog(
      title: Text(title),
      content: SizedBox(
        width: 520,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (widget.count case final n?) ...[Text(l.uwBulkAssignNote(n)), const SizedBox(height: TsSpace.s3)],
              if (!_delegate) ...[
                DropdownButtonFormField<String>(
                  isExpanded: true,
                  key: const ValueKey('unit-assign-dept'),
                  initialValue: _depts.any((d) => d.id == _leadDept) ? _leadDept : null,
                  decoration: InputDecoration(labelText: l.uwFieldLeadDept),
                  items: [for (final d in _depts) DropdownMenuItem(value: d.id, child: Text(d.name))],
                  onChanged: _deptLocked
                      ? null
                      : (v) => setState(() {
                          _leadDept = v;
                          _leadPerson = null;
                        }),
                ),
                if (_deptLocked)
                  Padding(
                    padding: const EdgeInsets.only(top: TsSpace.s1),
                    child: Text(l.uwDeptLockedHasPerson, style: Theme.of(context).textTheme.bodySmall),
                  ),
                const SizedBox(height: TsSpace.s3),
              ],
              if ((_assign || _delegate) && _canPickLead) ...[
                DropdownButtonFormField<String?>(
                  isExpanded: true,
                  key: ValueKey('unit-assign-person-$personDept'),
                  initialValue: leadCandidates.any((p) => p.id == _leadPerson) ? _leadPerson : null,
                  decoration: InputDecoration(labelText: l.uwFieldLeadPerson),
                  items: [
                    DropdownMenuItem<String?>(child: Text(l.uwNobody)),
                    for (final p in leadCandidates) DropdownMenuItem(value: p.id, child: Text(p.name)),
                  ],
                  onChanged: (v) => setState(() {
                    _leadPerson = v;
                    if (v != null) _supportPeople.remove(v);
                  }),
                ),
                const SizedBox(height: TsSpace.s3),
              ],
              if (!_delegate) ...[
                Text(l.uwFieldSupportDepts, style: Theme.of(context).textTheme.labelLarge),
                Wrap(
                  spacing: TsSpace.s2,
                  children: [
                    for (final d in snap.depts)
                      if (d.id != _leadDept)
                        FilterChip(
                          label: Text(d.name),
                          selected: _supportDepts.contains(d.id),
                          onSelected: (on) => setState(() => on ? _supportDepts.add(d.id) : _supportDepts.remove(d.id)),
                        ),
                  ],
                ),
                const SizedBox(height: TsSpace.s3),
              ],
              if ((_assign || _delegate) && supportCandidates.isNotEmpty) ...[
                Text(l.uwFieldSupportPeople, style: Theme.of(context).textTheme.labelLarge),
                Wrap(
                  spacing: TsSpace.s2,
                  children: [
                    for (final p in supportCandidates)
                      if (p.id != _leadPerson)
                        FilterChip(
                          label: Text(p.name),
                          selected: _supportPeople.contains(p.id),
                          onSelected: (on) =>
                              setState(() => on ? _supportPeople.add(p.id) : _supportPeople.remove(p.id)),
                        ),
                  ],
                ),
                const SizedBox(height: TsSpace.s3),
              ],
              if (!_delegate) ...[
                DropdownButtonFormField<String?>(
                  isExpanded: true,
                  initialValue: snap.leaders.any((p) => p.id == _leader) ? _leader : null,
                  decoration: InputDecoration(labelText: l.uwFieldLeader),
                  items: [
                    DropdownMenuItem<String?>(child: Text(l.uwNobody)),
                    for (final p in snap.leaders) DropdownMenuItem(value: p.id, child: Text(p.name)),
                  ],
                  onChanged: (v) => setState(() => _leader = v),
                ),
                const SizedBox(height: TsSpace.s3),
                UnitTextField(
                  key: const ValueKey('unit-assign-instruction'),
                  controller: _instruction,
                  maxLength: 4000,
                  minLines: 2,
                  maxLines: 5,
                  label: l.uwFieldInstruction,
                ),
              ],
              if (_assign) ...[
                const SizedBox(height: TsSpace.s2),
                _DateField(
                  fieldKey: const ValueKey('unit-assign-due'),
                  label: l.uwFieldDue,
                  value: _due,
                  onPick: () async {
                    final d = await pickUnitDate(
                      context,
                      initial: _due ?? widget.today,
                      first: widget.doc.receivedOn ?? widget.today,
                    );
                    if (d != null) setState(() => _due = d);
                  },
                ),
                const SizedBox(height: TsSpace.s3),
                UnitTextField(controller: _expected, maxLength: 4000, label: l.uwFieldExpected),
              ],
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        UnitSubmitButton(
          key: const ValueKey('unit-dialog-save'),
          // Chỉ xét ô đang hiện: chữ cũ ở ô ẩn không được gửi, không được khoá nút.
          fields: [if (!_delegate) _instruction, if (_assign) _expected],
          onPressed: _valid ? () => Navigator.of(context).pop(_result()) : null,
          child: Text(title),
        ),
      ],
    );
  }
}
