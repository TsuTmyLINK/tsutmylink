import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart';
import '../../data/document_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../ui/widgets/page_title.dart';
import '../directory/my_systems.dart';
import '../documents/document_labels.dart';

/// Số ngày của biểu đồ hạn xử lý và dải tình trạng hệ thống.
const dashboardDays = 7;

/// Còn ít hơn số ngày này thì cảnh báo chứng thư TLS sắp hết hạn.
const certWarnDays = 14;

/// Mốc 0 giờ (giờ địa phương) của [days] ngày kết thúc hôm nay, thêm mốc 0 giờ ngày mai: `days + 1` mốc tăng dần.
/// Tính theo lịch (không cộng 24 giờ) để đúng cả khi đổi giờ mùa hè.
List<int> dayBounds(DateTime now, {int days = dashboardDays}) => [
  for (var i = 0; i <= days; i++) DateTime(now.year, now.month, now.day - days + 1 + i).millisecondsSinceEpoch,
];

/// Tình trạng gộp của một ngày: sập hết ⇒ đỏ; có lượt sập/chậm ⇒ vàng; toàn tốt ⇒ xanh; chưa kiểm ⇒ `null`.
HealthState? bucketState(HealthBucketDto b) {
  if (b.up + b.slow + b.down == 0) return null;
  if (b.up + b.slow == 0) return HealthState.down;
  if (b.down > 0 || b.slow > 0) return HealthState.slow;
  return HealthState.up;
}

/// Trang Tổng quan (P6): số văn bản theo trạng thái, quá hạn, sắp tới hạn, hạn 7 ngày tới, tình trạng hệ thống 7 ngày.
/// Chỉ đọc kho cục bộ - không gọi mạng (giám sát nền là việc khác, theo ADR-0007).
class DashboardPage extends StatefulWidget {
  const DashboardPage({super.key});

  @override
  State<DashboardPage> createState() => _DashboardPageState();
}

typedef _Data = ({DocumentStatsDto docs, List<SystemHealthDto> health, List<SystemDto> mine, DateTime now});

class _DashboardPageState extends State<DashboardPage> {
  _Data? _data;
  Object? _error;
  bool _loading = false;
  int _gen = 0;
  Listenable? _changes;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final scope = AppScope.of(context);
    final next = Listenable.merge([scope.documentChanges, scope.changes]);
    _changes?.removeListener(_load);
    _changes = next..addListener(_load);
    unawaited(_load());
  }

  @override
  void dispose() {
    _changes?.removeListener(_load);
    super.dispose();
  }

  Future<void> _load() async {
    final scope = AppScope.of(context);
    final gen = ++_gen;
    setState(() => _loading = true);
    final now = scope.platform.now();
    try {
      final docs = scope.documents.stats(civilDate(now), days: dashboardDays);
      final health = scope.repository.monitorOverview(dayBounds(now));
      final (m, s) = (scope.repository.mySystems(), scope.repository.systems());
      // `Future.wait` ném đúng lỗi gốc để báo cho người dùng; `.wait` của bản ghi thì bọc lại và mất mã lỗi.
      await Future.wait([docs, health, m, s]);
      final (stats, overview, mine, systems) = (await docs, await health, await m, await s);
      final data = (docs: stats, health: overview, mine: systems.where((s) => mine.contains(s.id)).toList(), now: now);
      if (!mounted || gen != _gen) return;
      setState(() {
        _data = data;
        _error = null;
        _loading = false;
      });
    } on Object catch (e) {
      if (!mounted || gen != _gen) return;
      setState(() {
        _error = e;
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final narrow = MediaQuery.sizeOf(context).width < 600;
    final data = _data;
    final Widget body;
    if (data == null && _error != null) {
      body = EmptyState(
        icon: Icons.error_outline,
        title: l.dashLoadError,
        action: OutlinedButton(onPressed: _load, child: Text(l.dashRefresh)),
      );
    } else if (data == null) {
      body = const Center(child: CircularProgressIndicator());
    } else {
      body = _Content(data: data);
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: EdgeInsets.fromLTRB(narrow ? TsSpace.s4 : TsSpace.s6, TsSpace.s4, TsSpace.s2, 0),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    PageTitle(l.dashTitle),
                    const SizedBox(height: TsSpace.s1),
                    Text(l.dashLocalOnly, style: t.bodySmall?.copyWith(color: p.textSecondary)),
                  ],
                ),
              ),
              IconButton(tooltip: l.dashRefresh, onPressed: _loading ? null : _load, icon: const Icon(Icons.refresh)),
            ],
          ),
        ),
        Expanded(child: body),
      ],
    );
  }
}

