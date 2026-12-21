// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../../data/directory_repository.dart';

/// Chữ có tô sáng các khoảng khớp (vị trí UTF-16 từ lõi). Khoảng hỏng/chồng nhau bị bỏ qua thay vì làm vỡ giao diện.
class HighlightedText extends StatelessWidget {
  const HighlightedText(this.text, {super.key, required this.ranges, this.style, this.highlightStyle, this.maxLines});

  final String text;
  final List<Highlight> ranges;
  final TextStyle? style;
  final TextStyle? highlightStyle;
  final int? maxLines;

  @override
  Widget build(BuildContext context) {
    final base = style ?? DefaultTextStyle.of(context).style;
    final scheme = Theme.of(context).colorScheme;
    final hl =
        highlightStyle ??
        base.copyWith(fontWeight: FontWeight.w700, backgroundColor: scheme.primaryContainer, color: scheme.onSurface);
    final spans = <TextSpan>[];
    var at = 0;
    final sorted = [...ranges]..sort((a, b) => a.start.compareTo(b.start));
    for (final r in sorted) {
      if (r.start < at || r.end > text.length || r.end <= r.start) continue;
      if (r.start > at) spans.add(TextSpan(text: text.substring(at, r.start)));
      spans.add(TextSpan(text: text.substring(r.start, r.end), style: hl));
      at = r.end;
    }
    if (at < text.length) spans.add(TextSpan(text: text.substring(at)));
    return Text.rich(
      TextSpan(style: base, children: spans),
      maxLines: maxLines,
      overflow: maxLines == null ? null : TextOverflow.ellipsis,
    );
  }
}
