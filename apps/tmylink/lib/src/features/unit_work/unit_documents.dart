// Văn bản đơn vị (TT4 mốc D, phương án A): máy tính ⇒ danh sách bên trái + ngăn chi tiết bên phải; điện thoại ⇒ chi
// tiết mở thành trang riêng.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../services/unit_repository.dart' show unitBatchMax;
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import '../../ui/widgets/page_title.dart';
import '../documents/document_attachments.dart' show AttachmentMark;
import 'unit_bulk.dart';
import 'unit_doc_detail.dart';
import 'unit_doc_form.dart';
import 'unit_registry.dart';
import 'unit_status.dart';
import 'unit_trash.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

/// Ngăn chi tiết chỉ đặt cạnh danh sách khi đủ rộng.
const unitSplitMinWidth = 900.0;

/// Hôm nay theo đồng hồ của app (giả được trong test).
UnitDay unitToday(BuildContext context) => UnitDay(vietnamWallClock(AppScope.of(context).platform.now()));

/// `YYYY-MM-DD` ⇒ `dd/MM/yyyy`.
String unitDate(String? iso) {
  if (iso == null || iso.length < 10) return iso ?? '';
  return '${iso.substring(8, 10)}/${iso.substring(5, 7)}/${iso.substring(0, 4)}';
}

String unitStateLabel(AppLocalizations l, UnitDocState s) => switch (s) {
  UnitDocState.fresh => l.uwStateFresh,
  UnitDocState.inProgress => l.uwStateDoing,
  UnitDocState.done => l.uwStateDone,
  UnitDocState.cancelled => l.uwStateCancelled,
};

String unitFilterLabel(AppLocalizations l, UnitDocFilter f) => switch (f) {
  UnitDocFilter.all => l.uwFilterAll,
  UnitDocFilter.overdue => l.uwKpiOverdue,
  UnitDocFilter.dueSoon => l.uwKpiDueSoon(3),
  UnitDocFilter.waitingExtension => l.uwKpiWaitingExt,
  UnitDocFilter.unassigned => l.uwKpiUnassigned,
  UnitDocFilter.mine => l.uwFilterMine,
  UnitDocFilter.incoming => l.uwRegistryIncoming,
  UnitDocFilter.outgoing => l.uwRegistryOutgoing,
  UnitDocFilter.done => l.uwFilterDone,
};

/// Bộ lọc hiện cho từng vai trò (thứ tự chip).
List<UnitDocFilter> unitFiltersFor(UnitRole role) => switch (role) {
  UnitRole.leader || UnitRole.deptHead => const [
    UnitDocFilter.all,
    UnitDocFilter.overdue,
    UnitDocFilter.dueSoon,
    UnitDocFilter.waitingExtension,
    UnitDocFilter.unassigned,
    UnitDocFilter.done,
  ],
  UnitRole.clerk => const [
    UnitDocFilter.all,
    UnitDocFilter.incoming,
    UnitDocFilter.outgoing,
    UnitDocFilter.unassigned,
    UnitDocFilter.done,
  ],
  _ => const [UnitDocFilter.all, UnitDocFilter.overdue, UnitDocFilter.dueSoon, UnitDocFilter.done],
};

/// Mở một văn bản: máy rộng ⇒ chọn vào ngăn phải; máy hẹp ⇒ trang riêng.
void openUnitDoc(BuildContext context, UnitWorkController c, String id) {
  if (MediaQuery.sizeOf(context).width >= unitSplitMinWidth) {
    c.select(id);
    return;
  }
  c.select(id);
  final route = MaterialPageRoute<void>(
    builder: (_) => UnitWorkScope(controller: c, child: const UnitDocPage()),
  );
  c.trackPage(route);
  unawaited(Navigator.of(context).push(route));
}

/// Khung tải chung cho màn đơn vị: đang tải / lỗi / có dữ liệu.
class UnitSnapshotGate extends StatelessWidget {
  const UnitSnapshotGate({super.key, required this.builder});