class _Content extends StatelessWidget {
  const _Content({required this.data});
  final _Data data;

  @override
  Widget build(BuildContext context) {
    final width = MediaQuery.sizeOf(context).width;
    final narrow = width < 600;
    final docs = data.docs;
    final twoCol = width >= 1100;
    final status = _Panel(child: _StatusPanel(stats: docs));
    final due = _Panel(
      child: _DuePanel(stats: docs, now: data.now),
    );
    return ListView(
      padding: EdgeInsets.symmetric(horizontal: narrow ? TsSpace.s4 : TsSpace.s6, vertical: TsSpace.s4),
      children: [
        _Kpis(stats: docs),
        const SizedBox(height: TsSpace.s4),
        if (twoCol)
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(child: status),
                const SizedBox(width: TsSpace.s4),
                Expanded(child: due),
              ],
            ),
          )
        else ...[
          status,
          const SizedBox(height: TsSpace.s4),
          due,
        ],
        const SizedBox(height: TsSpace.s4),
        if (data.mine.isNotEmpty) ...[
          MySystemsStatusCard(mine: data.mine, health: data.health, now: data.now),
          const SizedBox(height: TsSpace.s4),
        ],
        _Panel(
          child: _HealthPanel(health: data.health, now: data.now),
        ),
      ],
    );
  }
}

class _Panel extends StatelessWidget {
  const _Panel({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Card(
    margin: EdgeInsets.zero,
    // Giữ nút ngữ nghĩa riêng cho từng cột/ô (đọc màn hình đọc từng số liệu, không gộp cả thẻ).
    semanticContainer: false,
    child: Padding(padding: const EdgeInsets.all(TsSpace.s4), child: child),
  );
}

// ---- Ô số liệu ----

class _Kpis extends StatelessWidget {
  const _Kpis({required this.stats});
  final DocumentStatsDto stats;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final (i, o) = (stats.incoming, stats.outgoing);
    final open = i.new_ + i.inProgress + o.new_ + o.inProgress;
    final soon = stats.dueByDay.take(dueSoonDays).fold(0, (a, b) => a + b);
    final tiles = [
      _Kpi(label: l.dashOpenDocs, hint: l.dashOpenDocsHint, value: open, icon: Icons.inbox_outlined, color: p.info),
      _Kpi(label: l.dashOverdue, value: stats.overdue, icon: Icons.error_outline, color: p.danger),
      _Kpi(
        label: l.dashDueSoon,
        hint: l.dashDueSoonHint(dueSoonDays),
        value: soon,
        icon: Icons.schedule,
        color: p.warning,
      ),
      _Kpi(label: l.dashDone, value: i.done + o.done, icon: Icons.check_circle_outline, color: p.success),
    ];
    return LayoutBuilder(
      builder: (context, c) {
        final cols = c.maxWidth >= 900 ? 4 : 2;
        final w = (c.maxWidth - TsSpace.s4 * (cols - 1)) / cols;
        return Wrap(
          spacing: TsSpace.s4,
          runSpacing: TsSpace.s4,
          children: [for (final k in tiles) SizedBox(width: w, child: k)],
        );
      },
    );
  }
}

class _Kpi extends StatelessWidget {
  const _Kpi({required this.label, required this.value, required this.icon, required this.color, this.hint});
  final String label;
  final String? hint;
  final int value;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final n = NumberFormat.decimalPattern(Localizations.localeOf(context).toLanguageTag()).format(value);
    return MergeSemantics(
      child: _Panel(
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
                  if (hint != null) Text(hint!, style: t.bodySmall?.copyWith(color: p.textMuted)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ---- Văn bản theo trạng thái: thanh xếp đoạn cho mỗi loại + chú giải ----

class _StatusPanel extends StatelessWidget {
  const _StatusPanel({required this.stats});
  final DocumentStatsDto stats;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final colors = statusColors(p);
    final rows = [(l.docsTabIncoming, stats.incoming), (l.docsTabOutgoing, stats.outgoing)];
    final empty = rows.every((r) => _total(r.$2) == 0);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text(l.dashByStatus, style: t.titleMedium)),
        const SizedBox(height: TsSpace.s3),
        if (empty)
          Text(l.dashNoDocs, style: t.bodyMedium?.copyWith(color: p.textSecondary))
        else ...[
          for (final (label, c) in rows) ...[
            _StackedRow(label: label, counts: c, colors: colors),
            const SizedBox(height: TsSpace.s3),
          ],
          Wrap(
            spacing: TsSpace.s4,
            runSpacing: TsSpace.s1,
            children: [
              for (final s in DocStatus.values)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(statusIcon(s), size: 14, color: colors[s]),
                    const SizedBox(width: TsSpace.s1),
                    Text(statusLabel(l, s), style: t.bodySmall),
                  ],
                ),
            ],
          ),
        ],
      ],
    );
  }
}

