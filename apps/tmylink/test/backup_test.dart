import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/bridge/generated/api/error.dart';
import 'package:tmylink/src/services/data_backup.dart';
import 'package:tmylink/src/ui/widgets/feedback.dart';

import 'support.dart';

/// Sao lưu giả: mật mã + khuôn `.tsubak` thật được test trong crate Rust (`tmylink-link/tests/backup.rs`).
final class FakeDataBackup implements DataBackup {
  String? exportedWith = 'chưa gọi';
  final restored = <(Uint8List, String?)>[];
  bool encrypted = true;
  Object? restoreError;

  @override
  Future<BackupFile> export({String? password}) async {
    exportedWith = password;
    return BackupFile(bytes: Uint8List.fromList([1, 2, 3]), encrypted: password != null, records: 12, audit: 30);
  }

  @override
  Future<bool> needsPassword(Uint8List bytes) async => encrypted;

  @override
  Future<RestoreResult> restore(Uint8List bytes, {String? password}) async {
    if (restoreError != null) throw restoreError!;
    restored.add((bytes, password));
    return const RestoreResult(applied: 7, skipped: 2);
  }
}

Future<(FakePlatform, FakeDataBackup)> openSettings(WidgetTester tester) async {
  final b = FakeDataBackup();
  final p = FakePlatform()..backup = b;
  await pumpApp(tester, platform: p, size: const Size(1366, 2400));
  await tester.tap(find.text('Cài đặt').last);
  await tester.pumpAndSettle();
  return (p, b);
}

void main() {
  testWidgets('không có lõi sao lưu (web) ⇒ ẩn mục sao lưu', (tester) async {
    await pumpApp(tester, size: const Size(1366, 2400));
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    expect(find.text('Sao lưu dữ liệu'), findsNothing);
  });

  testWidgets('xuất: mã hoá mặc định bật, kiểm độ dài + khớp mật khẩu, lưu tệp .tsubak', (tester) async {
    final (p, b) = await openSettings(tester);
    expect(find.text('Sao lưu dữ liệu'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('backup-export')));
    await tester.pumpAndSettle();
    final sw = tester.widget<SwitchListTile>(find.byKey(const ValueKey('backup-encrypt')));
    expect(sw.value, isTrue);

    await tester.enterText(find.byKey(const ValueKey('backup-password')), 'ngan');
    await tester.enterText(find.byKey(const ValueKey('backup-password-confirm')), 'ngan');
    await tester.tap(find.byKey(const ValueKey('backup-create')));
    await tester.pumpAndSettle();
    expect(find.text('Mật khẩu cần ít nhất 10 ký tự.'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('backup-password')), 'mat-khau-gia-test');
    await tester.enterText(find.byKey(const ValueKey('backup-password-confirm')), 'mat-khau-gia-khac');
    await tester.tap(find.byKey(const ValueKey('backup-create')));
    await tester.pumpAndSettle();
    expect(find.text('Hai lần nhập không khớp.'), findsOneWidget);

    await tester.enterText(find.byKey(const ValueKey('backup-password-confirm')), 'mat-khau-gia-test');
    await tester.tap(find.byKey(const ValueKey('backup-create')));
    await tester.pumpAndSettle();
    expect(b.exportedWith, 'mat-khau-gia-test');
    final (name, mime, bytes) = p.tableFiles.saved.single;
    expect(name, matches(RegExp(r'^tmylink-\d{8}-\d{4}\.tsubak$')));
    expect(mime, 'application/octet-stream');
    expect(bytes, [1, 2, 3]);
    expect(find.text('Đã lưu bản sao lưu (12 bản ghi).'), findsOneWidget);
  });

  testWidgets('xuất không mã hoá phải chủ động tắt và thấy cảnh báo', (tester) async {
    final (_, b) = await openSettings(tester);
    await tester.tap(find.byKey(const ValueKey('backup-export')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('backup-encrypt')));
    await tester.pumpAndSettle();
    expect(find.textContaining('ai có tệp đều đọc được'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('backup-create')));
    await tester.pumpAndSettle();
    expect(b.exportedWith, isNull);
  });

  testWidgets('khôi phục: chọn tệp → mật khẩu → xác nhận → báo kết quả', (tester) async {
    final (p, b) = await openSettings(tester);
    p.tableFiles.nextBackup = Uint8List.fromList([9, 9]);
    await tester.tap(find.byKey(const ValueKey('backup-restore')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('backup-unlock')), 'mat-khau-gia-test');
    await tester.tap(find.byKey(const ValueKey('backup-unlock-ok')));
    await tester.pumpAndSettle();
    expect(find.text('Khôi phục dữ liệu?'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, 'Khôi phục'));
    await tester.pumpAndSettle();
    expect(b.restored.single.$2, 'mat-khau-gia-test');
    expect(find.text('Đã khôi phục 7 bản ghi, giữ nguyên 2 bản ghi trên máy.'), findsOneWidget);
  });

  testWidgets('khôi phục: huỷ xác nhận thì không ghi; lỗi sai mật khẩu báo rõ', (tester) async {
    final (p, b) = await openSettings(tester);
    b.encrypted = false;
    p.tableFiles.nextBackup = Uint8List.fromList([9]);
    await tester.tap(find.byKey(const ValueKey('backup-restore')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Huỷ').last);
    await tester.pumpAndSettle();
    expect(b.restored, isEmpty);

    b.restoreError = const ApiError(code: 'backup.wrong_password', detail: 'giả');
    await tester.tap(find.byKey(const ValueKey('backup-restore')));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Khôi phục'));
    await tester.pumpAndSettle();
    expect(find.text('Mật khẩu không đúng.'), findsOneWidget);
  });

  test('mọi mã lỗi backup.* có câu riêng', () async {
    for (final locale in const [Locale('vi')]) {
      final l = await AppLocalizations.delegate.load(locale);
      for (final code in const [
        'backup.not_tsubak',
        'backup.newer_format',
        'backup.schema_newer',
        'backup.schema_older',
        'backup.wrong_app',
        'backup.too_large',
        'backup.damaged',
        'backup.wrong_password',
        'backup.weak_password',
        'sync.clock_drift',
      ]) {
        expect(describeErrorCode(l, code), isNot(l.errorUnknown), reason: '$locale $code');
      }
    }
  });
}
