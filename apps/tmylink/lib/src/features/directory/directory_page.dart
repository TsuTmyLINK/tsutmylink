import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart';
import '../../services/system_directory.dart';
import '../../services/url_opener.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../ui/widgets/page_title.dart';
import 'command_palette.dart';
import 'my_systems.dart';
import 'system_tile.dart';

/// Dữ liệu một lần tải danh bạ.
typedef DirectoryData = ({
  List<GroupDto> groups,
  List<SystemDto> systems,
  Set<String> mine,
  List<SystemHealthDto> health,
  DateTime now,
});

/// Mở một hệ thống bằng trình duyệt của hệ điều hành; báo lỗi khi không mở được.
Future<void> openSystem(BuildContext context, SystemDto s) async {
  // Ngữ cảnh của Navigator: thẻ có thể bị gỡ khỏi lưới khi có bản phát mới trong lúc hộp hỏi đang mở.
  final host = Navigator.of(context).context;
  if (!await _domainAccepted(host, s) || !host.mounted) return;
  final ok = await openDirectoryLink(AppScope.of(host).platform.urls, s.url);
  if (!ok && host.mounted) showError(host, const ApiError(code: 'open.failed', detail: ''));
}

/// Bản phát đã đổi liên kết sang tên miền khác ⇒ hỏi trước mọi thao tác chạm tới tên miền mới (mở, kiểm, giám sát); đồng ý rồi thì thôi báo
/// (ADR-0019 mục 2.4 điểm 6). `false` ⇒ không được làm tiếp.
Future<bool> _domainAccepted(BuildContext context, SystemDto s) async {
  final old = s.movedFrom;
  if (old == null) return true;
  if (!await _confirmMoved(context, s, old) || !context.mounted) return false;
  final scope = AppScope.of(context);
  try {
    final current = await scope.repository.acknowledgeDomain(s.id, url: s.url);
    scope.changes.bump();
    if (!current && context.mounted) showInfo(context, AppLocalizations.of(context).movedStale);
    return current;
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
    return false;
  }
}

Future<bool> _confirmMoved(BuildContext context, SystemDto s, String old) async {
  final l = AppLocalizations.of(context);
  final go = await showDialog<bool>(
    context: context,
    builder: (c) => AppDialog(
      key: const ValueKey('moved-dialog'),
      icon: Icon(Icons.warning_amber_rounded, color: c.palette.warning),
      title: Text(l.movedTitle),
      content: SizedBox(width: 440, child: Text(l.movedBody(s.name, old, systemHost(s)))),
      actions: [
        TextButton(autofocus: true, onPressed: () => Navigator.of(c).pop(false), child: Text(l.actionCancel)),
        FilledButton(
          key: const ValueKey('moved-open'),
          onPressed: () => Navigator.of(c).pop(true),
          child: Text(l.movedOpen),
        ),
      ],
    ),
  );
  return go ?? false;
}

/// Ghim/bỏ ghim rồi báo các màn tải lại.
Future<void> togglePin(BuildContext context, SystemDto s) async {
  final scope = AppScope.of(context);
  try {
    await scope.repository.setPinned(s.id, pinned: !s.pinned);
    scope.changes.bump();
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  }
}

/// Bật/tắt giám sát truy cập một hệ thống (người dùng chọn rõ - ADR-0007 mục 2 điều 3).
Future<void> toggleMonitor(BuildContext card, SystemDto s) async {
  final context = Navigator.of(card).context;
  if (!s.monitor && (!await _domainAccepted(context, s) || !context.mounted)) return;
  final scope = AppScope.of(context);
  try {
    await scope.repository.setSystemMonitor(s.id, on: !s.monitor);
    scope.changes.bump();
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  }
}

/// "Kiểm ngay": đúng một yêu cầu `HEAD` tới đúng hệ thống này, kết quả hiện ngay (không cần công tắc tổng).
Future<void> checkSystemNow(BuildContext card, SystemDto s) async {
  final context = Navigator.of(card).context;
  if (!await _domainAccepted(context, s) || !context.mounted) return;
  final scope = AppScope.of(context);
  final l = AppLocalizations.of(context);
  try {
    final r = await scope.repository.checkNow(s.id, slowMs: scope.settings.monitorSlowMs);
    scope.changes.bump();
    final probe = r.last;
    if (!context.mounted || probe == null) return;
    showInfo(context, switch (probe.state) {
      HealthState.up => l.checkNowUp(s.name, probe.latencyMs),
      HealthState.slow => l.checkNowSlow(s.name, probe.latencyMs),
      HealthState.down => l.checkNowDown(s.name),
    });
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  }
}