int _total(StatusCountsDto c) => c.new_ + c.inProgress + c.done + c.cancelled;

int _count(StatusCountsDto c, DocStatus s) => switch (s) {
  DocStatus.new_ => c.new_,
  DocStatus.inProgress => c.inProgress,
  DocStatus.done => c.done,
  DocStatus.cancelled => c.cancelled,
};

/// Màu trạng thái văn bản - cùng bộ với [DocStatusChip].
Map<DocStatus, Color> statusColors(TsPalette p) => {
  DocStatus.new_: p.info,
  DocStatus.inProgress: p.warning,
  DocStatus.done: p.success,
  DocStatus.cancelled: p.textMuted,
};

IconData statusIcon(DocStatus s) => switch (s) {
  DocStatus.new_ => Icons.radio_button_unchecked,
  DocStatus.inProgress => Icons.timelapse,
  DocStatus.done => Icons.check_circle_outline,
  DocStatus.cancelled => Icons.block,
};

class _StackedRow extends StatelessWidget {
  const _StackedRow({required this.label, required this.counts, required this.colors});
  final String label;
  final StatusCountsDto counts;
  final Map<DocStatus, Color> colors;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final total = _total(counts);
    final parts = [
      for (final s in DocStatus.values)
        if (_count(counts, s) > 0) (s, _count(counts, s)),
    ];
    final summary = parts.map((x) => '${statusLabel(l, x.$1)} ${x.$2}').join(', ');
    return Semantics(
      label: '$label: $total. $summary',
      excludeSemantics: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(child: Text(label, style: t.bodyMedium)),
              Text('$total', style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
            ],
          ),
          const SizedBox(height: TsSpace.s1),
          SizedBox(
            height: 12,
            child: total == 0
                ? DecoratedBox(
                    decoration: BoxDecoration(color: p.bgSubtle, borderRadius: BorderRadius.circular(TsRadius.sm)),
                  )
                : Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      for (final (i, (s, n)) in parts.indexed) ...[
                        if (i > 0) const SizedBox(width: 2),
                        Expanded(
                          flex: n,
                          child: Tooltip(
                            message: '${statusLabel(l, s)}: $n',
                            child: DecoratedBox(
                              decoration: BoxDecoration(
                                color: colors[s],
                                borderRadius: BorderRadius.horizontal(
                                  left: Radius.circular(i == 0 ? TsRadius.sm : 0),
                                  right: Radius.circular(i == parts.length - 1 ? TsRadius.sm : 0),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
          ),
        ],
      ),
    );
  }
}

// ---- Hạn xử lý N ngày tới: biểu đồ cột một chuỗi ----

class _DuePanel extends StatelessWidget {
  const _DuePanel({required this.stats, required this.now});
  final DocumentStatsDto stats;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final days = stats.dueByDay;
    final max = days.fold(0, (a, b) => b > a ? b : a);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final dayFmt = DateFormat('dd/MM', locale);
    final weekday = DateFormat.E(locale);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text(l.dashDueNext(days.length), style: t.titleMedium)),
        const SizedBox(height: TsSpace.s3),
        if (max == 0)
          Text(l.dashDueNextEmpty(days.length), style: t.bodyMedium?.copyWith(color: p.textSecondary))
        else
          SizedBox(
            height: 140 * textFactor(context),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                for (final (i, n) in days.indexed)
                  Expanded(
                    child: _DueBar(
                      count: n,
                      fraction: n / max,
                      label: i == 0 ? l.dashToday : weekday.format(DateTime(now.year, now.month, now.day + i)),
                      tooltip: l.dashDueBar(dayFmt.format(DateTime(now.year, now.month, now.day + i)), n),
                      color: p.primary,
                    ),
                  ),
              ],
            ),
          ),
      ],
    );
  }
}

