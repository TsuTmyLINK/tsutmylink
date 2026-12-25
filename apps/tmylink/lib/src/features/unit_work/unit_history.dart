// Lịch sử sửa một văn bản (VB2, ADR-0024): hỏi thẳng máy chủ mỗi lần mở, chỉ nằm trong bộ nhớ của trang này.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../bridge/generated/api/unit_sync.dart' show UnitEdit, UnitFieldChange;
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_documents.dart';
import 'unit_nudge.dart' show unitTime;
import 'unit_status.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

void openUnitHistory(BuildContext context, UnitWorkController c, String document) {
  final route = MaterialPageRoute<void>(
    builder: (_) => UnitWorkScope(
      controller: c,
      child: UnitHistoryPage(document: document),
    ),
  );
  c.trackPage(route);
  unawaited(Navigator.of(context).push(route));
}

/// Tên trường trong lịch sử; `null` ⇒ trường app chưa biết (máy chủ mới hơn), không hiện.
String? unitFieldName(AppLocalizations l, String field) => switch (field) {
  'chieu' => l.uwFieldDirection,
  'so_ky_hieu' => l.uwFieldNumber,
  'ngay_ban_hanh' => l.uwFieldIssued,
  'ngay_den' => l.uwFieldReceived,
  'co_quan_ban_hanh' => l.uwFieldIssuer,
  'trich_yeu' => l.uwFieldSummary,
  'do_khan' => l.uwUrgencyLabel,
  'ghi_chu_so' => l.uwFieldRegistryNote,
  'bo_phan_chu_tri' => l.uwFieldLeadDept,
  'nguoi_chu_tri' => l.uwFieldLeadPerson,
  'bo_phan_phoi_hop' => l.uwFieldSupportDepts,
  'nguoi_phoi_hop' => l.uwFieldSupportPeople,
  'lanh_dao_chi_dao' => l.uwFieldLeader,
  'y_kien_chi_dao' => l.uwFieldInstruction,
  'han_xu_ly' => l.uwFieldDue,
  'ket_qua_du_kien' => l.uwFieldExpected,
  'chia_se' => l.uwFieldShared,
  'trang_thai' => l.uwFieldState,
  'tien_do_phan_tram' => l.uwFieldProgress,
  'ghi_chu_tien_do' => l.uwFieldProgressNote,
  'ngay_hoan_thanh' => l.uwFieldDoneOn,
  'ket_qua' => l.uwFieldResult,
  'tep' => l.uwHistFile,
  'gia_han' => l.uwExtTitle,
  'han_de_nghi' => l.uwHistExtUntil,
  'ly_do' => l.uwHistExtReason,
  _ => null,
};

/// Giá trị một trường như người đọc thấy ở ngăn chi tiết; trống ⇒ "(trống)".
String unitFieldValue(AppLocalizations l, UnitSnapshot snap, String field, List<String> value) {
  String name(String found) => found.isEmpty ? l.uwHistGone : found;
  final shown = [
    for (final v in value)
      switch (field) {
        'chieu' => v == 'den' ? l.uwRegistryIncoming : l.uwRegistryOutgoing,
        'ngay_ban_hanh' || 'ngay_den' || 'han_xu_ly' || 'ngay_hoan_thanh' || 'han_de_nghi' => unitDate(v),
        'do_khan' => switch (v) {
          '2' => l.uwFlash,
          '1' => l.uwUrgent,
          _ => l.uwUrgencyNormal,
        },
        'bo_phan_chu_tri' || 'bo_phan_phoi_hop' => name(snap.deptName(v)),
        'nguoi_chu_tri' || 'nguoi_phoi_hop' || 'lanh_dao_chi_dao' || 'chia_se' => name(snap.personName(v)),
        'trang_thai' => unitStateLabel(l, UnitDocState.parse(v)),
        'tien_do_phan_tram' => '$v%', // l10n-ok
        'gia_han' => switch (v) {
          'dong_y' => l.uwExtApproved,
          'tu_choi' => l.uwExtRejected,
          _ => l.uwExtWaiting,
        },
        _ => v,
      },
  ];
  return shown.isEmpty ? l.uwHistEmptyValue : shown.join(', ');
}

class UnitHistoryPage extends StatefulWidget {
  const UnitHistoryPage({super.key, required this.document});

  final String document;

  @override
  State<UnitHistoryPage> createState() => _UnitHistoryPageState();
}

class _UnitHistoryPageState extends State<UnitHistoryPage> {
  UnitWorkController? _c;
  List<UnitEdit>? _edits;
  bool _more = false;
  Object? _error;
  bool _loading = false;

  /// Phiên bản văn bản lúc tải trang đầu; văn bản đổi thì tải lại.
  int? _version;

  /// Lượt tải mới nhất; trả lời của lượt cũ hơn bị bỏ.
  int _turn = 0;

  /// Văn bản đang xem; `null` khi không còn thấy văn bản HOẶC không còn được xem lịch sử của nó (chỉ còn được chia sẻ, vừa đổi vai trò).
  UnitDoc? get _doc {
    final s = _c?.snapshot;
    final d = s?.live.where((d) => d.id == widget.document).firstOrNull;
    return s != null && d != null && UnitPermissions.canSeeHistory(s.me, d) ? d : null;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _c = UnitWorkScope.of(context);
    final v = _doc?.version;
    if (v == null) {
      // Vừa hết quyền xem, hoặc văn bản bị xoá: bỏ luôn nội dung cũ khỏi bộ nhớ.
      _turn++;
      _edits = null;
      _version = null;
      _loading = false;
    } else if (v != _version) {
      _version = v;
      unawaited(_load());
    }
  }

