// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/directory_repository.dart';
import '../../ui/layout.dart';
import '../../ui/theme/app_theme.dart';
import '../../ui/widgets/feedback.dart';

/// Nhập gói cấu hình đơn vị (ADR-0005): chọn tệp → lõi kiểm chữ ký → xem trước → lần đầu BẮT BUỘC gõ lại vân tay in
/// trên văn bản của đơn vị → cài. Trả `true` khi đã cài/cập nhật.
Future<bool> importPack(BuildContext context) async {
  final l = AppLocalizations.of(context);
  final scope = AppScope.of(context);
  try {
    final bytes = await scope.platform.packPicker.pick(typeLabel: l.packFileType);
    if (bytes == null || !context.mounted) return false;
    final preview = await scope.repository.checkPack(bytes);
    if (!context.mounted) return false;
    if (preview.status == PackStatus.unchanged) {
      showInfo(context, l.packUnchanged(preview.publisher, preview.serial));
      return false;
    }
    final confirm = await showDialog<PackDecision>(
      context: context,
      builder: (_) => PackPreviewDialog(preview: preview),
    );
    if (confirm == null || !context.mounted) return false;
    final r = await scope.repository.installPack(
      bytes,
      confirmFingerprint: preview.status == PackStatus.first ? confirm.fingerprint : null,
      monitor: confirm.monitor,
      allowPrivate: confirm.allowPrivate,
    );
    scope.changes.bump();
    if (context.mounted) showInfo(context, l.packInstalled(r.created, r.updated, r.removed));
    return true;
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
    return false;
  }
}

/// Quyết định của người dùng ở màn đối chiếu gói.
typedef PackDecision = ({String fingerprint, List<String> monitor, bool allowPrivate});

/// Xem trước gói; trả vân tay người dùng đã gõ (lần đầu; rỗng khi cập nhật), hệ thống chọn giám sát và quyền mạng nội
/// bộ; `null` khi huỷ. Gói chỉ GỢI Ý giám sát: mọi ô mặc định KHÔNG chọn (ADR-0007 mục 2 điều 3, mục 3 điểm 4).
class PackPreviewDialog extends StatefulWidget {
  const PackPreviewDialog({super.key, required this.preview});
  final PackPreview preview;

  @override
  State<PackPreviewDialog> createState() => _PackPreviewDialogState();
}

class _PackPreviewDialogState extends State<PackPreviewDialog> {
  final _typed = TextEditingController();
  final _monitor = <String>{};
  bool _allowPrivate = false;

  bool get _first => widget.preview.status == PackStatus.first;
  bool get _ok => !_first || fingerprintMatches(widget.preview.fingerprint, _typed.text);

