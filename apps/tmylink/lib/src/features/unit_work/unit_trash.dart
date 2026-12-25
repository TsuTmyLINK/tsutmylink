// Thùng rác của đơn vị (VB1, ADR-0023): danh sách hỏi thẳng máy chủ mỗi lần mở, chỉ nằm trong bộ nhớ của trang này.

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../bridge/generated/api/unit_sync.dart' show UnitTrash, UnitTrashedDoc;
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_documents.dart';
import 'unit_nudge.dart' show unitTime;
import 'unit_status.dart';
import 'unit_work_controller.dart';

const _restore = 'khoi_phuc_van_ban';
const _purge = 'xoa_han_van_ban';
const _actions = {'xoa_van_ban', _restore, _purge};

/// Máy chủ giữ văn bản trong thùng rác chừng này (ADR-0023).
const unitTrashKeep = Duration(days: 30);

void openUnitTrash(BuildContext context, UnitWorkController c) {
  final route = MaterialPageRoute<void>(
    builder: (_) => UnitWorkScope(controller: c, child: const UnitTrashPage()),
  );
  c.trackPage(route);
  unawaited(Navigator.of(context).push(route));
}

class UnitTrashPage extends StatefulWidget {
  const UnitTrashPage({super.key});

  @override
  State<UnitTrashPage> createState() => _UnitTrashPageState();
}

class _UnitTrashPageState extends State<UnitTrashPage> {
  UnitWorkController? _c;
  UnitTrash? _trash;
  Object? _error;
  bool _loading = false;

  /// Lượt đồng bộ trang với kho đang chạy; `_again`: có thay đổi tới giữa chừng, chạy thêm một lượt.
  bool _syncing = false;
  bool _again = false;

  /// Phải hỏi lại máy chủ ở lượt kế.
  bool _stale = false;

  /// Lệnh xoá/khôi phục/xoá hẳn chờ gửi: khoá lệnh ⇒ mã văn bản.
  Map<String, String> _pending = const {};

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final c = UnitWorkScope.of(context);
    if (identical(c, _c)) return;
    _c?.repo.removeListener(_onRepo);
    _c = c;
    c.repo.addListener(_onRepo);
    unawaited(_load());
  }

  @override
  void dispose() {
    _c?.repo.removeListener(_onRepo);
    super.dispose();
  }

  Future<Map<String, String>> _readPending() async {
    try {
      return await _c!.repo.pendingOn(_actions);
    } on StateError {
      return const {};
    }
  }

  void _onRepo() => unawaited(_sync());

  Future<void> _load() {
    _stale = true;
    return _sync();
  }

  /// Đọc lại hàng gửi; một lệnh vừa rời hàng (đã áp hoặc bị từ chối) ⇒ danh sách ở máy chủ có thể đã đổi, hỏi lại. Mỗi lúc chỉ một lượt chạy, thay đổi tới
  /// giữa chừng thì chạy thêm lượt nữa.
  Future<void> _sync() async {
    _again = true;
    if (_syncing) return;
    _syncing = true;
    try {
      await _syncLoop();
    } finally {
      _syncing = false;
    }
  }

  Future<void> _syncLoop() async {
    while (_again && mounted) {
      _again = false;
      final Map<String, String> now;
      try {
        now = await _readPending();
      } on Object catch (e) {
        // Không biết lệnh nào đã xong ⇒ lượt kế phải hỏi lại máy chủ.
        _stale = true;
        if (mounted) setState(() => _error = e);
        continue;
      }
      if (!mounted) break;
      if (_pending.keys.any((k) => !now.containsKey(k))) _stale = true;
      setState(() => _pending = now);
      if (!_stale) continue;
      _stale = false;
      setState(() {
        _loading = true;
        _error = null;
      });
      UnitTrash? got;
      Object? error;
      try {
        got = await _c!.repo.trash();
      } on Object catch (e) {
        error = e;
      }
      if (!mounted) break;
      setState(() {
        _loading = false;
        _trash = got ?? _trash;
        _error = error;
      });
    }
  }

  Future<void> _send(UnitTrashedDoc d, String action) async {
    final c = _c!;
    final l = AppLocalizations.of(context);
    if (action == _purge) {
      final ok = await confirmDanger(
        context,
        title: l.uwPurgeTitle,
        body: l.uwPurgeBody(d.number.isEmpty ? d.summary : d.number),
        action: l.uwActPurge,
        show: (b) => showUnitDialog(context, c, builder: b),
      );
      if (!ok) return;
    }
    try {
      // Lời từ chối của lần trước trên cùng văn bản không còn ý nghĩa.
      for (final r in await c.repo.rejections()) {
        if (r.id == d.id && _actions.contains(r.action)) await c.repo.discard(r.key);
      }
      final key = await c.repo.send(action, id: d.id, baseVersion: d.version);
      if (!mounted) return;
      // Ghi ngay: trang có thể đang chờ danh sách, lệnh áp xong trước khi đọc lại hàng gửi thì không ai biết phải hỏi lại.
      setState(() => _pending = {..._pending, key: d.id});
      _onRepo();
    } on StateError {
      if (mounted) showWarning(context, l.uwModeStopped);
    } on Object catch (e) {
      if (mounted) showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final docs = _trash?.docs;
    return Scaffold(
      appBar: AppBar(
        title: Text(l.uwTrashTitle),
        actions: [
          IconButton(
            key: const ValueKey('unit-trash-reload'),
            tooltip: l.uwRetry,
            onPressed: _loading ? null : () => unawaited(_load()),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: SafeArea(
        child: switch ((docs, _error)) {
          (_, final Object e) => EmptyState(
            icon: Icons.cloud_off_outlined,
            title: l.uwTrashFailed,
            body: describeError(l, e),
            action: FilledButton(
              key: const ValueKey('unit-trash-retry'),
              onPressed: () => unawaited(_load()),
              child: Text(l.uwRetry),
            ),
          ),
          (null, _) => const Center(child: CircularProgressIndicator()),
          (final List<UnitTrashedDoc> docs, _) when docs.isEmpty => EmptyState(
            icon: Icons.delete_outline,
            title: l.uwTrashEmpty,
            body: l.uwTrashNote,
          ),
          (final List<UnitTrashedDoc> docs, _) => Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 900),
              child: ListView.separated(
                padding: const EdgeInsets.all(TsSpace.s4),
                itemCount: docs.length + 1 + (_trash!.more ? 1 : 0),
                separatorBuilder: (_, _) => const SizedBox(height: TsSpace.s2),
                itemBuilder: (context, i) {
                  if (i == 0) return Text(l.uwTrashNote, style: t.bodySmall?.copyWith(color: p.textSecondary));
                  if (i > docs.length) {
                    return Text(l.uwTrashMore, style: t.bodySmall?.copyWith(color: p.textSecondary));
                  }
                  return _TrashTile(
                    doc: docs[i - 1],
                    busy: _pending.containsValue(docs[i - 1].id),
                    onRestore: () => unawaited(_send(docs[i - 1], _restore)),
                    onPurge: () => unawaited(_send(docs[i - 1], _purge)),
                  );
                },
              ),
            ),
          ),
        },
      ),
    );
  }
}

