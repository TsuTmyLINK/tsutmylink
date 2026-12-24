// Khay Windows + khởi động cùng Windows ở chế độ Đơn vị (TT5 B3b). Phần runner C++ kiểm thật ở packaging/windows/test-install.ps1.
import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations_vi.dart';
import 'package:tmylink/src/app.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/features/lock/lock_screen.dart';
import 'package:tmylink/src/features/unit_work/unit_alerts.dart';
import 'package:tmylink/src/services/app_lock.dart';
import 'package:tmylink/src/services/key_storage.dart';
import 'package:tmylink/src/services/tray_icon.dart';

import 'support.dart';
import 'unit_fakes.dart';

Future<AppLockController> _lock({bool biometric = false, required FakeBiometric bio}) async {
  final storage = MemoryKeyStorage();
  await storage.write(SecretKeys.pinVerifier, 'fake\$123456');
  return AppLockController(
    settings: await freshSettings({'app_lock_biometric': biometric}),
    storage: storage,
    crypto: FakePin(),
    biometric: bio,
    enabled: true,
  );
}

void main() {
  group('chế độ Đơn vị', () {
    testWidgets('máy đã kích hoạt ⇒ bật khay + khởi động cùng Windows, kể cả khi đang xem Trên máy', (tester) async {
      for (final modeOn in [true, false]) {
        final u = unitPlatform();
        final tray = u.platform.tray = FakeTray();
        await tester.pumpWidget(const SizedBox());
        await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': modeOn});
        expect(tray.calls, ['enabled=true', 'autostart=true'], reason: 'modeOn=$modeOn');
      }
    });

    testWidgets('đã tắt "Mở cùng Windows" ⇒ mở app không bật lại', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true, 'unit.autostart': false});
      expect(tray.calls, ['enabled=true', 'autostart=false']);
    });

    testWidgets('thu hồi ⇒ tắt khay, xoá mục khởi động, KHÔNG tự thoát (còn phải báo người dùng)', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      tray.calls.clear();
      u.engine
        ..emit(UnitEventKind.revoked)
        ..emit(UnitEventKind.stopped);
      await tester.pumpAndSettle();
      expect(tray.calls, containsAllInOrder(['enabled=false', 'autostart=false']));
      expect(tray.calls, isNot(contains('quit')));
    });

    testWidgets('thu hồi khi đang ẩn ⇒ chỉ báo khi người dùng mở lại cửa sổ', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      tray.visible.value = false;
      u.engine
        ..emit(UnitEventKind.revoked)
        ..emit(UnitEventKind.stopped);
      await tester.pumpAndSettle(const Duration(seconds: 1));
      final notice = find.text(AppLocalizationsVi().uwRevokedNotice);
      expect(notice, findsNothing);
      tray.visible.value = true;
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      expect(notice, findsOneWidget);
      await tester.pumpAndSettle();
    });

    testWidgets('rời đơn vị khi đang đồng bộ ⇒ tắt khay, xoá mục khởi động, về Trên máy', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      tray.calls.clear();
      final leaving = u.platform.unitData!.leave();
      await tester.pump(const Duration(milliseconds: 100));
      await leaving;
      await tester.pumpAndSettle();
      expect(tray.calls, containsAllInOrder(['enabled=false', 'autostart=false']));
      expect(find.byKey(const ValueKey('unit-mode-switch')), findsNothing);
    });

    testWidgets('bị thu hồi mà app đóng trước khi kịp báo ⇒ lần mở sau báo một lần', (tester) async {
      final (_, s) = await pumpApp(tester, platform: FakePlatform(), prefs: {'unit.revoked_unread': true});
      expect(s.unitRevokedUnread, isFalse);
    });

    testWidgets('đọc hồ sơ lỗi tạm thời khi đang chạy ⇒ giữ nguyên chế độ Đơn vị + khay', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      final activator = u.platform.unitData!.activator as FakeUnitActivator;
      tray.calls.clear();
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      activator.currentError = Exception('kho bí mật bận');
      u.engine.emit(UnitEventKind.offline);
      await tester.pumpAndSettle();
      expect(tray.calls, isEmpty);
      expect(find.byKey(const ValueKey('unit-mode-switch')), findsOneWidget);
      activator.currentError = null;
      await tester.pump(const Duration(seconds: 6));
      expect(tray.calls, isEmpty);
    });

    testWidgets('khởi động ẩn mà đọc hồ sơ lỗi ⇒ không thoát, thử lại rồi đồng bộ', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray(startedHidden: true);
      final activator = (u.platform.unitData!.activator as FakeUnitActivator)
        ..currentError = Exception('kho bí mật bận');
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      expect(tray.calls, isEmpty);
      expect(u.engine.opens, 0);
      activator.currentError = null;
      await tester.pump(const Duration(seconds: 6));
      await tester.pumpAndSettle();
      expect(tray.calls, ['enabled=true', 'autostart=true']);
      expect(u.engine.opens, 1);
    });

    testWidgets('đồng bộ dừng hẳn ⇒ chú thích khay nói rõ; chạy lại ⇒ bỏ', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      u.engine
        ..emit(UnitEventKind.replaced)
        ..emit(UnitEventKind.stopped);
      await tester.pumpAndSettle();
      expect(tray.status, AppLocalizationsVi().uwTrayStopped);
      await u.platform.unitData!.reconnect();
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      expect(tray.status, isEmpty);
    });

    testWidgets('ẩn xuống khay lần đầu ⇒ báo đúng một lần app vẫn chạy', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      final (p, s) = await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      tray.visible.value = false;
      await tester.pumpAndSettle();
      expect(p.notifier.shown[unitTrayNoticeId]?.$1, 'Tsu Tmy LINK vẫn chạy ở khay');
      expect(s.unitTrayExplained, isTrue);
      p.notifier.shown.clear();
      tray.visible.value = true;
      tray.visible.value = false;
      await tester.pumpAndSettle();
      expect(p.notifier.shown, isNot(contains(unitTrayNoticeId)));
    });

    testWidgets('bấm thông báo khi app ẩn ở khay ⇒ hiện cửa sổ', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      final (p, _) = await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      tray.visible.value = false;
      p.notifier.tapController.add(unitPayloadHome);
      await tester.pumpAndSettle();
      expect(tray.calls, contains('show'));
      expect(tray.visible.value, isTrue);
    });

    testWidgets('Cài đặt: công tắc "Mở cùng Windows" ghi lựa chọn; Windows chặn ⇒ khoá công tắc, chỉ cách bật', (
      tester,
    ) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray();
      final (_, s) = await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      await tester.tap(find.text('Cài đặt').first);
      await tester.pumpAndSettle();
      final sw = find.byKey(const ValueKey('unit-autostart'));
      await tester.ensureVisible(sw);
      await tester.pumpAndSettle();
      await tester.tap(sw);
      await tester.pumpAndSettle();
      expect(s.unitAutostart, isFalse);
      expect(tray.calls.last, 'autostart=false');
      tray.blocked = true;
      await tester.tap(sw);
      await tester.pumpAndSettle();
      expect(find.textContaining('Windows đang tắt mục này'), findsOneWidget);
      tray.calls.clear();
      await tester.tap(sw);
      await tester.pumpAndSettle();
      expect(tray.calls, isEmpty);
    });
  });

  testWidgets('máy không ở chế độ Đơn vị ⇒ tắt khay, xoá mục khởi động, app mở ẩn thì thoát', (tester) async {
    final p = FakePlatform();
    final tray = p.tray = FakeTray(startedHidden: true);
    await pumpApp(tester, platform: p);
    expect(tray.calls, ['enabled=false', 'autostart=false', 'quit']);
  });

  testWidgets('khởi động ẩn ở khay: Flutter không vẽ khung vẫn mở được đồng bộ chế độ Đơn vị', (tester) async {
    final u = unitPlatform();
    final tray = u.platform.tray = FakeTray(startedHidden: true);
    final opened = Completer<void>();
    u.platform.openGate = opened.future;
    final settings = await freshSettings({'unit.mode_on': true});
    await tester.pumpWidget(TmyApp(platform: u.platform, settings: settings));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    addTearDown(() => tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed));
    expect(tester.binding.framesEnabled, isFalse);
    // Dùng hết khung xin từ trước khi ẩn: sau đó Flutter tự nó không vẽ nữa.
    await tester.pump();
    expect(tester.binding.hasScheduledFrame, isFalse);
    expect(tray.calls, isEmpty);
    opened.complete();
    // Chỉ vẽ khi app tự xin khung - như engine thật.
    for (var i = 0; i < 5; i++) {
      await tester.idle();
      if (tester.binding.hasScheduledFrame) await tester.pump();
    }
    expect(tray.calls, ['enabled=true', 'autostart=true']);
    expect(u.engine.opens, 1);
  });

  group('khoá app', () {
    test('ẩn xuống khay ⇒ khoá ngay, không chờ một phút', () async {
      final c = await _lock(bio: FakeBiometric());
      expect(await c.unlockWithPin('123456'), isA<PinAccepted>());
      expect(c.locked, isFalse);
      c.setWindowVisible(false);
      expect(c.locked, isTrue);
      c.setWindowVisible(true);
      expect(c.locked, isTrue);
    });

    test('xác thực xong sau khi đã ẩn ⇒ vẫn khoá', () async {
      final c = await _lock(biometric: true, bio: FakeBiometric(ok: true));
      c.setWindowVisible(false);
      expect(
        await c.unlockWithBiometric(const BiometricText(reason: 'a', title: 'b', hint: 'c', cancel: 'd')),
        isFalse,
      );
      await c.unlockWithPin('123456');
      expect(c.locked, isTrue);
    });

    testWidgets('cửa sổ ẩn ⇒ không bật hộp sinh trắc; mở lại từ khay ⇒ hỏi một lần', (tester) async {
      final u = unitPlatform();
      final tray = u.platform.tray = FakeTray(startedHidden: true);
      await u.platform.storage.write(SecretKeys.pinVerifier, 'fake\$123456');
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true, 'app_lock_biometric': true});
      expect(find.byType(LockScreen), findsOneWidget);
      expect(u.platform.biometric.calls, 0);
      tray.visible.value = true;
      await tester.pumpAndSettle();
      expect(u.platform.biometric.calls, 1);
      tray.visible.value = false;
      await tester.pumpAndSettle();
      expect(u.platform.biometric.calls, 1);
      tray.visible.value = true;
      await tester.pumpAndSettle();
      expect(u.platform.biometric.calls, 2);
    });
  });

  group('kênh tmylink/tray', () {
    TestWidgetsFlutterBinding.ensureInitialized();
    const channel = MethodChannel('tmylink/tray');
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    tearDown(() => messenger.setMockMethodCallHandler(channel, null));

    test('đọc trạng thái mục khởi động; giá trị lạ hoặc lỗi kênh ⇒ unsupported, không ném', () async {
      final calls = <MethodCall>[];
      Object? reply = 'on';
      messenger.setMockMethodCallHandler(channel, (c) async {
        calls.add(c);
        if (reply case final Exception e) throw e;
        return c.method == 'setAutostart' || c.method == 'autostart' ? reply : null;
      });
      final t = ChannelTrayIcon(startedHidden: false);
      await t.setAutostart(true);
      expect(t.autostart.value, AutostartState.on);
      expect((calls.single.method, calls.single.arguments), ('setAutostart', true));
      reply = 'blocked';
      await t.refreshAutostart();
      expect(t.autostart.value, AutostartState.blocked);
      reply = 'la';
      await t.refreshAutostart();
      expect(t.autostart.value, AutostartState.unsupported);
      reply = PlatformException(code: 'x');
      await t.refreshAutostart();
      await t.setEnabled(true);
      expect(t.autostart.value, AutostartState.unsupported);
    });

    test('runner báo hidden/shown ⇒ windowVisible đổi theo', () async {
      final t = ChannelTrayIcon(startedHidden: true);
      expect(t.windowVisible.value, isFalse);
      Future<void> send(String m) async => messenger.handlePlatformMessage(
        'tmylink/tray',
        const StandardMethodCodec().encodeMethodCall(MethodCall(m)),
        (_) {},
      );
      await send('shown');
      expect(t.windowVisible.value, isTrue);
      await send('hidden');
      expect(t.windowVisible.value, isFalse);
    });
  });
}
