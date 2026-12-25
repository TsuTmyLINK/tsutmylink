// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';
import '../../data/document_repository.dart';
import '../../ui/layout.dart';
import '../../ui/widgets/feedback.dart';
import 'document_form.dart' show DocLimits;
import 'document_labels.dart';

/// Thao tác nhanh từ menu dòng của bảng (PLAN GV2): đổi tình trạng, ghi sản phẩm/văn bản kết quả, gia hạn - không mở cả
/// biểu mẫu. Ghi qua cùng `DocumentRepository.update` như biểu mẫu (lõi kiểm hợp lệ, đồng bộ LWW như sửa thường).
enum QuickAction { status, output, extend }

/// Chạy [a] trên [d]; huỷ hộp thoại ⇒ không ghi gì.
Future<void> runQuickAction(BuildContext context, DocumentDto d, QuickAction a) async {
  final scope = AppScope.of(context);
  final now = scope.platform.now();
  final today = civilDate(now);
  final ask = switch (a) {
    QuickAction.status => _pickStatus(context, d),
    QuickAction.output => _editOutput(context, d),
    QuickAction.extend => _extend(context, d, now),
  };
  final l = AppLocalizations.of(context);
  final change = await ask;
  // Không dừng khi dòng đã dựng lại (`context` hết gắn) - người dùng đã bấm Lưu; chỉ thông báo cần `context`.
  if (change == null) return;
  try {
    // Đọc bản MỚI NHẤT rồi mới áp thay đổi: dòng `d` là ảnh chụp lúc mở menu, có thể đã cũ (thao tác nhanh liên tiếp trước khi
    // bảng tải lại, đồng bộ, cửa sổ khác) - ghi cả bản ghi từ ảnh cũ sẽ trả các trường khác về giá trị cũ.
    final latest = await scope.documents.get(d.id);
    await scope.documents.update(d.id, change(inputOf(latest), today));
    scope.documentChanges.bump();
    if (context.mounted) showInfo(context, l.docsSaved);
  } on Object catch (e) {
    if (context.mounted) showError(context, e);
  }
}

typedef _Change = DocumentInput Function(DocumentInput old, String today);

DocumentInput _with(
  DocumentInput o, {
  DocStatus? status,
  String? doneOn,
  bool clearDone = false,
  String? output,
  String? dueOn,
}) => DocumentInput(
  direction: o.direction,
  number: o.number,
  issuedOn: o.issuedOn,
  receivedOn: o.receivedOn,
  issuer: o.issuer,
  summary: o.summary,
  assignee: o.assignee,
  department: o.department,
  dueOn: dueOn ?? o.dueOn,
  status: status ?? o.status,
  priority: o.priority,
  doneOn: clearDone ? null : (doneOn ?? o.doneOn),
  leader: o.leader,
  coDepartments: o.coDepartments,
  expectedOutput: output ?? o.expectedOutput,
  remark: o.remark,
);

Future<_Change?> _pickStatus(BuildContext context, DocumentDto d) async {
  final l = AppLocalizations.of(context);
  final s = await showDialog<DocStatus>(
    context: context,
    builder: (c) => SimpleDialog(
      title: Text(l.quickStatusTitle),
      children: [
        for (final s in DocStatus.values)
          ListTile(
            key: ValueKey('quick-status-${s.name}'),
            leading: Icon(s == d.status ? Icons.radio_button_checked : Icons.radio_button_unchecked),
            title: Text(statusLabel(l, s)),
            selected: s == d.status,
            onTap: () => Navigator.of(c).pop(s),
          ),
      ],
    ),
  );
  if (s == null || s == d.status) return null;
  // Như biểu mẫu: "Đã xong" ghi ngày xong (giữ ngày cũ nếu có); trạng thái khác bỏ ngày xong.
  return (DocumentInput o, String today) =>
      s == DocStatus.done ? _with(o, status: s, doneOn: o.doneOn ?? today) : _with(o, status: s, clearDone: true);
}

Future<_Change?> _editOutput(BuildContext context, DocumentDto d) async {
  final text = await showDialog<String>(
    context: context,
    builder: (_) => _OutputDialog(initial: d.expectedOutput),
  );
  if (text == null || text == d.expectedOutput) return null;
  return (DocumentInput o, String _) => _with(o, output: text);
}

Future<_Change?> _extend(BuildContext context, DocumentDto d, DateTime now) async {
  final l = AppLocalizations.of(context);
  final today = DateTime(now.year, now.month, now.day);
  final current = parseCivilDate(d.dueOn);
  final picked = await showDatePicker(
    context: context,
    helpText: l.quickExtendTitle,
    initialDate: current != null && current.isAfter(today) ? current : today,
    firstDate: today,
    lastDate: DateTime(today.year + 5, 12, 31),
  );
  if (picked == null) return null;
  final due = civilDate(picked);
  if (due == d.dueOn) return null;
  return (DocumentInput o, String _) => _with(o, dueOn: due);
}

class _OutputDialog extends StatefulWidget {
  const _OutputDialog({required this.initial});
  final String initial;

  @override
  State<_OutputDialog> createState() => _OutputDialogState();
}

class _OutputDialogState extends State<_OutputDialog> {
  late final _c = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  void _ok() => Navigator.of(context).pop(_c.text.trim());

  @override
  Widget build(BuildContext context) {
    final l = AppLocalizations.of(context);
    return AppDialog(
      title: Text(l.quickOutputTitle),
      content: SizedBox(
        width: 440,
        child: TextField(
          key: const ValueKey('quick-output'),
          controller: _c,
          autofocus: true,
          maxLength: DocLimits.summary,
          maxLines: 3,
          minLines: 1,
          decoration: InputDecoration(labelText: l.docsColExpectedOutput, counterText: ''),
          onSubmitted: (_) => _ok(),
        ),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.actionCancel)),
        FilledButton(key: const ValueKey('quick-output-save'), onPressed: _ok, child: Text(l.actionSave)),
      ],
    );
  }
}
