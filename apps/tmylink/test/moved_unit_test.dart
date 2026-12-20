import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/data/memory_directory.dart';

import 'support.dart';

/// QT4 mục 4: dấu báo liên kết đổi tên miền và trường "Tên đơn vị". Luật tính dấu báo test ở `crates/tmylink-core/tests/system_directory.rs`.
void main() {
  Future<(FakePlatform, MemoryDirectoryRepository)> openMoved(WidgetTester tester) async {
    final repo = MemoryDirectoryRepository(
      systems: [fakeSystem('moi', 'Một cửa (mẫu)', pack: '@danhba', movedFrom: 'cu.example')],
    );
    final p = FakePlatform(repo: repo);
    await pumpApp(tester, platform: p);
    await tester.tap(find.text('Danh bạ').first);
    await tester.pumpAndSettle();
    return (p, repo);
  }

  testWidgets('đổi tên miền: thẻ có dấu báo, huỷ thì không mở và dấu còn', (tester) async {
    final (p, _) = await openMoved(tester);
    expect(find.text('Tên miền mới: moi.example'), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp('đã đổi sang tên miền moi.example')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('open-moi')));
    await tester.pumpAndSettle();
    expect(find.textContaining('trước đây mở cu.example, nay mở moi.example'), findsOneWidget);
    await tester.tap(find.text('Huỷ'));
    await tester.pumpAndSettle();
    expect(p.urls.opened, isEmpty);
    expect(find.byKey(const ValueKey('moved-moi')), findsOneWidget);
  });

  testWidgets('đổi tên miền: đồng ý thì mở và thôi báo, lần sau không hỏi', (tester) async {
    final (p, _) = await openMoved(tester);
    await tester.tap(find.byKey(const ValueKey('open-moi')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('moved-open')));
    await tester.pumpAndSettle();
    expect(p.urls.opened, hasLength(1));
    expect(find.byKey(const ValueKey('moved-moi')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('open-moi')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('moved-dialog')), findsNothing);
    expect(p.urls.opened, hasLength(2));
  });

  testWidgets('đổi tên miền: liên kết đổi lần nữa trong lúc hỏi thì không mở', (tester) async {
    final (p, repo) = await openMoved(tester);
    await tester.tap(find.byKey(const ValueKey('open-moi')));
    await tester.pumpAndSettle();
    repo.staleLinks = true;
    await tester.tap(find.byKey(const ValueKey('moved-open')));
    await tester.pumpAndSettle();
    expect(p.urls.opened, isEmpty);
    expect(find.textContaining('Danh bạ vừa được cập nhật'), findsOneWidget);
  });

  testWidgets('tên đơn vị: điền sẵn giá trị đang có, sửa rồi lưu', (tester) async {
    final repo = sampleRepository()..unit = 'Xã Mẫu';
    await pumpApp(tester, platform: FakePlatform(repo: repo));
    await tester.tap(find.byIcon(Icons.settings_outlined).first);
    await tester.pumpAndSettle();
    final tile = find.byKey(const ValueKey('unit-name'));
    await tester.scrollUntilVisible(tile, 300, scrollable: find.byType(Scrollable).last);
    await tester.pumpAndSettle();
    expect(find.descendant(of: tile, matching: find.text('Xã Mẫu')), findsOneWidget);
    await tester.tap(tile);
    await tester.pumpAndSettle();
    final field = find.byKey(const ValueKey('unit-name-field'));
    expect(tester.widget<TextField>(field).controller!.text, 'Xã Mẫu');
    await tester.enterText(field, 'UBND phường Mẫu');
    await tester.tap(find.byKey(const ValueKey('unit-name-save')));
    await tester.pumpAndSettle();
    expect(repo.unit, 'UBND phường Mẫu');
    expect(find.descendant(of: tile, matching: find.text('UBND phường Mẫu')), findsOneWidget);
  });
}
