// Màn chính chế độ Đơn vị theo vai trò (TT4 mốc D, chủ dự án chốt 23/12): Lãnh đạo "Trễ hạn" (4 ô số liệu + bảng theo bộ
// phận), Trưởng bộ phận "Việc của bộ phận" (cùng bố cục, chỉ bộ phận mình), Văn thư "Sổ đăng ký" (Đến | Đi), Công chức
// "Việc của tôi" (nhóm theo hạn). Bấm ô/dòng ⇒ mở Văn bản đơn vị đã lọc.

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_doc_form.dart';
import 'unit_documents.dart';
import 'unit_nudge.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

/// Mở Văn bản đơn vị với bộ lọc (và văn bản `id` nếu có).
typedef UnitOpenDocs = void Function(UnitDocFilter filter, {String? dept, String? id});

/// Tên thẻ đầu theo vai trò.
String unitHomeLabel(AppLocalizations l, UnitRole role) => switch (role) {
  UnitRole.leader => l.uwNavOverview,
  UnitRole.deptHead => l.uwNavDeptWork,
  UnitRole.clerk => l.uwNavRegistry,
  UnitRole.officer => l.uwNavMyWork,
  _ => l.uwNavHome,
};

class UnitHomePage extends StatelessWidget {
  const UnitHomePage({super.key, required this.onOpen});

  final UnitOpenDocs onOpen;

  @override
  Widget build(BuildContext context) => UnitSnapshotGate(
    builder: (context, snap) => switch (snap.role) {
      UnitRole.leader || UnitRole.deptHead => _Overview(snap: snap, onOpen: onOpen),
      UnitRole.clerk => _Registry(snap: snap, onOpen: onOpen),
      UnitRole.officer => _MyWork(snap: snap, onOpen: onOpen),
      UnitRole.admin || UnitRole.unknown => _NoRole(snap: snap),
    },
  );
}

EdgeInsets _pad(BuildContext context) {
  final narrow = MediaQuery.sizeOf(context).width < 600;
  return EdgeInsets.symmetric(horizontal: narrow ? TsSpace.s4 : TsSpace.s6, vertical: TsSpace.s4);
}

// ---- Lãnh đạo / Trưởng bộ phận ----

