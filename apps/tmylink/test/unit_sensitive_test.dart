// Chặn chữ có dấu hiệu mật ngay ở ô nhập chế độ Đơn vị (TT8, W7): báo dưới ô, khoá nút gửi, không mất chữ đã gõ, không lệnh nào vào hàng.

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';

import 'support.dart';
import 'unit_fakes.dart';

const _error = 'Có dấu hiệu văn bản mật. Sửa lại nội dung thì mới gửi được.';
Finder _key(String k) => find.byKey(ValueKey(k));

Future<FakeUnitEngine> _pump(WidgetTester tester, String role) async {
  final u = unitPlatform(role: role);
  await pumpApp(
    tester,
    platform: u.platform,
    prefs: {'theme': 'light', 'unit.mode_on': true},
    size: const Size(1366, 1400),
  );
  u.engine.emit(UnitEventKind.online);
  await tester.pumpAndSettle();
  return u.engine;
}

void main() {
  testWidgets('nhập sổ: mọi ô chữ đều bị kiểm, sửa lại thì gửi được', (tester) async {
    final e = await _pump(tester, 'van_thu');
    await tester.tap(_key('unit-doc-add'));
    await tester.pumpAndSettle();
    // Gõ ô khác thì ô trích yếu còn trống chưa bị báo đỏ.
    await tester.enterText(_key('unit-form-number'), '1/BC');
    await tester.pumpAndSettle();
    expect(find.text('Bắt buộc nhập'), findsNothing);
    await tester.enterText(_key('unit-form-summary'), 'Trích yếu thường');
    for (final k in ['unit-form-number', 'unit-form-issuer', 'unit-form-summary']) {
      await tester.enterText(_key(k), 'số 1/MẬT');
      await tester.tap(_key('unit-form-save'));
      await tester.pumpAndSettle();
      expect(find.text(_error), findsOneWidget, reason: k);
      expect(find.text('số 1/MẬT'), findsOneWidget, reason: 'giữ chữ đã gõ');
      expect(e.pendingList, isEmpty, reason: k);
      await tester.enterText(_key(k), 'nội dung thường');
      await tester.pumpAndSettle();
      expect(find.text(_error), findsNothing);
    }
    await tester.tap(_key('unit-form-save'));
    await tester.pumpAndSettle();
    expect(e.pendingList.single.action, 'tao_van_ban');
  });

  testWidgets('giao việc: ý kiến chỉ đạo có dấu hiệu mật ⇒ khoá nút, bỏ dấu hiệu ⇒ mở lại', (tester) async {
    final e = await _pump(tester, 'lanh_dao');
    await tester.tap(find.byIcon(Icons.folder_shared_outlined).first);
    await tester.pumpAndSettle();
    await tester.tap(_key('unit-doc-${unitDocId(1)}'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(_key('unit-act-assign'));
    await tester.tap(_key('unit-act-assign'));
    await tester.pumpAndSettle();
    FilledButton save() =>
        tester.widget(find.descendant(of: _key('unit-dialog-save'), matching: find.byType(FilledButton)));
    expect(save().onPressed, isNotNull);
    await tester.enterText(_key('unit-assign-instruction'), 'Xử lý theo Độ mật quy định');
    await tester.pumpAndSettle();
    expect(find.text(_error), findsOneWidget);
    expect(save().onPressed, isNull);
    await tester.enterText(_key('unit-assign-instruction'), 'Xử lý theo quy định');
    await tester.pumpAndSettle();
    expect(save().onPressed, isNotNull);
    expect(e.pendingList, isEmpty);
  });
}
