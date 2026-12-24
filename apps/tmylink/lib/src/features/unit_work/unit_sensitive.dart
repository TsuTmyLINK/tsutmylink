// Chặn chữ có dấu hiệu văn bản mật NGAY Ở Ô NHẬP của chế độ Đơn vị (TT8, W7 - ADR-0022 mục 2.7): báo dưới ô và khoá nút gửi, người dùng sửa
// lại mà không mất nội dung đã gõ. Cùng luật máy chủ (lõi Rust `text_looks_confidential`); máy chủ vẫn kiểm lại.

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../app_scope.dart';

/// Câu báo lỗi khi [text] có dấu hiệu mật, `null` khi không.
String? sensitiveError(BuildContext context, String? text) =>
    text != null && text.isNotEmpty && AppScope.of(context).documents.looksConfidentialNow(text)
    ? AppLocalizations.of(context).uwErrSensitiveInput
    : null;

/// Ô nhập chữ tự do sẽ lên máy chủ đơn vị.
class UnitTextField extends StatelessWidget {
  const UnitTextField({
    super.key,
    required this.controller,
    required this.label,
    required this.maxLength,
    this.minLines,
    this.maxLines = 1,
    this.autofocus = false,
  });

  final TextEditingController controller;
  final String label;
  final int maxLength;
  final int? minLines;
  final int maxLines;
  final bool autofocus;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: controller,
    builder: (context, _) => TextField(
      controller: controller,
      autofocus: autofocus,
      maxLength: maxLength,
      minLines: minLines,
      maxLines: maxLines,
      decoration: InputDecoration(
        labelText: label,
        errorText: sensitiveError(context, controller.text),
        errorMaxLines: 3,
      ),
    ),
  );
}

/// Nút gửi: khoá khi một trong [fields] có dấu hiệu mật.
class UnitSubmitButton extends StatelessWidget {
  const UnitSubmitButton({super.key, required this.fields, required this.onPressed, required this.child});

  final List<TextEditingController> fields;
  final VoidCallback? onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: Listenable.merge(fields),
    builder: (context, _) => FilledButton(
      onPressed: fields.any((f) => sensitiveError(context, f.text) != null) ? null : onPressed,
      child: child,
    ),
  );
}
