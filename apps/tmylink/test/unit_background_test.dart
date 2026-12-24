// Đồng bộ nền chế độ Đơn vị trên Android (TT5 B3c): một lượt ngắn mở bộ máy ⇒ kéo ⇒ thông báo chỉ số đếm ⇒ dừng; nhường giao diện; máy
// khoá màn hình thì thôi sớm; thu hồi thì dọn sạch. Khoá độc quyền bản đệm có test riêng ở `crates/tmylink-ffi/src/doc_quyen.rs`.
import 'dart:typed_data';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_platform_interface.dart';
import 'package:tmylink/l10n/app_localizations_vi.dart';
import 'package:tmylink/src/bridge/generated/api/error.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/features/unit_work/unit_alerts.dart';
import 'package:tmylink/src/features/unit_work/unit_background_run.dart';
import 'package:tmylink/src/services/device_key.dart';
import 'package:tmylink/src/services/settings_store.dart';
import 'package:tmylink/src/services/unit_mode.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';
import 'unit_fakes.dart';

typedef _Unit = ({FakePlatform platform, FakeUnitEngine engine, FakeUnitKeys keys});

Future<UnitBackgroundResult> _run(_Unit u, SettingsStore settings, {Duration connect = const Duration(seconds: 2)}) =>
    runUnitBackground(
      repo: u.platform.unitData!,
      notifier: u.platform.notifier,
      settings: settings,
      localizations: AppLocalizationsVi(),
      now: u.platform.now,
      connectTimeout: connect,
      quiet: const Duration(milliseconds: 60),
      settleTimeout: const Duration(seconds: 2),
    );

Future<void> _tick([int ms = 10]) => Future<void>.delayed(Duration(milliseconds: ms));

