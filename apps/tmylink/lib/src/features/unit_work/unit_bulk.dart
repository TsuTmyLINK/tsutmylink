// Thao tác trên nhiều văn bản và xoá có hoàn tác (VB1, ADR-0023). Mỗi văn bản một lệnh, cả lô xếp trong một giao dịch ở lõi
// ([UnitRepository.sendAll]); máy chủ xét quyền từng lệnh.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../data/document_repository.dart' show civilDate;
import '../../services/unit_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_doc_detail.dart';
import 'unit_documents.dart';
import 'unit_nudge.dart';
import 'unit_status.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

/// Chuyển `docs` vào thùng rác, không hỏi lại: thanh báo có nút Hoàn tác, và thùng rác giữ 30 ngày. Ngoại lệ: còn tệp chưa gửi thì hỏi trước, vì tệp đó
/// chỉ có ở máy này và khôi phục văn bản không lấy lại được. Trả `false` khi người dùng thôi.
Future<bool> trashUnitDocs(BuildContext context, UnitWorkController c, List<UnitDoc> docs) async {
  final l = AppLocalizations.of(context);
  final nav = Navigator.of(context);
  final host = Navigator.of(context, rootNavigator: true).context;
  final route = ModalRoute.of(context);
  List<UnitDraft> drafts(String action) => [
    for (final d in docs) (action: action, id: d.id, baseVersion: d.version, data: const {}),
  ];
  final unsent = docs.fold(0, (n, d) => n + d.item.outgoing.length);
  if (unsent > 0 &&
      !await confirmDanger(
        context,
        title: l.uwTrashFilesTitle,
        body: l.uwTrashFilesBody(unsent),
        action: l.uwActTrash,
        show: (b) => showUnitDialog(context, c, builder: b),
      )) {
    return false;
  }
  await c.repo.sendAll(drafts(UnitAction.trash.command));
  // Máy hẹp: văn bản đang mở thành trang riêng ⇒ đóng trang.
  if (c.ownsPage(route) && (route?.isCurrent ?? false)) nav.pop();
  if (docs.any((d) => d.id == c.selected)) c.select(null);
  if (!host.mounted) return true;
  showUndo(
    host,
    l.uwTrashed(docs.length),
    label: l.uwUndo,
    // Xếp SAU lệnh xoá trong cùng hàng gửi: đúng cả khi mất mạng lẫn khi lệnh xoá đã tới máy chủ. Lệnh khôi phục không xét xung đột nên
    // phiên bản trước khi xoá vẫn dùng được.
    onUndo: () => unawaited(_undo(host, c, drafts('khoi_phuc_van_ban'))),
  );
  return true;
}

Future<void> _undo(BuildContext host, UnitWorkController c, List<UnitDraft> drafts) async {
  try {
    await c.repo.sendAll(drafts);
  } on StateError {
    if (host.mounted) showWarning(host, AppLocalizations.of(host).uwModeStopped);
  } on Object catch (e) {
    if (host.mounted) showError(host, e);
  }
}

/// Dữ liệu `giao_viec`/`phan_phoi` cho riêng văn bản `d`: người/bộ phận vừa làm chủ trì phải rời danh sách phối hợp cũ của nó
/// (máy chủ `kiemGiao` từ chối trùng).
Map<String, Object?> unitBulkAssignData(UnitDoc d, Map<String, Object?> data) {
  final dept = data['bo_phan_chu_tri'];
  final person = data['nguoi_chu_tri'];
  return {
    ...data,
    if (!data.containsKey('bo_phan_phoi_hop') && d.supportDepts.contains(dept))
      'bo_phan_phoi_hop': [
        for (final x in d.supportDepts)
          if (x != dept) x,
      ],
    if (!data.containsKey('nguoi_phoi_hop') && d.supportPeople.contains(person))
      'nguoi_phoi_hop': [
        for (final x in d.supportPeople)
          if (x != person) x,
      ],
  };
}

/// Mở hộp thao tác `a` cho `docs` rồi xếp cả lô. Người dùng huỷ ⇒ không gửi gì, lựa chọn giữ nguyên.
Future<void> runUnitBulk(
  BuildContext context,
  UnitWorkController c,
  UnitSnapshot snap,
  UnitAction a,
  List<UnitDoc> docs,
) async {
  final l = AppLocalizations.of(context);
  final host = Navigator.of(context, rootNavigator: true).context;
  final today = civilDate(unitToday(context).date);
  Future<bool> confirm(String title, String body) => confirmDanger(
    context,
    title: title,
    body: '${l.uwBulkApplies(docs.length)}\n\n$body', // l10n-ok
    action: title,
    show: (b) => showUnitDialog(context, c, builder: b),
  );
  try {
    final Map<String, Object?> Function(UnitDoc d) data;
    switch (a) {
      case UnitAction.trash:
        if (await trashUnitDocs(context, c, docs)) c.stopPicking();
        return;
      case UnitAction.assign || UnitAction.distribute:
        final r = await askUnitAssign(context, c, snap, a, today, docs.length);
        if (r == null) return;
        data = (d) => unitBulkAssignData(d, r);
      case UnitAction.complete:
        final r = await askUnitComplete(context, c, today, docs.length);
        if (r == null) return;
        data = (_) => {
          'trang_thai': 'hoan_thanh',
          'ngay_hoan_thanh': r.date,
          if (r.result.isNotEmpty) 'ket_qua': r.result,
        };
      case UnitAction.reopen:
        if (!await confirm(l.uwActReopen, l.uwReopenBody)) return;
        data = (_) => {'trang_thai': 'dang_xu_ly', 'ngay_hoan_thanh': null};
      case UnitAction.cancel:
        if (!await confirm(l.uwActCancel, l.uwCancelBody)) return;
        data = (_) => {'trang_thai': 'huy'};
      default:
        return;
    }
    await c.repo.sendAll([for (final d in docs) (action: a.command, id: d.id, baseVersion: d.version, data: data(d))]);
    c.stopPicking();
    if (host.mounted) showInfo(host, l.uwBulkQueued(docs.length));
  } on StateError {
    if (host.mounted) showWarning(host, l.uwModeStopped);
  } on Object catch (e) {
    if (host.mounted) showError(host, e);
  }
}

