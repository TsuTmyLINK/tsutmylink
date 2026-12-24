// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/services/app_updater.dart';

import 'backup_test.dart' show FakeDataBackup;
import 'support.dart';

/// Cập nhật một chạm phía giao diện (DP-0003 M3, `APP_INTEGRITY.md` mục 2.7, ADR-0011 mục 4). Năm ca kiểm gói (a)-(e) ở
/// lõi Rust (`integrity/update.rs`, `integrity/install.rs`); ở đây: tiến trình + **Huỷ**, lỗi ⇒ **Thử lại** + **Tải thủ
/// công**, cài ⇒ lưu màn hình + thoát, mở lại đúng màn hình.

Finder _key(String k) => find.byKey(ValueKey(k));

final _pkg = UpdatePackage(
  version: '26.12.1501',
  asset: 'tsutmylink_26.12.1501_windows-x64-setup.exe',
  size: BigInt.from(20 * 1024 * 1024),
  sha256: 'ab',
);

Future<FakePlatform> _pumpLocked(WidgetTester tester, {Map<String, Object> prefs = const {}}) async {
  final p = FakePlatform()..backup = FakeDataBackup();
  p.updates.cachedResult = fakeGate(behind: 1);
  await pumpApp(tester, platform: p, prefs: prefs, size: const Size(1366, 900));
  return p;
}