class _Overview extends StatelessWidget {
  const _Overview({required this.snap, required this.onOpen});
  final UnitSnapshot snap;
  final UnitOpenDocs onOpen;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final day = unitToday(context);
    final stats = UnitStats.of(snap.homeScope, day);
    final rows = snap.deptRows(day);
    final kpis = [
      (UnitDocFilter.overdue, l.uwKpiOverdue, stats.overdue, Icons.error_outline, p.danger),
      (UnitDocFilter.dueSoon, l.uwKpiDueSoon(3), stats.dueSoon, Icons.schedule, p.warning),
      (UnitDocFilter.waitingExtension, l.uwKpiWaitingExt, stats.waitingExtension, Icons.more_time, p.info),
      (UnitDocFilter.unassigned, l.uwKpiUnassigned, stats.unassigned, Icons.assignment_late_outlined, p.textSecondary),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        UnitHeader(title: unitHomeLabel(l, snap.role), subtitle: _who(snap)),
        Expanded(
          child: ListView(
            padding: _pad(context),
            children: [
              _inbox(snap, onOpen),
              LayoutBuilder(
                builder: (context, c) {
                  final cols = c.maxWidth >= 900 ? 4 : 2;
                  final w = (c.maxWidth - TsSpace.s4 * (cols - 1)) / cols;
                  return Wrap(
                    spacing: TsSpace.s4,
                    runSpacing: TsSpace.s4,
                    children: [
                      for (final (f, label, n, icon, color) in kpis)
                        SizedBox(
                          width: w,
                          child: _Kpi(
                            key: ValueKey('unit-kpi-${f.name}'),
                            label: label,
                            value: n,
                            icon: icon,
                            color: color,
                            onTap: () => onOpen(f),
                          ),
                        ),
                    ],
                  );
                },
              ),
              const SizedBox(height: TsSpace.s6),
              Text(l.uwDeptTable, style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: TsSpace.s2),
              if (rows.isEmpty)
                EmptyState(icon: Icons.account_tree_outlined, title: l.uwNoDepts)
              else
                Card(
                  margin: EdgeInsets.zero,
                  child: Column(
                    children: [
                      if (MediaQuery.sizeOf(context).width >= 600) _DeptRow.header(context),
                      for (final r in rows) ...[
                        const Divider(height: 1),
                        _DeptRow(
                          row: r,
                          onTap: () => onOpen(UnitDocFilter.all, dept: r.dept.id),
                        ),
                      ],
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

Widget _inbox(UnitSnapshot snap, UnitOpenDocs onOpen) => Column(
  crossAxisAlignment: CrossAxisAlignment.stretch,
  children: [
    const UnitNotifyBanner(),
    UnitInboxCard(
      snap: snap,
      onOpenDoc: (id) => onOpen(UnitDocFilter.all, id: id),
      onOpenOverdue: () => onOpen(UnitDocFilter.overdue),
    ),
  ],
);

/// Thẻ mời bật thông báo (TT5 B3): chỉ hiện khi hệ điều hành chưa cho phép (Android 13+ hỏi quyền; Windows luôn được). Giải thích
/// TRƯỚC rồi mới hiện hộp quyền của hệ thống (như nhắc việc P5).
class UnitNotifyBanner extends StatefulWidget {
  const UnitNotifyBanner({super.key});

  @override
  State<UnitNotifyBanner> createState() => _UnitNotifyBannerState();
}

class _UnitNotifyBannerState extends State<UnitNotifyBanner> {
  bool _show = false;
  bool _checked = false;
  bool _busy = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_checked) return;
    _checked = true;
    final n = AppScope.of(context).platform.notifier;
    if (!n.supported) return;
    n.permitted().then((ok) {
      if (mounted && !ok) setState(() => _show = true);
    }, onError: (Object _) {});
  }

  Future<void> _enable() async {
    setState(() => _busy = true);
    final n = AppScope.of(context).platform.notifier;
    var ok = false;
    try {
      ok = await n.requestPermission();
    } on Object {
      ok = false;
    }
    if (!mounted) return;
    setState(() {
      _busy = false;
      _show = !ok;
    });
    if (!ok) showWarning(context, AppLocalizations.of(context).uwNotifyDenied);
  }

  @override
  Widget build(BuildContext context) {
    if (!_show) return const SizedBox.shrink();
    final l = AppLocalizations.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: TsSpace.s4),
      child: Card(
        key: const ValueKey('unit-notify-banner'),
        margin: EdgeInsets.zero,
        child: Padding(
          padding: const EdgeInsets.all(TsSpace.s4),
          child: Row(
            children: [
              const Icon(Icons.notifications_off_outlined),
              const SizedBox(width: TsSpace.s3),
              Expanded(child: Text(l.uwNotifyExplain)),
              const SizedBox(width: TsSpace.s3),
              FilledButton(
                key: const ValueKey('unit-notify-enable'),
                onPressed: _busy ? null : _enable,
                child: Text(l.uwNotifyEnable),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _who(UnitSnapshot s) => [s.me.name, s.unitName].where((x) => x.isNotEmpty).join(' · ');

class _Kpi extends StatelessWidget {
  const _Kpi({
    super.key,
    required this.label,
    required this.value,
    required this.icon,
    required this.color,
    required this.onTap,
  });
  final String label;
  final int value;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final n = NumberFormat.decimalPattern(Localizations.localeOf(context).toLanguageTag()).format(value);
    return Card(
      margin: EdgeInsets.zero,
      child: InkWell(
        borderRadius: BorderRadius.circular(TsRadius.md),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(TsSpace.s4),
          child: MergeSemantics(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(icon, size: 20, color: color),
                const SizedBox(width: TsSpace.s3),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(label, style: t.bodyMedium?.copyWith(color: p.textSecondary)),
                      const SizedBox(height: TsSpace.s1),
                      Text(n, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w600)),
                    ],
                  ),
                ),
                Icon(Icons.chevron_right, color: p.textMuted),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _DeptRow extends StatelessWidget {
  const _DeptRow({required this.row, required this.onTap});
  final UnitDeptRow row;
  final VoidCallback onTap;

  static Widget header(BuildContext context) {
    final l = AppLocalizations.of(context);
    final s = Theme.of(context).textTheme.labelMedium?.copyWith(color: context.palette.textMuted);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
      child: Row(
        children: [
          Expanded(child: Text(l.uwColDept, style: s)),
          _num(Text(l.uwColOverdue, style: s, textAlign: TextAlign.end)),
          _num(Text(l.uwColDueSoon, style: s, textAlign: TextAlign.end)),
          _num(Text(l.uwColOpen, style: s, textAlign: TextAlign.end)),
          const SizedBox(width: 24),
        ],
      ),
    );
  }

  static Widget _num(Widget w) => SizedBox(width: 84, child: w);

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final s = row.stats;
    if (MediaQuery.sizeOf(context).width < 600) {
      // Khổ hẹp: tên một dòng, số liệu có nhãn ở dòng dưới (không bóp tên bộ phận).
      final l = AppLocalizations.of(context);
      final small = t.bodySmall?.copyWith(color: p.textSecondary);
      return InkWell(
        key: ValueKey('unit-dept-${row.dept.id}'),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s3),
          child: MergeSemantics(
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(row.dept.name, style: t.bodyMedium),
                      const SizedBox(height: TsSpace.s1),
                      Wrap(
                        spacing: TsSpace.s3,
                        children: [
                          Text(
                            '${l.uwColOverdue} ${s.overdue}', // l10n-ok
                            style: small?.copyWith(color: s.overdue > 0 ? p.danger : null),
                          ),
                          Text(
                            '${l.uwColDueSoon} ${s.dueSoon}', // l10n-ok
                            style: small?.copyWith(color: s.dueSoon > 0 ? p.warning : null),
                          ),
                          Text('${l.uwColOpen} ${s.open}', style: small), // l10n-ok
                        ],
                      ),
                    ],
                  ),
                ),
                Icon(Icons.chevron_right, size: 24, color: p.textMuted),
              ],
            ),
          ),
        ),
      );
    }
    return InkWell(
      key: ValueKey('unit-dept-${row.dept.id}'),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s3),
        child: MergeSemantics(
          child: Row(
            children: [
              Expanded(
                child: Text(row.dept.name, style: t.bodyMedium, overflow: TextOverflow.ellipsis),
              ),
              _num(
                Text(
                  '${s.overdue}',
                  textAlign: TextAlign.end,
                  style: t.bodyMedium?.copyWith(color: s.overdue > 0 ? p.danger : null, fontWeight: FontWeight.w600),
                ),
              ),
              _num(
                Text(
                  '${s.dueSoon}',
                  textAlign: TextAlign.end,
                  style: t.bodyMedium?.copyWith(color: s.dueSoon > 0 ? p.warning : null),
                ),
              ),
              _num(Text('${s.open}', textAlign: TextAlign.end, style: t.bodyMedium)),
              Icon(Icons.chevron_right, size: 24, color: p.textMuted),
            ],
          ),
        ),
      ),
    );
  }
}

// ---- Văn thư ----

class _Registry extends StatefulWidget {
  const _Registry({required this.snap, required this.onOpen});
  final UnitSnapshot snap;
  final UnitOpenDocs onOpen;

