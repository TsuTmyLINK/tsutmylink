// Golden bố cục ở 4 khổ chuẩn (360/768/1366/1920) + kiểm không tràn ở 320 và 3840 (PLAN P4).
// Golden PHẢI sinh bằng Flutter ghim của CI (~/tools/flutter-3.47.8): `flutter test --update-goldens`.
// Dữ liệu trong ảnh là dữ liệu giả (miền .example) - không dùng dữ liệu thật.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support.dart';

const _sizes = {
  'dien-thoai-360': Size(360, 800),
  'may-tinh-bang-768': Size(768, 1024),
  'laptop-1366': Size(1366, 768),
  'man-hinh-1920': Size(1920, 1080),
};

void main() {
  for (final MapEntry(key: name, value: size) in _sizes.entries) {
    testWidgets('golden danh bạ $name (sáng)', (tester) async {
      await pumpApp(tester, prefs: {'theme': 'light'}, size: size);
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/danh-ba-$name-sang.png'));
    });
  }

  testWidgets('golden danh bạ laptop-1366 (tối)', (tester) async {
    await pumpApp(tester, prefs: {'theme': 'dark'}, size: const Size(1366, 768));
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/danh-ba-laptop-1366-toi.png'));
  });

  testWidgets('golden bảng lệnh Ctrl+K điện thoại-360 (sáng)', (tester) async {
    await pumpApp(tester, prefs: {'theme': 'light'}, size: const Size(360, 800));
    await tester.tap(find.byKey(const ValueKey('open-palette')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('palette-field')), 'cong');
    await tester.pumpAndSettle();
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/bang-lenh-dien-thoai-360-sang.png'));
  });

  for (final (name, size, theme) in const [
    ('dien-thoai-360', Size(360, 800), 'light'),
    ('laptop-1366', Size(1366, 768), 'dark'),
  ]) {
    testWidgets('golden tổng quan $name ($theme)', (tester) async {
      await pumpApp(tester, prefs: {'theme': theme}, size: size);
      await openDashboard(tester);
      final suffix = theme == 'light' ? 'sang' : 'toi';
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/tong-quan-$name-$suffix.png'));
    });
  }

  testWidgets('golden cài đặt laptop-1366 (tối)', (tester) async {
    await pumpApp(tester, prefs: {'theme': 'dark'}, size: const Size(1366, 768));
    await tester.tap(find.byIcon(Icons.settings_outlined).first);
    await tester.pumpAndSettle();
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/cai-dat-laptop-1366-toi.png'));
  });

  for (final MapEntry(key: name, value: size) in {
    'dien-thoai-360': const Size(360, 800),
    'laptop-1366': const Size(1366, 768),
  }.entries) {
    testWidgets('golden sổ văn bản $name (sáng)', (tester) async {
      await pumpApp(tester, prefs: {'theme': 'light'}, size: size);
      await openDocuments(tester);
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/so-van-ban-$name-sang.png'));
    });
  }

  testWidgets('golden biểu mẫu văn bản laptop-1366 (tối)', (tester) async {
    await pumpApp(tester, prefs: {'theme': 'dark'}, size: const Size(1366, 768));
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('doc-add')).first);
    await tester.pumpAndSettle();
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/bieu-mau-van-ban-laptop-1366-toi.png'));
  });

  for (final (name, size, theme) in const [
    ('dien-thoai-360', Size(360, 800), 'light'),
    ('laptop-1366', Size(1366, 768), 'dark'),
  ]) {
    testWidgets('golden nhập tệp văn bản $name ($theme)', (tester) async {
      final p = FakePlatform();
      await pumpApp(tester, platform: p, prefs: {'theme': theme}, size: size);
      await openDocuments(tester);
      await openSampleImport(tester, p);
      final suffix = theme == 'light' ? 'sang' : 'toi';
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/nhap-tep-$name-$suffix.png'));
    });
  }

  testWidgets('không tràn bố cục: màn nhập tệp ở 320×640', (tester) async {
    final p = FakePlatform();
    await pumpApp(tester, platform: p, size: const Size(320, 640));
    await openDocuments(tester);
    await openSampleImport(tester, p);
    await tester.ensureVisible(find.byKey(const ValueKey('import-preview')));
    await tester.pumpAndSettle();
    await tester.drag(find.byKey(const ValueKey('import-preview')), const Offset(-400, 0));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
  });

  for (final size in const [Size(320, 640), Size(3840, 2160)]) {
    for (final route in const ['danh-ba', 'cai-dat', 'so-van-ban']) {
      testWidgets('không tràn bố cục: $route ở ${size.width.toInt()}×${size.height.toInt()}', (tester) async {
        await pumpApp(tester, size: size);
        if (route == 'cai-dat') {
          await tester.tap(find.byIcon(Icons.settings_outlined).first);
          await tester.pumpAndSettle();
        }
        if (route == 'so-van-ban') await openDocuments(tester);
        expect(tester.takeException(), isNull);
      });
    }
  }
}