  final Widget Function(BuildContext context, UnitSnapshot snap) builder;

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final snap = c.snapshot;
    if (snap != null) return builder(context, snap);
    if (c.error case final e?) {
      return EmptyState(icon: Icons.error_outline, title: l.uwLoadError('$e'));
    }
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          const CircularProgressIndicator(),
          const SizedBox(height: TsSpace.s3),
          Text(l.uwLoading),
        ],
      ),
    );
  }
}

/// Tiêu đề màn đơn vị: tên + chip trạng thái (+ nút phụ).
class UnitHeader extends StatelessWidget {
  const UnitHeader({super.key, required this.title, this.subtitle, this.trailing});

  final String title;
  final String? subtitle;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final narrow = MediaQuery.sizeOf(context).width < 600;
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    return Padding(
      padding: EdgeInsets.fromLTRB(narrow ? TsSpace.s4 : TsSpace.s6, TsSpace.s4, narrow ? TsSpace.s4 : TsSpace.s6, 0),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: TsSpace.s3,
        runSpacing: TsSpace.s2,
        children: [
          Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              PageTitle(title),
              if (subtitle != null) ...[
                const SizedBox(height: TsSpace.s1),
                Text(subtitle!, style: t.bodySmall?.copyWith(color: p.textMuted)),
              ],
            ],
          ),
          Wrap(
            spacing: TsSpace.s2,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [?trailing, const UnitStatusChip()],
          ),
        ],
      ),
    );
  }
}

class UnitDocumentsPage extends StatefulWidget {
  const UnitDocumentsPage({super.key});

  @override
  State<UnitDocumentsPage> createState() => _UnitDocumentsPageState();
}

