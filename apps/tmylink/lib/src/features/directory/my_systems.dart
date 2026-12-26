// "Hệ thống của tôi" (CN5, ADR-0028): màn chọn, thẻ trạng thái, và đồng ý giám sát cho cả nhóm đã chọn.
import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../ui/widgets/page_title.dart';
import '../../utils/vi_text.dart';
import '../documents/document_labels.dart';
import 'group_icons.dart';
import 'system_tile.dart';

/// Một nhóm của danh bạ đang có mục.
typedef DirectorySection = ({String id, IconData icon, String title, List<SystemDto> systems});

/// Chia danh bạ theo nhóm: cùng thứ tự ở mọi màn, mọi chế độ. Mục không nhóm (hoặc nhóm không còn) đứng cuối.
List<DirectorySection> directorySections(AppLocalizations l, List<GroupDto> groups, List<SystemDto> systems) {
  final known = {for (final g in groups) g.id};
  return [
    for (final g in groups)
      (id: g.id, icon: groupIcon(g.icon), title: g.name, systems: systems.where((s) => s.groupId == g.id).toList()),
    (
      id: '',
      icon: Icons.folder_open_outlined,
      title: l.directoryUngrouped,
      systems: systems.where((s) => s.groupId == null || !known.contains(s.groupId)).toList(),
    ),
  ].where((s) => s.systems.isNotEmpty).toList();
}

/// Kết quả kiểm cũ hơn mức này không còn nói lên trạng thái hiện tại.
const myStatusMaxAge = Duration(hours: 24);

/// Trạng thái gộp của các hệ thống đã chọn, tính từ lịch sử kiểm trên máy này (ADR-0007: không gửi đi đâu).
@immutable
final class MySystemsStatus {
  const MySystemsStatus._({required this.total, required this.up, required this.slow, required this.down, this.last});

  factory MySystemsStatus.of(Iterable<SystemDto> mine, List<SystemHealthDto> health, DateTime now) {
    final latest = {for (final h in health) h.systemId: h.latest};
    final from = now.subtract(myStatusMaxAge).millisecondsSinceEpoch;
    var total = 0;
    var up = 0;
    int? last;
    final slow = <SystemDto>[];
    final down = <SystemDto>[];
    for (final s in mine) {
      total++;
      final probe = latest[s.id];
      if (probe == null || probe.checkedMs < from) continue;
      if (last == null || probe.checkedMs > last) last = probe.checkedMs;
      switch (probe.state) {
        case HealthState.up:
          up++;
        case HealthState.slow:
          slow.add(s);
        case HealthState.down:
          down.add(s);
      }
    }
    return MySystemsStatus._(
      total: total,
      up: up,
      slow: slow,
      down: down,
      last: last == null ? null : DateTime.fromMillisecondsSinceEpoch(last),
    );
  }

  final int total;
  final int up;
  final List<SystemDto> slow;
  final List<SystemDto> down;

  /// Lần kiểm gần nhất trong 24 giờ qua.
  final DateTime? last;

  int get unchecked => total - up - slow.length - down.length;
}

/// Hỏi trước khi bật giám sát (ADR-0007 mục 2 điều 3), rồi xin quyền thông báo. `false` ⇒ người dùng không đồng ý.
///
/// [others]: số hệ thống ngoài phần của tôi đã bật cờ từ trước (cờ theo người dùng qua các máy), sẽ được kiểm lại cùng lúc.
Future<bool> confirmMonitoring(BuildContext context, {int? count, int others = 0}) async {
  final l = AppLocalizations.of(context);
  final notifier = AppScope.of(context).platform.notifier;
  final go = await showDialog<bool>(
    context: context,
    builder: (c) => AppDialog(
      icon: const Icon(Icons.monitor_heart_outlined),
      title: Text(count == null ? l.monitorSetting : l.mineMonitorTitle(count)),
      content: SizedBox(
        width: 460,
        child: Text(others == 0 ? l.monitorSettingHelp : '${l.monitorSettingHelp}\n\n${l.mineMonitorOthers(others)}'),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
        FilledButton(
          key: const ValueKey('monitor-confirm'),
          onPressed: () => Navigator.of(c).pop(true),
          child: Text(l.reminderPermissionContinue),
        ),
      ],
    ),
  );
  if (go != true) return false;
  if (notifier.supported && !await notifier.permitted()) await notifier.requestPermission();
  return true;
}

