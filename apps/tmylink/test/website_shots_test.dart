// Ảnh chụp màn hình THẬT của app cho website tmylink.tsumind.com (PLAN P10 mốc M2): dựng đúng các màn của app với dữ
// liệu GIẢ của test (miền `.example`, tên người/đơn vị giả - support.dart), xuất PNG ở mật độ điểm ảnh 2.
// Không chạy trong CI thường: chỉ chạy khi đặt WEBSITE_SHOTS_DIR, bằng Flutter ghim 3.47.8 (phông giống golden):
//   WEBSITE_SHOTS_DIR=$PWD/../../site/anh-goc flutter test test/website_shots_test.dart
// rồi `npm run anh` trong site/ để sinh AVIF/WebP nhiều cỡ.
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app.dart';

import 'support.dart';

const _laptop = Size(1366, 768);
const _phone = Size(360, 760);

Future<void> _pump(WidgetTester tester, {required String locale, required String theme, required Size size}) async {
  tester.view.physicalSize = size * 2;
  tester.view.devicePixelRatio = 2;
  addTearDown(tester.view.reset);
  final s = await freshSettings({'locale': locale, 'theme': theme});
  await tester.pumpWidget(TmyApp(platform: FakePlatform(), settings: s));
  await tester.pumpAndSettle();
}

Future<void> _save(WidgetTester tester, String dir, String name) async {
  final element = find.byType(MaterialApp).evaluate().single;
  await tester.runAsync(() async {
    final image = await captureImage(element);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    final f = File('$dir/$name.png');
    await f.parent.create(recursive: true);
    await f.writeAsBytes(bytes!.buffer.asUint8List(), flush: true);
  });
}

void main() {
  final dir = Platform.environment['WEBSITE_SHOTS_DIR'];
  final skip = dir == null ? 'chỉ chạy khi đặt WEBSITE_SHOTS_DIR (ảnh cho website)' : null;

  for (final locale in const ['vi', 'en']) {
    group('ảnh website ($locale)', () {
      // 07:30 - Tổng quan: văn bản tới hạn hôm nay, tình trạng hệ thống
      for (final theme in const ['light', 'dark']) {
        testWidgets('tổng quan $theme', (tester) async {
          await _pump(tester, locale: locale, theme: theme, size: _laptop);
          await openDashboard(tester);
          await _save(tester, dir!, '$locale/tong-quan-$theme');
        }, skip: skip != null);
      }

      // 08:00 - Ctrl+K tìm "hộ tịch" (gõ không dấu vẫn ra)
      testWidgets('bảng lệnh', (tester) async {
        await _pump(tester, locale: locale, theme: 'light', size: _laptop);
        await tester.tap(find.byKey(const ValueKey('open-palette')));
        await tester.pumpAndSettle();
        await tester.enterText(find.byKey(const ValueKey('palette-field')), 'ho tich');
        await tester.pumpAndSettle();
        await _save(tester, dir!, '$locale/bang-lenh');
      }, skip: skip != null);

      // 10:00 - Tình trạng hệ thống (cuộn tới phần giám sát của Tổng quan)
      testWidgets('giám sát', (tester) async {
        await _pump(tester, locale: locale, theme: 'dark', size: _laptop);
        await openDashboard(tester);
        await tester.drag(find.byType(ListView).first, const Offset(0, -420));
        await tester.pumpAndSettle();
        await _save(tester, dir!, '$locale/giam-sat');
      }, skip: skip != null);

      // 14:00 - Sổ văn bản + biểu mẫu thêm văn bản đến
      testWidgets('sổ văn bản', (tester) async {
        await _pump(tester, locale: locale, theme: 'light', size: _laptop);
        await openDocuments(tester);
        await _save(tester, dir!, '$locale/so-van-ban');
      }, skip: skip != null);

      testWidgets('biểu mẫu văn bản', (tester) async {
        await _pump(tester, locale: locale, theme: 'light', size: _laptop);
        await openDocuments(tester);
        await tester.tap(find.byKey(const ValueKey('doc-add')).first);
        await tester.pumpAndSettle();
        await _save(tester, dir!, '$locale/bieu-mau');
      }, skip: skip != null);

      // 17:00 - Trên điện thoại: danh bạ + sổ văn bản (cùng dữ liệu sau khi đồng bộ)
      testWidgets('điện thoại danh bạ', (tester) async {
        await _pump(tester, locale: locale, theme: 'light', size: _phone);
        await _save(tester, dir!, '$locale/dt-danh-ba');
      }, skip: skip != null);

      testWidgets('điện thoại sổ văn bản', (tester) async {
        await _pump(tester, locale: locale, theme: 'light', size: _phone);
        await openDocuments(tester);
        await _save(tester, dir!, '$locale/dt-so-van-ban');
      }, skip: skip != null);

      testWidgets('cài đặt', (tester) async {
        await _pump(tester, locale: locale, theme: 'dark', size: _laptop);
        await tester.tap(find.byIcon(Icons.settings_outlined).first);
        await tester.pumpAndSettle();
        await _save(tester, dir!, '$locale/cai-dat');
      }, skip: skip != null);
    });
  }
}