/// Dòng "Đã chọn N" phía trên danh sách.
class UnitPickHeader extends StatelessWidget {
  const UnitPickHeader({super.key, required this.docs});

  /// Văn bản đang hiện trong danh sách.
  final List<UnitDoc> docs;

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final n = c.pickedDocs.length;
    return Padding(
      padding: EdgeInsets.symmetric(horizontal: MediaQuery.sizeOf(context).width < 600 ? TsSpace.s4 : TsSpace.s6),
      child: Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: [
          Semantics(liveRegion: true, child: Text(l.uwPickCount(n), style: Theme.of(context).textTheme.titleSmall)),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextButton(
                key: const ValueKey('unit-pick-all'),
                onPressed: docs.isEmpty
                    ? null
                    : () {
                        c.pickAll(docs);
                        if (docs.length > unitBatchMax) showWarning(context, l.uwPickMax(unitBatchMax));
                      },
                child: Text(l.uwPickAll),
              ),
              TextButton(key: const ValueKey('unit-pick-stop'), onPressed: c.stopPicking, child: Text(l.uwPickDone)),
            ],
          ),
        ],
      ),
    );
  }
}

/// Nút thao tác cho các văn bản đã chọn. Số trên nút = số văn bản làm được, có thể ít hơn số đã chọn.
class UnitBulkBar extends StatelessWidget {
  const UnitBulkBar({super.key, required this.snap});

  final UnitSnapshot snap;

  /// Thứ tự ưu tiên hiện thành nút trên máy hẹp; xoá, huỷ, mở lại luôn nằm trong menu khi còn việc khác.
  static const _narrowOrder = [
    UnitAction.assign,
    UnitAction.distribute,
    UnitAction.nudge,
    UnitAction.complete,
    UnitAction.reopen,
    UnitAction.cancel,
    UnitAction.trash,
  ];

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final picked = c.pickedDocs;
    final now = unitNow(context);
    final able = {
      for (final a in UnitPermissions.bulkActions)
        a: [
          for (final d in picked)
            if (UnitPermissions.canBulk(snap.me, d, a)) d,
        ],
      UnitAction.nudge: [
        for (final d in picked)
          if (snap.bulkNudgeTargets(d, now, support: true).isNotEmpty) d,
      ],
    }..removeWhere((_, docs) => docs.isEmpty);
    // Đôn đốc: hộp nhận cả văn bản không gửi được để nói rõ bị bỏ qua.
    void run(UnitAction a) {
      if (a == UnitAction.nudge) return unawaited(runUnitBulkNudge(context, c, snap, picked));
      // Menu đang mở mà đồng bộ tới thì việc vừa chọn có thể không còn áp dụng được.
      final docs = able[a];
      if (docs != null) unawaited(runUnitBulk(context, c, snap, a, docs));
    }

    String label(UnitAction a) => l.uwBulkButton(unitActionName(l, a.command), able[a]!.length);
    // Máy hẹp: hiện hai việc hay dùng nhất, phần còn lại vào menu để thanh nút không che danh sách.
    final narrow = isSmall(context);
    final direct = textFactor(context) > 1.31 ? 1 : 2;
    final shown = narrow && able.length > direct
        ? _narrowOrder.where(able.containsKey).take(direct).toList()
        : able.keys.toList();
    final rest = [
      for (final a in able.keys)
        if (!shown.contains(a)) a,
    ];
    return Material(
      key: const ValueKey('unit-bulk-bar'),
      color: Theme.of(context).colorScheme.surfaceContainer,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s3),
          child: able.isEmpty
              ? Text(picked.isEmpty ? l.uwPickHint : l.uwPickNoAction)
              : Wrap(
                  spacing: TsSpace.s2,
                  runSpacing: TsSpace.s2,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    for (final a in shown)
                      OutlinedButton(
                        key: ValueKey('unit-bulk-${a.name}'),
                        style: narrow
                            ? OutlinedButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4))
                            : null,
                        onPressed: () => run(a),
                        child: Text(label(a)),
                      ),
                    if (rest.isNotEmpty)
                      PopupMenuButton<UnitAction>(
                        key: const ValueKey('unit-bulk-more'),
                        tooltip: l.uwBulkMore,
                        onSelected: run,
                        itemBuilder: (_) => [
                          for (final a in rest)
                            PopupMenuItem(key: ValueKey('unit-bulk-${a.name}'), value: a, child: Text(label(a))),
                        ],
                      ),
                  ],
                ),
        ),
      ),
    );
  }
}
