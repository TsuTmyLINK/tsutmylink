import 'dart:async';
import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/app_version.dart';
import 'package:tmylink/src/bootstrap/platform.dart';
import 'package:tmylink/src/features/lock/lock_screen.dart';
import 'package:tmylink/src/features/update/update_lock.dart';
import 'package:tmylink/src/services/app_updater.dart';
import 'package:tmylink/src/services/app_window.dart';
import 'package:tmylink/src/services/key_storage.dart';
import 'package:tmylink/src/services/link_policy.dart' show defaultUpdateUrl;
import 'package:tmylink/src/services/system_badge.dart';
import 'package:tmylink/src/services/update_gate.dart';

import 'backup_test.dart' show FakeDataBackup;
import 'support.dart';

/// Cổng phiên bản phía giao diện (P8 M4, `APP_INTEGRITY.md` mục 2.2, 2.6, 6). Kiểm chữ ký/hạn/chống phát lại/kênh/nền
/// tảng của bản kê ở `crates/tmylink-core/tests/integrity.rs`; ở đây là modal, lịch kiểm, huy hiệu.

const _viTitle = 'Cần cập nhật ứng dụng';
const _viNow = 'Cập nhật ngay';
const _viExport = 'Xuất dữ liệu';

Finder get _modal => find.byKey(const ValueKey('update-lock'));

/// Mọi nút bấm được trong modal.
Finder get _modalButtons =>
    find.descendant(of: _modal, matching: find.byWidgetPredicate((w) => w is ButtonStyleButton));

Future<FakePlatform> _pumpLocked(WidgetTester tester, {String locale = 'vi', int behind = 1}) async {
  final p = FakePlatform()..backup = FakeDataBackup();
  p.updates.cachedResult = fakeGate(behind: behind);
  await pumpApp(tester, platform: p, prefs: {'locale': locale}, size: const Size(1366, 900));
  return p;
}