class _DueBar extends StatelessWidget {
  const _DueBar({
    required this.count,
    required this.fraction,
    required this.label,
    required this.tooltip,
    required this.color,
  });
  final int count;
  final double fraction;
  final String label;
  final String tooltip;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    return Tooltip(
      message: tooltip,
      excludeFromSemantics: true,
      child: Semantics(
        label: tooltip,
        excludeSemantics: true,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 3),
          child: Column(
            children: [
              Expanded(
                child: LayoutBuilder(
                  builder: (context, c) {
                    // Chừa chỗ cho số trên đầu cột.
                    final h = ((c.maxHeight - 24 * textFactor(context)) * fraction).clamp(3.0, double.infinity);
                    return Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        if (count > 0) Text('$count', style: t.labelSmall),
                        const SizedBox(height: 2),
                        Container(
                          height: count > 0 ? h : 1,
                          constraints: const BoxConstraints(maxWidth: 28),
                          decoration: BoxDecoration(
                            color: count > 0 ? color : p.border,
                            borderRadius: count > 0
                                ? const BorderRadius.vertical(top: Radius.circular(TsRadius.sm))
                                : null,
                          ),
                        ),
                      ],
                    );
                  },
                ),
              ),
              Divider(height: 1, thickness: 1, color: p.border),
              const SizedBox(height: TsSpace.s1),
              Text(label, style: t.labelSmall?.copyWith(color: p.textSecondary), maxLines: 1),
            ],
          ),
        ),
      ),
    );
  }
}

// ---- Tình trạng hệ thống ----

class _HealthPanel extends StatelessWidget {
  const _HealthPanel({required this.health, required this.now});
  final List<SystemHealthDto> health;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Semantics(header: true, child: Text(l.dashHealth, style: t.titleMedium)),
        Text(l.dashHealthHint, style: t.bodySmall?.copyWith(color: p.textSecondary)),
        const SizedBox(height: TsSpace.s3),
        if (health.isEmpty)
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.monitor_heart_outlined, color: p.textMuted),
              const SizedBox(width: TsSpace.s3),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(l.dashHealthEmpty, style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                    Text(l.dashHealthEmptyBody, style: t.bodySmall?.copyWith(color: p.textSecondary)),
                  ],
                ),
              ),
            ],
          )
        else ...[
          for (final (i, h) in health.indexed) ...[
            if (i > 0) Divider(height: TsSpace.s4, color: p.border),
            _HealthRow(health: h, now: now),
          ],
          const SizedBox(height: TsSpace.s3),
          Text(l.healthLegend, style: t.bodySmall?.copyWith(color: p.textMuted)),
        ],
      ],
    );
  }
}