class _TrashTile extends StatelessWidget {
  const _TrashTile({required this.doc, required this.busy, required this.onRestore, required this.onPurge});

  final UnitTrashedDoc doc;

  /// Có lệnh trên văn bản này đang chờ gửi.
  final bool busy;
  final VoidCallback onRestore;
  final VoidCallback onPurge;

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final snap = UnitWorkScope.of(context).snapshot;
    final by = snap?.personName(doc.deletedBy) ?? '';
    final at = DateTime.fromMillisecondsSinceEpoch(doc.deletedAtMs, isUtc: true);
    final left = at.add(unitTrashKeep).difference(AppScope.of(context).platform.now());
    final rejected = snap?.rejections.where((r) => r.id == doc.id && _actions.contains(r.action)).firstOrNull;
    final source = [doc.issuer, unitDate(doc.issuedOn)].where((s) => s.isNotEmpty).join(' · ');
    return Card(
      key: ValueKey('unit-trash-${doc.id}'),
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(TsRadius.md),
        side: BorderSide(color: p.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(TsSpace.s3),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  doc.incoming ? Icons.call_received : Icons.call_made,
                  size: 16,
                  color: p.textMuted,
                  semanticLabel: doc.incoming ? l.uwRegistryIncoming : l.uwRegistryOutgoing,
                ),
                const SizedBox(width: TsSpace.s1),
                Expanded(child: Text(doc.number.isEmpty ? l.uwNoNumber : doc.number, style: t.titleSmall)),
              ],
            ),
            const SizedBox(height: TsSpace.s1),
            Text(doc.summary, maxLines: 3, overflow: TextOverflow.ellipsis, style: t.bodyMedium),
            const SizedBox(height: TsSpace.s1),
            if (source.isNotEmpty) Text(source, style: t.bodySmall?.copyWith(color: p.textSecondary)),
            Text(
              [
                by.isEmpty ? l.uwTrashedAt(unitTime(at)) : l.uwTrashedAtBy(by, unitTime(at)),
                l.uwTrashDaysLeft((left.inHours / 24).ceil().clamp(0, unitTrashKeep.inDays)),
              ].join(' · '),
              style: t.bodySmall?.copyWith(color: p.textMuted),
            ),
            if (rejected != null)
              Padding(
                padding: const EdgeInsets.only(top: TsSpace.s1),
                child: Text(
                  '${unitActionName(l, rejected.action)}: ${unitRejectReason(l, rejected.code, action: rejected.action)}',
                  style: t.bodySmall?.copyWith(color: p.danger),
                ),
              ),
            const SizedBox(height: TsSpace.s2),
            if (busy)
              Text(l.uwTrashBusy, style: t.bodySmall?.copyWith(color: p.warning))
            else
              Wrap(
                spacing: TsSpace.s2,
                runSpacing: TsSpace.s2,
                children: [
                  OutlinedButton.icon(
                    key: ValueKey('unit-restore-${doc.id}'),
                    onPressed: onRestore,
                    icon: const Icon(Icons.restore),
                    label: Text(l.uwActRestore),
                  ),
                  if (doc.canPurge)
                    TextButton(
                      key: ValueKey('unit-purge-${doc.id}'),
                      onPressed: onPurge,
                      style: TextButton.styleFrom(foregroundColor: p.danger),
                      child: Text(l.uwActPurge),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
