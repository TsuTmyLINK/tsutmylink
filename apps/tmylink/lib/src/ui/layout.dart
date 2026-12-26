// Quy tắc bố cục theo khổ màn và cỡ chữ hệ thống (CN4): ngưỡng, hộp thoại cuộn được, đầu trang cuộn theo danh sách.
import 'dart:math' as math;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import 'theme/app_theme.dart';

abstract final class Breakpoints {
  static const compact = 600.0;
  static const expanded = 1024.0;

  /// Cửa sổ thấp hơn mức này (điện thoại xoay ngang): thu gọn mọi phần ghim cố định, nhường chỗ cho nội dung.
  static const shortHeight = 500.0;
}

/// Hệ số cỡ chữ hệ thống ở cỡ chữ thân, không dưới 1. Chiều cao cố định chứa chữ phải nhân với hệ số này.
double textFactor(BuildContext context) => math.max(1.0, MediaQuery.textScalerOf(context).scale(14) / 14);

/// Bề ngang tính theo lượng chữ xếp được: chữ to gấp đôi thì màn 1024 chỉ chứa bằng màn 512.
double textWidth(BuildContext context) => MediaQuery.sizeOf(context).width / textFactor(context);

bool isShort(BuildContext context) => MediaQuery.sizeOf(context).height < Breakpoints.shortHeight;

/// Màn nhỏ: hẹp hoặc thấp, tính cả cỡ chữ.
bool isSmall(BuildContext context) => textWidth(context) < Breakpoints.compact || isShort(context);

/// Hộp thoại chuẩn của app: tiêu đề và nội dung cuộn chung, hàng nút luôn hiện. `AlertDialog` thường giữ nguyên tiêu đề và nút
/// rồi ép nội dung về 0 khi bàn phím mở trên màn thấp (phiếu BG-0028: hộp Đôn đốc không cuộn được).
class AppDialog extends StatelessWidget {
  const AppDialog({super.key, this.icon, this.title, this.content, this.actions, this.semanticLabel});

  final Widget? icon;
  final Widget? title;
  final Widget? content;
  final List<Widget>? actions;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final small = isSmall(context);
    return AlertDialog(
      scrollable: true,
      insetPadding: small ? const EdgeInsets.symmetric(horizontal: TsSpace.s4, vertical: TsSpace.s2) : null,
      // Khoảng trên hàng nút: nội dung đang cuộn dở không chạm vào nút.
      actionsPadding: small
          ? const EdgeInsets.fromLTRB(TsSpace.s4, TsSpace.s2, TsSpace.s4, TsSpace.s3)
          : const EdgeInsets.fromLTRB(TsSpace.s6, TsSpace.s2, TsSpace.s6, TsSpace.s6),
      icon: icon,
      title: title,
      content: content,
      actions: actions,
      semanticLabel: semanticLabel,
    );
  }
}

/// Đầu trang (tiêu đề, tìm, lọc) trên một danh sách. Màn nhỏ: đầu trang cuộn đi cùng danh sách, không ghim cố định chiếm chỗ.
/// Màn thường: đầu trang đứng yên. Chọn theo khổ màn (không theo bàn phím) để ô đang gõ không mất con trỏ khi bàn phím mở.
class HeaderList extends StatelessWidget {
  const HeaderList({super.key, required this.header, required this.body});

  final Widget header;

  /// Phần còn lại của trang; danh sách bên trong KHÔNG tự đặt `controller`.
  final Widget body;

  static const _minBody = 260.0;

  @override
  Widget build(BuildContext context) {
    if (!isSmall(context)) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          header,
          Expanded(child: body),
        ],
      );
    }
    final factor = textFactor(context);
    return LayoutBuilder(
      builder: (_, page) => NestedScrollView(
        headerSliverBuilder: (_, _) => [SliverToBoxAdapter(child: header)],
        // Windows mặc định không cho danh sách dùng chung bộ cuộn ⇒ bật cho mọi nền tảng, nếu không đầu trang không cuộn đi.
        body: Builder(
          builder: (context) => PrimaryScrollController(
            controller: PrimaryScrollController.of(context),
            automaticallyInheritForPlatforms: TargetPlatform.values.toSet(),
            // Chỗ dưới đầu trang có thể chỉ còn vài chục px: thân trang giữ mức cao tối thiểu, phần thừa hiện ra khi cuộn.
            child: LayoutBuilder(
              builder: (_, c) {
                final height = math.max(c.maxHeight, math.min(page.maxHeight, _minBody * factor));
                return ClipRect(
                  child: OverflowBox(alignment: Alignment.topCenter, minHeight: height, maxHeight: height, child: body),
                );
              },
            ),
          ),
        ),
      ),
    );
  }
}

/// Nhãn nút phân đoạn: luôn một dòng, chữ co lại cho vừa ô. Để xuống dòng thì khung bo tròn của nút cắt mất chữ khi cỡ chữ to.
class SegmentLabel extends StatelessWidget {
  const SegmentLabel(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => FittedBox(fit: BoxFit.scaleDown, child: Text(text, maxLines: 1));
}

/// Biểu mẫu trong hộp lớn hoặc cả màn: tiêu đề, thân cuộn, hàng nút đứng yên ở đáy. Màn thấp hoặc chữ to thì tiêu đề cuộn cùng thân,
/// không thì bàn phím mở ra là hết chỗ cho ô nhập.
class FormFrame extends StatelessWidget {
  const FormFrame({super.key, required this.title, required this.body, required this.footer});

  final Widget title;
  final Widget body;
  final Widget footer;

  @override
  Widget build(BuildContext context) {
    final titleScrolls = isShort(context) || textFactor(context) > 1.31;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        // Xoay máy đổi chỗ tiêu đề: cây phải giữ nguyên số ô, nếu không thân bị dựng lại và mất tệp đang chờ.
        if (titleScrolls) const SizedBox.shrink() else title,
        Flexible(
          child: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (titleScrolls) title else const SizedBox.shrink(),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: TsSpace.s6, vertical: TsSpace.s2),
                  child: body,
                ),
              ],
            ),
          ),
        ),
        footer,
      ],
    );
  }
}
