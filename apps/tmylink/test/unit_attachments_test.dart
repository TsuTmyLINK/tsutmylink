// Tệp đính kèm ở chế độ Đơn vị (TT6 mốc C): quyền thêm/xoá đúng `quyen.json`, thêm ⇒ chờ gửi, bị từ chối ⇒ thử lại/bỏ, mở và thôi tải,
// xoá xếp đúng lệnh, tệp bị bỏ vì mất quyền được báo, thu hồi ⇒ dọn bản tạm.

import 'dart:async';
import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/data/directory_repository.dart' show ApiError;
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';
import 'package:tmylink/src/services/attachment_files.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';
import 'unit_fakes.dart';

const _fileId = '01900000-0000-7000-8000-0000000003f1';

Map<String, Object?> _file() => {
  'id': _fileId,
  'ten': 'Kế hoạch.pdf',
  'mime': 'application/pdf',
  'co': 2048,
  'nguoi_tai_len': unitAccounts['van_thu'],
  'tai_len_luc': unitFakeNow.subtract(const Duration(hours: 1)).millisecondsSinceEpoch,
};

/// Mở ngăn chi tiết văn bản 1 (quá hạn, bộ phận địa chính, công chức chủ trì).
Future<(FakeUnitEngine, FakePlatform)> _pump(
  WidgetTester tester, {
  String role = 'van_thu',
  Map<String, Object?>? file,
  void Function(FakeUnitEngine e)? before,
}) async {
  final u = unitPlatform(role: role);
  final old = u.engine.recordList.firstWhere((r) => r.id == unitDocId(1));
  if (file != null) {
    u.engine.put('van_ban', old.id, old.version, {
      ...unitDocData(old),
      'tep': [file],
    }, notify: false);
  }
  before?.call(u.engine);
  await pumpApp(
    tester,
    platform: u.platform,
    prefs: {'theme': 'light', 'unit.mode_on': true},
    size: const Size(1366, 1400),
  );
  u.engine.emit(UnitEventKind.online);
  await tester.pumpAndSettle();
  await tester.tap(find.byIcon(Icons.folder_shared_outlined).first);
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
  await tester.pumpAndSettle();
  return (u.engine, u.platform);
}

Finder _key(String k) => find.byKey(ValueKey(k));

Future<void> _tap(WidgetTester tester, Finder f) async {
  await tester.ensureVisible(f);
  await tester.tap(f);
  await tester.pumpAndSettle();
}