void main() {
  test('phiên bản trong mã khớp pubspec.yaml (khuôn YY.M.DDNN)', () {
    final pubspec = File('pubspec.yaml').readAsStringSync();
    final m = RegExp(r'^version:\s*([0-9.]+)\+', multiLine: true).firstMatch(pubspec);
    expect(m, isNotNull);
    expect(appVersion, m!.group(1), reason: 'sửa cả lib/src/app_version.dart khi nâng version: trong pubspec.yaml');
    expect(appVersion, matches(RegExp(r'^\d{2}\.\d{1,2}\.\d{4}$')));
    expect(appChannel, 'github');
  });

  testWidgets('bản cũ thấy yêu cầu cập nhật: modal khoá, nguyên văn vi, đúng hai nút', (tester) async {
    await _pumpLocked(tester);
    expect(_modal, findsOneWidget);
    expect(find.text(_viTitle), findsOneWidget);
    expect(
      find.text(
        'Đã có phiên bản 26.12.1501. Để bảo vệ an toàn cho bạn và hệ thống, phiên bản $appVersion không còn được '
        'sử dụng. Vui lòng cập nhật lên phiên bản mới nhất.',
      ),
      findsOneWidget,
    );
    expect(_modalButtons, findsNWidgets(2));
    expect(find.descendant(of: _modal, matching: find.text(_viNow)), findsOneWidget);
    expect(find.descendant(of: _modal, matching: find.text(_viExport)), findsOneWidget);
    // Phần app bên dưới không bấm được.
    expect(find.text('Cài đặt').hitTestable(), findsNothing);
  });

  testWidgets('đã lưu lựa chọn en từ bản cũ + hệ thống en ⇒ vẫn tiếng Việt (ADR-0021)', (tester) async {
    tester.platformDispatcher.localesTestValue = const [Locale('en', 'US')];
    tester.platformDispatcher.localeTestValue = const Locale('en', 'US');
    addTearDown(tester.platformDispatcher.clearAllTestValues);
    await _pumpLocked(tester, locale: 'en');
    expect(find.text(_viTitle), findsOneWidget);
    expect(find.descendant(of: _modal, matching: find.text(_viNow)), findsOneWidget);
    expect(find.descendant(of: _modal, matching: find.text(_viExport)), findsOneWidget);
    expect(find.text('Update required'), findsNothing);
  });

  testWidgets('Esc không bỏ qua modal; Quay lại chỉ đưa app xuống nền, modal giữ nguyên (v2.8.0 mục 2.2)', (
    tester,
  ) async {
    final p = await _pumpLocked(tester);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(_modal, findsOneWidget);
    expect(p.window.backgrounded, 0);
    expect(await tester.binding.handlePopRoute(), isTrue, reason: 'Quay lại được xử lý, không pop trang bên dưới');
    await tester.pumpAndSettle();
    expect(p.window.backgrounded, 1);
    expect(_modal, findsOneWidget);
    expect(find.text(_viTitle), findsOneWidget);
  });

  testWidgets('Quay lại khi modal hiện KHÔNG pop trang Navigator gốc nằm dưới; hết modal thì Quay lại như thường', (
    tester,
  ) async {
    final p = FakePlatform()..backup = FakeDataBackup();
    p.updates.checkResult = unknownUpdateGate;
    await pumpApp(tester, platform: p, size: const Size(1366, 900));
    final root = tester.state<NavigatorState>(find.byType(Navigator).first);
    unawaited(root.push(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('trang-duoi')))));
    await tester.pumpAndSettle();
    expect(find.text('trang-duoi'), findsOneWidget);

    // Không có modal: Quay lại pop trang như thường, không đưa app xuống nền.
    expect(await tester.binding.handlePopRoute(), isTrue);
    await tester.pumpAndSettle();
    expect(find.text('trang-duoi'), findsNothing);
    expect(p.window.backgrounded, 0);

    unawaited(root.push(MaterialPageRoute<void>(builder: (_) => const Scaffold(body: Text('trang-duoi')))));
    await tester.pumpAndSettle();
    // Bản kê mới báo có bản mới (quay lại app sau ≥ 30 phút) ⇒ modal khoá hiện trên trang đang mở.
    p.updates.checkResult = fakeGate(behind: 1);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    p.clock = p.clock.add(const Duration(minutes: 31));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();
    expect(_modal, findsOneWidget);

    expect(await tester.binding.handlePopRoute(), isTrue);
    await tester.pumpAndSettle();
    expect(p.window.backgrounded, 1);
    expect(
      find.text('trang-duoi', skipOffstage: false),
      findsOneWidget,
      reason: 'trang sửa dở dưới modal không bị pop ngầm',
    );
    expect(_modal, findsOneWidget);
  });

  test('không che phần mềm khác: runner Windows cửa sổ thường, Android không overlay hệ thống (v2.8.0 mục 2.2)', () {
    final runner = Directory('windows/runner')
        .listSync()
        .whereType<File>()
        .where((f) => f.path.endsWith('.cpp') || f.path.endsWith('.h'))
        .map((f) => f.readAsStringSync())
        .join('\n');
    for (final banned in [
      'HWND_TOPMOST',
      'WS_EX_TOPMOST',
      'SW_MAXIMIZE',
      'SW_SHOWMAXIMIZED',
      'WS_MAXIMIZE',
      'WS_POPUP',
    ]) {
      expect(runner, isNot(contains(banned)), reason: banned);
    }
    expect(runner, contains('SW_SHOWNORMAL'));
    final manifest = File('android/app/src/main/AndroidManifest.xml').readAsStringSync();
    for (final banned in ['SYSTEM_ALERT_WINDOW', 'USE_FULL_SCREEN_INTENT']) {
      expect(manifest, isNot(contains(banned)), reason: banned);
    }
    final activity = File('android/app/src/main/kotlin/com/tsumind/tmylink/MainActivity.kt').readAsStringSync();
    expect(activity, contains('"com.tsumind.tmylink/window"'));
    expect(activity, contains('moveTaskToBack(true)'));
  });

  test('kênh com.tsumind.tmylink/window: moveToBack; lỗi kênh không ném', () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    const channel = MethodChannel('com.tsumind.tmylink/window');
    final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    final calls = <String>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call.method);
      return null;
    });
    await const ChannelAppWindow().moveToBackground();
    expect(calls, ['moveToBack']);
    messenger.setMockMethodCallHandler(channel, (call) async => throw PlatformException(code: 'x'));
    await expectLater(const ChannelAppWindow().moveToBackground(), completes);
    messenger.setMockMethodCallHandler(channel, null);
    await expectLater(const ChannelAppWindow().moveToBackground(), completes);
  });

  testWidgets('bẫy focus: Tab chỉ đi giữa các nút của modal', (tester) async {
    await _pumpLocked(tester);
    for (var i = 0; i < 8; i++) {
      final focused = FocusManager.instance.primaryFocus?.context;
      expect(focused, isNotNull);
      expect(
        find.descendant(of: _modal, matching: find.byWidget(focused!.widget)).evaluate().isNotEmpty ||
            focused.findAncestorWidgetOfExactType<UpdateLockModal>() != null,
        isTrue,
        reason: 'focus thoát khỏi modal ở lượt Tab $i',
      );
      await tester.sendKeyEvent(LogicalKeyboardKey.tab);
      await tester.pump();
    }
  });

  testWidgets('trình đọc màn hình: chỉ đọc modal, không đọc app bên dưới', (tester) async {
    final semantics = tester.ensureSemantics();
    await _pumpLocked(tester);
    expect(find.bySemanticsLabel(_viTitle), findsWidgets);
    expect(find.bySemanticsLabel('Cài đặt'), findsNothing);
    semantics.dispose();
  });

  testWidgets('không cài tại chỗ được: Cập nhật ngay ⇒ mở trang phát hành chính thức', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.manual;
    await tester.tap(find.text(_viNow));
    await tester.pumpAndSettle();
    expect(p.urls.opened, isEmpty, reason: 'modal xác nhận hiện trước, chưa mở');
    expect(find.text('Mở trang tải về trên tmylink.tsumind.com?'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('external-open')));
    await tester.pumpAndSettle();
    expect(p.urls.opened, [defaultUpdateUrl]);
    expect(_modal, findsOneWidget, reason: 'mở trang tải không gỡ khoá');
  });

  testWidgets('URL cập nhật lõi cho qua nhưng trượt danh sách trắng ⇒ lùi về trang Tải về', (tester) async {
    final p = FakePlatform()..backup = FakeDataBackup();
    p.updates.cachedResult = fakeGate(
      behind: 1,
      updateUrl: 'https://play.google.com/store/apps/details?id=com.tsumind.tmylink&hl=vi',
    );
    await pumpApp(tester, platform: p, size: const Size(1366, 900));
    p.updater.route = UpdateRoute.manual;
    await tester.tap(find.text(_viNow));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('external-open')));
    await tester.pumpAndSettle();
    expect(p.urls.opened, [defaultUpdateUrl]);
  });

  testWidgets('modal xác nhận trên modal khoá: nút quay lại = Huỷ, modal khoá giữ nguyên', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.manual;
    await tester.tap(find.text(_viNow));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('external-dialog')), findsOneWidget);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('external-dialog')), findsNothing);
    expect(p.urls.opened, isEmpty);
    expect(p.window.backgrounded, 0, reason: 'Quay lại đóng hộp thoại phía trên trước, chưa đưa app xuống nền');
    expect(_modal, findsOneWidget);
  });

  testWidgets('Cập nhật ngay không mở được ⇒ báo, modal giữ nguyên', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.manual;
    p.urls.ok = false;
    await tester.tap(find.text(_viNow));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('external-open')));
    await tester.pumpAndSettle();
    expect(find.textContaining('tmylink.tsumind.com'), findsOneWidget);
    expect(_modal, findsOneWidget);
  });

  testWidgets('Xuất dữ liệu ⇒ hộp thoại mật khẩu PHÍA TRÊN modal, lưu .tsubak', (tester) async {
    final p = await _pumpLocked(tester);
    await tester.tap(find.text(_viExport));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('backup-password')), 'mat-khau-gia-test');
    await tester.enterText(find.byKey(const ValueKey('backup-password-confirm')), 'mat-khau-gia-test');
    await tester.tap(find.byKey(const ValueKey('backup-create')));
    await tester.pumpAndSettle();
    expect((p.backup! as FakeDataBackup).exportedWith, 'mat-khau-gia-test');
    expect(p.tableFiles.saved.single.$1, matches(RegExp(r'^tmylink-\d{8}-\d{4}\.tsubak$')));
    expect(_modal, findsOneWidget);
  });

  testWidgets('kho chưa mở được vẫn khoá; Xuất dữ liệu vô hiệu', (tester) async {
    final p = FakePlatform()..result = const DirectoryKeyMissing();
    p.updates.cachedResult = fakeGate(behind: 1);
    await pumpApp(tester, platform: p);
    expect(_modal, findsOneWidget);
    final export = tester.widget<ButtonStyleButton>(find.byKey(const ValueKey('update-export')));
    expect(export.onPressed, isNull);
  });

  testWidgets('app khoá PIN: màn khoá che modal (Xuất dữ liệu không vượt PIN)', (tester) async {
    final p = FakePlatform()..backup = FakeDataBackup();
    p.updates.cachedResult = fakeGate(behind: 1);
    await p.storage.write(SecretKeys.pinVerifier, r'fake$2468');
    await pumpApp(tester, platform: p);
    expect(find.byType(LockScreen), findsOneWidget);
    expect(find.text(_viExport).hitTestable(), findsNothing);
    expect(find.text(_viExport), findsOneWidget, reason: 'modal vẫn ở dưới, hiện ngay sau khi mở khoá');
  });

  testWidgets('lịch kiểm: mở app (bản đệm + mạng), quay lại ≥ 30 phút, mỗi 6 giờ', (tester) async {
    final p = FakePlatform();
    p.updates.checkResult = unknownUpdateGate;
    await pumpApp(tester, platform: p);
    expect(p.updates.checks, 1, reason: 'kiểm khi mở app');

    // Ở nền 29 phút ⇒ không kiểm.
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    p.clock = p.clock.add(const Duration(minutes: 29));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(p.updates.checks, 1);

    // Ở nền 30 phút ⇒ kiểm.
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    p.clock = p.clock.add(const Duration(minutes: 30));
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.hidden);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.inactive);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pump();
    expect(p.updates.checks, 2);

    // Mỗi 6 giờ khi đang chạy; lượt mạng thấy bản mới ⇒ khoá ngay.
    p.updates.checkResult = fakeGate(behind: 2);
    await tester.pump(const Duration(hours: 6));
    await tester.pumpAndSettle();
    expect(p.updates.checks, 3);
    expect(_modal, findsOneWidget);
  });

  testWidgets('lượt mạng lỗi ⇒ giữ quyết định bản đệm, không chặn khi không biết', (tester) async {
    final p = FakePlatform();
    p.updates.checkResult = null; // check() trả bản đệm = không biết
    await pumpApp(tester, platform: p);
    expect(_modal, findsNothing);
  });

  group('huy hiệu bản cũ (mục 2.6)', () {
    Future<void> pumpBadge(WidgetTester tester, UpdateBadge badge, {bool hc = false}) async {
      await tester.pumpWidget(
        MediaQuery(
          data: MediaQueryData(highContrast: hc),
          child: MaterialApp(
            locale: const Locale('vi'),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            home: Scaffold(
              body: Center(child: UpdateBadgeIcon(badge: badge)),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets('k = 0 ⇒ không huy hiệu', (tester) async {
      await pumpBadge(tester, fakeGate(behind: 0).badge);
      expect(find.byType(Image), findsNothing);
    });

    testWidgets('k = 1 ⇒ vàng + nhãn trợ năng', (tester) async {
      await pumpBadge(tester, fakeGate(behind: 1).badge);
      expect(find.byKey(const ValueKey('update-badge-warning')), findsOneWidget);
      expect(find.byTooltip('Có phiên bản mới - cần cập nhật'), findsOneWidget);
      final img = tester.widget<Image>(find.byType(Image));
      expect((img.image as AssetImage).assetName, 'assets/update-badge/badge-update-warning-24.png');
    });

    testWidgets('k ≥ 2 ⇒ đỏ + nhãn trợ năng', (tester) async {
      await pumpBadge(tester, fakeGate(behind: 3).badge);
      expect(find.byKey(const ValueKey('update-badge-critical')), findsOneWidget);
      expect(find.byTooltip('Đã cũ nhiều phiên bản - cần cập nhật ngay'), findsOneWidget);
    });

    testWidgets('tương phản cao ⇒ bản -hc', (tester) async {
      await pumpBadge(tester, UpdateBadge.critical, hc: true);
      final img = tester.widget<Image>(find.byType(Image));
      expect((img.image as AssetImage).assetName, 'assets/update-badge/badge-update-critical-hc-24.png');
    });

    test('tài sản huy hiệu có đủ trong assets/', () {
      for (final level in ['warning', 'critical']) {
        for (final hc in ['', '-hc']) {
          for (final px in [24, 48]) {
            expect(File('assets/update-badge/badge-update-$level$hc-$px.png').existsSync(), isTrue);
          }
        }
      }
    });

    testWidgets('Cài đặt ▸ Giới thiệu: huy hiệu cạnh số phiên bản', (tester) async {
      final p = FakePlatform();
      // Huy hiệu không khoá (giả lập để thấy màn Cài đặt): thực tế k ≥ 1 luôn đi cùng modal khoá.
      p.updates.cachedResult = const UpdateGateDto(
        locked: false,
        updateUrl: '',
        behind: 1,
        badge: UpdateBadge.warning,
        fresh: false,
      );
      await pumpApp(tester, platform: p, size: const Size(1366, 2400));
      await tester.tap(find.text('Cài đặt').last);
      await tester.pumpAndSettle();
      expect(find.text('Phiên bản $appVersion'), findsOneWidget);
      expect(find.byKey(const ValueKey('update-badge-warning')), findsOneWidget);
    });
  });

  group('huy hiệu hệ điều hành - overlay thanh tác vụ Windows (mục 2.6)', () {
    const viWarn = 'Có phiên bản mới - cần cập nhật';

    testWidgets('k = 0 ⇒ gỡ huy hiệu (mức none, không nhãn)', (tester) async {
      final p = FakePlatform();
      p.updates.cachedResult = fakeGate(behind: 0);
      await pumpApp(tester, platform: p);
      expect(p.systemBadge.last, (UpdateBadge.none, ''));
    });

    testWidgets('k = 1 ⇒ vàng + nhãn trợ năng vi', (tester) async {
      final p = await _pumpLocked(tester, behind: 1);
      expect(p.systemBadge.last, (UpdateBadge.warning, viWarn));
    });

    testWidgets('k ≥ 2 ⇒ đỏ + nhãn trợ năng vi', (tester) async {
      final p = await _pumpLocked(tester, behind: 3);
      expect(p.systemBadge.last, (UpdateBadge.critical, 'Đã cũ nhiều phiên bản - cần cập nhật ngay'));
    });

    testWidgets('lượt kiểm mới cho k = 0 (đã cập nhật) ⇒ gỡ ngay', (tester) async {
      final p = FakePlatform();
      p.updates
        ..cachedResult = fakeGate(behind: 1)
        ..checkResult = fakeGate(behind: 0);
      await pumpApp(tester, platform: p);
      expect(p.systemBadge.calls.first, (UpdateBadge.warning, viWarn));
      expect(p.systemBadge.last, (UpdateBadge.none, ''));
    });

    test('kênh tmylink/update_badge: tham số đúng, chỉ gửi khi đổi, lỗi kênh không ném', () async {
      TestWidgetsFlutterBinding.ensureInitialized();
      const channel = MethodChannel('tmylink/update_badge');
      final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      final sent = <Object?>[];
      messenger.setMockMethodCallHandler(channel, (call) async {
        expect(call.method, 'set');
        sent.add(call.arguments);
        return null;
      });
      addTearDown(() => messenger.setMockMethodCallHandler(channel, null));
      final badge = ChannelSystemBadge();
      await badge.show(UpdateBadge.warning, viWarn);
      await badge.show(UpdateBadge.warning, viWarn);
      await badge.show(UpdateBadge.none, 'bỏ qua');
      expect(sent, [
        {'level': 'warning', 'label': viWarn},
        {'level': 'none', 'label': ''},
      ]);

      messenger.setMockMethodCallHandler(channel, null);
      await expectLater(ChannelSystemBadge().show(UpdateBadge.critical, 'x'), completes);
    });

    test('runner Windows: biểu tượng đã ghép + overlay bộ chung có đủ, khai trong Runner.rc', () {
      const dir = 'windows/runner/resources/update-badge';
      final rc = File('windows/runner/Runner.rc').readAsStringSync();
      for (final level in ['warning', 'critical']) {
        for (final hc in ['', '-hc']) {
          final app = File('$dir/tmylink-$level$hc.ico');
          final overlay = File('$dir/badge-update-$level$hc.ico');
          expect(app.existsSync(), isTrue, reason: app.path);
          expect(rc, contains('update-badge\\\\tmylink-$level$hc.ico'));
          expect(rc, contains('update-badge\\\\badge-update-$level$hc.ico'));
          // Overlay dùng NGUYÊN tệp của bộ chung (không tự vẽ) - chạy lại site/scripts/brand-assets.mjs (gốc repo) sau khi sync bộ quy ước.
          final chung = File('../../.standards/templates/update-badge/ico/badge-update-$level$hc.ico');
          expect(overlay.readAsBytesSync(), chung.readAsBytesSync(), reason: overlay.path);
          for (final px in [16, 20, 24, 32, 48, 64, 128, 256]) {
            expect(File('$dir/tmylink-$level$hc-$px.png').existsSync(), isTrue);
          }
        }
      }
    });
  });
}
