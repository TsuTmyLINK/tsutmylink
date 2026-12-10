// Modal xác nhận trước mọi lối ra ngoài app + danh sách trắng URL ghim (bộ quy ước `PRODUCT_POLICY.md` v7.0.0 mục 3.9,
// ADR-0030; mẫu `UNG_HO_VA_MO_NGOAI_APP.md` mục 3 điểm 9) và liên kết danh bạ (ADR-0014).
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/app_version.dart';
import 'package:tmylink/src/features/external/open_external.dart';
import 'package:tmylink/src/services/link_policy.dart';
import 'package:tmylink/src/services/url_opener.dart';

import 'support.dart';

Finder _key(String k) => find.byKey(ValueKey(k));

/// Một nút gọi [openExternal] với [url].
Future<FakeUrlOpener> _pumpHost(WidgetTester tester, String url, {List<bool>? rejected}) async {
  final o = FakeUrlOpener();
  await tester.pumpWidget(
    MaterialApp(
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home: Scaffold(
        body: Builder(
          builder: (context) => Center(
            child: ElevatedButton(
              key: const ValueKey('origin'),
              onPressed: () =>
                  openExternal(context, o, url, target: ExternalTarget.support, onRejected: () => rejected?.add(true)),
              child: const Text('đi'),
            ),
          ),
        ),
      ),
    ),
  );
  return o;
}