(Color, IconData, String) healthLook(AppLocalizations l, TsPalette p, HealthState? s, {bool paused = false}) =>
    switch (s) {
      HealthState.up => (p.success, Icons.check_circle_outline, l.healthUp),
      HealthState.slow => (p.warning, Icons.speed, l.healthSlow),
      HealthState.down => (p.danger, Icons.error_outline, l.healthDown),
      null when paused => (p.textMuted, Icons.pause_circle_outline, l.healthPaused),
      null => (p.textMuted, Icons.help_outline, l.healthUnknown),
    };

class _HealthRow extends StatelessWidget {
  const _HealthRow({required this.health, required this.now});
  final SystemHealthDto health;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final locale = Localizations.localeOf(context).toLanguageTag();
    final last = health.latest;
    final (color, icon, label) = healthLook(l, p, last?.state, paused: !health.monitor);
    final details = <String>[
      if (last != null && last.state != HealthState.down) l.healthLatency(last.latencyMs),
      if (last != null)
        l.healthChecked(DateFormat('HH:mm dd/MM', locale).format(DateTime.fromMillisecondsSinceEpoch(last.checkedMs))),
    ];
    final cert = last?.certExpiresMs;
    String? certWarn;
    if (cert != null) {
      final left = DateTime.fromMillisecondsSinceEpoch(cert).difference(now);
      if (left.isNegative) {
        certWarn = l.healthCertExpired;
      } else if (left.inDays < certWarnDays) {
        certWarn = l.healthCertSoon(left.inDays);
      }
    }
    final info = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(health.name, style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w600), maxLines: 2),
        const SizedBox(height: TsSpace.s1),
        Wrap(
          spacing: TsSpace.s2,
          runSpacing: TsSpace.s1,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            StatusChip(label: label, color: color, icon: icon),
            if (details.isNotEmpty) Text(details.join(' · '), style: t.bodySmall?.copyWith(color: p.textSecondary)),
            if (certWarn != null) StatusChip(label: certWarn, color: p.warning, icon: Icons.lock_clock),
          ],
        ),
      ],
    );
    final strip = _DayStrip(buckets: health.buckets, now: now);
    return LayoutBuilder(
      builder: (context, c) => c.maxWidth < 560
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                info,
                const SizedBox(height: TsSpace.s2),
                strip,
              ],
            )
          : Row(
              children: [
                Expanded(child: info),
                const SizedBox(width: TsSpace.s4),
                SizedBox(width: 240, child: strip),
              ],
            ),
    );
  }
}

class _DayStrip extends StatelessWidget {
  const _DayStrip({required this.buckets, required this.now});
  final List<HealthBucketDto> buckets;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final fmt = DateFormat('dd/MM', Localizations.localeOf(context).toLanguageTag());
    final n = buckets.length;
    return SizedBox(
      height: 24,
      child: Row(
        children: [
          for (final (i, b) in buckets.indexed) ...[
            if (i > 0) const SizedBox(width: 2),
            Expanded(
              child: Builder(
                builder: (context) {
                  final date = fmt.format(DateTime(now.year, now.month, now.day - (n - 1 - i)));
                  final total = b.up + b.slow + b.down;
                  final tip = total == 0
                      ? l.healthDayEmpty(date)
                      : [
                          l.healthDay(date, total, b.up, b.slow, b.down),
                          if (b.avgLatencyMs case final ms?) l.healthDayAvg(ms),
                        ].join(', ');
                  final s = bucketState(b);
                  final color = switch (s) {
                    HealthState.up => p.success,
                    HealthState.slow => p.warning,
                    HealthState.down => p.danger,
                    null => p.bgSubtle,
                  };
                  return Tooltip(
                    message: tip,
                    excludeFromSemantics: true,
                    child: Semantics(
                      label: tip,
                      excludeSemantics: true,
                      child: Container(
                        decoration: BoxDecoration(
                          color: color,
                          borderRadius: BorderRadius.circular(TsRadius.sm),
                          border: s == null ? Border.all(color: p.border) : null,
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ],
      ),
    );
  }
}
