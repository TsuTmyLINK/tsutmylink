// Test đo tương phản thanh điều hướng (DESIGN_SYSTEM.md mục 1.1 v5.2.0, XD-0061, phiếu HD-0209).
// Theo mẫu `.standards/templates/app-ui/flutter/tuong_phan_dieu_huong_test.dart`, thêm NavigationRail (màn rộng).
// Đo ở CẢ Sáng và Tối: biểu tượng đang chọn trên viên chỉ báo (>= 3:1), biểu tượng chưa chọn trên nền thanh (>= 3:1),
// nhãn đang chọn trên nền thanh (>= 4.5:1). Màu có độ trong suốt được trộn lên nền phía sau trước khi đo.
import 'dart:math' as math;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/ui/theme/app_theme.dart';

double _kenh(double c) => c <= 0.04045 ? c / 12.92 : math.pow((c + 0.055) / 1.055, 2.4).toDouble();
double _doSang(Color c) => 0.2126 * _kenh(c.r) + 0.7152 * _kenh(c.g) + 0.0722 * _kenh(c.b);
double tuongPhan(Color a, Color b) {
  final x = _doSang(a), y = _doSang(b);
  return (math.max(x, y) + 0.05) / (math.min(x, y) + 0.05);
}

Color _tron(Color tren, Color duoi) => Color.alphaBlend(tren, duoi);

void main() {
  for (final b in [Brightness.light, Brightness.dark]) {
    final ten = b == Brightness.light ? 'Sáng' : 'Tối';

    test('Thanh điều hướng dưới - $ten: biểu tượng tương phản với nền thật', () {
      final t = buildTheme(b);
      final nb = t.navigationBarTheme;
      final cs = t.colorScheme;
      expect(nb.iconTheme, isNotNull, reason: 'NavigationBarThemeData MUST đặt iconTheme (DESIGN_SYSTEM 1.1)');
      // Nền thanh đục: alpha < 1 thì nội dung cuộn phía sau làm sai phép đo.
      final nen = nb.backgroundColor ?? cs.surfaceContainer;
      expect(nen.a, 1.0, reason: 'nền thanh điều hướng phải đục');
      final vien = _tron(nb.indicatorColor ?? cs.secondaryContainer, nen);
      const chon = {WidgetState.selected};
      final iconChon = nb.iconTheme!.resolve(chon)?.color;
      final iconThuong = nb.iconTheme!.resolve(const <WidgetState>{})?.color;
      expect(iconChon, isNotNull, reason: 'iconTheme MUST có màu cho trạng thái đang chọn');
      expect(iconThuong, isNotNull, reason: 'iconTheme MUST có màu cho trạng thái thường');
      expect(
        tuongPhan(_tron(iconChon!, vien), vien),
        greaterThanOrEqualTo(3.0),
        reason: 'biểu tượng đang chọn / viên chỉ báo',
      );
      expect(
        tuongPhan(_tron(iconThuong!, nen), nen),
        greaterThanOrEqualTo(3.0),
        reason: 'biểu tượng chưa chọn / nền thanh',
      );
      final chu = nb.labelTextStyle?.resolve(chon)?.color;
      expect(chu, isNotNull, reason: 'nhãn đang chọn MUST có màu tường minh');
      expect(tuongPhan(_tron(chu!, nen), nen), greaterThanOrEqualTo(4.5), reason: 'nhãn tab đang chọn / nền thanh');
    });

    test('Thanh điều hướng bên (NavigationRail) - $ten: biểu tượng tương phản với nền thật', () {
      final t = buildTheme(b);
      final nr = t.navigationRailTheme;
      final cs = t.colorScheme;
      expect(
        nr.selectedIconTheme?.color,
        isNotNull,
        reason: 'NavigationRailThemeData MUST đặt selectedIconTheme.color',
      );
      expect(
        nr.unselectedIconTheme?.color,
        isNotNull,
        reason: 'NavigationRailThemeData MUST đặt unselectedIconTheme.color',
      );
      final nen = nr.backgroundColor ?? cs.surface;
      expect(nen.a, 1.0, reason: 'nền thanh bên phải đục');
      final vien = _tron(nr.indicatorColor ?? cs.secondaryContainer, nen);
      expect(
        tuongPhan(_tron(nr.selectedIconTheme!.color!, vien), vien),
        greaterThanOrEqualTo(3.0),
        reason: 'biểu tượng đang chọn / viên chỉ báo',
      );
      expect(
        tuongPhan(_tron(nr.unselectedIconTheme!.color!, nen), nen),
        greaterThanOrEqualTo(3.0),
        reason: 'biểu tượng chưa chọn / nền thanh',
      );
      final chu = nr.selectedLabelTextStyle?.color;
      expect(chu, isNotNull, reason: 'nhãn đang chọn MUST có màu tường minh');
      expect(tuongPhan(_tron(chu!, nen), nen), greaterThanOrEqualTo(4.5), reason: 'nhãn đang chọn / nền thanh');
      final chuThuong = nr.unselectedLabelTextStyle?.color;
      if (chuThuong != null) {
        expect(tuongPhan(_tron(chuThuong, nen), nen), greaterThanOrEqualTo(4.5), reason: 'nhãn chưa chọn / nền thanh');
      }
    });
  }

  test('Bộ chọn giao diện: Sáng / Tối / Hệ thống, mặc định Hệ thống', () {
    expect(ThemeChoice.values, [ThemeChoice.light, ThemeChoice.dark, ThemeChoice.system]);
    expect(ThemeChoice.parse(null), ThemeChoice.system);
  });
}
