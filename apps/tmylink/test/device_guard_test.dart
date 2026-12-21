// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/features/update/unofficial_gate.dart';
import 'package:tmylink/src/services/key_storage.dart';

import 'support.dart';

/// P11: chống chụp màn hình (MASVS PLATFORM-3) + modal "Phiên bản không chính thức" (`APP_INTEGRITY.md` 2.3).
void main() {
  Future<void> openSettings(WidgetTester tester) async {
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
  }

  Future<void> tapSwitch(WidgetTester tester) async {
    await tester.ensureVisible(find.byKey(const ValueKey('capture-switch')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('capture-switch')));
    await tester.pumpAndSettle();
  }

  bool switchValue(WidgetTester tester) =>
      tester.widget<SwitchListTile>(find.byKey(const ValueKey('capture-switch'))).value;

  testWidgets('chụp màn hình: mặc định chặn; cho phép phải qua hộp giải thích, huỷ thì giữ chặn', (tester) async {
    final p = FakePlatform();
    p.guard.captureControl = true;
    await pumpApp(tester, platform: p);
    await openSettings(tester);
    expect(switchValue(tester), isFalse);
    await tapSwitch(tester);
    expect(find.text('Cho phép chụp màn hình?'), findsOneWidget);
    await tester.tap(find.text('Huỷ'));
    await tester.pumpAndSettle();
    expect(p.guard.allow, isFalse);
    expect(switchValue(tester), isFalse);
    await tapSwitch(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Cho phép'));
    await tester.pumpAndSettle();
    expect(p.guard.allow, isTrue);
    expect(switchValue(tester), isTrue);
    // Chặn lại: không hỏi gì.
    await tapSwitch(tester);
    expect(p.guard.allow, isFalse);
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('chụp màn hình: khi đã bật khoá app, cho phép đòi PIN hiện tại', (tester) async {
    final p = FakePlatform();
    p.guard.captureControl = true;
    await p.storage.write(SecretKeys.pinVerifier, 'fake\$2468');
    await pumpApp(tester, platform: p);
    await tester.enterText(find.byKey(const ValueKey('lock-pin-field')), '2468');
    await tester.tap(find.text('Mở khoá'));
    await tester.pumpAndSettle();
    await openSettings(tester);
    await tapSwitch(tester);
    await tester.tap(find.widgetWithText(FilledButton, 'Cho phép'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('pin-current')), '1111');
    await tester.tap(find.byKey(const ValueKey('pin-current-ok')));
    await tester.pumpAndSettle();
    expect(p.guard.allow, isFalse);
    await tester.enterText(find.byKey(const ValueKey('pin-current')), '2468');
    await tester.tap(find.byKey(const ValueKey('pin-current-ok')));
    await tester.pumpAndSettle();
    expect(p.guard.allow, isTrue);
  });

  testWidgets('chụp màn hình: đọc trạng thái lỗi thì vô hiệu công tắc (không hiện sai)', (tester) async {
    final p = FakePlatform();
    p.guard
      ..captureControl = true
      ..readFails = true;
    await pumpApp(tester, platform: p);
    await openSettings(tester);
    expect(tester.widget<SwitchListTile>(find.byKey(const ValueKey('capture-switch'))).onChanged, isNull);
  });

  testWidgets('chụp màn hình: nền tảng không có công tắc (máy tính) thì ẩn mục', (tester) async {
    final p = FakePlatform();
    await pumpApp(tester, platform: p);
    await openSettings(tester);
    expect(find.byKey(const ValueKey('capture-switch')), findsNothing);
  });

  testWidgets('bản chính thức / không kiểm được: không có modal', (tester) async {
    for (final r in [true, null]) {
      final p = FakePlatform();
      p.guard.officialResult = r;
      await pumpApp(tester, platform: p);
      expect(find.byKey(const ValueKey('unofficial-lock')), findsNothing, reason: 'official=$r');
    }
  });

  testWidgets('gói bị ký lại: modal khoá nguyên văn, hai nút, mở đúng trang tải', (tester) async {
    final p = FakePlatform();
    p.guard.officialResult = false;
    await pumpApp(tester, platform: p);
    expect(find.byKey(const ValueKey('unofficial-lock')), findsOneWidget);
    expect(find.text('Phiên bản không chính thức'), findsOneWidget);
    expect(
      find.text(
        'Ứng dụng này đã bị sửa đổi hoặc không được tải từ nguồn chính thức nên không thể kết nối với hệ thống '
        'TsuMIND. Hãy tải bản chính thức tại tsumind.com.',
      ),
      findsOneWidget,
    );
    expect(find.byKey(const ValueKey('unofficial-export')), findsOneWidget);
    // Quay lại chỉ đưa app xuống nền (v2.8.0 mục 2.2), modal giữ nguyên.
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(p.window.backgrounded, 1);
    expect(find.byKey(const ValueKey('unofficial-lock')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('unofficial-download')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('external-open')));
    await tester.pumpAndSettle();
    expect(p.urls.opened.last.toString(), officialDownloadUrl);
  });
}