void main() {
  test('nối được ⇒ chờ bản đệm đứng yên rồi mới thông báo, sau đó dừng bộ máy', () async {
    final u = unitPlatform(role: 'cong_chuc');
    u.platform.notifier.allowed = true;
    final settings = await freshSettings();
    final repo = u.platform.unitData!;
    final run = _run(u, settings);
    await _tick();
    u.engine.emit(UnitEventKind.online);
    await _tick(30);
    expect(u.platform.notifier.shown, isEmpty, reason: 'thay đổi còn đang tới');
    // Máy chủ đẩy đôn đốc + nhắc SAU khi nối.
    seedUnitNudges(u.engine);
    u.engine.emit(UnitEventKind.dataChanged);
    expect(await run, UnitBackgroundResult.synced);
    final shown = u.platform.notifier.shown;
    expect(shown.keys, containsAll([unitNudgeNoticeId, unitSlotId('2026-12-02')]));
    for (final (title, body, _) in shown.values) {
      expect('$title $body', isNot(contains('đất')), reason: 'chỉ số đếm, không trích yếu');
      expect('$title $body', isNot(contains('báo cáo tiến độ')), reason: 'không lời nhắn');
    }
    expect(repo.running, isFalse);
  });

  test('lượt nền kế không kêu lại thông báo đã hiện (cùng sổ khử trùng lặp với giao diện)', () async {
    final settings = await freshSettings();
    for (final expected in [true, false]) {
      final u = unitPlatform(role: 'cong_chuc');
      u.platform.notifier.allowed = true;
      seedUnitNudges(u.engine);
      final run = _run(u, settings);
      await _tick();
      u.engine.emit(UnitEventKind.online);
      expect(await run, UnitBackgroundResult.synced);
      expect(u.platform.notifier.shown.isNotEmpty, expected);
    }
  });

  test('giao diện đang giữ bản đệm ⇒ bỏ lượt, không thông báo', () async {
    final u = unitPlatform();
    final busy = UnitRepository(
      env: UnitEnv.staging,
      activator: u.platform.unitData!.activator,
      keys: u.keys,
      storage: (u.platform.unitData!).storage,
      cachePath: '/gia',
      open: ({required env, required cachePath, required dbKey, required sign}) =>
          throw const ApiError(code: 'unit.busy', detail: ''),
    );
    u.platform.unitData = busy;
    expect(await _run(u, await freshSettings()), UnitBackgroundResult.busy);
    expect(u.platform.notifier.shown, isEmpty);
  });

  test('lần dọn trước bị cắt giữa chừng ⇒ lượt nền dọn nốt; bản đệm đã mất danh tính ⇒ coi là thu hồi', () async {
    final u = unitPlatform();
    final base = u.platform.unitData!;
    final activator = base.activator as FakeUnitActivator;
    u.platform.unitData = UnitRepository(
      env: UnitEnv.staging,
      activator: activator,
      keys: u.keys,
      storage: base.storage,
      cachePath: '/gia',
      open: ({required env, required cachePath, required dbKey, required sign}) =>
          throw const ApiError(code: 'unit.not_activated', detail: ''),
    );
    final settings = await freshSettings({'unit.mode_on': true});
    expect(await _run(u, settings), UnitBackgroundResult.revoked);
    expect(activator.finished, 1);
    expect(await activator.hasLocalData(), isFalse);
    expect(settings.unitRevokedUnread, isTrue);
  });

  test('chưa kích hoạt ⇒ inactive, không mở bộ máy', () async {
    final u = unitPlatform();
    await u.platform.unitData!.activator.leave();
    expect(await _run(u, await freshSettings()), UnitBackgroundResult.inactive);
    expect(u.engine.opens, 0);
  });

  test('máy đang khoá màn hình ⇒ thôi sớm, vẫn làm mới lịch nhắc cục bộ', () async {
    final u = unitPlatform(role: 'cong_chuc');
    u.platform.notifier.allowed = true;
    u.keys.signError = const DeviceKeyException('device_key.locked');
    final clock = Stopwatch()..start();
    final run = _run(u, await freshSettings(), connect: const Duration(seconds: 20));
    await _tick();
    expect(await u.engine.sign!(Uint8List(8)), isEmpty);
    u.engine.emit(UnitEventKind.offline, code: 'ky', retryMs: BigInt.from(1000));
    expect(await run, UnitBackgroundResult.offline);
    expect(clock.elapsed, lessThan(const Duration(seconds: 10)));
    expect(u.platform.notifier.scheduled, isNotEmpty);
    expect(u.platform.unitData!.status.phase, isNot(UnitPhase.authRequired), reason: 'khoá màn hình là lỗi tạm');
  });

  test('không nối được ⇒ hết hạn thì dừng', () async {
    final u = unitPlatform();
    expect(
      await _run(u, await freshSettings(), connect: const Duration(milliseconds: 80)),
      UnitBackgroundResult.offline,
    );
    expect(u.platform.unitData!.running, isFalse);
  });

  test('bị thu hồi ⇒ xoá dữ liệu đơn vị + lịch + sổ, đặt cờ để app báo khi mở', () async {
    final u = unitPlatform(role: 'cong_chuc');
    u.platform.notifier.allowed = true;
    final settings = await freshSettings({'unit.mode_on': true, 'unit.alerts.v1': '{}'});
    final activator = u.platform.unitData!.activator;
    final run = _run(u, settings);
    await _tick();
    u.engine
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    expect(await run, UnitBackgroundResult.revoked);
    expect(await activator.hasLocalData(), isFalse);
    expect(settings.unitAlertLedger, isNull);
    expect(settings.unitModeOn, isFalse);
    expect(settings.unitRevokedUnread, isTrue);
    expect(u.platform.notifier.cancelled, containsAll(unitSlotIds));
  });

  test('sổ thông báo isolate khác vừa ghi: đọc được mà không đè cài đặt giao diện vừa đặt', () async {
    final settings = await freshSettings({'unit.revoked_unread': true});
    await SharedPreferencesStorePlatform.instance.setValue('String', 'flutter.unit.alerts.v1', '{"moi":1}');
    expect(settings.unitAlertLedger, isNull, reason: 'bản đệm của isolate này còn cũ');
    final reading = settings.readUnitAlertLedger();
    await settings.setUnitRevokedUnread(false);
    expect(await reading, '{"moi":1}');
    expect(settings.unitRevokedUnread, isFalse);
  });

  test('đọc cờ thu hồi xong SAU khi đã báo ⇒ bỏ giá trị cũ, không báo lần hai', () async {
    final settings = await freshSettings({'unit.mode_on': true});
    final disk = SharedPreferencesStorePlatform.instance;
    await disk.setValue('Bool', 'flutter.unit.revoked_unread', true);
    await settings.syncRevokedFromDisk();
    expect(settings.unitRevokedUnread, isTrue);
    expect(settings.unitModeOn, isFalse);

    final late = settings.syncRevokedFromDisk();
    await Future.wait([settings.setUnitRevokedUnread(false), late]);
    expect(settings.unitRevokedUnread, isFalse);
  });

  test('cờ thu hồi được ghi TRƯỚC khi xoá dữ liệu (tiến trình có thể bị giết giữa lúc xoá)', () async {
    final u = unitPlatform(role: 'cong_chuc');
    final settings = await freshSettings({'unit.mode_on': true});
    final run = _run(u, settings);
    await _tick();
    final before = u.platform.unitData!.beforeRevokedWipe!;
    bool? stillThere;
    u.platform.unitData!.beforeRevokedWipe = () async {
      await before();
      stillThere = settings.unitRevokedUnread && await u.platform.unitData!.activator.hasLocalData();
    };
    u.engine
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    expect(await run, UnitBackgroundResult.revoked);
    expect(stillThere, isTrue);
  });

  test('cần xác thực lại ⇒ vẫn làm mới lịch nhắc từ bản đệm', () async {
    final u = unitPlatform(role: 'cong_chuc');
    u.platform.notifier.allowed = true;
    u.keys.signError = const DeviceKeyException('device_key.auth_required');
    final run = _run(u, await freshSettings());
    await _tick();
    await u.engine.sign!(Uint8List(8));
    expect(await run, UnitBackgroundResult.offline);
    expect(u.platform.notifier.scheduled, isNotEmpty);
  });

  group('màn chính', () {
    testWidgets('đã kích hoạt ⇒ bật lịch nền; rời đơn vị ⇒ tắt', (tester) async {
      final u = unitPlatform();
      final bg = u.platform.unitBackground = FakeUnitBackground();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      expect(bg.calls, [true]);
      final leaving = u.platform.unitData!.leave();
      await tester.pump(const Duration(milliseconds: 100));
      await leaving;
      await tester.pumpAndSettle();
      expect(bg.calls.last, isFalse);
    });

    testWidgets('lượt nền chưa nhả bản đệm ⇒ giao diện tự thử mở lại, không đứng ở lỗi', (tester) async {
      final u = unitPlatform();
      final real = u.platform.unitData!;
      var tries = 0;
      u.platform.unitData = UnitRepository(
        env: UnitEnv.staging,
        activator: real.activator,
        keys: u.keys,
        storage: real.storage,
        cachePath: '/gia',
        open: ({required env, required cachePath, required dbKey, required sign}) async {
          if (tries++ == 0) throw const ApiError(code: 'unit.busy', detail: '');
          return u.engine
            ..opens += 1
            ..sign = sign;
        },
      );
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      await tester.pump(const Duration(seconds: 6));
      await tester.pumpAndSettle();
      expect(tries, 2);
      expect(u.platform.unitData!.running, isTrue);
    });

    testWidgets('lượt nền đã xử lý thu hồi lúc giao diện dừng đồng bộ ⇒ quay lại app thì về Trên máy', (tester) async {
      final u = unitPlatform();
      final (_, settings) = await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      // Giao diện dừng vì cần xác thực lại.
      u.keys.signError = const DeviceKeyException('device_key.auth_required');
      await u.engine.sign!(Uint8List(8));
      await tester.pumpAndSettle();
      expect(u.platform.unitData!.status.phase, UnitPhase.authRequired);
      expect(find.byKey(const ValueKey('unit-mode-switch')), findsOneWidget);

      final activator = u.platform.unitData!.activator as FakeUnitActivator;
      await activator.storage.delete(UnitSecretKeys.profile);
      await settings.setUnitRevokedUnread(true);
      for (final s in [
        AppLifecycleState.inactive,
        AppLifecycleState.hidden,
        AppLifecycleState.paused,
        AppLifecycleState.hidden,
        AppLifecycleState.inactive,
        AppLifecycleState.resumed,
      ]) {
        tester.binding.handleAppLifecycleStateChanged(s);
      }
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-mode-switch')), findsNothing);
      expect(settings.unitRevokedUnread, isFalse, reason: 'đã báo người dùng');
    });
  });
}