void main() {
  testWidgets('bấm Cập nhật ngay ⇒ tải trong modal: phần trăm + dung lượng, không mở trình duyệt', (tester) async {
    final p = await _pumpLocked(tester);
    await tester.tap(_key('update-now'));
    await tester.pump();
    expect(p.updater.downloads, ['26.12.1501']);
    expect(p.urls.opened, isEmpty, reason: 'mục 2.7: MUST NOT mở trình duyệt');

    p.updater.events!.add(const UpdateProgressEvent(5 * 1024 * 1024, 20 * 1024 * 1024));
    await tester.pump();
    expect(_key('update-progress'), findsOneWidget);
    expect(find.text('Đang tải bản cập nhật: 25% (5,0 MB / 20,0 MB)'), findsOneWidget);
    expect(_key('update-cancel'), findsOneWidget);
    expect(_key('update-now'), findsNothing);
  });

  testWidgets('(e) Huỷ giữa chừng ⇒ về modal (vẫn khoá), không báo lỗi', (tester) async {
    final p = await _pumpLocked(tester);
    await tester.tap(_key('update-now'));
    await tester.pump();
    p.updater.events!.add(const UpdateProgressEvent(1024, 20 * 1024 * 1024));
    await tester.pump();
    await tester.tap(_key('update-cancel'));
    await tester.pump();
    expect(p.updater.cancels, 1);
    expect(_key('update-lock'), findsOneWidget);
    expect(_key('update-now'), findsOneWidget);
    expect(_key('update-error'), findsNothing);
    expect(p.updater.installed, isEmpty);
  });

  testWidgets('(b)(c)(d) kiểm sai ⇒ một câu + Thử lại + Tải thủ công; Thử lại tải lại', (tester) async {
    final p = await _pumpLocked(tester);
    await tester.tap(_key('update-now'));
    await tester.pump();
    p.updater.events!.addError(const UpdateFailure('update.hash_mismatch'));
    await tester.pump();
    expect(find.text('Bản cập nhật tải về không qua được bước kiểm tra an toàn nên chưa được cài.'), findsOneWidget);
    expect(find.text('Thử lại'), findsOneWidget);
    expect(find.text('Tải thủ công'), findsOneWidget);
    expect(p.updater.installed, isEmpty, reason: 'không chạy gói kiểm sai');

    await tester.tap(_key('update-manual'));
    await tester.pumpAndSettle();
    await tester.tap(_key('external-open'));
    await tester.pumpAndSettle();
    expect(p.urls.opened, hasLength(1), reason: 'Tải thủ công mở trang Release');

    await tester.tap(_key('update-retry'));
    await tester.pump();
    expect(p.updater.downloads, hasLength(2));
    expect(_key('update-progress'), findsOneWidget);
  });

  testWidgets('lỗi mạng ⇒ câu riêng', (tester) async {
    final p = await _pumpLocked(tester);
    await tester.tap(_key('update-now'));
    await tester.pump();
    p.updater.events!.addError(const UpdateFailure('update.network'));
    await tester.pump();
    expect(find.text('Không tải được bản cập nhật - hãy kiểm tra kết nối mạng rồi thử lại.'), findsOneWidget);
    expect(find.text('Thử lại'), findsOneWidget);
    expect(find.text('Tải thủ công'), findsOneWidget);
  });

  testWidgets('(a) gói hợp lệ ⇒ lưu màn hình, chạy bộ cài, thoát app', (tester) async {
    final p = await _pumpLocked(tester);
    final tray = p.tray = FakeTray();
    await tester.tap(_key('update-now'));
    await tester.pump();
    p.updater.events!.add(UpdateProgressEvent(_pkgSize, _pkgSize, _pkg));
    await tester.pump();
    await tester.pump();
    expect(p.updater.installed, [_pkg]);
    expect(p.updater.quits, 1);
    expect(tray.calls, contains('remove'), reason: 'không để lại biểu tượng khay chết');
    expect(p.urls.opened, isEmpty);
  });

  testWidgets('bộ cài từ chối khi kiểm lại ⇒ dọn tệp tạm, báo lỗi, bản đang chạy giữ nguyên', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.installError = const UpdateFailure('update.io');
    await tester.tap(_key('update-now'));
    await tester.pump();
    p.updater.events!.add(UpdateProgressEvent(_pkgSize, _pkgSize, _pkg));
    await tester.pump();
    await tester.pump();
    expect(p.updater.quits, 0);
    expect(p.updater.cleans, 1);
    expect(find.text('Không ghi được tệp cập nhật - ổ đĩa có thể đã đầy hoặc tệp đang bị khoá.'), findsOneWidget);
  });

  testWidgets('Scoop ⇒ không tải, chạy scoop update rồi thoát', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.scoop;
    await tester.tap(_key('update-now'));
    await tester.pump();
    await tester.pump();
    expect(p.updater.downloads, isEmpty);
    expect(p.updater.installed, [null]);
    expect(p.updater.quits, 1);
  });

  testWidgets('Android APK ⇒ tải trong modal rồi giao PackageInstaller; từ chối ở màn hệ điều hành ⇒ về modal', (
    tester,
  ) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.apk;
    p.updater.installError = const UpdateFailure('update.cancelled');
    await tester.tap(_key('update-now'));
    await tester.pump();
    expect(p.updater.downloads, hasLength(1));
    p.updater.events!.add(UpdateProgressEvent(_pkgSize, _pkgSize, _pkg));
    await tester.pump();
    await tester.pump();
    expect(p.updater.installed, [_pkg]);
    expect(find.byKey(const ValueKey('update-retry')), findsNothing);
    expect(find.byKey(const ValueKey('update-now')), findsOneWidget);
  });

  testWidgets('Android đang cài ⇒ câu không hứa chắc tự mở lại (Android 15+ chặn, LO-0041)', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.apk;
    await tester.tap(_key('update-now'));
    await tester.pump();
    p.updater.events!.add(UpdateProgressEvent(_pkgSize, _pkgSize, _pkg));
    await tester.pump();
    await tester.pump();
    expect(
      find.text('Đang cài đặt. Nếu ứng dụng không tự mở lại, hãy chạm vào thông báo hoặc biểu tượng ứng dụng.'),
      findsOneWidget,
    );
  });

  testWidgets('Android chưa cho phép cài ứng dụng ⇒ câu hướng dẫn + Thử lại', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.apk;
    p.updater.installError = const UpdateFailure('update.permission');
    await tester.tap(_key('update-now'));
    await tester.pump();
    p.updater.events!.add(UpdateProgressEvent(_pkgSize, _pkgSize, _pkg));
    await tester.pump();
    await tester.pump();
    expect(find.text('Cần cho phép Tsu Tmy LINK cài ứng dụng (màn cài đặt vừa mở) rồi bấm Thử lại.'), findsOneWidget);
  });

  testWidgets('Play ⇒ không tải, mở In-App Updates; cửa hàng chưa có bản ⇒ câu riêng', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.play;
    p.updater.installError = const UpdateFailure('update.store_pending');
    await tester.tap(_key('update-now'));
    await tester.pump();
    await tester.pump();
    expect(p.updater.downloads, isEmpty);
    expect(p.updater.installed, [null]);
    expect(find.text('Cửa hàng chưa có bản mới - thường chỉ chậm vài giờ, hãy thử lại sau.'), findsOneWidget);
  });

  testWidgets('không cài tại chỗ được (Store/Android/bản dựng) ⇒ mở trang tải', (tester) async {
    final p = await _pumpLocked(tester);
    p.updater.route = UpdateRoute.manual;
    await tester.tap(_key('update-now'));
    await tester.pumpAndSettle();
    expect(p.updater.downloads, isEmpty);
    await tester.tap(_key('external-open'));
    await tester.pumpAndSettle();
    expect(p.urls.opened, hasLength(1));
  });

  testWidgets('(a) mở lại sau cập nhật ⇒ đúng thẻ đã lưu, đọc một lần', (tester) async {
    final (_, s) = await pumpApp(tester, prefs: {'update.resume_tab': 2}, size: const Size(1366, 900));
    final rail = tester.widget<NavigationRail>(find.byType(NavigationRail));
    expect(rail.selectedIndex, 2);
    expect(s.takeResumeTab(), isNull, reason: 'đã xoá sau lần đọc đầu');
  });
}

const _pkgSize = 20 * 1024 * 1024;
