// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Tiêu đề màn hình + vạch ngắn màu `highlight` (vàng). Vạch chỉ để trang trí (DESIGN_SYSTEM.md mục 5.1): không mang
/// nghĩa trạng thái, không vào cây trợ năng.
class PageTitle extends StatelessWidget {
  const PageTitle(this.text, {super.key, this.style, this.header = true});

  final String text;
  final TextStyle? style;

  /// `false` khi nơi đặt (vd. `AppBar`) đã tự đánh dấu tiêu đề.
  final bool header;

  @override
  Widget build(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Semantics(
        header: header,
        child: Text(text, style: style ?? Theme.of(context).textTheme.headlineSmall),
      ),
      const SizedBox(height: TsSpace.s1),
      Container(
        width: TsSpace.s8,
        height: 3,
        decoration: BoxDecoration(color: context.palette.highlight, borderRadius: BorderRadius.circular(TsRadius.sm)),
      ),
    ],
  );
}