void main() {
  group('(d) danh sách trắng lối ra của app', () {
    const pass = [
      'https://tsumind.com/ung-ho?app=x',
      'HTTPS://TSUMIND.COM/',
      'https://files.tsumind.com/',
      'https://tsumind.com:443/',
      'https://tsumind.com/a%20b',
      'https://github.com/tsumind-org/tsufiles',
      'https://github.com/TsuTmyLINK/tsutmylink',
      'https://github.com/TsuTmyLINK/tsutmylink/releases/latest',
      'market://details?id=$appPackageId',
      'https://play.google.com/store/apps/details?id=$appPackageId',
      supportUrl,
    ];
    const fail = [
      'http://tsumind.com/',
      'https://tsumind.com.evil.vn/',
      'https://eviltsumind.com/',
      'https://user@tsumind.com/',
      'https://@tsumind.com/',
      'https://:@tsumind.com/',
      'https://tsumind.com:8443/',
      'https://tsumind.com./',
      r'https://tsumind.com\@evil.vn/',
      'https://%74sumind.com/',
      'https://github.com/khac/tsufiles',
      'https://github.com/tsumind-orgx/a',
      // App ở org khác ghim ĐÚNG repo của nó: tiền tố chuỗi con không qua.
      'https://github.com/TsuTmyLINK/tsutmylinkkhac',
      'https://github.com/TsuTmyLINK/khac',
      'https://github.com/tsumind-org/../khac/x',
      'https://github.com/tsumind-org/%2e%2e/khac',
      'https://github.com.evil.vn/tsumind-org/',
      'https://play.google.com/store/apps/details?id=com.khac.app',
      'https://play.google.com/store/apps/details?id=$appPackageId&id=$appPackageId',
      'https://play.google.com/store/apps/details?id=$appPackageId.evil',
      'market://details?id=com.khac.app',
      'market://details?id=$appPackageId&id=com.khac.app',
      // Chưa có mã Store ⇒ mọi đích Microsoft Store trượt.
      'ms-windows-store://pdp/?productid=9NBLGGH4NNS1',
      'https://apps.microsoft.com/detail/9NBLGGH4NNS1',
      'https://xn--tsumnd-x.com/',
      'https://tsumínd.com/',
      'javascript:alert(1)',
      'intent://scan/#Intent;scheme=zxing;end',
      'file:///etc/passwd',
      'data:text/html,x',
      'https://tsumind.com/ x',
      'https://tsumind.com/\nx',
      'market://@details?id=$appPackageId',
      '',
    ];
    for (final u in pass) {
      test('qua: $u', () => expect(allowedAppLink(u), isNotNull));
    }
    for (final u in fail) {
      test('trượt: ${u.replaceAll('\n', r'\n')}', () => expect(allowedAppLink(u), isNull));
    }

    test('mở chuỗi đã tuần tự hoá lại, host chữ thường', () {
      expect(allowedAppLink('HTTPS://TSUMIND.COM/')!.toString(), 'https://tsumind.com/');
    });

    test('đích tải: cửa hàng ⇒ "trang cửa hàng", Release/website ⇒ "trang tải về"', () {
      expect(targetForDownloadUrl('https://github.com/TsuTmyLINK/tsutmylink/releases/latest'), ExternalTarget.download);
      expect(targetForDownloadUrl('https://tmylink.tsumind.com/tai-ve'), ExternalTarget.download);
      expect(targetForDownloadUrl('https://play.google.com/store/apps/details?id=$appPackageId'), ExternalTarget.store);
      expect(targetForDownloadUrl('market://details?id=$appPackageId'), ExternalTarget.store);
    });

    test('URL ủng hộ không kèm tham số nào khác', () {
      expect(supportUrl, 'https://tsumind.com/ung-ho?app=tmylink');
    });

    test('log trượt chỉ có scheme + host, ≤ 100 ký tự', () {
      final line = rejectedLinkLog('https://user:matkhau@evil.vn/duong/dan?so=0912345678');
      expect(line, 'link.rejected scheme=https host=evil.vn');
      expect(rejectedLinkLog('0912345678:abc'), 'link.rejected scheme=? host=');
      expect(rejectedLinkLog('https://${'a' * 300}.vn/').length, lessThanOrEqualTo(100));
    });
  });

  group('liên kết danh bạ (ADR-0014)', () {
    test('qua: hệ thống của đơn vị, cổng riêng', () {
      expect(allowedDirectoryLink('https://dichvucong.gov.vn/p/home'), isNotNull);
      expect(allowedDirectoryLink('https://motcua.example.vn:8443/x?a=1'), isNotNull);
      expect(allowedDirectoryLink('  https://a.example/  ')!.toString(), 'https://a.example/');
    });
    test('qua: chữ Việt ở tham số, mở bản đã mã hoá phần trăm', () {
      final u = allowedDirectoryLink('https://dichvucong.gov.vn/tra-cuu?q=hồ');
      expect(u, isNotNull);
      expect(u!.toString(), isNot(contains('ồ')));
      expect(u.host, 'dichvucong.gov.vn');
    });
    for (final u in [
      'http://a.example/',
      'https://user:pw@a.example/',
      'https://@a.example/',
      'https://a.example./',
      'https://%61.example/',
      r'https://a.example\@evil.vn/',
      'https://xn--80ak6aa92e.com/',
      'https://hệthống.vn/',
      'javascript:alert(1)',
      'intent://x#Intent;end',
      'file:///C:/x',
      'https://a.example:0/',
      'https://a.example:99999/',
      'https://a.example/\u202ex',
    ]) {
      test('trượt: $u', () => expect(allowedDirectoryLink(u), isNull));
    }
  });

  group('modal xác nhận', () {
    testWidgets('(a) bấm lối ra ⇒ modal hiện, chưa mở; focus ở Huỷ', (tester) async {
      final o = await _pumpHost(tester, supportUrl);
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsOneWidget);
      expect(find.text('Mở trang ủng hộ trên tsumind.com?'), findsOneWidget);
      expect(
        find.text(
          'Tsu Tmy LINK sẽ mở trình duyệt của bạn tới địa chỉ dưới đây. Bạn có thể quay lại Tsu Tmy LINK bất cứ lúc nào.',
        ),
        findsOneWidget,
      );
      expect(find.text('Mở trang ủng hộ'), findsOneWidget);
      expect(find.text('Huỷ'), findsOneWidget);
      expect(o.opened, isEmpty);
      final cancel = tester.widget<TextButton>(_key('external-cancel'));
      expect(cancel.autofocus, isTrue);
      expect(find.textContaining('Đừng hỏi lại'), findsNothing);
    });

    testWidgets('(b) Huỷ ⇒ không mở', (tester) async {
      final o = await _pumpHost(tester, supportUrl);
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      await tester.tap(_key('external-cancel'));
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsNothing);
      expect(o.opened, isEmpty);
    });

    testWidgets('(b) Esc ⇒ không mở', (tester) async {
      final o = await _pumpHost(tester, supportUrl);
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsNothing);
      expect(o.opened, isEmpty);
    });

    testWidgets('(b) nút quay lại của hệ điều hành ⇒ không mở', (tester) async {
      final o = await _pumpHost(tester, supportUrl);
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsNothing);
      expect(o.opened, isEmpty);
    });

    testWidgets('(b) chạm ra ngoài modal ⇒ không mở', (tester) async {
      final o = await _pumpHost(tester, supportUrl);
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      await tester.tapAt(const Offset(5, 5));
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsNothing);
      expect(o.opened, isEmpty);
    });

    testWidgets('(b) Enter khi focus ở Huỷ ⇒ không mở', (tester) async {
      final o = await _pumpHost(tester, supportUrl);
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      await tester.sendKeyEvent(LogicalKeyboardKey.enter);
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsNothing);
      expect(o.opened, isEmpty);
    });

    testWidgets('(c) Mở ⇒ gọi mở đúng một lần với URL đã tuần tự hoá lại', (tester) async {
      final o = await _pumpHost(tester, 'HTTPS://TSUMIND.COM/ung-ho?app=tmylink');
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      await tester.tap(_key('external-open'));
      await tester.pumpAndSettle();
      expect(o.opened, ['https://tsumind.com/ung-ho?app=tmylink']);
      expect(o.kinds, [LaunchKind.external]);
    });

    testWidgets('URL trượt danh sách trắng ⇒ không hiện modal, không mở, báo nơi gọi', (tester) async {
      final rejected = <bool>[];
      final o = await _pumpHost(tester, 'https://tsumind.com.evil.vn/', rejected: rejected);
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsNothing);
      expect(o.opened, isEmpty);
      expect(rejected, [true]);
    });

    testWidgets('scheme cửa hàng ⇒ mô tả nêu tên cửa hàng', (tester) async {
      await _pumpHost(tester, 'market://details?id=$appPackageId');
      await tester.tap(_key('origin'));
      await tester.pumpAndSettle();
      expect(find.text('Mở trang ủng hộ trên Google Play?'), findsOneWidget);
      expect(find.textContaining('sẽ mở Google Play tới địa chỉ'), findsOneWidget);
    });
  });

  group('nút Ủng hộ', () {
    test('hằng dựng supportEnabled cùng điều kiện với supportEnabledFor', () {
      expect(supportEnabled, supportEnabledFor(appChannel));
    });

    test('(e) bản dựng play/appstore không có nút', () {
      expect(supportEnabledFor('play'), isFalse);
      expect(supportEnabledFor('appstore'), isFalse);
      expect(supportEnabledFor('github'), isTrue);
      expect(supportEnabledFor('msstore'), isTrue);
    });

    testWidgets('Cài đặt > Giới thiệu: modal nguyên văn ⇒ Mở trang ủng hộ ⇒ modal xác nhận ⇒ mở', (tester) async {
      final (p, _) = await pumpApp(tester, size: const Size(1366, 900));
      await tester.tap(find.text('Cài đặt').first);
      await tester.pumpAndSettle();
      await tester.ensureVisible(_key('support-button'));
      await tester.pumpAndSettle();
      expect(find.text('Ủng hộ'), findsOneWidget);
      await tester.tap(_key('support-button'));
      await tester.pumpAndSettle();
      expect(find.text('Ủng hộ tính năng mới'), findsOneWidget);
      expect(
        find.text(
          'Tsu Tmy LINK được tác giả xây dựng từ nhu cầu thực tế hằng ngày và phát hành miễn phí, không quảng cáo, '
          'không thu thập dữ liệu.',
        ),
        findsOneWidget,
      );
      expect(
        find.text(
          'Nếu Tsu Tmy LINK có ích với bạn, khoản ủng hộ giúp tác giả có thêm thời gian phát triển tính năng mới cho '
          'Tsu Tmy LINK. Ủng hộ là tự nguyện và không mở khoá gì thêm: mọi tính năng vẫn miễn phí cho tất cả mọi người.',
        ),
        findsOneWidget,
      );
      expect(find.text('Kênh ủng hộ được công bố duy nhất tại tsumind.com.'), findsOneWidget);
      expect(find.text('Đóng'), findsOneWidget);
      await tester.tap(_key('support-open'));
      await tester.pumpAndSettle();
      expect(p.urls.opened, isEmpty);
      expect(find.text('Mở trang ủng hộ trên tsumind.com?'), findsOneWidget);
      await tester.tap(_key('external-open'));
      await tester.pumpAndSettle();
      expect(p.urls.opened, [supportUrl]);
    });

    testWidgets('Đóng modal ủng hộ ⇒ không mở gì', (tester) async {
      final (p, _) = await pumpApp(tester, size: const Size(1366, 900));
      await tester.tap(find.text('Cài đặt').first);
      await tester.pumpAndSettle();
      await tester.ensureVisible(_key('support-button'));
      await tester.pumpAndSettle();
      await tester.tap(_key('support-button'));
      await tester.pumpAndSettle();
      await tester.tap(_key('support-close'));
      await tester.pumpAndSettle();
      expect(_key('external-dialog'), findsNothing);
      expect(p.urls.opened, isEmpty);
    });
  });
}