class _UnitDocumentsPageState extends State<UnitDocumentsPage> {
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final width = MediaQuery.sizeOf(context).width;
    final split = width >= unitSplitMinWidth;
    return UnitSnapshotGate(
      builder: (context, snap) {
        final day = unitToday(context);
        final docs = snap.filter(c.filter, day, dept: c.dept, query: c.query);
        final head = UnitHeader(
          title: l.uwNavDocuments,
          subtitle: snap.unitName,
          trailing: UnitPermissions.canCreate(snap.role)
              ? FilledButton.icon(
                  key: const ValueKey('unit-doc-add'),
                  onPressed: () => showUnitDocForm(context, c),
                  icon: const Icon(Icons.add),
                  label: Text(l.uwNewDoc),
                )
              : null,
        );
        final list = _List(docs: docs, snap: snap, day: day, search: _search, top: split ? null : head);
        if (!split) return list;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            head,
            const SizedBox(height: TsSpace.s3),
            Expanded(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(width: width >= 1400 ? 520 : 420, child: list),
                  VerticalDivider(width: 1, color: Theme.of(context).dividerColor),
                  Expanded(
                    child: c.selectedDoc == null
                        ? EmptyState(icon: Icons.article_outlined, title: l.uwSelectHint)
                        : const UnitDocDetail(),
                  ),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}

class _List extends StatelessWidget {
  const _List({required this.docs, required this.snap, required this.day, required this.search, this.top});

  final List<UnitDoc> docs;
  final UnitSnapshot snap;
  final UnitDay day;
  final TextEditingController search;

  /// Đầu trang (tiêu đề, trạng thái kết nối) khi danh sách chiếm cả trang.
  final Widget? top;

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final narrow = MediaQuery.sizeOf(context).width < 600;
    final pad = narrow ? TsSpace.s4 : TsSpace.s6;
    final picked = {for (final d in c.pickedDocs) d.id};
    final header = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (top case final top?) ...[top, const SizedBox(height: TsSpace.s3)],
        Padding(
          padding: EdgeInsets.symmetric(horizontal: pad),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  key: const ValueKey('unit-doc-search'),
                  controller: search,
                  decoration: InputDecoration(
                    prefixIcon: const Icon(Icons.search),
                    hintText: l.uwSearchHint,
                    isDense: true,
                  ),
                  onChanged: c.setQuery,
                ),
              ),
              if (UnitPermissions.hasBulk(snap.role))
                IconButton(
                  key: const ValueKey('unit-pick-start'),
                  tooltip: l.uwPickStart,
                  isSelected: c.picking,
                  onPressed: c.picking ? c.stopPicking : c.startPicking,
                  icon: const Icon(Icons.checklist),
                ),
              if (UnitPermissions.canExportRegistry(snap.me))
                IconButton(
                  key: const ValueKey('unit-registry-open'),
                  tooltip: l.registryTitle,
                  onPressed: () => exportUnitRegistry(context, c, picked: {for (final d in c.pickedDocs) d.id}),
                  icon: const Icon(Icons.menu_book_outlined),
                ),
              if (UnitPermissions.canSeeTrash(snap.role))
                IconButton(
                  key: const ValueKey('unit-trash-open'),
                  tooltip: l.uwTrashTitle,
                  onPressed: () => openUnitTrash(context, c),
                  icon: const Icon(Icons.delete_outline),
                ),
            ],
          ),
        ),
        const SizedBox(height: TsSpace.s2),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: EdgeInsets.symmetric(horizontal: pad),
          child: Row(
            children: [
              if (c.dept case final dept?)
                Padding(
                  padding: const EdgeInsets.only(right: TsSpace.s2),
                  child: InputChip(
                    label: Text(l.uwFilterDeptChip(snap.deptName(dept))),
                    onDeleted: () => c.setFilter(c.filter),
                  ),
                ),
              for (final f in unitFiltersFor(snap.role))
                Padding(
                  padding: const EdgeInsets.only(right: TsSpace.s2),
                  child: ChoiceChip(
                    key: ValueKey('unit-filter-${f.name}'),
                    label: Text(unitFilterLabel(l, f)),
                    selected: c.filter == f,
                    onSelected: (_) => c.setFilter(f, dept: c.dept),
                  ),
                ),
            ],
          ),
        ),
        if (c.picking) UnitPickHeader(docs: docs),
        const SizedBox(height: TsSpace.s2),
      ],
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Expanded(
          child: HeaderList(
            header: header,
            body: docs.isEmpty
                ? EmptyState(icon: Icons.inbox_outlined, title: l.uwDocsEmpty)
                : ListView.separated(
                    padding: EdgeInsets.fromLTRB(pad, 0, pad, TsSpace.s4),
                    itemCount: docs.length,
                    separatorBuilder: (_, _) => const SizedBox(height: TsSpace.s2),
                    itemBuilder: (context, i) => UnitDocTile(
                      doc: docs[i],
                      snap: snap,
                      day: day,
                      selected: c.selected == docs[i].id,
                      picked: c.picking ? picked.contains(docs[i].id) : null,
                      onTap: c.picking ? () => _toggle(context, c, docs[i]) : () => openUnitDoc(context, c, docs[i].id),
                      onLongPress: c.picking || !UnitPermissions.hasBulk(snap.role)
                          ? null
                          : () => c.startPicking(docs[i]),
                    ),
                  ),
          ),
        ),
        if (c.picking) UnitBulkBar(snap: snap),
      ],
    );
  }
}

void _toggle(BuildContext context, UnitWorkController c, UnitDoc d) {
  if (!c.togglePick(d)) showWarning(context, AppLocalizations.of(context).uwPickMax(unitBatchMax));
}

/// Một dòng văn bản: số ký hiệu, trích yếu, bộ phận/người chủ trì, hạn, nhãn trạng thái + "Chưa gửi"/"Bị từ chối".
class UnitDocTile extends StatelessWidget {
  const UnitDocTile({
    super.key,
    required this.doc,
    required this.snap,
    required this.day,
    this.selected = false,
    this.picked,
    required this.onTap,
    this.onLongPress,
  });

  final UnitDoc doc;
  final UnitSnapshot snap;
  final UnitDay day;
  final bool selected;