/// Màn Danh bạ: mục đã ghim, rồi từng nhóm; tìm nhanh `Ctrl+K`; nhập gói cấu hình nằm ở Cài đặt > Nâng cao.
class DirectoryPage extends StatefulWidget {
  const DirectoryPage({super.key});

  @override
  State<DirectoryPage> createState() => _DirectoryPageState();
}

class _DirectoryPageState extends State<DirectoryPage> {
  Future<DirectoryData>? _data;
  DirectoryChanges? _changes;
  DirectoryRepository? _repo;

  /// Đang xem cả danh bạ thay vì phần của tôi (chỉ nhớ trong lần mở này).
  bool _showAll = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _repo = AppScope.of(context).repository;
    final changes = AppScope.of(context).changes;
    if (!identical(changes, _changes)) {
      _changes?.removeListener(_reload);
      _changes = changes..addListener(_reload);
      _reload();
    }
  }

  @override
  void dispose() {
    _changes?.removeListener(_reload);
    super.dispose();
  }

  void _reload() {
    if (!mounted) return;
    final repo = _repo!;
    final now = AppScope.of(context).platform.now();
    final bounds = [now.subtract(myStatusMaxAge).millisecondsSinceEpoch, now.millisecondsSinceEpoch + 1];
    setState(() {
      _data = () async {
        final (groups, systems, mine, health) = await (
          repo.groups(),
          repo.systems(),
          repo.mySystems(),
          repo.monitorOverview(bounds),
        ).wait;
        return (groups: groups, systems: systems, mine: mine, health: health, now: now);
      }();
    });
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return FutureBuilder<DirectoryData>(
      future: _data,
      builder: (context, snap) {
        final Widget body;
        if (snap.hasError) {
          body = EmptyState(
            icon: Icons.error_outline,
            title: l.directoryLoadError,
            body: describeError(l, snap.error!),
            action: OutlinedButton(onPressed: _reload, child: Text(l.actionRetry)),
          );
        } else if (snap.data == null) {
          body = const Center(child: CircularProgressIndicator());
        } else if (snap.data!.systems.isEmpty) {
          body = const _EmptyDirectory();
        } else {
          body = _DirectoryList(data: snap.data!, showAll: _showAll, onShowAll: (v) => setState(() => _showAll = v));
        }
        return Column(
          children: [
            const _Header(),
            Expanded(child: body),
          ],
        );
      },
    );
  }
}

/// Một lượt kiểm do người dùng bấm, báo kết quả.
Future<void> _checkDirectory(BuildContext context) async {
  final directory = AppScope.of(context).systemDirectory;
  await directory.check();
  if (!context.mounted) return;
  switch (directory.lastOutcome) {
    case SystemDirectoryOutcome.unreachable:
      showError(context, const ApiError(code: 'directory.unreachable', detail: ''));
    case SystemDirectoryOutcome.rejected:
      showError(context, const ApiError(code: 'directory.rejected', detail: ''));
    case SystemDirectoryOutcome.unchanged:
      showInfo(context, AppLocalizations.of(context).directoryCheckUnchanged);
    case SystemDirectoryOutcome.updated || SystemDirectoryOutcome.noSource || null:
      break;
  }
}

/// Ngày phát của Danh bạ hệ thống đang giữ (cuối trang); lâu không kiểm được bản mới thì cảnh báo ở đầu trang.
class _DirectoryAge extends StatefulWidget {
  const _DirectoryAge({required this.warning});

  /// `true` ⇒ chỉ hiện cảnh báo; `false` ⇒ chỉ hiện ngày phát.
  final bool warning;

  @override
  State<_DirectoryAge> createState() => _DirectoryAgeState();
}

class _DirectoryAgeState extends State<_DirectoryAge> {
  bool _busy = false;