  Future<void> _load({int? before}) async {
    final turn = ++_turn;
    _loading = true;
    _error = null;
    // Gọi được từ `didChangeDependencies` (khung hình đang dựng) ⇒ lúc đó không `setState`.
    if (before != null) setState(() {});
    try {
      final h = await _c!.repo.history(widget.document, before: before);
      if (!mounted || turn != _turn) return;
      setState(() {
        _edits = [if (before != null) ...?_edits, ...h.edits];
        _more = h.more;
        _loading = false;
      });
    } on Object catch (e) {
      if (!mounted || turn != _turn) return;
      setState(() {
        // Trang đầu hỏng ⇒ danh sách đang giữ có thể đã cũ (văn bản vừa đổi): bỏ, để người dùng thấy lỗi và thử lại từ đầu.
        if (before == null) _edits = null;
        _error = e;
        _loading = false;
      });
    }
  }

  void _retry() {
    final last = _edits?.lastOrNull?.version;
    unawaited(_load(before: last));
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final doc = _doc;
    final snap = _c?.snapshot;
    final edits = _edits;
    return Scaffold(
      appBar: AppBar(title: Text(l.uwHistTitle)),
      body: SafeArea(
        child: doc == null || snap == null
            ? EmptyState(icon: Icons.history, title: l.uwErrNotFound)
            : edits == null && _error != null
            ? EmptyState(
                icon: Icons.cloud_off_outlined,
                title: l.uwHistFailed,
                body: describeError(l, _error!),
                action: FilledButton(
                  key: const ValueKey('unit-history-retry'),
                  onPressed: _retry,
                  child: Text(l.uwRetry),
                ),
              )
            : edits == null
            ? const Center(child: CircularProgressIndicator())
            : Align(
                alignment: Alignment.topCenter,
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 900),
                  child: ListView(
                    padding: const EdgeInsets.all(TsSpace.s4),
                    children: [
                      Text(doc.number.isEmpty ? l.uwNoNumber : doc.number, style: t.titleMedium),
                      Text(doc.summary, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.bodyMedium),
                      const SizedBox(height: TsSpace.s1),
                      Text(l.uwHistNote, style: t.bodySmall?.copyWith(color: p.textSecondary)),
                      const SizedBox(height: TsSpace.s3),
                      if (edits.isEmpty) Text(l.uwHistEmpty, style: t.bodyMedium),
                      for (final e in edits) _EditTile(edit: e, snap: snap),
                      if (_error != null)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: TsSpace.s2),
                          child: Text(describeError(l, _error!), style: t.bodySmall?.copyWith(color: p.danger)),
                        ),
                      if (_more)
                        Align(
                          child: TextButton(
                            key: const ValueKey('unit-history-more'),
                            onPressed: _loading ? null : _retry,
                            child: Text(l.uwHistMore),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
      ),
    );
  }
}

class _EditTile extends StatelessWidget {
  const _EditTile({required this.edit, required this.snap});

  final UnitEdit edit;
  final UnitSnapshot snap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final at = DateTime.fromMillisecondsSinceEpoch(edit.atMs, isUtc: true);
    final by = snap.personName(edit.by);
    final changes = [
      for (final c in edit.changes)
        if (unitFieldName(l, c.field) case final name?) (name, c),
    ];
    return MergeSemantics(
      child: Container(
        key: ValueKey('unit-edit-${edit.version}'),
        width: double.infinity,
        margin: const EdgeInsets.only(bottom: TsSpace.s2),
        padding: const EdgeInsets.all(TsSpace.s3),
        decoration: BoxDecoration(
          color: p.bgSurface,
          border: Border.all(color: p.border),
          borderRadius: BorderRadius.circular(TsRadius.md),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(unitActionName(l, edit.action), style: t.titleSmall),
            Text(
              '${by.isEmpty ? l.uwHistGone : by} · ${unitTime(at)}/${vietnamWallClock(at).year}',
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
            for (final (name, c) in changes)
              Padding(
                padding: const EdgeInsets.only(top: TsSpace.s1),
                child: _Change(name: name, change: c, snap: snap),
              ),
          ],
        ),
      ),
    );
  }
}

class _Change extends StatelessWidget {
  const _Change({required this.name, required this.change, required this.snap});

  final String name;
  final UnitFieldChange change;
  final UnitSnapshot snap;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final before = unitFieldValue(l, snap, change.field, change.before);
    final after = unitFieldValue(l, snap, change.field, change.after);
    return Text.rich(
      TextSpan(
        style: t.bodyMedium,
        children: [
          TextSpan(
            text: '$name: ', // l10n-ok
            style: TextStyle(color: p.textMuted),
          ),
          TextSpan(
            text: before,
            style: TextStyle(color: p.textSecondary),
          ),
          const TextSpan(text: '  →  ', semanticsLabel: ' ⇒ '), // l10n-ok
          TextSpan(text: after),
        ],
      ),
    );
  }
}