  /// Đang chọn nhiều: có được chọn không; `null` ⇒ không ở chế độ chọn.
  final bool? picked;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final overdue = doc.daysOverdue(day.date);
    final due = doc.due == null
        ? l.uwNoDue
        : overdue > 0
        ? l.uwOverdueDays(overdue)
        : l.uwDue(unitDate(doc.due));
    final dueColor = overdue > 0
        ? p.danger
        : doc.dueWithin(day.today, day.soonUntil)
        ? p.warning
        : p.textMuted;
    final who = [
      if (doc.leadDept != null) snap.deptName(doc.leadDept),
      if (doc.leadPerson != null) snap.personName(doc.leadPerson),
    ].where((s) => s.isNotEmpty).join(' · ');
    return Card(
      key: ValueKey('unit-doc-${doc.id}'),
      margin: EdgeInsets.zero,
      color: selected || (picked ?? false) ? p.glow : null,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(TsRadius.md),
        side: BorderSide(color: selected || (picked ?? false) ? p.primary : p.border),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(TsRadius.md),
        onTap: onTap,
        onLongPress: onLongPress,
        child: Padding(
          padding: const EdgeInsets.all(TsSpace.s3),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (picked case final on?)
                    Padding(
                      padding: const EdgeInsets.only(right: TsSpace.s2),
                      child: SizedBox.square(
                        dimension: 24,
                        child: Checkbox(
                          key: ValueKey('unit-pick-${doc.id}'),
                          value: on,
                          semanticLabel: doc.number.isEmpty ? doc.summary : doc.number,
                          onChanged: (_) => onTap(),
                        ),
                      ),
                    ),
                  Icon(
                    doc.incoming ? Icons.call_received : Icons.call_made,
                    size: 16,
                    color: p.textMuted,
                    semanticLabel: doc.incoming ? l.uwRegistryIncoming : l.uwRegistryOutgoing,
                  ),
                  const SizedBox(width: TsSpace.s1),
                  Expanded(
                    child: Text(
                      doc.number.isEmpty ? l.uwNoNumber : doc.number,
                      style: t.titleSmall,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  if (doc.urgency > 0) _Tag(doc.urgency == 2 ? l.uwFlash : l.uwUrgent, p.danger),
                  _Tag(unitStateLabel(l, doc.state), doc.state.open ? p.info : p.textMuted),
                ],
              ),
              const SizedBox(height: TsSpace.s1),
              Text(doc.summary, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.bodyMedium),
              const SizedBox(height: TsSpace.s1),
              Wrap(
                spacing: TsSpace.s3,
                runSpacing: TsSpace.s1,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (who.isNotEmpty) Text(who, style: t.bodySmall?.copyWith(color: p.textSecondary)),
                  if (doc.state.open) Text(due, style: t.bodySmall?.copyWith(color: dueColor)),
                  if (doc.state.open && doc.progress > 0) Text('${doc.progress}%', style: t.bodySmall), // l10n-ok
                  if (doc.waitingExtension != null) _Tag(l.uwKpiWaitingExt, p.warning),
                  if (doc.fileCount > 0) AttachmentMark(count: doc.fileCount),
                  if (doc.item.unsent) _Tag(l.uwUnsentTag, p.warning),
                  if (doc.item.rejected.isNotEmpty || doc.item.outgoing.any((f) => f.code != null))
                    _Tag(l.uwRejectedTag, p.danger),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Tag extends StatelessWidget {
  const _Tag(this.text, this.color);
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    margin: const EdgeInsets.only(left: TsSpace.s1),
    padding: const EdgeInsets.symmetric(horizontal: TsSpace.s2, vertical: 2),
    decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(TsRadius.sm)),
    child: Text(text, style: Theme.of(context).textTheme.labelSmall?.copyWith(color: color)),
  );
}

/// Trang chi tiết riêng (điện thoại).
class UnitDocPage extends StatelessWidget {
  const UnitDocPage({super.key});

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final doc = c.selectedDoc;
    return Scaffold(
      appBar: AppBar(title: Text(doc?.number.isNotEmpty == true ? doc!.number : l.uwDocTitle)),
      body: SafeArea(
        child: doc == null ? EmptyState(icon: Icons.article_outlined, title: l.uwErrNotFound) : const UnitDocDetail(),
      ),
    );
  }
}
