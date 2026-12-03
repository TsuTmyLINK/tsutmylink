// Ảnh chụp màn hình THẬT của app cho website tmylink.tsumind.com (PLAN P10 mốc M2): dựng đúng các màn của app với dữ
// liệu GIẢ của test (miền `.example`, tên người/đơn vị giả - support.dart), xuất PNG ở mật độ điểm ảnh 2.
// Không chạy trong CI thường: chỉ chạy khi đặt WEBSITE_SHOTS_DIR, bằng Flutter ghim 3.47.8 (phông giống golden):
//   WEBSITE_SHOTS_DIR=$PWD/../../site/anh-goc flutter test test/website_shots_test.dart
// rồi `npm run anh` trong site/ để sinh AVIF/WebP nhiều cỡ.
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app.dart';

import 'support.dart';

const _laptop = Size(1366, 768);
const _phone = Size(360, 760);

Future<void> _pump(
  WidgetTester tester, {
  required String locale,
  required String theme,
  required Size size,
  double dpr = 2,
}) async {
  tester.view.physicalSize = size * dpr;
  tester.view.devicePixelRatio = dpr;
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

/// Quay khung hình video (10 khung/giây) + mốc phụ đề (theo số khung) cho `site/scripts/tao-video.mjs`.
final class _Film {
  _Film(this.tester, this.dir);
  final WidgetTester tester;
  final String dir;
  int frame = 0;
  final cues = <Map<String, Object>>[];

  /// Chụp [n] khung, mỗi khung cách 100 ms thời gian app (hoạt ảnh chạy đúng nhịp).
  Future<void> shoot(int n) async {
    for (var i = 0; i < n; i++) {
      await tester.pump(const Duration(milliseconds: 100));
      await _save(tester, dir, 'f${(frame++).toString().padLeft(4, '0')}');
    }
  }

  /// Phụ đề hiện trong [n] khung kế tiếp (gọi trước các lần [shoot] của đoạn đó).
  void cue(String text, int n) => cues.add({'from': frame, 'to': frame + n, 'text': text});

  Future<void> close() async {
    await tester.runAsync(() async {
      final f = File('$dir/cues.json');
      await f.writeAsString(jsonEncode({'fps': 10, 'frames': frame, 'cues': cues}), flush: true);
    });
  }
}

/// Gõ từng phần của [text] vào ô [key] (giống người gõ), [per] khung mỗi bước.
Future<void> _type(_Film film, Key key, String text, {int step = 1, int per = 1}) async {
  for (var i = step; i < text.length + step; i += step) {
    film.tester.testTextInput.enterText(text.substring(0, i.clamp(0, text.length)));
    await film.shoot(per);
  }
  expect(find.byKey(key), findsOneWidget);
}

const _vtt = {
  'vi': {
    'k1': 'Danh bạ hệ thống của đơn vị (dữ liệu giả)',
    'k2': 'Bấm Ctrl+K để tìm nhanh',
    'k3': 'Gõ "ho tich" - không dấu vẫn ra "Hộ tịch"',
    'k4': 'Enter: hệ thống mở trong trình duyệt của máy, bạn đăng nhập như mọi khi',
    'd1': 'Sổ văn bản: đến, đi, trạng thái và hạn xử lý',
    'd2': 'Thêm văn bản đến: số, nơi ban hành, trích yếu',
    'd3': 'Đặt hạn xử lý - đến hạn app nhắc',
    'd4': 'Lưu: văn bản vào sổ ngay, chỉ trên máy này',
  },
  'en': {
    'k1': "The unit's system directory (sample data)",
    'k2': 'Press Ctrl+K to search',
    'k3': 'Type "ho tich" - finds "Hộ tịch" without accents',
    'k4': 'Enter: the system opens in your own browser, you sign in as usual',
    'd1': 'Document register: incoming, outgoing, status and deadlines',
    'd2': 'Add an incoming document: number, issuer, summary',
    'd3': 'Set a deadline - the app reminds you',
    'd4': 'Save: the document is in the register, on this device only',
  },
};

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

      // Video 08:00 - Ctrl+K (khung 1366x768, mật độ 1)
      testWidgets('video bảng lệnh', (tester) async {
        final t = _vtt[locale]!;
        await _pump(tester, locale: locale, theme: 'light', size: _laptop, dpr: 1);
        final film = _Film(tester, '${dir!}/video/$locale/bang-lenh');
        film.cue(t['k1']!, 15);
        await film.shoot(15);
        film.cue(t['k2']!, 10);
        await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
        await tester.sendKeyEvent(LogicalKeyboardKey.keyK);
        await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
        await film.shoot(10);
        film.cue(t['k3']!, 7 * 3 + 20);
        await tester.showKeyboard(find.byKey(const ValueKey('palette-field')));
        await _type(film, const ValueKey('palette-field'), 'ho tich', per: 3);
        await film.shoot(20);
        film.cue(t['k4']!, 25);
        await tester.sendKeyEvent(LogicalKeyboardKey.enter);
        await film.shoot(25);
        await film.close();
      }, skip: skip != null);

      // Video 14:00 - thêm văn bản đến, đặt hạn, lưu
      testWidgets('video văn bản', (tester) async {
        final t = _vtt[locale]!;
        await _pump(tester, locale: locale, theme: 'light', size: _laptop, dpr: 1);
        await openDocuments(tester);
        final film = _Film(tester, '${dir!}/video/$locale/van-ban');
        film.cue(t['d1']!, 15);
        await film.shoot(15);
        await tester.tap(find.byKey(const ValueKey('doc-add')).first);
        Future<void> fill(String key, String text, {int step = 2}) async {
          await tester.showKeyboard(find.byKey(ValueKey('doc-$key')));
          await _type(film, ValueKey('doc-$key'), text, step: step);
        }

        const number = '102/UBND-VP';
        final issuer = locale == 'vi' ? 'UBND tỉnh Mẫu' : 'Sample Province';
        final summary = locale == 'vi'
            ? 'Kế hoạch tổ chức hội nghị tổng kết năm (giả)'
            : 'Plan for the year-end review meeting (sample)';
        final typing = 8 + (number.length / 2).ceil() + (issuer.length / 2).ceil() + (summary.length / 3).ceil();
        film.cue(t['d2']!, typing);
        await film.shoot(8);
        await fill('number', number);
        await fill('issuer', issuer);
        await fill('summary', summary, step: 3);
        film.cue(t['d3']!, 5 + 10);
        await fill('due', '10/12/2026');
        await film.shoot(10);
        film.cue(t['d4']!, 30);
        await tester.ensureVisible(find.byKey(const ValueKey('doc-save')));
        await tester.tap(find.byKey(const ValueKey('doc-save')));
        await film.shoot(30);
        await film.close();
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
