// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bootstrap/platform.dart';
import 'package:tmylink/src/data/directory_repository.dart';
import 'package:tmylink/src/features/directory/command_palette.dart';
import 'package:tmylink/src/services/system_directory.dart';
import 'package:tmylink/src/services/url_opener.dart';

import 'support.dart';

void main() {
  testWidgets('danh bạ hiện nhóm theo thứ tự, mục không nhóm vào "Khác"', (tester) async {
    await pumpApp(tester, size: const Size(1366, 1200));
    expect(find.text('Danh bạ hệ thống'), findsOneWidget);
    for (final g in ['Bộ Mẫu Một', 'Sở Thử Nghiệm', 'Hệ thống SSO tỉnh Mẫu', 'Khác']) {
      expect(find.text(g), findsOneWidget);
    }
    expect(find.text('Đã ghim'), findsNothing);
    expect(tester.getTopLeft(find.text('Bộ Mẫu Một')).dy, lessThan(tester.getTopLeft(find.text('Sở Thử Nghiệm')).dy));
    expect(find.text('Trang tự thêm của tôi'), findsOneWidget);
    expect(find.text('SSO'), findsNWidgets(2));
  });

  testWidgets('chạm thẻ mở hệ thống bằng trình duyệt; lỗi mở báo người dùng', (tester) async {
    final (p, _) = await pumpApp(tester);
    await tester.tap(find.byKey(const ValueKey('open-dvc')));
    await tester.pump();
    expect(p.urls.opened, ['https://dvc.example/']);
    p.urls.ok = false;
    await tester.tap(find.byKey(const ValueKey('open-dvc')));
    await tester.pumpAndSettle();
    expect(find.text('Không mở được trình duyệt cho địa chỉ này.'), findsOneWidget);
  });

  testWidgets('ghim đưa mục lên nhóm "Đã ghim", bỏ ghim thì mất nhóm', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.byKey(const ValueKey('pin-hotich')));
    await tester.pumpAndSettle();
    expect(find.text('Đã ghim'), findsOneWidget);
    expect(find.text('Hộ tịch điện tử (mẫu)'), findsNWidgets(2));
    expect(tester.getTopLeft(find.text('Đã ghim')).dy, lessThan(tester.getTopLeft(find.text('Bộ Mẫu Một')).dy));
    await tester.tap(find.byKey(const ValueKey('pin-hotich')).first);
    await tester.pumpAndSettle();
    expect(find.text('Đã ghim'), findsNothing);
  });

  testWidgets('Ctrl+K: gõ không dấu ra kết quả có dấu, ↓ + Enter mở mục đã chọn', (tester) async {
    final (p, _) = await pumpApp(tester);
    await tester.sendKeyDownEvent(LogicalKeyboardKey.controlLeft);
    await tester.sendKeyEvent(LogicalKeyboardKey.keyK);
    await tester.sendKeyUpEvent(LogicalKeyboardKey.controlLeft);
    await tester.pumpAndSettle();
    expect(find.byType(CommandPalette), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('palette-field')), 'dien tu');
    await tester.pumpAndSettle();
    final names = find.descendant(of: find.byType(CommandPalette), matching: find.byType(ListTile));
    expect(names, findsNWidgets(3));
    await tester.sendKeyEvent(LogicalKeyboardKey.arrowDown);
    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await tester.pumpAndSettle();
    expect(find.byType(CommandPalette), findsNothing);
    expect(p.urls.opened, hasLength(1));
    expect(p.urls.opened.single, isNot('https://motcua.example/'));
  });

  testWidgets('bảng lệnh: không khớp thì báo, Esc đóng', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.byKey(const ValueKey('open-palette')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('palette-field')), 'zzzz');
    await tester.pumpAndSettle();
    expect(find.text('Không có hệ thống nào khớp.'), findsOneWidget);
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pumpAndSettle();
    expect(find.byType(CommandPalette), findsNothing);
  });

  testWidgets('nhập gói lần đầu: phải gõ đúng vân tay mới cài được', (tester) async {
    final (p, _) = await pumpApp(tester);
    p.packPicker.next = 'goi-moi'.codeUnits;
    await tapPackImport(tester);
    await tester.pumpAndSettle();
    expect(find.text('Cài gói cấu hình mới'), findsOneWidget);
    expect(find.text(fakeFingerprint), findsOneWidget);
    expect(find.textContaining('moi.example'), findsOneWidget);
    FilledButton install() => tester.widget<FilledButton>(find.byKey(const ValueKey('pack-install')));
    expect(install().onPressed, isNull);
    await tester.enterText(find.byKey(const ValueKey('pack-fingerprint-field')), 'A1B2-0000');
    await tester.pump();
    expect(install().onPressed, isNull);
    expect(find.textContaining('Chưa khớp vân tay'), findsOneWidget);
    await tester.enterText(
      find.byKey(const ValueKey('pack-fingerprint-field')),
      fakeFingerprint.toLowerCase().replaceAll('-', ' '),
    );
    await tester.pump();
    expect(install().onPressed, isNotNull);
    await tester.tap(find.byKey(const ValueKey('pack-install')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Đã cài gói'), findsOneWidget);
    await tester.tap(find.text('Danh bạ').first);
    await tester.pumpAndSettle();
    expect(find.text('Nhóm gói mới'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('Hệ thống mới (mẫu)'), 200, scrollable: find.byType(Scrollable).last);
    expect(find.text('Hệ thống mới (mẫu)'), findsOneWidget);
  });

  testWidgets('nhập gói: cập nhật không cần vân tay, bản y hệt chỉ báo, gói hỏng báo lỗi rõ', (tester) async {
    final (p, _) = await pumpApp(tester);
    p.packPicker.next = 'goi-cap-nhat'.codeUnits;
    await tapPackImport(tester);
    await tester.pumpAndSettle();
    expect(find.text('Cập nhật gói cấu hình'), findsOneWidget);
    expect(find.textContaining('3 → 4', findRichText: true), findsOneWidget);
    expect(find.byKey(const ValueKey('pack-fingerprint-field')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('pack-install')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Đã cài gói'), findsOneWidget);

    p.packPicker.next = 'goi-y-het'.codeUnits;
    await tapPackImport(tester);
    await tester.pumpAndSettle();
    expect(find.textContaining('đã được cài, không có gì mới'), findsOneWidget);

    p.packPicker.next = 'rac'.codeUnits;
    await tapPackImport(tester);
    await tester.pumpAndSettle();
    expect(find.text('Tệp không phải gói cấu hình hợp lệ.'), findsOneWidget);

    p.packPicker.error = const ApiError(code: 'pack.too_large', detail: '');
    await tapPackImport(tester);
    await tester.pumpAndSettle();
    expect(find.textContaining('Tệp quá lớn'), findsOneWidget);

    // Huỷ chọn tệp: không có hộp thoại nào.
    p.packPicker
      ..error = null
      ..next = null;
    await tapPackImport(tester);
    await tester.pumpAndSettle();
    expect(find.byType(AlertDialog), findsNothing);
  });

  testWidgets('danh bạ trống: chỉ mời kiểm tra lại, nhập gói ở Cài đặt; cài xong hiện danh bạ', (tester) async {
    final p = FakePlatform(repo: sampleRepository(empty: true));
    p.systemDirectory.checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unchanged);
    await pumpApp(tester, platform: p);
    expect(find.text('Danh bạ đang trống'), findsOneWidget);
    expect(find.text('Nhập gói cấu hình'), findsNothing);
    expect(find.widgetWithText(FilledButton, 'Kiểm tra lại'), findsOneWidget);
    p.packPicker.next = 'goi-moi'.codeUnits;
    await tapPackImport(tester);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('pack-fingerprint-field')), fakeFingerprint);
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('pack-install')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Danh bạ').first);
    await tester.pumpAndSettle();
    expect(find.text('Danh bạ đang trống'), findsNothing);
    expect(find.text('Hệ thống mới (mẫu)'), findsOneWidget);
  });

  testWidgets('danh bạ trống: bấm Kiểm tra lại gọi đúng một lượt và luôn có phản hồi', (tester) async {
    final p = FakePlatform(repo: sampleRepository(empty: true));
    p.systemDirectory.checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unreachable);
    await pumpApp(tester, platform: p);
    final before = p.systemDirectory.checks;
    await tester.tap(find.text('Kiểm tra lại'));
    await tester.pumpAndSettle();
    expect(p.systemDirectory.checks, before + 1);
    expect(find.textContaining('Không kết nối được máy chủ danh bạ'), findsOneWidget);
    p.systemDirectory.checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unchanged);
    await tester.tap(find.text('Kiểm tra lại'));
    await tester.pumpAndSettle();
    expect(find.textContaining('chưa có danh bạ mới'), findsOneWidget);
  });

  testWidgets('có danh bạ hệ thống: hiện ngày phát; lâu không kiểm được thì cảnh báo, kiểm được thì hết', (
    tester,
  ) async {
    final p = FakePlatform();
    p.systemDirectory
      ..held = const SystemDirectoryDto(number: 3, issuedAt: '2020-01-02T05:00:00Z', groups: [], entries: [])
      ..checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unreachable);
    await pumpApp(tester, platform: p);
    expect(find.textContaining('chưa kiểm được danh bạ mới'), findsOneWidget);
    p.systemDirectory.checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unchanged);
    await tester.tap(find.byKey(const ValueKey('directory-stale-check')));
    await tester.pumpAndSettle();
    expect(find.textContaining('chưa kiểm được danh bạ mới'), findsNothing);
    await tester.scrollUntilVisible(
      find.text('Danh bạ hệ thống phát hành ngày 02/01/2020.'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Danh bạ hệ thống phát hành ngày 02/01/2020.'), findsOneWidget);
  });

  testWidgets('danh bạ trống ở bản dựng không có nguồn: không có nút vô dụng, chỉ lối nhập gói', (tester) async {
    await pumpApp(tester, platform: FakePlatform(repo: sampleRepository(empty: true)));
    expect(find.text('Kiểm tra lại'), findsNothing);
    expect(find.textContaining('Nhập gói cấu hình của đơn vị ở Cài đặt'), findsOneWidget);
  });

  testWidgets('màn Danh bạ không còn nút nhập gói (QT4 mục 4)', (tester) async {
    await pumpApp(tester);
    expect(find.text('Nhập gói cấu hình'), findsNothing);
  });

  testWidgets('cài đặt: gỡ gói xoá hệ thống của gói, không còn mục chọn ngôn ngữ (ADR-0021)', (tester) async {
    final p = FakePlatform(repo: sampleRepository(empty: true));
    await pumpApp(tester, platform: p);
    await p.repo.installPack('goi-moi'.codeUnits, confirmFingerprint: fakeFingerprint);
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    // Danh sách gói tải lại khi có thay đổi.
    await tester.tap(find.text('Danh bạ'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    expect(find.text('Chưa cài gói nào.'), findsOneWidget);

    expect(find.text('Ngôn ngữ'), findsNothing);
    expect(find.text('English'), findsNothing);
  });

  testWidgets('cài đặt: danh sách gói + gỡ gói có xác nhận', (tester) async {
    final p = FakePlatform(repo: sampleRepository(empty: true));
    await p.repo.installPack('goi-moi'.codeUnits, confirmFingerprint: fakeFingerprint);
    await pumpApp(tester, platform: p);
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    expect(find.text('UBND xã Mẫu Thử'), findsOneWidget);
    expect(find.textContaining(fakeFingerprint), findsOneWidget);
    // Mục Giám sát truy cập (P6) đẩy danh sách gói xuống dưới - cuộn tới trước khi bấm.
    await tester.ensureVisible(find.byTooltip('Gỡ gói của UBND xã Mẫu Thử'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Gỡ gói của UBND xã Mẫu Thử'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Gỡ gói'));
    await tester.pumpAndSettle();
    expect(find.text('Chưa cài gói nào.'), findsOneWidget);
    await tester.tap(find.text('Danh bạ'));
    await tester.pumpAndSettle();
    expect(find.text('Danh bạ đang trống'), findsOneWidget);
  });

  testWidgets('mất khoá CSDL: báo rõ, tạo kho mới phải xác nhận', (tester) async {
    final p = FakePlatform()..result = const DirectoryKeyMissing();
    await pumpApp(tester, platform: p);
    expect(find.text('Không mở được dữ liệu'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Tạo kho mới'));
    await tester.pumpAndSettle();
    expect(find.text('Tạo kho dữ liệu mới?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Tạo kho mới').last);
    await tester.pumpAndSettle();
    expect(p.resets, 1);
    expect(find.text('Danh bạ hệ thống'), findsOneWidget);
  });

  testWidgets('lỗi mở kho khác: hiện thông báo đã dịch, thử lại được', (tester) async {
    final p = FakePlatform()..result = const DirectoryFailed(ApiError(code: 'db.schema_too_new', detail: ''));
    await pumpApp(tester, platform: p);
    expect(find.textContaining('phiên bản app mới hơn'), findsOneWidget);
    p.result = null;
    await tester.tap(find.text('Thử lại'));
    await tester.pumpAndSettle();
    expect(find.text('Danh bạ hệ thống'), findsOneWidget);
  });

  testWidgets('điều hướng thích ứng: thanh dưới < 600, ngăn trái có nhãn >= 1024', (tester) async {
    await pumpApp(tester, size: const Size(360, 780));
    expect(find.byType(NavigationBar), findsOneWidget);
    expect(find.byType(NavigationRail), findsNothing);
    await pumpApp(tester, size: const Size(800, 1024));
    expect(tester.widget<NavigationRail>(find.byType(NavigationRail)).extended, isFalse);
    await pumpApp(tester, size: const Size(1366, 768));
    expect(tester.widget<NavigationRail>(find.byType(NavigationRail)).extended, isTrue);
  });

  test('liên kết danh bạ: chặn địa chỉ không phải https hoặc có thông tin đăng nhập', () async {
    final o = FakeUrlOpener();
    expect(await openDirectoryLink(o, 'http://a.example/'), isFalse);
    expect(await openDirectoryLink(o, 'https://user:pw@a.example/'), isFalse);
    expect(await openDirectoryLink(o, 'javascript:alert(1)'), isFalse);
    expect(await openDirectoryLink(o, 'https://a.example/x'), isTrue);
    expect(o.opened, ['https://a.example/x']);
    expect(o.kinds, [LaunchKind.directory]);
  });

  test('so vân tay bỏ gạch, khoảng trắng, hoa thường; rỗng không khớp', () {
    expect(fingerprintMatches(fakeFingerprint, fakeFingerprint.toLowerCase()), isTrue);
    expect(fingerprintMatches(fakeFingerprint, fakeFingerprint.replaceAll('-', '  ')), isTrue);
    expect(fingerprintMatches(fakeFingerprint, ''), isFalse);
    expect(fingerprintMatches(fakeFingerprint, fakeFingerprint.substring(0, 20)), isFalse);
  });

  test('bảng lệnh giới hạn kết quả', () => expect(paletteLimit, lessThanOrEqualTo(50)));
}