/// Bật giám sát cho mọi hệ thống đã chọn sau khi người dùng đồng ý. Mục vừa đổi tên miền bị bỏ qua: phải mở và xác nhận từng mục trước.
Future<void> _monitorMine(BuildContext context, List<SystemDto> mine) async {
  final scope = AppScope.of(context);
  final l = AppLocalizations.of(context);
  final asked = {
    for (final s in mine)
      if (s.movedFrom == null) s.id: s.url,
  };
  if (asked.isEmpty) {
    showInfo(context, l.mineMonitorMoved(mine.length));
    return;
  }
  try {
    final before = await scope.repository.systems();
    final others = scope.monitor.enabled ? 0 : before.where((s) => s.monitor && !asked.containsKey(s.id)).length;
    if (!context.mounted || !await confirmMonitoring(context, count: asked.length, others: others)) return;
    // Bản phát mới có thể đổi liên kết trong lúc hộp đang mở: đồng ý chỉ có giá trị với đúng liên kết đã hỏi.
    final now = await scope.repository.systems();
    final targets = now.where((s) => s.movedFrom == null && asked[s.id] == s.url).toList();
    final moved = mine.length - targets.length;
    for (final s in targets) {
      if (!s.monitor) await scope.repository.setSystemMonitor(s.id, on: true);
    }
    // Hiện lại thẻ ngay, không đợi lượt kiểm đầu.
    scope.changes.bump();
    if (targets.isEmpty) {
      if (context.mounted) showInfo(context, l.mineMonitorMoved(moved));
      return;
    }
    // Lập lịch cả khi công tắc tổng đang bật: các mục vừa thêm được kiểm ngay lượt này.
    await scope.monitor.setEnabled(true);
    if (moved > 0 && context.mounted) showInfo(context, l.mineMonitorMoved(moved));
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  } finally {
    scope.changes.bump();
  }
}

/// Thẻ trạng thái các hệ thống đã chọn: tổng số, đang mở được, chậm, lỗi, lần kiểm gần nhất. Dùng ở Danh bạ và Tổng quan.
class MySystemsStatusCard extends StatelessWidget {
  const MySystemsStatusCard({super.key, required this.mine, required this.health, required this.now});

  final List<SystemDto> mine;
  final List<SystemHealthDto> health;
  final DateTime now;

  /// Số tên hệ thống nêu ra ở mỗi dòng lỗi/chậm.
  static const _names = 3;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final monitor = AppScope.of(context).monitor;
    final s = MySystemsStatus.of(mine, health, now);
    String names(List<SystemDto> list) {
      final shown = list.take(_names).map((x) => x.name).join(', ');
      return list.length > _names ? l.mineAndMore(shown, list.length - _names) : shown;
    }

    Widget line(IconData icon, Color color, String text) => Padding(
      padding: const EdgeInsets.only(top: TsSpace.s2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 18, color: color),
          const SizedBox(width: TsSpace.s2),
          Expanded(child: Text(text, style: t.bodySmall)),
        ],
      ),
    );

    final last = s.last;
    return Card(
      key: const ValueKey('mine-status'),
      margin: EdgeInsets.zero,
      semanticContainer: false,
      child: Padding(
        padding: const EdgeInsets.all(TsSpace.s4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(header: true, child: Text(l.mineStatusTitle(s.total), style: t.titleMedium)),
            const SizedBox(height: TsSpace.s2),
            Wrap(
              spacing: TsSpace.s2,
              runSpacing: TsSpace.s2,
              children: [
                StatusChip(label: l.mineUp(s.up), color: p.success, icon: Icons.check_circle_outline),
                StatusChip(label: l.mineSlow(s.slow.length), color: p.warning, icon: Icons.speed),
                StatusChip(label: l.mineDown(s.down.length), color: p.danger, icon: Icons.error_outline),
                if (s.unchecked > 0)
                  StatusChip(label: l.mineUnchecked(s.unchecked), color: p.textSecondary, icon: Icons.help_outline),
              ],
            ),
            if (s.down.isNotEmpty) line(Icons.error_outline, p.danger, l.mineDownNames(names(s.down))),
            if (s.slow.isNotEmpty) line(Icons.speed, p.warning, l.mineSlowNames(names(s.slow))),
            const SizedBox(height: TsSpace.s2),
            Text(
              last == null ? l.mineNeverChecked : l.mineLastChecked(DateFormat('HH:mm dd/MM').format(last)),
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
            ListenableBuilder(
              listenable: monitor,
              builder: (context, _) {
                if (monitor.enabled && mine.every((x) => x.monitor)) return const SizedBox.shrink();
                return Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: TextButton.icon(
                    key: const ValueKey('mine-monitor'),
                    onPressed: () => unawaited(_monitorMine(Navigator.of(context).context, mine)),
                    icon: const Icon(Icons.monitor_heart_outlined),
                    label: Text(l.mineMonitorAction),
                  ),
                );
              },
            ),
          ],
        ),
      ),
    );
  }
}

Future<void> openMySystems(BuildContext context) =>
    Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const MySystemsPage()));

/// Cài đặt › Hệ thống của tôi: đánh dấu từng hệ thống hoặc cả nhóm, có tìm kiếm. Mỗi lần bấm là lưu ngay.
class MySystemsPage extends StatefulWidget {
  const MySystemsPage({super.key});

  @override
  State<MySystemsPage> createState() => _MySystemsPageState();
}

