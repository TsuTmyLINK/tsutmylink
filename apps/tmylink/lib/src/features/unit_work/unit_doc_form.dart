// Nhập văn bản vào sổ đơn vị (văn thư, lãnh đạo: `tao_van_ban`) hoặc sửa thông tin sổ (`sua_thong_tin_so`, chỉ gửi trường
// đã đổi để máy chủ trộn theo trường). TT4 mốc D.

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../data/document_repository.dart' show civilDate;
import '../../ui/layout.dart';
import '../../ui/theme/tokens.g.dart';
import '../../ui/widgets/feedback.dart';
import 'unit_doc_detail.dart' show clampDate;
import 'unit_documents.dart';
import 'unit_sensitive.dart';
import 'unit_work_controller.dart';
import 'unit_work_model.dart';

Future<void> showUnitDocForm(BuildContext context, UnitWorkController c, {UnitDoc? existing}) async {
  final data = await showUnitDialog<Map<String, Object?>>(
    context,
    c,
    builder: (_) => _UnitDocForm(existing: existing, today: civilDate(unitToday(context).date)),
  );
  if (data == null || !context.mounted) return;
  final l = AppLocalizations.of(context);
  if (existing == null) {
    final id = newUnitId();
    final me = c.snapshot?.me;
    await c.repo.send('tao_van_ban', id: id, data: {...data, if (me != null) ...UnitPermissions.createExtras(me)});
    c.select(id);
  } else {
    if (data.isEmpty) return;
    await c.repo.send('sua_thong_tin_so', id: existing.id, baseVersion: existing.version, data: data);
  }
  if (context.mounted) showInfo(context, l.uwQueued);
}

class _UnitDocForm extends StatefulWidget {
  const _UnitDocForm({this.existing, required this.today});
  final UnitDoc? existing;
  final String today;

  @override
  State<_UnitDocForm> createState() => _UnitDocFormState();
}

class _UnitDocFormState extends State<_UnitDocForm> {
  final _form = GlobalKey<FormState>();
  late bool _incoming = widget.existing?.incoming ?? true;
  late final _number = TextEditingController(text: widget.existing?.number);
  late final _issuer = TextEditingController(text: widget.existing?.issuer);
  late final _summary = TextEditingController(text: widget.existing?.summary);
  late final _note = TextEditingController(text: widget.existing?.registryNote);
  late String? _issued = widget.existing?.issuedOn;
  late String? _received = widget.existing == null ? widget.today : widget.existing!.receivedOn;
  late int _urgency = widget.existing?.urgency ?? 0;

  @override
  void dispose() {
    for (final c in [_number, _issuer, _summary, _note]) {
      c.dispose();
    }
    super.dispose();
  }

  /// Trường chữ: máy chủ nhận chuỗi (rỗng = xoá), KHÔNG nhận null (`van-ban.ts` `chuoiCoTran`).
  String _text(TextEditingController c) => c.text.trim();

  Map<String, Object?> _data() {
    final all = <String, Object?>{
      'chieu': _incoming ? 'den' : 'di',
      'so_ky_hieu': _text(_number),
      'co_quan_ban_hanh': _text(_issuer),
      'ngay_ban_hanh': _issued,
      'ngay_den': _incoming ? _received : null,
      // Trường ngày nhận null (xoá ngày); trường chữ luôn là chuỗi.
      'trich_yeu': _text(_summary),
      'do_khan': _urgency,
      'ghi_chu_so': _text(_note),
    };
    final old = widget.existing?.item.data;
    if (old == null) {
      return {
        for (final e in all.entries)
          if (e.value != null && e.value != '') e.key: e.value,
      };
    }
    // Sửa: chỉ trường đổi (chuỗi rỗng ⇔ chưa có).
    Object? norm(Object? v) => v is String && v.trim().isEmpty ? null : v;
    return {
      for (final e in all.entries)
        if (norm(old[e.key]) != norm(e.value) && !(e.key == 'do_khan' && (old[e.key] ?? 0) == e.value)) e.key: e.value,
    };
  }

