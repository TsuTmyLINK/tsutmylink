// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/services/app_lock.dart';
import 'package:tmylink/src/services/key_storage.dart';

import 'support.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late DateTime now;
  late Duration ran;
  late MemoryKeyStorage storage;
  late FakeBiometric bio;

  Future<AppLockController> make({bool enabled = true, Map<String, Object> prefs = const {}}) async {
    final settings = await freshSettings(prefs);
    if (enabled) await storage.write(SecretKeys.pinVerifier, 'fake\$2468');
    return AppLockController(
      settings: settings,
      storage: storage,
      crypto: FakePin(),
      biometric: bio,
      enabled: await AppLockController.readEnabled(storage),
      clock: () => now,
      elapsed: () => ran,
    );
  }

  setUp(() {
    now = DateTime(2026, 12, 2, 8);
    ran = Duration.zero;
    storage = MemoryKeyStorage();
    bio = FakeBiometric();
  });

  test('bật khoá suy từ bộ kiểm PIN trong kho bí mật (xoá cài đặt thường không tắt được khoá)', () async {
    final c = await make();
    expect(c.enabled, isTrue);
    expect(c.locked, isTrue);
    expect(await c.unlockWithPin('2468'), isA<PinAccepted>());
    expect(c.locked, isFalse);
    storage = MemoryKeyStorage();
    final off = await make(enabled: false);
    expect(await AppLockController.readEnabled(MemoryKeyStorage()), isFalse);
    expect(off.locked, isFalse);
  });

  test('sai 5 lần thì phải chờ, hết hạn chờ mới được thử tiếp', () async {
    final c = await make();
    for (var i = 1; i <= 4; i++) {
      expect(await c.unlockWithPin('0000'), isA<PinRejected>().having((r) => r.waitSeconds, 'wait', 0));
    }
    expect(await c.unlockWithPin('0000'), isA<PinRejected>().having((r) => r.waitSeconds, 'wait', 30));
    expect(await c.unlockWithPin('2468'), isA<PinLockedOut>());
    expect(await c.remainingLockout(), 30);
    expect(c.locked, isTrue);
    now = now.add(const Duration(seconds: 31));
    expect(await c.unlockWithPin('2468'), isA<PinAccepted>());
    expect(await storage.read(SecretKeys.pinFailures), isNull);
  });

  test('quay lại sau hơn 1 phút ở nền thì khoá, dưới 1 phút thì không', () async {
    final c = await make();
    await c.unlockWithPin('2468');
    c.onLifecycle(AppLifecycleState.paused);
    now = now.add(const Duration(seconds: 30));
    c.onLifecycle(AppLifecycleState.resumed);
    expect(c.locked, isFalse);
    c.onLifecycle(AppLifecycleState.hidden);
    now = now.add(const Duration(seconds: 61));
    c.onLifecycle(AppLifecycleState.resumed);
    expect(c.locked, isTrue);
  });

  test('chỉnh lùi giờ hệ thống không giữ app khỏi bị khoá; máy ngủ sâu (đồng hồ chỉ tăng đứng) vẫn khoá', () async {
    final c = await make();
    Future<bool> back(Duration wall, Duration mono) async {
      await c.unlockWithPin('2468');
      c.onLifecycle(AppLifecycleState.paused);
      now = now.add(wall);
      ran += mono;
      c.onLifecycle(AppLifecycleState.resumed);
      return c.locked;
    }

    expect(await back(const Duration(seconds: 5), const Duration(hours: 1)), isTrue);
    expect(await back(const Duration(minutes: -10), const Duration(seconds: 1)), isTrue);
    expect(await back(const Duration(hours: 1), Duration.zero), isTrue);
    expect(await back(const Duration(seconds: 5), const Duration(seconds: 5)), isFalse);
  });

  test('sinh trắc chỉ dùng được khi đã bật và hệ điều hành xác thực', () async {
    final c = await make(prefs: {'app_lock_biometric': true});
    expect(await c.unlockWithBiometric(_text), isFalse);
    bio.ok = true;
    expect(await c.unlockWithBiometric(_text), isTrue);
    expect(c.locked, isFalse);
    final no = await make(prefs: {'app_lock_biometric': false});
    expect(await no.unlockWithBiometric(_text), isFalse);
  });

  test('đặt PIN khi đang mở không tự khoá; tắt khoá xoá bộ kiểm và sinh trắc', () async {
    final c = await make(enabled: false);
    await c.setPin('1357');
    expect(c.enabled, isTrue);
    expect(c.locked, isFalse);
    expect(await storage.read(SecretKeys.pinVerifier), 'fake\$1357');
    c.lock();
    expect(c.locked, isTrue);
    expect(await c.unlockWithPin('1357'), isA<PinAccepted>());
    await c.settings.setBiometricEnabled(true);
    await c.disable();
    expect(c.enabled, isFalse);
    expect(c.settings.biometricEnabled, isFalse);
    expect(await storage.read(SecretKeys.pinVerifier), isNull);
    c.lock();
    expect(c.locked, isFalse);
  });

  testWidgets('màn khoá che danh bạ; PIN sai báo số lần, PIN đúng vào app', (tester) async {
    final p = FakePlatform();
    await p.storage.write(SecretKeys.pinVerifier, 'fake\$2468');
    await pumpApp(tester, platform: p);
    expect(find.text('Tsu Tmy LINK đang khoá'), findsOneWidget);
    // Danh bạ phía sau bị loại khỏi cây ngữ nghĩa.
    expect(find.bySemanticsLabel(RegExp('Mở .* trong trình duyệt')), findsNothing);
    await tester.enterText(find.byKey(const ValueKey('lock-pin-field')), '1111');
    await tester.testTextInput.receiveAction(TextInputAction.done);
    await tester.pumpAndSettle();
    expect(find.text('PIN sai (1 lần)'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('lock-pin-field')), '2468');
    await tester.tap(find.text('Mở khoá'));
    await tester.pumpAndSettle();
    expect(find.text('Tsu Tmy LINK đang khoá'), findsNothing);
    expect(find.text('Danh bạ hệ thống'), findsOneWidget);
  });

  testWidgets('cài đặt: bật khoá bằng PIN mới, "Khoá ngay" hiện màn khoá', (tester) async {
    final (p, _) = await pumpApp(tester);
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('lock-switch')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('pin-new')), '12');
    await tester.enterText(find.byKey(const ValueKey('pin-confirm')), '12');
    await tester.tap(find.byKey(const ValueKey('pin-save')));
    await tester.pump();
    expect(find.text('PIN phải gồm 4-12 chữ số.'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('pin-new')), '5791');
    await tester.enterText(find.byKey(const ValueKey('pin-confirm')), '5792');
    await tester.tap(find.byKey(const ValueKey('pin-save')));
    await tester.pump();
    expect(find.text('Hai lần nhập không khớp.'), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('pin-confirm')), '5791');
    await tester.tap(find.byKey(const ValueKey('pin-save')));
    await tester.pumpAndSettle();
    expect(await p.storage.read(SecretKeys.pinVerifier), 'fake\$5791');
    expect(find.text('Khoá ngay'), findsOneWidget);
    await tester.tap(find.text('Khoá ngay'));
    await tester.pumpAndSettle();
    expect(find.text('Tsu Tmy LINK đang khoá'), findsOneWidget);
  });

  testWidgets('cài đặt: tắt khoá phải xác nhận; sinh trắc chỉ hiện khi máy hỗ trợ', (tester) async {
    final p = FakePlatform();
    p.biometric.ok = true;
    await p.storage.write(SecretKeys.pinVerifier, 'fake\$2468');
    final (_, s) = await pumpApp(tester, platform: p);
    await tester.enterText(find.byKey(const ValueKey('lock-pin-field')), '2468');
    await tester.tap(find.text('Mở khoá'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    expect(find.text('Mở khoá bằng sinh trắc học / Windows Hello'), findsOneWidget);
    await tester.tap(find.text('Mở khoá bằng sinh trắc học / Windows Hello'));
    await tester.pumpAndSettle();
    expect(s.biometricEnabled, isTrue);
    await tester.tap(find.byKey(const ValueKey('lock-switch')));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Tắt khoá'));
    await tester.pumpAndSettle();
    // Phải nhập đúng PIN hiện tại: sai thì khoá vẫn bật và lần sai được đếm chung với màn khoá.
    await tester.enterText(find.byKey(const ValueKey('pin-current')), '1111');
    await tester.tap(find.byKey(const ValueKey('pin-current-ok')));
    await tester.pumpAndSettle();
    expect(find.text('PIN sai (1 lần)'), findsOneWidget);
    expect(await p.storage.read(SecretKeys.pinVerifier), isNotNull);
    expect(await p.storage.read(SecretKeys.pinFailures), '1');
    await tester.enterText(find.byKey(const ValueKey('pin-current')), '2468');
    await tester.tap(find.byKey(const ValueKey('pin-current-ok')));
    await tester.pumpAndSettle();
    expect(await p.storage.read(SecretKeys.pinVerifier), isNull);
    expect(s.biometricEnabled, isFalse);
    expect(find.text('Khoá ngay'), findsNothing);
  });

  testWidgets('cài đặt: đổi PIN phải xác nhận PIN cũ; huỷ thì giữ nguyên PIN', (tester) async {
    final p = FakePlatform();
    await p.storage.write(SecretKeys.pinVerifier, 'fake\$2468');
    await pumpApp(tester, platform: p);
    await tester.enterText(find.byKey(const ValueKey('lock-pin-field')), '2468');
    await tester.tap(find.text('Mở khoá'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Đổi PIN'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Huỷ'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('pin-new')), findsNothing);
    await tester.tap(find.text('Đổi PIN'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('pin-current')), '2468');
    await tester.tap(find.byKey(const ValueKey('pin-current-ok')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('pin-new')), '13579');
    await tester.enterText(find.byKey(const ValueKey('pin-confirm')), '13579');
    await tester.tap(find.byKey(const ValueKey('pin-save')));
    await tester.pumpAndSettle();
    expect(await p.storage.read(SecretKeys.pinVerifier), 'fake\$13579');
  });
}

const _text = BiometricText(reason: 'r', title: 't', hint: 'h', cancel: 'c');