  @override
  void dispose() {
    _typed.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    final p = context.palette;
    final t = Theme.of(context).textTheme;
    final pv = widget.preview;
    final suggested = [
      for (final sys in pv.systems)
        if (sys.monitorSuggested) sys,
    ];
    final date = DateFormat.yMd(Localizations.localeOf(context).toLanguageTag());
    String day(int ms) => date.format(DateTime.fromMillisecondsSinceEpoch(ms));
    final rows = <(String, String)>[
      (l.packPublisher, pv.publisher),
      (l.packUnit, [pv.unitName, pv.province].where((s) => s.isNotEmpty).join(' - ')),
      (
        l.packSerial,
        pv.status == PackStatus.update ? l.packSerialUpdate(pv.installedSerial ?? 0, pv.serial) : '${pv.serial}',
      ),
      (l.packValidity, l.packValidityRange(day(pv.issuedMs), day(pv.expiresMs))),
      (l.packContents, l.packContentsCount(pv.groupCount, pv.systems.length)),
    ];
    return AppDialog(
      title: Text(_first ? l.packPreviewTitleFirst : l.packPreviewTitleUpdate),
      content: SizedBox(
        width: 560,
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final (k, v) in rows)
                Padding(
                  padding: const EdgeInsets.only(bottom: TsSpace.s2),
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: '$k: ',
                          style: TextStyle(color: p.textSecondary),
                        ),
                        TextSpan(text: v),
                      ],
                    ),
                  ),
                ),
              const SizedBox(height: TsSpace.s2),
              Text(l.packSystemsHeading, style: t.titleSmall),
              const SizedBox(height: TsSpace.s1),
              Container(
                constraints: const BoxConstraints(maxHeight: 180),
                decoration: BoxDecoration(
                  border: Border.all(color: p.border),
                  borderRadius: BorderRadius.circular(TsRadius.md),
                ),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(vertical: TsSpace.s1),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      for (final s in pv.systems)
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: TsSpace.s3, vertical: TsSpace.s1),
                          child: Text.rich(
                            TextSpan(
                              children: [
                                TextSpan(text: s.name),
                                TextSpan(
                                  text: '  ${Uri.tryParse(s.url)?.host ?? s.url}',
                                  style: TextStyle(color: p.textSecondary, fontSize: TsFontSize.sm),
                                ),
                              ],
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),
              if (suggested.isNotEmpty) ...[
                const SizedBox(height: TsSpace.s3),
                Text(l.packMonitorHeading(suggested.length), style: t.titleSmall),
                Text(
                  l.packMonitorHelp,
                  style: TextStyle(color: p.textSecondary, fontSize: TsFontSize.sm),
                ),
                for (final sys in suggested)
                  CheckboxListTile(
                    key: ValueKey('pack-monitor-${sys.key}'),
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    controlAffinity: ListTileControlAffinity.leading,
                    title: Text(sys.name),
                    value: _monitor.contains(sys.key),
                    onChanged: (v) => setState(() => v ?? false ? _monitor.add(sys.key) : _monitor.remove(sys.key)),
                  ),
              ],
              if (pv.privateTargets.isNotEmpty) ...[
                const SizedBox(height: TsSpace.s3),
                Text(l.packPrivateHeading(pv.privateTargets.length), style: t.titleSmall),
                const SizedBox(height: TsSpace.s1),
                SelectableText(
                  pv.privateTargets.join('\n'),
                  style: const TextStyle(fontFamily: 'monospace', fontSize: TsFontSize.sm),
                ),
                CheckboxListTile(
                  key: const ValueKey('pack-allow-private'),
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  controlAffinity: ListTileControlAffinity.leading,
                  title: Text(l.packPrivateConfirm),
                  value: _allowPrivate,
                  onChanged: (v) => setState(() => _allowPrivate = v ?? false),
                ),
              ],
              const SizedBox(height: TsSpace.s4),
              if (_first) ...[
                _Notice(text: l.packFirstNotice),
                const SizedBox(height: TsSpace.s3),
                Text(l.packFingerprintLabel, style: t.titleSmall),
                const SizedBox(height: TsSpace.s1),
                SelectableText(
                  pv.fingerprint,
                  key: const ValueKey('pack-fingerprint'),
                  style: const TextStyle(fontFamily: 'monospace', fontSize: TsFontSize.bodyWebLg, letterSpacing: 0.5),
                ),
                const SizedBox(height: TsSpace.s3),
                TextField(
                  key: const ValueKey('pack-fingerprint-field'),
                  controller: _typed,
                  autocorrect: false,
                  enableSuggestions: false,
                  textCapitalization: TextCapitalization.characters,
                  decoration: InputDecoration(
                    labelText: l.packFingerprintTyped,
                    helperText: l.packFingerprintHelp,
                    helperMaxLines: 3,
                    errorText: _typed.text.trim().isNotEmpty && !_ok ? l.packFingerprintMismatch : null,
                  ),
                  onChanged: (_) => setState(() {}),
                ),
              ] else
                _Notice(text: l.packUpdateNotice),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(
          key: const ValueKey('pack-install'),
          onPressed: _ok
              ? () => Navigator.of(context).pop<PackDecision>((
                  fingerprint: _first ? _typed.text : '',
                  monitor: [
                    for (final sys in pv.systems)
                      if (_monitor.contains(sys.key)) sys.key,
                  ],
                  allowPrivate: _allowPrivate && pv.privateTargets.isNotEmpty,
                ))
              : null,
          child: Text(_first ? l.packInstall : l.packUpdate),
        ),
      ],
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) {
    final p = context.palette;
    return Container(
      padding: const EdgeInsets.all(TsSpace.s3),
      decoration: BoxDecoration(
        color: p.bgSubtle,
        borderRadius: BorderRadius.circular(TsRadius.md),
        border: Border.all(color: p.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.verified_user_outlined, size: 20, color: p.info),
          const SizedBox(width: TsSpace.s2),
          Expanded(child: Text(text)),
        ],
      ),
    );
  }
}
