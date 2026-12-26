// Trạng thái đồng bộ chế độ Đơn vị (TT4 mốc D, chủ dự án chọn phương án A): chip gọn (kết nối · N chưa gửi) mở bảng chi
// tiết; dải cảnh báo CHỈ hiện khi người dùng cần làm gì đó (xác thực lại, khoá mất, phiên bị thay, lỗi, lệnh bị từ chối).

import 'dart:async';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../services/unit_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_work_controller.dart';

/// Tên hành động cho người dùng (mục bị từ chối, "Chưa gửi").
String unitActionName(AppLocalizations l, String action) => switch (action) {
  'tao_van_ban' => l.uwActCreate,
  'sua_thong_tin_so' => l.uwActRegister,
  'giao_viec' => l.uwActAssign,
  'phan_phoi' => l.uwActDistribute,
  'phan_cong_trong_bo_phan' => l.uwActDelegate,
  'cap_nhat_tien_do' => l.uwActProgress,
  'hoan_thanh' => l.uwActComplete,
  'mo_lai' => l.uwActReopen,
  'huy_viec' => l.uwActCancel,
  'doi_han' => l.uwActChangeDue,
  'de_nghi_gia_han' => l.uwActRequestExt,
  'duyet_gia_han' => l.uwActReviewExt,
  'don_doc' => l.uwActNudge,
  'xac_nhan_da_xem' => l.uwActSeen,
  'phan_hoi_don_doc' => l.uwActReply,
  'them_tep' => l.uwHistFileAdded,
  'xoa_tep' => l.attachmentDelete,
  'xoa_van_ban' => l.uwActTrash,
  'khoi_phuc_van_ban' => l.uwActRestore,
  'xoa_han_van_ban' => l.uwActPurge,
  _ => action,
};

/// Lý do bị từ chối (`docs/api/dong-bo.md` mục 7).
String unitRejectReason(AppLocalizations l, String code, {String? action}) => switch (code) {
  'qua_nhieu' when action == 'xoa_han_van_ban' => l.uwErrPurgeLimit,
  'xung_dot' => l.uwErrConflict,
  'khong_du_quyen' => l.uwErrForbidden,
  'khong_tim_thay' => l.uwErrNotFound,
  'han_sai' => l.uwErrBadDate,
  'trang_thai_sai' => l.uwErrBadState,
  'nghi_van_ban_mat' => l.uwErrSensitive,
  'nguoi_khong_hop_le' => l.uwErrBadPerson,
  'phu_thuoc_loi' => l.uwErrDependency,
  'qua_nhieu' => l.uwErrTooMany,
  'tep_bi_tu_choi' => l.uwFileErrRejected,
  'vuot_tran_tep' => l.uwFileErrQuota,
  _ => l.uwErrOther(code),
};

/// Đang nối tốt nhưng máy chủ báo gửi quá nhiều: việc của máy này nằm chờ, vẫn nhận việc mới. Hết việc chờ thì không còn gì để báo.
bool _sendPaused(UnitWorkController c) =>
    c.status.phase == UnitPhase.online && c.repo.sendPaused != null && (c.snapshot?.unsent ?? 0) > 0;

/// Máy chủ hẹn từ chừng này trở lên là hết lượt gửi của ngày (đặt lại 7 giờ sáng); ngắn hơn là gửi dồn trong phút.
const _dayLimitWait = Duration(minutes: 10);

({IconData icon, Color color, String label}) _look(BuildContext context, UnitWorkController c) {
  final l = AppLocalizations.of(context);
  final p = context.palette;
  return switch (c.status.phase) {
    UnitPhase.online when _sendPaused(c) => (
      icon: Icons.schedule_send_outlined,
      color: p.warning,
      label: l.uwStatusSendPaused,
    ),
    UnitPhase.online => (icon: Icons.cloud_done_outlined, color: p.success, label: l.uwStatusOnline),
    UnitPhase.connecting => (icon: Icons.cloud_sync_outlined, color: p.info, label: l.uwStatusConnecting),
    UnitPhase.offline => (icon: Icons.cloud_off_outlined, color: p.warning, label: l.uwStatusOffline),
    _ => (icon: Icons.pause_circle_outline, color: p.danger, label: l.uwStatusPaused),
  };
}

/// Lời hỏi trước khi rời đơn vị, nêu số thao tác/tệp chưa gửi sẽ mất (`null`: không đọc được số).
String unitLeaveText(AppLocalizations l, int? unsent) => switch (unsent) {
  null => '${l.unitLeaveUnsentUnknown}\n\n${l.unitLeaveBody}', // l10n-ok
  > 0 => '${l.unitLeaveUnsent(unsent)}\n\n${l.unitLeaveBody}', // l10n-ok
  _ => l.unitLeaveBody,
};