void main() {
  group('quyền (quyen.json them_tep, xoa_tep)', () {
    UnitPerson person(String role, {String? dept, String id = 'toi'}) => UnitPerson.from(
      UnitItem(kind: 'tai_khoan', id: id, version: 1, data: {'ho_ten': 'A', 'vai_tro': role, 'bo_phan': ?dept}),
    );
    UnitDoc doc(Map<String, Object?> d) => UnitDoc(UnitItem(kind: 'van_ban', id: 'vb', version: 1, data: d));

    test('thêm: người xử lý, bộ phận liên quan, văn thư; người ngoài và quản trị thì không', () {
      final d = doc({'nguoi_chu_tri': 'toi', 'bo_phan_chu_tri': unitDeptLand});
      expect(UnitPermissions.canAddFile(person('cong_chuc'), d), isTrue);
      expect(UnitPermissions.canAddFile(person('cong_chuc', id: 'khac', dept: unitDeptLand), d), isFalse);
      expect(UnitPermissions.canAddFile(person('truong_bo_phan', dept: unitDeptLand), d), isTrue);
      expect(UnitPermissions.canAddFile(person('truong_bo_phan', dept: unitDeptCulture), d), isFalse);
      expect(UnitPermissions.canAddFile(person('van_thu'), d), isTrue);
      expect(UnitPermissions.canAddFile(person('quan_tri'), d), isFalse);
      expect(UnitPermissions.canAddFile(person('van_thu'), doc({'xoa_luc': 1})), isFalse, reason: 'trong thùng rác');
    });

    test('xoá: công chức và trưởng bộ phận chỉ tệp mình tải lên, trong 24 giờ', () {
      final d = doc({'nguoi_chu_tri': 'toi', 'bo_phan_chu_tri': unitDeptLand});
      bool can(String role, String uploader, Duration age) => UnitPermissions.canDeleteFile(
        person(role, dept: unitDeptLand),
        d,
        uploader: uploader,
        uploadedAtMs: unitFakeNow.subtract(age).millisecondsSinceEpoch,
        now: unitFakeNow,
      );
      for (final role in ['cong_chuc', 'truong_bo_phan']) {
        expect(can(role, 'toi', const Duration(hours: 23)), isTrue, reason: role);
        expect(can(role, 'toi', const Duration(hours: 25)), isFalse, reason: role);
        expect(can(role, 'khac', const Duration(hours: 1)), isFalse, reason: role);
      }
      expect(can('van_thu', 'khac', const Duration(days: 90)), isTrue);
      expect(can('quan_tri', 'toi', Duration.zero), isFalse);
    });
  });

  testWidgets('đính kèm: nhắc văn bản mật một lần, tệp vào hàng chờ gửi, danh sách hiện kẹp giấy và "Chưa gửi"', (
    tester,
  ) async {
    final (e, p) = await _pump(tester);
    p.attachmentFiles.next = [PickedAttachment('Tờ trình.pdf', Uint8List(2048))];
    await _tap(tester, _key('unit-file-add'));
    expect(find.textContaining('Không đính kèm văn bản mật'), findsOneWidget);
    expect(e.outgoing, isEmpty, reason: 'chưa đồng ý thì chưa làm gì');
    await _tap(tester, _key('unit-file-warn-continue'));
    expect(e.outgoing.single.name, 'Tờ trình.pdf');
    expect(e.outgoing.single.document, unitDocId(1));
    expect(_key('unit-file-out-tep-1'), findsOneWidget);
    expect(find.textContaining('Chờ gửi'), findsOneWidget);
    expect(find.textContaining('1 chưa gửi'), findsOneWidget);
    expect(
      find.descendant(of: _key('unit-doc-${unitDocId(1)}'), matching: find.byIcon(Icons.attach_file)),
      findsOneWidget,
    );
    p.attachmentFiles.next = [PickedAttachment('Phụ lục.pdf', Uint8List(10))];
    await _tap(tester, _key('unit-file-add'));
    expect(e.outgoing, hasLength(2), reason: 'lần hai không hỏi lại');
  });

  testWidgets('tệp lõi từ chối (có macro) ⇒ báo lý do, không vào hàng gửi', (tester) async {
    final (e, p) = await _pump(tester);
    e.addFileError = const ApiError(code: 'attachment.active_content', detail: '');
    p.attachmentFiles.next = [PickedAttachment('x.docx', Uint8List(10))];
    await _tap(tester, _key('unit-file-add'));
    await _tap(tester, _key('unit-file-warn-continue'));
    expect(find.byType(SnackBar), findsOneWidget);
    expect(e.outgoing, isEmpty);
  });

  testWidgets('tệp máy chủ từ chối ⇒ dải cảnh báo, lý do dễ hiểu; thử lại đổi mã tệp vẫn hiện đúng; bỏ thì mất', (
    tester,
  ) async {
    final (e, _) = await _pump(
      tester,
      before: (e) => e.outgoing.add(
        UnitPendingFile(
          id: 't1',
          document: unitDocId(1),
          name: 'Biên bản.pdf',
          size: 1024,
          sha256: '',
          code: 'vuot_tran_tep',
        ),
      ),
    );
    expect(_key('unit-alert'), findsOneWidget);
    expect(find.textContaining('Đã hết chỗ cho tệp'), findsOneWidget);
    await _tap(tester, _key('unit-file-retry-t1'));
    expect(_key('unit-file-out-t1'), findsNothing);
    expect(_key('unit-file-out-t1-lai'), findsOneWidget);
    expect(_key('unit-alert'), findsNothing);
    await _tap(tester, _key('unit-file-drop-t1-lai'));
    expect(e.outgoing, hasLength(1), reason: 'tệp chờ gửi có thể là bản duy nhất ⇒ hỏi lại');
    await _tap(tester, find.descendant(of: find.byType(AlertDialog), matching: find.byType(FilledButton)));
    expect(e.outgoing, isEmpty);
    expect(_key('unit-file-out-t1-lai'), findsNothing);
  });

  testWidgets('mở tệp ⇒ bản tạm; lưu ra máy; thôi tải thì không mở và không báo lỗi', (tester) async {
    final (e, p) = await _pump(tester, file: _file());
    await _tap(tester, _key('unit-file-open-$_fileId'));
    expect(p.attachmentFiles.opened.single.$1, 'Kế hoạch.pdf');
    expect(find.textContaining('Có sẵn trên máy'), findsOneWidget);
    await _tap(tester, _key('unit-file-menu-$_fileId'));
    await _tap(tester, _key('unit-file-save'));
    expect(p.tableFiles.saved.single.$1, 'Kế hoạch.pdf');
    e.openGate = Completer<void>();
    await tester.tap(_key('unit-file-open-$_fileId'));
    await tester.pump();
    await tester.tap(find.byTooltip('Thôi tải'));
    await tester.pumpAndSettle();
    expect(e.cancels, 1);
    expect(p.attachmentFiles.opened, hasLength(1));
    expect(find.byType(SnackBar), findsNothing);
  });

  testWidgets('đóng ngăn chi tiết khi đang tải ⇒ thôi tải, tệp không bật lên sau đó', (tester) async {
    final (e, p) = await _pump(tester, file: _file());
    e.openGate = Completer<void>();
    await tester.tap(_key('unit-file-open-$_fileId'));
    await tester.pump();
    await tester.tap(_key('unit-doc-${unitDocId(2)}'));
    await tester.pumpAndSettle();
    expect(e.cancels, 1);
    expect(p.attachmentFiles.opened, isEmpty);
  });

  testWidgets('app khoá trong lúc tải ⇒ không ghi bản rõ, không mở tệp sau màn khoá', (tester) async {
    final (e, p) = await _pump(tester, file: _file());
    final lock = AppScope.of(tester.element(_key('unit-files'))).lock;
    await lock.setPin('1357');
    final gate = e.openGate = Completer<void>();
    await tester.tap(_key('unit-file-open-$_fileId'));
    await tester.pump();
    lock.lock();
    await tester.pump();
    gate.complete();
    await tester.pumpAndSettle();
    expect(lock.locked, isTrue);
    expect(p.attachmentFiles.opened, isEmpty);
  });

  testWidgets('bấm "Thôi tải" mà lõi chưa kịp huỷ ⇒ kết quả tới sau cũng không mở', (tester) async {
    final (e, p) = await _pump(tester, file: _file());
    final gate = e.openGate = Completer<void>();
    await tester.tap(_key('unit-file-open-$_fileId'));
    await tester.pump();
    e.openGate = null;
    await tester.tap(find.byTooltip('Thôi tải'));
    gate.complete();
    await tester.pumpAndSettle();
    expect(p.attachmentFiles.opened, isEmpty);
  });

  test('lượt chọn quá số tệp hoặc quá tổng cỡ bị từ chối trước khi đọc nội dung', () {
    Matcher code(String c) => throwsA(isA<ApiError>().having((e) => e.code, 'code', c));
    checkAttachmentsTotal(List.filled(20, 1));
    expect(() => checkAttachmentsTotal(List.filled(21, 1)), code('attachment.too_many'));
    expect(() => checkAttachmentsTotal(List.filled(4, 30 * 1024 * 1024)), code('attachment.document_full'));
  });

  test('dọn trọn trong lúc đang ghi bản tạm ⇒ bản vừa ghi bị xoá, không mở; đuôi lạ không bao giờ được ghi', () async {
    final tmp = await Directory.systemTemp.createTemp('tmylink-thu');
    addTearDown(() => tmp.delete(recursive: true));
    final files = SystemAttachmentFiles(tempDir: () async => tmp);
    final open = files.open('a.pdf', 'application/pdf', Uint8List(10));
    await files.purge();
    await open; // Còn mở tệp thì ném `open.failed` (test không có app mở).
    final con = tmp.listSync(recursive: true).whereType<File>();
    expect(con, isEmpty);
    await expectLater(
      files.open('a.pdf.hta', 'application/pdf', Uint8List(10)),
      throwsA(isA<ApiError>().having((e) => e.code, 'code', 'attachment.bad_type')),
    );
    expect(tmp.listSync(recursive: true).whereType<File>(), isEmpty);
  });

  testWidgets('văn thư xoá tệp ⇒ lệnh xoa_tep theo mã tệp, không base_version; văn bản "Chưa gửi"', (tester) async {
    final (e, _) = await _pump(tester, file: _file());
    await _tap(tester, _key('unit-file-menu-$_fileId'));
    await _tap(tester, _key('unit-file-delete'));
    await _tap(tester, find.descendant(of: find.byType(AlertDialog), matching: find.byType(FilledButton)));
    final c = e.pendingList.single;
    expect((c.action, c.id, c.baseVersion, c.dataJson), ('xoa_tep', _fileId, null, '{}'));
    expect(find.textContaining('Đang chờ xoá'), findsOneWidget);
    expect(find.descendant(of: _key('unit-doc-${unitDocId(1)}'), matching: find.text('Chưa gửi')), findsOneWidget);
  });

  testWidgets('công chức: thấy tệp của người khác nhưng không có nút xoá', (tester) async {
    await _pump(tester, role: 'cong_chuc', file: _file());
    await _tap(tester, _key('unit-file-menu-$_fileId'));
    expect(_key('unit-file-save'), findsOneWidget);
    expect(_key('unit-file-delete'), findsNothing);
  });

  testWidgets('tệp chưa gửi bị bỏ vì mất quyền ⇒ dải cảnh báo tới khi bấm "Đã hiểu"', (tester) async {
    final (e, _) = await _pump(tester);
    e.emit(UnitEventKind.dataChanged, filesDropped: 2);
    await tester.pumpAndSettle();
    expect(find.textContaining('2 tệp chưa gửi đã bị bỏ'), findsOneWidget);
    await _tap(tester, find.text('Đã hiểu'));
    expect(_key('unit-alert'), findsNothing);
  });

  testWidgets('thu hồi ⇒ dọn bản tạm đã giải mã', (tester) async {
    final (e, p) = await _pump(tester, file: _file());
    final before = p.attachmentFiles.purges;
    e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await tester.pumpAndSettle();
    expect(p.attachmentFiles.purges, greaterThan(before));
  });

  testWidgets('Android: kênh chọn tệp báo quá lớn ⇒ attachment.too_large; huỷ ⇒ rỗng', (tester) async {
    const ch = MethodChannel('thu/tep');
    final m = tester.binding.defaultBinaryMessenger;
    m.setMockMethodCallHandler(ch, (_) async => throw PlatformException(code: 'too_large', message: 'x.pdf'));
    await expectLater(
      SystemAttachmentFiles.pickStreamed(ch),
      throwsA(isA<ApiError>().having((e) => e.code, 'code', 'attachment.too_large')),
    );
    m.setMockMethodCallHandler(ch, (_) async => null);
    expect(await SystemAttachmentFiles.pickStreamed(ch), isEmpty);
    m.setMockMethodCallHandler(ch, null);
  });
}