  @override
  State<_Registry> createState() => _RegistryState();
}

class _RegistryState extends State<_Registry> {
  bool _incoming = true;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final c = UnitWorkScope.of(context);
    final day = unitToday(context);
    final snap = widget.snap;
    final filter = _incoming ? UnitDocFilter.incoming : UnitDocFilter.outgoing;
    // Sổ: mới nhập trước (khác danh sách xử lý xếp theo hạn).
    final docs = snap.filter(filter, day)
      ..sort((a, b) => (b.receivedOn ?? b.issuedOn ?? '').compareTo(a.receivedOn ?? a.issuedOn ?? ''));
    final waiting = snap.live.where((d) => d.unassigned && d.incoming).length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        UnitHeader(
          title: l.uwNavRegistry,
          subtitle: _who(snap),
          trailing: FilledButton.icon(
            key: const ValueKey('unit-doc-add'),
            onPressed: () => showUnitDocForm(context, c),
            icon: const Icon(Icons.add),
            label: Text(l.uwNewDoc),
          ),
        ),
        Padding(
          padding: _pad(context).copyWith(bottom: TsSpace.s2),
          child: Wrap(
            spacing: TsSpace.s3,
            runSpacing: TsSpace.s2,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              SegmentedButton<bool>(
                key: const ValueKey('unit-registry-direction'),
                segments: [
                  ButtonSegment(value: true, label: Text(l.uwRegistryIncoming), icon: const Icon(Icons.call_received)),
                  ButtonSegment(value: false, label: Text(l.uwRegistryOutgoing), icon: const Icon(Icons.call_made)),
                ],
                selected: {_incoming},
                onSelectionChanged: (s) => setState(() => _incoming = s.first),
              ),
              if (waiting > 0)
                ActionChip(
                  key: const ValueKey('unit-registry-waiting'),
                  avatar: const Icon(Icons.assignment_late_outlined, size: 18),
                  label: Text(l.uwNeedsDistribution(waiting)),
                  onPressed: () => widget.onOpen(UnitDocFilter.unassigned),
                ),
            ],
          ),
        ),
        Expanded(
          child: ListView(
            padding: _pad(context).copyWith(top: 0),
            children: [
              _inbox(snap, widget.onOpen),
              if (docs.isEmpty)
                EmptyState(icon: Icons.menu_book_outlined, title: l.uwRegistryEmpty)
              else
                for (final (i, d) in docs.indexed) ...[
                  if (i > 0) const SizedBox(height: TsSpace.s2),
                  UnitDocTile(
                    doc: d,
                    snap: snap,
                    day: day,
                    onTap: () => widget.onOpen(filter, id: d.id),
                  ),
                ],
            ],
          ),
        ),
      ],
    );
  }
}