class _MySystemsPageState extends State<MySystemsPage> {
  List<GroupDto> _groups = const [];
  List<SystemDto>? _systems;
  Set<String> _mine = {};
  Object? _error;
  String _query = '';

  /// Các lần ghi nối tiếp nhau, theo đúng thứ tự bấm.
  Future<void> _writes = Future.value();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_systems == null && _error == null) unawaited(_load());
  }

  Future<void> _load() async {
    final repo = AppScope.of(context).repository;
    try {
      final (g, s, m) = (repo.groups(), repo.systems(), repo.mySystems());
      await Future.wait([g, s, m]);
      final (groups, systems, mine) = (await g, await s, await m);
      if (!mounted) return;
      setState(() {
        _groups = groups;
        _systems = systems;
        _mine = mine;
        _error = null;
      });
    } on Object catch (e) {
      if (mounted) setState(() => _error = e);
    }
  }

  void _set(Iterable<SystemDto> systems, {required bool on}) {
    final ids = [
      for (final s in systems)
        if (_mine.contains(s.id) != on) s.id,
    ];
    if (ids.isEmpty) return;
    final scope = AppScope.of(context);
    setState(() => _mine = on ? {..._mine, ...ids} : _mine.difference(ids.toSet()));
    _writes = _writes.then((_) async {
      try {
        await scope.repository.changeMySystems(add: on ? ids : const [], remove: on ? const [] : ids);
        scope.changes.bump();
      } on Object catch (e) {
        if (!mounted) return;
        showError(context, e);
        await _load();
      }
    });
  }

  bool _matches(SystemDto s) =>
      _query.isEmpty || viNormalize('${s.name} ${s.description} ${systemHost(s)}').contains(_query);

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final systems = _systems;
    final Widget body;
    if (systems == null) {
      body = _error == null
          ? const Center(child: CircularProgressIndicator())
          : EmptyState(
              icon: Icons.error_outline,
              title: l.directoryLoadError,
              body: describeError(l, _error!),
              action: OutlinedButton(onPressed: () => unawaited(_load()), child: Text(l.actionRetry)),
            );
    } else if (systems.isEmpty) {
      body = EmptyState(icon: Icons.inventory_2_outlined, title: l.directoryEmptyTitle);
    } else {
      body = _list(context, directorySections(l, _groups, systems.where(_matches).toList()), systems);
    }
    return Scaffold(
      appBar: AppBar(title: PageTitle(l.mineTitle, style: Theme.of(context).appBarTheme.titleTextStyle, header: false)),
      body: SafeArea(child: body),
    );
  }

  Widget _list(BuildContext context, List<DirectorySection> sections, List<SystemDto> all) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final chosen = all.where((s) => _mine.contains(s.id)).length;
    return Align(
      alignment: Alignment.topCenter,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 760),
        child: ListView(
          padding: const EdgeInsets.all(TsSpace.s4),
          children: [
            Text(l.mineHelp, style: t.bodyMedium?.copyWith(color: p.textSecondary)),
            const SizedBox(height: TsSpace.s3),
            TextField(
              key: const ValueKey('mine-search'),
              decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: l.paletteHint),
              onChanged: (v) => setState(() => _query = viNormalize(v)),
            ),
            const SizedBox(height: TsSpace.s3),
            Semantics(
              liveRegion: true,
              child: Text(l.mineCount(chosen, all.length), key: const ValueKey('mine-count'), style: t.titleSmall),
            ),
            const SizedBox(height: TsSpace.s2),
            if (sections.isEmpty)
              Padding(
                padding: const EdgeInsets.all(TsSpace.s4),
                child: Text(l.paletteNoResult, style: TextStyle(color: p.textSecondary)),
              ),
            for (final g in sections) _group(context, g),
          ],
        ),
      ),
    );
  }

  Widget _group(BuildContext context, DirectorySection g) {
    final t = Theme.of(context).textTheme;
    final n = g.systems.where((s) => _mine.contains(s.id)).length;
    final all = n == g.systems.length;
    return Padding(
      padding: const EdgeInsets.only(bottom: TsSpace.s4),
      child: Card(
        margin: EdgeInsets.zero,
        clipBehavior: Clip.antiAlias,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            CheckboxListTile(
              key: ValueKey('mine-group-${g.id}'),
              tristate: true,
              value: all ? true : (n == 0 ? false : null),
              onChanged: (_) => _set(g.systems, on: !all),
              controlAffinity: ListTileControlAffinity.leading,
              secondary: Icon(g.icon, color: context.palette.iconNav),
              title: Text(g.title, style: t.titleMedium),
              subtitle: Text('$n/${g.systems.length}'),
            ),
            Divider(height: 1, color: context.palette.border),
            for (final s in g.systems)
              CheckboxListTile(
                key: ValueKey('mine-${s.id}'),
                value: _mine.contains(s.id),
                onChanged: (v) => _set([s], on: v ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                title: Text(s.name),
                subtitle: Text(systemHost(s)),
              ),
          ],
        ),
      ),
    );
  }
}