/// Chip trạng thái ở góc tiêu đề.
class UnitStatusChip extends StatelessWidget {
  const UnitStatusChip({super.key});

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final look = _look(context, c);
    final unsent = c.snapshot?.unsent ?? 0;
    final text = unsent > 0 ? '${look.label} · ${l.uwUnsentShort(unsent)}' : look.label;
    return ActionChip(
      key: const ValueKey('unit-status-chip'),
      avatar: Icon(look.icon, size: 18, color: look.color),
      label: Text(text, overflow: TextOverflow.ellipsis),
      tooltip: l.uwSyncTitle,
      onPressed: () => showUnitSyncSheet(context, c),
    );
  }
}

/// Bảng chi tiết đồng bộ: trạng thái, số chưa gửi, lệnh bị từ chối (Thử lại / Bỏ).
Future<void> showUnitSyncSheet(BuildContext context, UnitWorkController c) => showUnitDialog<void>(
  context,
  c,
  builder: (_) => UnitWorkScope(controller: c, child: const _SyncDialog()),
);

class _SyncDialog extends StatelessWidget {
  const _SyncDialog();

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final t = Theme.of(context).textTheme;
    final p = context.palette;
    final s = c.status;
    final look = _look(context, c);
    final snap = c.snapshot;
    final body = switch (s.phase) {
      UnitPhase.online when _sendPaused(c) =>
        c.repo.sendPaused! >= _dayLimitWait ? l.uwSyncDayLimitBody : l.uwSyncSendPausedBody,
      UnitPhase.online => l.uwSyncOnlineBody,
      UnitPhase.connecting => l.uwSyncConnectingBody,
      UnitPhase.offline when c.repo.lastSignError == 'device_key.os' => l.uwSyncKeyBusyBody,
      UnitPhase.offline => l.uwSyncOfflineBody,
      _ => l.uwSyncPausedBody,
    };
    final rejected = snap?.rejections ?? const <UnitRejection>[];
    final files = snap?.rejectedFiles.toList() ?? const [];
    return AppDialog(
      title: Row(
        children: [
          Icon(look.icon, color: look.color),
          const SizedBox(width: TsSpace.s2),
          Expanded(child: Text(l.uwSyncTitle)),
        ],
      ),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(look.label, style: t.titleSmall),
              const SizedBox(height: TsSpace.s1),
              Text(body, style: t.bodyMedium?.copyWith(color: p.textSecondary)),
              if (s.phase == UnitPhase.offline && s.retryIn != null) ...[
                const SizedBox(height: TsSpace.s1),
                Text(l.uwSyncRetryIn(s.retryIn!.inSeconds.clamp(1, 86400)), style: t.bodySmall),
              ],
              const SizedBox(height: TsSpace.s3),
              Text(l.uwUnsentCount(snap?.unsent ?? 0), style: t.bodyMedium),
              if (rejected.isNotEmpty) ...[
                const SizedBox(height: TsSpace.s4),
                Text(l.uwRejectedTitle, style: t.titleSmall?.copyWith(color: p.danger)),
                for (final r in rejected) _RejectedTile(r: r),
              ],
              if (files.isNotEmpty) ...[
                const SizedBox(height: TsSpace.s4),
                Text(l.uwRejectedFilesTitle, style: t.titleSmall?.copyWith(color: p.danger)),
                for (final (d, f) in files)
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text('${d.number.isEmpty ? l.uwNoNumber : d.number} · ${f.name}'), // l10n-ok
                    subtitle: Text(unitRejectReason(l, f.code!)),
                    trailing: UnitOutgoingActions(file: f),
                  ),
              ],
            ],
          ),
        ),
      ),
      actions: [
        if (s.phase == UnitPhase.offline || s.phase == UnitPhase.replaced)
          TextButton(onPressed: () => unawaited(c.repo.reconnect()), child: Text(l.uwReconnect)),
        FilledButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwClose)),
      ],
    );
  }
}

class _RejectedTile extends StatelessWidget {
  const _RejectedTile({required this.r});
  final UnitRejection r;

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    return ListTile(
      contentPadding: EdgeInsets.zero,
      title: Text(unitActionName(l, r.action)),
      subtitle: Text(unitRejectReason(l, r.code, action: r.action)),
      trailing: Wrap(
        spacing: TsSpace.s1,
        children: [
          // `xung_dot`: gửi lại với phiên bản mới người dùng đã thấy (máy chủ trộn theo trường hoặc từ chối lần nữa).
          if (r.code == 'xung_dot' || r.code == 'phu_thuoc_loi')
            TextButton(onPressed: () => _retry(context, c, r), child: Text(l.uwRetry)),
          TextButton(
            onPressed: () async {
              await c.repo.discard(r.key);
            },
            child: Text(l.uwDiscard),
          ),
        ],
      ),
    );
  }

  Future<void> _retry(BuildContext context, UnitWorkController c, UnitRejection r) async {
    // Phiên bản mới nhất của bản ghi trong bản đệm (máy chủ trả kèm khi `xung_dot`); bản ghi chưa từng lên máy chủ ⇒ không có.
    final doc = c.snapshot?.docs.where((d) => d.item.rejected.any((x) => x.key == r.key)).firstOrNull;
    // Lệnh gia hạn gắn vào văn bản để hiện, nhưng phiên bản của chúng KHÔNG phải phiên bản văn bản: đề nghị không có base, duyệt dùng
    // phiên bản đề nghị ⇒ gửi lại giữ nguyên.
    // Xoá tệp không có phiên bản.
    final ext = r.action == 'de_nghi_gia_han' || r.action == 'duyet_gia_han' || r.action == 'xoa_tep';
    final version = ext || doc == null || doc.version == 0 ? null : doc.version;
    final ok = await c.repo.retry(r.key, baseVersion: version);
    if (!ok && context.mounted) showWarning(context, AppLocalizations.of(context).uwErrNotFound);
  }
}