  Future<void> _check() async {
    setState(() => _busy = true);
    await _checkDirectory(context);
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final directory = AppScope.of(context).systemDirectory;
    return ListenableBuilder(
      listenable: Listenable.merge([directory, directory.checked]),
      builder: (context, _) {
        final l = AppLocalizations.of(context);
        final p = context.palette;
        final small = Theme.of(context).textTheme.bodySmall;
        final days = directory.staleDays;
        if (!widget.warning) {
          final issued = DateTime.tryParse(directory.directory?.issuedAt ?? '')?.toLocal();
          if (issued == null) return const SizedBox.shrink();
          String two(int n) => n.toString().padLeft(2, '0');
          return Padding(
            padding: const EdgeInsets.only(top: TsSpace.s4),
            child: Text(
              l.directoryIssued('${two(issued.day)}/${two(issued.month)}/${issued.year}'),
              style: small?.copyWith(color: p.textSecondary),
            ),
          );
        }
        if (days == null) return const SizedBox.shrink();
        return Padding(
          padding: const EdgeInsets.only(top: TsSpace.s4),
          child: Semantics(
            liveRegion: true,
            child: Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: TsSpace.s2,
              children: [
                Icon(Icons.warning_amber_outlined, color: p.warning, size: 20),
                Text(directory.neverVerified ? l.directoryNeverChecked : l.directoryStale(days)),
                TextButton(
                  key: const ValueKey('directory-stale-check'),
                  onPressed: _busy ? null : () => unawaited(_check()),
                  child: Text(l.directoryEmptyCheck),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// Danh bạ trống: mời kiểm lại (khi bản dựng có nguồn) và chỉ lối nhập gói cho máy không có mạng.
class _EmptyDirectory extends StatefulWidget {
  const _EmptyDirectory();

  @override
  State<_EmptyDirectory> createState() => _EmptyDirectoryState();
}

class _EmptyDirectoryState extends State<_EmptyDirectory> {
  bool _busy = false;

  Future<void> _check() async {
    setState(() => _busy = true);
    await _checkDirectory(context);
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return ValueListenableBuilder(
      valueListenable: AppScope.of(context).systemDirectory.outcome,
      builder: (context, outcome, _) {
        final noSource = outcome == SystemDirectoryOutcome.noSource;
        return EmptyState(
          icon: Icons.inventory_2_outlined,
          title: l.directoryEmptyTitle,
          body: noSource ? l.directoryEmptyNoSource : l.directoryEmptyBody,
          action: noSource
              ? null
              : FilledButton.icon(
                  onPressed: _busy ? null : () => unawaited(_check()),
                  icon: _busy
                      ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
                      : const Icon(Icons.refresh),
                  label: Text(l.directoryEmptyCheck),
                ),
        );
      },
    );
  }
}

class _Header extends StatelessWidget {
  const _Header();

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final narrow = MediaQuery.sizeOf(context).width < 600;
    final search = _SearchButton(label: l.paletteHint, shortcut: narrow ? null : l.paletteShortcut);
    return Padding(
      padding: EdgeInsets.fromLTRB(narrow ? TsSpace.s4 : TsSpace.s6, TsSpace.s4, narrow ? TsSpace.s2 : TsSpace.s6, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          PageTitle(l.directoryTitle),
          const SizedBox(height: TsSpace.s3),
          search,
          const SizedBox(height: TsSpace.s2),
        ],
      ),
    );
  }
}

/// Ô tìm dạng nút: bấm/chạm mở bảng lệnh (một nơi tìm duy nhất, giống `Ctrl+K`).
class _SearchButton extends StatelessWidget {
  const _SearchButton({required this.label, this.shortcut});
  final String label;
  final String? shortcut;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      child: Material(
        color: p.bgSurface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(TsRadius.md),
          side: BorderSide(color: p.borderControl),
        ),
        child: InkWell(
          key: const ValueKey('open-palette'),
          borderRadius: BorderRadius.circular(TsRadius.md),
          onTap: () => showCommandPalette(context),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: TsSpace.s3),
              child: Row(
                children: [
                  Icon(Icons.search, color: p.textSecondary),
                  const SizedBox(width: TsSpace.s2),
                  Expanded(
                    child: Text(
                      label,
                      style: TextStyle(color: p.textSecondary),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  if (shortcut != null)
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                      decoration: BoxDecoration(
                        color: p.bgSubtle,
                        borderRadius: BorderRadius.circular(TsRadius.sm),
                        border: Border.all(color: p.border),
                      ),
                      child: Text(
                        shortcut!,
                        style: TextStyle(fontSize: TsFontSize.xs, color: p.textSecondary),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DirectoryList extends StatelessWidget {
  const _DirectoryList({required this.data, required this.showAll, required this.onShowAll});
  final DirectoryData data;
  final bool showAll;
  final ValueChanged<bool> onShowAll;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    // Mục đã ghim luôn hiện, kể cả khi không nằm trong phần của tôi: người dùng đã tự tay đưa nó lên đầu.
    final pinned = data.systems.where((s) => s.pinned).toList();
    final mine = data.systems.where((s) => data.mine.contains(s.id)).toList();
    final shown = mine.isEmpty || showAll ? data.systems : mine;
    final sections = <(IconData, String, List<SystemDto>)>[
      if (pinned.isNotEmpty) (Icons.push_pin_outlined, l.directoryPinned, pinned),
      for (final g in directorySections(l, data.groups, shown)) (g.icon, g.title, g.systems),
    ];
    final narrow = MediaQuery.sizeOf(context).width < 600;
    final pad = narrow ? TsSpace.s4 : TsSpace.s6;
    return CustomScrollView(
      key: const PageStorageKey('directory'),
      slivers: [
        SliverPadding(
          padding: EdgeInsets.symmetric(horizontal: pad),
          sliver: const SliverToBoxAdapter(child: _DirectoryAge(warning: true)),
        ),
        SliverPadding(
          padding: EdgeInsets.symmetric(horizontal: pad),
          sliver: SliverToBoxAdapter(
            child: _MineBar(mine: mine.length, total: data.systems.length, showAll: showAll, onShowAll: onShowAll),
          ),
        ),
        if (mine.isNotEmpty)
          SliverPadding(
            padding: EdgeInsets.fromLTRB(pad, TsSpace.s2, pad, 0),
            sliver: SliverToBoxAdapter(
              child: MySystemsStatusCard(mine: mine, health: data.health, now: data.now),
            ),
          ),
        for (final (icon, title, systems) in sections) ...[
          SliverPadding(
            padding: EdgeInsets.fromLTRB(pad, TsSpace.s4, pad, TsSpace.s2),
            sliver: SliverToBoxAdapter(
              child: _SectionHeader(icon: icon, title: title, count: systems.length),
            ),
          ),
          SliverPadding(
            padding: EdgeInsets.symmetric(horizontal: pad),
            sliver: SliverGrid.builder(
              gridDelegate: SliverGridDelegateWithMaxCrossAxisExtent(
                maxCrossAxisExtent: 380,
                mainAxisExtent: systemTileExtent(context),
                crossAxisSpacing: TsSpace.s3,
                mainAxisSpacing: TsSpace.s3,
              ),
              itemCount: systems.length,
              itemBuilder: (context, i) => SystemTile(
                system: systems[i],
                onOpen: () => unawaited(openSystem(context, systems[i])),
                onTogglePin: () => unawaited(togglePin(context, systems[i])),
                onToggleMonitor: () => unawaited(toggleMonitor(context, systems[i])),
                onCheckNow: () => unawaited(checkSystemNow(context, systems[i])),
              ),
            ),
          ),
        ],
        SliverPadding(
          padding: EdgeInsets.symmetric(horizontal: pad),
          sliver: const SliverToBoxAdapter(child: _DirectoryAge(warning: false)),
        ),
        const SliverToBoxAdapter(child: SizedBox(height: TsSpace.s8)),
      ],
    );
  }
}

/// Chọn xem phần của tôi hay cả danh bạ, và lối vào màn chọn. Chưa chọn hệ thống nào thì chỉ có lối vào.
class _MineBar extends StatelessWidget {
  const _MineBar({required this.mine, required this.total, required this.showAll, required this.onShowAll});
  final int mine;
  final int total;
  final bool showAll;
  final ValueChanged<bool> onShowAll;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return Wrap(
      spacing: TsSpace.s2,
      runSpacing: TsSpace.s2,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        if (mine > 0)
          SegmentedButton<bool>(
            key: const ValueKey('mine-view'),
            showSelectedIcon: false,
            segments: [
              ButtonSegment(value: false, label: SegmentLabel(l.mineViewMine(mine))),
              ButtonSegment(value: true, label: SegmentLabel(l.mineViewAll(total))),
            ],
            selected: {showAll},
            onSelectionChanged: (v) => onShowAll(v.first),
          ),
        TextButton.icon(
          key: const ValueKey('mine-open'),
          onPressed: () => unawaited(openMySystems(context)),
          icon: const Icon(Icons.checklist),
          label: Text(mine > 0 ? l.mineEdit : l.mineChoose),
        ),
      ],
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.icon, required this.title, required this.count});
  final IconData icon;
  final String title;
  final int count;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    return Semantics(
      header: true,
      child: Row(
        children: [
          Icon(icon, size: 20, color: p.iconNav),
          const SizedBox(width: TsSpace.s2),
          Flexible(
            child: Text(title, style: t.titleMedium, overflow: TextOverflow.ellipsis),
          ),
          const SizedBox(width: TsSpace.s2),
          Text('$count', style: t.bodySmall?.copyWith(color: p.textSecondary)),
        ],
      ),
    );
  }
}