// ---- Công chức ----

class _MyWork extends StatelessWidget {
  const _MyWork({required this.snap, required this.onOpen});
  final UnitSnapshot snap;
  final UnitOpenDocs onOpen;

  // Vẽ lại cả màn đúng mốc 2 giờ: điều kiện "trống" phụ thuộc thẻ Nhắc việc (rà độc lập lượt 2).
  @override
  Widget build(BuildContext context) => UnitRecheck(next: (now) => snap.nextNotArrived(now), builder: _build);

  Widget _build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final day = unitToday(context);
    final w = snap.myWork(day);
    final groups = [
      (l.uwGroupOverdue, w.overdue, p.danger),
      (l.uwGroupSoon, w.soon, p.warning),
      (l.uwGroupDoing, w.doing, p.info),
      (l.uwGroupDone, w.done.take(20).toList(), p.textMuted),
    ];
    // Cùng điều kiện với thẻ Nhắc việc (rà độc lập PR #164): thẻ trống mà nhóm việc trống ⇒ màn trống, thẻ có nội dung ⇒ luôn hiện.
    final empty = groups.every((g) => g.$2.isEmpty) && unitInboxEmpty(snap.inbox(unitNow(context)));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        UnitHeader(title: l.uwNavMyWork, subtitle: _who(snap)),
        Expanded(
          child: empty
              ? EmptyState(icon: Icons.task_alt, title: l.uwMyWorkEmpty)
              : ListView(
                  padding: _pad(context),
                  children: [
                    _inbox(snap, onOpen),
                    for (final (title, docs, color) in groups)
                      if (docs.isNotEmpty) ...[
                        Padding(
                          padding: const EdgeInsets.only(top: TsSpace.s2, bottom: TsSpace.s2),
                          child: Text(
                            '$title (${docs.length})', // l10n-ok
                            style: Theme.of(context).textTheme.titleSmall?.copyWith(color: color),
                          ),
                        ),
                        for (final d in docs)
                          Padding(
                            padding: const EdgeInsets.only(bottom: TsSpace.s2),
                            child: UnitDocTile(
                              doc: d,
                              snap: snap,
                              day: day,
                              onTap: () => onOpen(UnitDocFilter.all, id: d.id),
                            ),
                          ),
                      ],
                  ],
                ),
        ),
      ],
    );
  }
}

// ---- Quản trị / chưa rõ vai trò ----

class _NoRole extends StatelessWidget {
  const _NoRole({required this.snap});
  final UnitSnapshot snap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        UnitHeader(title: l.uwNavHome, subtitle: _who(snap)),
        Expanded(
          child: EmptyState(
            icon: snap.role == UnitRole.admin ? Icons.admin_panel_settings_outlined : Icons.hourglass_empty,
            title: snap.role == UnitRole.admin ? l.uwAdminInfo : l.uwUnknownRole,
          ),
        ),
      ],
    );
  }
}
