// "Đưa văn bản lên đơn vị" (TT7 mốc A): xếp loại, dữ liệu lệnh tạo, gửi rồi gửi lại không trùng, tệp đính kèm, vai trò.

import 'dart:convert';
import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations_vi.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/data/directory_repository.dart' show ApiError;
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/data/memory_documents.dart';
import 'package:tmylink/src/features/unit_work/unit_upload.dart';

import 'support.dart';
import 'unit_fakes.dart';

String _id(int n) => '01900000-0000-7000-8000-0000000009${n.toString().padLeft(2, '0')}';
Finder _key(String k) => find.byKey(ValueKey(k));

List<DocumentDto> _docs() => [
  fakeDoc(
    _id(1),
    number: '01/BC-A',
    summary: 'Đang làm',
    issued: '2026-11-20',
    due: '2026-12-10',
    assignee: 'Lê Văn Thử',
  ),
  fakeDoc(_id(2), number: '02/BC-A', summary: 'Đã làm xong', issued: '2026-11-19', status: DocStatus.done),
  fakeDoc(_id(3), number: ' 01/bc - a', summary: 'Nhập lặp', issued: '2026-11-20'),
  fakeDoc(_id(4), number: '04/MẬT', summary: 'Không được gửi', issued: '2026-11-18'),
];

Future<(FakeUnitEngine, MemoryDocumentRepository)> _pump(
  WidgetTester tester, {
  String role = 'van_thu',
  List<DocumentDto>? docs,
  void Function(FakeUnitEngine e)? before,
}) async {
  final u = unitPlatform(role: role);
  before?.call(u.engine);
  final local = u.platform.docs;
  for (final d in local.all) {
    await local.delete(d.id);
  }
  local.addAll(docs ?? _docs());
  await pumpApp(
    tester,
    platform: u.platform,
    prefs: {'theme': 'light', 'unit.mode_on': true},
    size: const Size(1366, 1400),
  );
  u.engine.emit(UnitEventKind.online);
  await tester.pumpAndSettle();
  await tester.tap(find.text('Cài đặt').last);
  await tester.pumpAndSettle();
  await tester.scrollUntilVisible(_key('unit-upload-entry'), 300, scrollable: find.byType(Scrollable).last);
  await tester.ensureVisible(_key('unit-upload-entry'));
  await tester.pumpAndSettle();
  await tester.tap(_key('unit-upload-entry'));
  await tester.pumpAndSettle();
  return (u.engine, local);
}

bool? _checked(WidgetTester tester, int n) => tester.widget<CheckboxListTile>(_key('upload-${_id(n)}')).value;
bool _enabled(WidgetTester tester, int n) =>
    tester.widget<CheckboxListTile>(_key('upload-${_id(n)}')).onChanged != null;

Future<void> _send(WidgetTester tester) async {
  await tester.tap(_key('upload-send'));
  await tester.pumpAndSettle();
  await tester.tap(_key('upload-confirm'));
  await tester.pumpAndSettle();
}

Future<void> _sendFiles(WidgetTester tester) async {
  await tester.tap(_key('upload-files-send'));
  await tester.pumpAndSettle();
  await tester.tap(_key('upload-files-confirm'));
  await tester.pumpAndSettle();
}

/// Máy chủ nhận mọi lệnh tạo đang chờ.
void _accept(FakeUnitEngine e) {
  for (final c in List.of(e.pendingList)) {
    e.put('van_ban', c.id!, 1, (jsonDecode(c.dataJson) as Map).cast<String, Object?>(), notify: false);
  }
  e.pendingList.clear();
  e.emit(UnitEventKind.dataChanged);
}