/// "Thử lại" / "Bỏ" cho tệp bị từ chối; chỉ "Bỏ" cho tệp đang chờ gửi.
class UnitOutgoingActions extends StatelessWidget {
  const UnitOutgoingActions({super.key, required this.file});
  final UnitOutgoingFile file;

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    Future<void> run(Future<bool> Function(String id) f) async {
      try {
        await f(file.id);
      } on StateError {
        if (context.mounted) showWarning(context, l.uwModeStopped);
      } on Object catch (e) {
        if (context.mounted) showError(context, e);
      }
    }

    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (file.code != null)
          TextButton(
            key: ValueKey('unit-file-retry-${file.id}'),
            onPressed: () => unawaited(run(c.repo.retryFile)),
            child: Text(l.uwRetry),
          ),
        TextButton(
          key: ValueKey('unit-file-drop-${file.id}'),
          onPressed: () async {
            // Tệp chưa tới máy chủ: bản trong hàng gửi có thể là bản duy nhất ở máy này.
            final ok =
                file.code != null ||
                await confirmDanger(
                  context,
                  title: l.uwFileDropTitle,
                  body: l.uwFileDropBody(file.name),
                  action: l.uwDiscard,
                  show: (b) => showUnitDialog(context, c, builder: b),
                );
            if (ok) await run(c.repo.dropFile);
          },
          child: Text(l.uwDiscard),
        ),
      ],
    );
  }
}

/// Dải cảnh báo đầu màn khi cần người dùng làm gì đó. Không cần ⇒ không chiếm chỗ.
class UnitAlertBanner extends StatelessWidget {
  const UnitAlertBanner({super.key, required this.onLeave});

  /// Rời đơn vị (khoá thiết bị mất).
  final VoidCallback onLeave;

  @override
  Widget build(BuildContext context) {
    final c = UnitWorkScope.of(context);
    final l = AppLocalizations.of(context);
    final s = c.status;
    final rejected = (c.snapshot?.rejections.length ?? 0) + (c.snapshot?.rejectedFiles.length ?? 0);
    final dropped = c.repo.droppedFiles;
    final (String text, String? action, VoidCallback? onAction) = switch (s.phase) {
      UnitPhase.authRequired => (
        s.code == 'device_key.auth_weak' ? l.uwBannerAuthWeak : l.uwBannerAuth,
        l.uwReauth,
        () => unawaited(_reauth(context, c)),
      ),
      UnitPhase.keyLost => (
        s.code == 'device_key.missing' ? l.uwBannerKeyMissing : l.uwBannerKeyLost,
        l.unitLeave,
        onLeave,
      ),
      UnitPhase.replaced => (l.uwBannerReplaced, l.uwReconnect, () => unawaited(c.repo.reconnect())),
      UnitPhase.failed => (
        s.code == 'phien_ban_la' || s.code == 'cau_hinh' ? l.uwBannerUpdateApp : l.uwBannerFailed(s.code ?? '?'),
        null,
        null,
      ),
      _ when dropped > 0 => (l.uwBannerFilesDropped(dropped), l.uwGotIt, c.repo.ackDroppedFiles),
      _ when rejected > 0 => (l.uwBannerRejected(rejected), l.uwSeeDetails, () => showUnitSyncSheet(context, c)),
      _ => ('', null, null),
    };
    if (text.isEmpty) return const SizedBox.shrink();
    final p = context.palette;
    return Material(
      key: const ValueKey('unit-alert'),
      color: p.warning.withValues(alpha: 0.12),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2),
        child: Row(
          children: [
            Icon(Icons.warning_amber_rounded, color: p.warning),
            const SizedBox(width: TsSpace.s3),
            Expanded(child: Text(text)),
            // Không thấy khoá có thể chỉ là lỗi nhất thời của kho khoá ⇒ cho thử lại trước khi phải rời đơn vị (mất việc chưa gửi).
            if (s.phase == UnitPhase.keyLost && s.code == 'device_key.missing')
              TextButton(
                key: const ValueKey('unit-key-retry'),
                onPressed: () => unawaited(c.repo.reconnect()),
                child: Text(l.uwRetry),
              ),
            if (action != null) TextButton(onPressed: onAction, child: Text(action)),
          ],
        ),
      ),
    );
  }

  static Future<void> _reauth(BuildContext context, UnitWorkController c) async {
    final l = AppLocalizations.of(context);
    await c.repo.reauthenticate((title: l.uwAuthTitle, reason: l.uwAuthReason));
  }
}
