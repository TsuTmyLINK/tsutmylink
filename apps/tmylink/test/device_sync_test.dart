import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/bootstrap/platform.dart';
import 'package:tmylink/src/bridge/generated/api/error.dart';
import 'package:tmylink/src/services/device_sync.dart';
import 'package:tmylink/src/ui/widgets/feedback.dart';

import 'support.dart';

/// Đồng bộ giả: `open()` ném lỗi theo hàng đợi (mở thật cần thư viện Rust); đếm số lần xoá danh sách đã ghép.
final class _FakeSync implements DeviceSync {
  _FakeSync(this.errors);
  final List<String> errors;
  int opens = 0;
  int resets = 0;

  @override
  Future<LinkHandle> open() async {
    opens++;
    throw ApiError(code: errors.isEmpty ? 'link.no_network' : errors.removeAt(0), detail: 'giả');
  }

  @override
  Future<void> resetPairings() async => resets++;

  @override
  Future<void> setDiscoveryActive(bool on) async {}

  @override
  bool get canScanQr => false;

  @override
  bool get asksFirewall => false;
}

void main() {
  test('vân tay rút gọn 4 nhóm để đối chiếu bằng mắt', () {
    expect(shortFingerprint('ab12cd34ef567890${'0' * 48}'), 'AB12 CD34 EF56 7890');
    expect(shortFingerprint('AB1'), '');
  });

  test('mọi mã lỗi link.* người dùng có thể gặp đều có câu riêng', () async {
    for (final locale in const [Locale('vi')]) {
      final l = await AppLocalizations.delegate.load(locale);
      for (final code in const [
        'link.bad_qr',
        'link.public_address',
        'link.expired',
        'link.no_network',
        'link.network',
        'link.timeout',
        'link.tls',
        'link.locked',
        'link.rejected',
        'link.schema_mismatch',
        'link.clock_skew',
        'link.bad_address',
        'link.identity',
        'link.corrupt',
        'link.storage_key',
        'link.storage_key_required',
      ]) {
        expect(describeErrorCode(l, code), isNot(l.errorUnknown), reason: '$locale $code');
      }
    }
  });

  group('kho đồng bộ mồ côi (HD-0020)', () {
    late Directory tmp;
    setUp(() => tmp = Directory.systemTemp.createTempSync('tmylink-link-'));
    tearDown(() {
      if (tmp.existsSync()) tmp.deleteSync(recursive: true);
    });

    test('mất khoá + kho đã mã hoá ⇒ xoá thư mục để tạo kho mới', () async {
      final dir = Directory('${tmp.path}/tsulink')..createSync();
      File('${dir.path}/$linkVaultMarker').writeAsStringSync('{}');
      File('${dir.path}/docs.bin').writeAsStringSync('x');
      expect(await dropOrphanLinkVault(dir.path), isTrue);
      expect(dir.existsSync(), isFalse);
    });

    test('thư mục rõ của bản cũ (chưa có vault.json) giữ nguyên để tsulink tự chuyển', () async {
      final dir = Directory('${tmp.path}/tsulink')..createSync();
      File('${dir.path}/devices.json').writeAsStringSync('[]');
      expect(await dropOrphanLinkVault(dir.path), isFalse);
      expect(File('${dir.path}/devices.json').existsSync(), isTrue);
      expect(await dropOrphanLinkVault('${tmp.path}/chua-co'), isFalse);
    });
  });

  Future<_FakeSync> openSyncPage(WidgetTester tester, List<String> errors) async {
    final p = FakePlatform();
    final sync = _FakeSync(errors);
    p.result = DirectoryReady(p.repo, p.docs, sync: sync);
    await pumpApp(tester, platform: p);
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    final entry = find.widgetWithIcon(ListTile, Icons.devices);
    await tester.ensureVisible(entry);
    await tester.pumpAndSettle();
    await tester.tap(entry);
    await tester.pumpAndSettle();
    return sync;
  }

  testWidgets('khoá kho không khớp ⇒ xoá danh sách đã ghép có xác nhận rồi mở lại', (tester) async {
    final sync = await openSyncPage(tester, ['link.storage_key']);
    expect(sync.opens, 1);
    final reset = find.widgetWithText(OutlinedButton, 'Xoá danh sách thiết bị đã ghép');
    expect(reset, findsOneWidget);

    // Huỷ ⇒ không xoá gì.
    await tester.tap(reset);
    await tester.pumpAndSettle();
    expect(find.text('Xoá danh sách thiết bị đã ghép đôi?'), findsOneWidget);
    await tester.tap(find.text('Huỷ').last);
    await tester.pumpAndSettle();
    expect(sync.resets, 0);

    await tester.tap(reset);
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Xoá danh sách thiết bị đã ghép'));
    await tester.pumpAndSettle();
    expect(sync.resets, 1);
    expect(sync.opens, 2, reason: 'xoá xong mở lại kho đồng bộ');
    // Lỗi khác (mạng) không hiện nút xoá.
    expect(reset, findsNothing);
  });

  testWidgets('lỗi mạng khi mở ⇒ không có nút xoá danh sách đã ghép', (tester) async {
    await openSyncPage(tester, ['link.no_network']);
    expect(find.widgetWithText(OutlinedButton, 'Xoá danh sách thiết bị đã ghép'), findsNothing);
  });
}