void main() {
  test('đưa trên 2.500 văn bản một lần ⇒ hộp xác nhận báo trước là gửi trong nhiều ngày', () {
    final l = AppLocalizationsVi();
    expect(uploadConfirmBody(l, 'Xã A', uploadSlowFrom), l.upConfirmBody('Xã A'));
    expect(uploadConfirmBody(l, 'Xã A', uploadSlowFrom + 1), endsWith(l.upConfirmSlow));
  });

  final l = AppLocalizationsVi();

  test('dữ liệu lệnh tạo: trường sổ đúng tên, thông tin chữ tự do vào ghi chú sổ, không tự giao việc', () {
    final (d, clipped) = uploadData(l, _docs().first);
    expect(clipped, isFalse);
    expect(d['chieu'], 'den');
    expect(d['so_ky_hieu'], '01/BC-A');
    expect(d['ngay_ban_hanh'], '2026-11-20');
    expect(d['do_khan'], 0);
    expect(d['ghi_chu_so'], 'Bộ phận: Văn phòng (giả)\nNgười xử lý: Lê Văn Thử\nHạn xử lý: 10/12/2026');
    expect(d.keys, isNot(contains('han_xu_ly')));
    expect(d.containsKey('ngay_den'), isFalse, reason: 'trường trống không gửi');
  });

  test('trích yếu quá trần: cắt theo điểm mã, có báo', () {
    final (d, clipped) = uploadData(l, fakeDoc(_id(1), summary: '😀' * 2500));
    expect(clipped, isTrue);
    expect((d['trich_yeu']! as String).runes.length, 2000);
    expect(uploadData(l, fakeDoc(_id(1), summary: '😀' * 2000)).$2, isFalse);
  });

  test('khoá trùng: bỏ khoảng trắng, hoa thường, dấu; thiếu số hoặc ngày thì không kết luận', () {
    String? k(String n, String? d, {bool incoming = true}) => uploadKey(incoming: incoming, number: n, issuedOn: d);
    expect(k('01/QĐ-UBND', '2026-11-20'), k(' 01/qđ - ubnd', '2026-11-20'));
    expect(k('01/A', '2026-11-20'), isNot(k('01/A', '2026-11-21')));
    expect(k('01/A', '2026-11-20'), isNot(k('01/A', '2026-11-20', incoming: false)));
    expect(k('', '2026-11-20'), isNull);
    expect(k('01/A', null), isNull);
  });

  testWidgets('chọn sẵn việc đang làm; đã xong và nghi trùng để người dùng chọn; nghi mật khoá hẳn', (tester) async {
    final (e, _) = await _pump(tester);
    expect([for (var i = 1; i <= 4; i++) _checked(tester, i)], [true, false, false, false]);
    expect([for (var i = 1; i <= 4; i++) _enabled(tester, i)], [true, true, true, false]);
    await tester.tap(_key('upload-all'));
    await tester.pumpAndSettle();
    expect([for (var i = 1; i <= 4; i++) _checked(tester, i)], [true, true, false, false]);
    await _send(tester);
    expect(e.pendingList.map((c) => (c.action, c.id)), [('tao_van_ban', _id(1)), ('tao_van_ban', _id(2))]);
    expect(e.pendingList.every((c) => c.baseVersion == null), isTrue);
  });

  testWidgets('gửi xong không gửi lại được; máy chủ nhận rồi thì gửi tệp còn thiếu, đúng một lần', (tester) async {
    final (e, local) = await _pump(tester);
    await local.addAttachment(_id(1), 'a.pdf', Uint8List(10));
    await local.addAttachment(_id(1), 'b.pdf', Uint8List(20));
    expect(_key('upload-files'), findsNothing, reason: 'máy chủ chưa có văn bản');
    await _send(tester);
    expect(_enabled(tester, 1), isFalse);
    expect(find.text('Chờ gửi'), findsOneWidget);
    expect(_key('upload-files'), findsNothing);
    _accept(e);
    await tester.pumpAndSettle();
    expect(find.text('Đã có trên đơn vị'), findsOneWidget);
    expect(find.text('2 tệp đính kèm của 1 văn bản chưa lên đơn vị'), findsOneWidget);
    // Một tệp máy chủ đã có sẵn.
    e.outgoing.add(
      UnitPendingFile(id: 'san', document: _id(1), name: 'ten-khac.pdf', size: 10, sha256: fakeDigest(Uint8List(10))),
    );
    e.emit(UnitEventKind.dataChanged);
    await tester.pumpAndSettle();
    await _sendFiles(tester);
    expect([for (final f in e.outgoing) f.name], ['ten-khac.pdf', 'b.pdf']);
    expect(_key('upload-files'), findsNothing);
    expect(local.all, hasLength(4), reason: 'bản trên máy giữ nguyên');
    expect(local.files, hasLength(2));
  });

  testWidgets('hàng gửi đầy: báo số tệp còn lại, bấm lại được', (tester) async {
    final (e, local) = await _pump(tester);
    await local.addAttachment(_id(1), 'a.pdf', Uint8List(10));
    await _send(tester);
    _accept(e);
    await tester.pumpAndSettle();
    e.addFileError = const ApiError(code: 'attachment.quota', detail: '');
    await _sendFiles(tester);
    expect(find.textContaining('Còn 1 tệp chưa gửi được'), findsOneWidget);
    expect(tester.widget<OutlinedButton>(_key('upload-files-send')).onPressed, isNotNull);
  });

  testWidgets('đơn vị đã có văn bản cùng số và ngày ⇒ nghi trùng, không chọn sẵn', (tester) async {
    final (e, _) = await _pump(
      tester,
      role: 'lanh_dao',
      before: (e) => e.put('van_ban', unitDocId(50), 3, {
        'chieu': 'den',
        'so_ky_hieu': '07/BC',
        'ngay_ban_hanh': '2026-11-20',
        'trich_yeu': 'Đã có ở đơn vị',
      }, notify: false),
      docs: [
        fakeDoc(_id(1), number: '07/bc', issued: '2026-11-20'),
        fakeDoc(_id(5), number: '07/bc', issued: '2026-11-01'),
      ],
    );
    expect([_checked(tester, 1), _checked(tester, 5)], [false, true]);
    expect(find.text('Có thể trùng: đơn vị đã có văn bản cùng số và ngày'), findsOneWidget);
    await _send(tester);
    expect(e.pendingList.single.id, _id(5));
  });

  testWidgets('dấu hiệu mật nằm ở phần bị cắt hoặc ở tên tệp ⇒ vẫn khoá', (tester) async {
    final (e, local) = await _pump(
      tester,
      docs: [
        fakeDoc(_id(1), summary: '${'chữ ' * 600}Độ mật: MẬT'),
        fakeDoc(_id(2), summary: 'Có tệp', issued: '2026-11-20'),
      ],
    );
    expect(_enabled(tester, 1), isFalse);
    expect(_enabled(tester, 2), isTrue);
    // Dữ liệu cũ/nhập từ nơi khác có thể mang tên tệp mà bộ kiểm nay chặn: đặt thẳng vào kho giả.
    final a = await local.addAttachment(_id(2), 'a.pdf', Uint8List(1));
    local.files[0] = AttachmentContent(
      meta: AttachmentDto(
        id: a.id,
        documentId: a.documentId,
        name: 'Tờ trình MẬT.pdf',
        mime: a.mime,
        size: a.size,
        sha256: a.sha256,
        createdMs: a.createdMs,
      ),
      data: Uint8List(1),
    );
    e.emit(UnitEventKind.dataChanged);
    await tester.pumpAndSettle();
    expect(_enabled(tester, 2), isFalse);
    expect(tester.widget<FilledButton>(_key('upload-send')).onPressed, isNull);
  });

  testWidgets('gửi tệp: thấy tên, bỏ chọn được; cùng tên cùng cỡ khác nội dung vẫn được mời gửi', (tester) async {
    final (e, local) = await _pump(tester);
    await local.addAttachment(_id(1), 'quet.pdf', Uint8List.fromList([1, 2, 3]));
    await local.addAttachment(_id(1), 'quet.pdf', Uint8List.fromList([4, 5, 6]));
    final rieng = await local.addAttachment(_id(1), 'rieng.pdf', Uint8List(7));
    await _send(tester);
    _accept(e);
    await tester.pumpAndSettle();
    await tester.tap(_key('upload-files-send'));
    await tester.pumpAndSettle();
    expect(find.text('quet.pdf'), findsNWidgets(2));
    expect(find.textContaining('Không đính kèm văn bản mật'), findsOneWidget);
    expect(e.outgoing, isEmpty, reason: 'chưa xác nhận thì chưa tệp nào rời máy');
    await tester.tap(_key('upload-file-${rieng.id}'));
    await tester.pumpAndSettle();
    await tester.tap(_key('upload-files-confirm'));
    await tester.pumpAndSettle();
    expect([for (final f in e.outgoing) f.name], ['quet.pdf', 'quet.pdf']);
    // Danh sách tính lại xong mới bấm được tiếp ⇒ chỉ còn tệp đã bỏ chọn.
    expect(find.text('1 tệp đính kèm của 1 văn bản chưa lên đơn vị'), findsOneWidget);
  });

  testWidgets('văn bản đã lên đơn vị rồi mới ghi dấu hiệu mật ở máy ⇒ tệp của nó không được mời gửi, có báo', (
    tester,
  ) async {
    final (e, local) = await _pump(tester);
    await local.addAttachment(_id(1), 'a.pdf', Uint8List(3));
    await _send(tester);
    _accept(e);
    await tester.pumpAndSettle();
    expect(_key('upload-files'), findsOneWidget);
    final i = local.all.indexWhere((d) => d.id == _id(1));
    expect(i, isNonNegative);
    await local.delete(_id(1));
    local.addAll([fakeDoc(_id(1), number: '01/BC-A', summary: 'Độ mật: MẬT', issued: '2026-11-20')]);
    await local.addAttachment(_id(1), 'a.pdf', Uint8List(3));
    e.emit(UnitEventKind.dataChanged);
    await tester.pumpAndSettle();
    expect(_key('upload-files'), findsNothing);
    expect(_key('upload-files-blocked'), findsOneWidget);
    expect(e.outgoing, isEmpty);
  });

  testWidgets('máy chủ từ chối lệnh tạo ⇒ nói lý do, không chọn sẵn; gửi lại thì bỏ lệnh hỏng cũ', (tester) async {
    final (e, _) = await _pump(
      tester,
      before: (e) => e.failedList.add(
        UnitFailedCommand(
          command: UnitCommand(key: 'cu', action: 'tao_van_ban', id: _id(1), dataJson: '{}'),
          code: 'du_lieu_sai',
          atMs: 1,
        ),
      ),
    );
    expect(_checked(tester, 1), isFalse);
    expect(find.textContaining('ngoài phạm vi bạn được xem'), findsOneWidget);
    await tester.tap(_key('upload-${_id(1)}'));
    await tester.pumpAndSettle();
    await _send(tester);
    expect(e.pendingList.single.id, _id(1));
    expect(e.failedList, isEmpty);
  });

  testWidgets('từng bị từ chối mà còn trùng số và ngày với văn bản đơn vị ⇒ hiện cả hai lời báo', (tester) async {
    await _pump(
      tester,
      before: (e) {
        e.put('van_ban', unitDocId(50), 3, {
          'chieu': 'den',
          'so_ky_hieu': '01/BC-A',
          'ngay_ban_hanh': '2026-11-20',
          'trich_yeu': 'Đã có ở đơn vị',
        }, notify: false);
        e.failedList.add(
          UnitFailedCommand(
            command: UnitCommand(key: 'cu', action: 'tao_van_ban', id: _id(1), dataJson: '{}'),
            code: 'du_lieu_sai',
            atMs: 1,
          ),
        );
      },
      docs: [fakeDoc(_id(1), number: '01/BC-A', issued: '2026-11-20')],
    );
    expect(find.textContaining('ngoài phạm vi bạn được xem'), findsOneWidget);
    expect(find.text('Có thể trùng: đơn vị đã có văn bản cùng số và ngày'), findsOneWidget);
  });

  testWidgets('đơn vị dừng khi hộp chọn tệp đang mở ⇒ không tệp nào rời máy, báo đúng số còn lại', (tester) async {
    final (e, local) = await _pump(tester);
    await local.addAttachment(_id(1), 'quet.pdf', Uint8List.fromList([1, 2, 3]));
    await _send(tester);
    _accept(e);
    await tester.pumpAndSettle();
    await tester.tap(_key('upload-files-send'));
    await tester.pumpAndSettle();
    e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await tester.pumpAndSettle();
    await tester.tap(_key('upload-files-confirm'));
    await tester.pumpAndSettle();
    expect(e.outgoing, isEmpty);
    expect(find.textContaining('Đã xếp 0 tệp. Còn 1 tệp chưa gửi được'), findsOneWidget);
  });

  test('ngày ngoài khoảng máy chủ nhận ⇒ vào ghi chú, không làm hỏng lệnh', () {
    final (d, _) = uploadData(l, fakeDoc(_id(1), issued: '2926-11-20'));
    expect(d.containsKey('ngay_ban_hanh'), isFalse);
    expect(d['ghi_chu_so'], contains('Ngày ban hành: 20/11/2926'));
  });

  // Công chức không thấy lối vào (`my_systems_test.dart`); quyền bị rút lúc trang đang mở thì trang tự đổi.
  testWidgets('mất quyền nhập sổ khi đang mở trang ⇒ chỉ còn lời giải thích', (tester) async {
    final (e, _) = await _pump(tester);
    expect(_key('upload-send'), findsOneWidget);
    e.put('tai_khoan', unitAccounts['van_thu']!, 2, {
      'ho_ten': 'Văn Thư Giả',
      'chuc_vu': 'Công chức',
      'bo_phan': unitDeptOffice,
      'vai_tro': 'cong_chuc',
      'trang_thai': 'hoat_dong',
    });
    await tester.pumpAndSettle();
    expect(find.text('Chỉ văn thư và lãnh đạo được nhập văn bản vào sổ đơn vị.'), findsOneWidget);
    expect(_key('upload-send'), findsNothing);
  });

  testWidgets('thu hồi khi đang mở trang ⇒ không còn nút gửi', (tester) async {
    final (e, _) = await _pump(tester);
    e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await tester.pumpAndSettle();
    expect(_key('upload-send'), findsNothing);
    expect(find.textContaining('đang dừng trên máy này'), findsOneWidget);
  });
}