  Future<void> _pick(bool issued) async {
    final t = DateTime.parse(widget.today);
    final current = issued ? _issued : _received;
    final d = await showDatePicker(
      context: context,
      initialDate: clampDate(DateTime.tryParse(current ?? '') ?? t, DateTime(t.year - 10), t),
      firstDate: DateTime(t.year - 10),
      lastDate: t,
    );
    if (d == null) return;
    setState(() => issued ? _issued = civilDate(d) : _received = civilDate(d));
  }

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      title: Text(widget.existing == null ? l.uwNewDoc : l.uwActRegister),
      content: SizedBox(
        width: 560,
        child: Form(
          key: _form,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SegmentedButton<bool>(
                  segments: [
                    ButtonSegment(
                      value: true,
                      label: SegmentLabel(l.uwRegistryIncoming),
                      icon: const Icon(Icons.call_received),
                    ),
                    ButtonSegment(
                      value: false,
                      label: SegmentLabel(l.uwRegistryOutgoing),
                      icon: const Icon(Icons.call_made),
                    ),
                  ],
                  selected: {_incoming},
                  onSelectionChanged: (s) => setState(() => _incoming = s.first),
                ),
                const SizedBox(height: TsSpace.s3),
                TextFormField(
                  autovalidateMode: AutovalidateMode.onUserInteraction,
                  key: const ValueKey('unit-form-number'),
                  controller: _number,
                  maxLength: 100,
                  decoration: InputDecoration(labelText: l.uwFieldNumber, errorMaxLines: 3),
                  validator: (v) => sensitiveError(context, v),
                ),
                TextFormField(
                  autovalidateMode: AutovalidateMode.onUserInteraction,
                  key: const ValueKey('unit-form-issuer'),
                  controller: _issuer,
                  maxLength: 300,
                  decoration: InputDecoration(
                    labelText: _incoming ? l.uwFieldIssuer : l.docsColRecipient,
                    errorMaxLines: 3,
                  ),
                  validator: (v) => sensitiveError(context, v),
                ),
                Row(
                  children: [
                    Expanded(
                      child: _DateBox(label: l.uwFieldIssued, value: _issued, onTap: () => _pick(true)),
                    ),
                    if (_incoming) ...[
                      const SizedBox(width: TsSpace.s3),
                      Expanded(
                        child: _DateBox(label: l.uwFieldReceived, value: _received, onTap: () => _pick(false)),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: TsSpace.s3),
                TextFormField(
                  autovalidateMode: AutovalidateMode.onUserInteraction,
                  key: const ValueKey('unit-form-summary'),
                  controller: _summary,
                  maxLength: 2000,
                  minLines: 2,
                  maxLines: 5,
                  decoration: InputDecoration(labelText: l.uwFieldSummary, errorMaxLines: 3),
                  validator: (v) => (v ?? '').trim().isEmpty ? l.uwRequired : sensitiveError(context, v),
                ),
                DropdownButtonFormField<int>(
                  isExpanded: true,
                  initialValue: _urgency,
                  decoration: InputDecoration(labelText: l.uwUrgencyLabel),
                  items: [
                    DropdownMenuItem(value: 0, child: Text(l.uwUrgencyNormal)),
                    DropdownMenuItem(value: 1, child: Text(l.uwUrgent)),
                    DropdownMenuItem(value: 2, child: Text(l.uwFlash)),
                  ],
                  onChanged: (v) => setState(() => _urgency = v ?? 0),
                ),
                const SizedBox(height: TsSpace.s3),
                TextFormField(
                  autovalidateMode: AutovalidateMode.onUserInteraction,
                  controller: _note,
                  maxLength: 4000,
                  decoration: InputDecoration(labelText: l.uwFieldRegistryNote, errorMaxLines: 3),
                  validator: (v) => sensitiveError(context, v),
                ),
              ],
            ),
          ),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.uwCancelAction)),
        FilledButton(
          key: const ValueKey('unit-form-save'),
          onPressed: () {
            if (!_form.currentState!.validate()) return;
            Navigator.of(context).pop(_data());
          },
          child: Text(l.uwSave),
        ),
      ],
    );
  }
}

class _DateBox extends StatelessWidget {
  const _DateBox({required this.label, required this.value, required this.onTap});
  final String label;
  final String? value;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
    onTap: onTap,
    child: InputDecorator(
      decoration: InputDecoration(labelText: label, suffixIcon: const Icon(Icons.event_outlined)),
      child: Text(value == null ? AppLocalizations.of(context).uwPickDate : unitDate(value)),
    ),
  );
}
