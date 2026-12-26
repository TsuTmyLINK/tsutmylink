// VB1 (ADR-0023): xoá + hoàn tác, thùng rác, thao tác trên nhiều văn bản.

import 'dart:async';
import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/data/directory_repository.dart' show ApiError;
import 'package:tmylink/src/features/unit_work/unit_bulk.dart' show unitBulkAssignData;
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';
import 'unit_fakes.dart';

Finder _key(String k) => find.byKey(ValueKey(k));
Finder _doc(int n) => _key('unit-doc-${unitDocId(n)}');

Future<FakeUnitEngine> _pump(
  WidgetTester tester, {
  String role = 'van_thu',
  Size size = const Size(1366, 768),
  List<UnitTrashedDoc> trash = const [],
  bool openDocs = true,
}) async {
  final u = unitPlatform(role: role);
  u.engine.trashList = List.of(trash);
  await pumpApp(tester, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true}, size: size);
  u.engine.emit(UnitEventKind.online);
  await tester.pumpAndSettle();
  if (openDocs) {
    await tester.tap(find.byIcon(Icons.folder_shared_outlined).last);
    await tester.pumpAndSettle();
  }
  return u.engine;
}

Future<void> _tap(WidgetTester tester, Finder f) async {
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

UnitTrashedDoc _trashed(int n, {bool canPurge = true, int daysAgo = 2}) => UnitTrashedDoc(
  id: unitDocId(n),
  version: 4,
  incoming: true,
  number: '$n/XOA',
  issuer: 'Sở giả',
  summary: 'Văn bản đã xoá $n',
  deletedAtMs: unitFakeNow.subtract(Duration(days: daysAgo)).millisecondsSinceEpoch,
  deletedBy: unitAccounts['van_thu'],
  canPurge: canPurge,
);

/// Lệnh đầu hàng gửi vừa được máy chủ áp.
void _applyFirst(FakeUnitEngine e) {
  e.pendingList.removeAt(0);
  e.emit(UnitEventKind.dataChanged);
}

UnitDoc _d(Map<String, Object?> data, {List<String> pending = const [], int version = 3}) =>
    UnitDoc(UnitItem(kind: 'van_ban', id: unitDocId(1), version: version, data: data, pendingActions: pending));

void main() {
  testWidgets('xoá từ ngăn chi tiết ⇒ rời danh sách ngay, Hoàn tác xếp lệnh khôi phục SAU lệnh xoá', (tester) async {
    final e = await _pump(tester);
    await _tap(tester, _doc(1));
    await _tap(tester, _key('unit-act-trash'));
    expect(_doc(1), findsNothing);
    expect(_key('unit-detail-${unitDocId(1)}'), findsNothing);
    expect(find.text('Đã chuyển văn bản vào thùng rác.'), findsOneWidget);
    await tester.tap(find.text('Hoàn tác'));
    await tester.pumpAndSettle();
    expect(e.pendingList.map((c) => (c.action, c.id, c.baseVersion, c.dataJson)), [
      ('xoa_van_ban', unitDocId(1), 3, '{}'),
      ('khoi_phuc_van_ban', unitDocId(1), 3, '{}'),
    ]);
    expect(_doc(1), findsOneWidget);
  });

  testWidgets('thanh Hoàn tác tự tắt sau 8 giây', (tester) async {
    await _pump(tester);
    await _tap(tester, _doc(1));
    await _tap(tester, _key('unit-act-trash'));
    await tester.pump(const Duration(seconds: 9));
    await tester.pumpAndSettle();
    expect(find.text('Hoàn tác'), findsNothing);
  });

  testWidgets('điện thoại: xoá từ trang chi tiết ⇒ đóng trang, về danh sách, vẫn hoàn tác được', (tester) async {
    final e = await _pump(tester, size: const Size(360, 800));
    await _tap(tester, _doc(1));
    expect(find.byType(BackButton), findsOneWidget);
    await _tap(tester, _key('unit-act-more'));
    await _tap(tester, _key('unit-act-trash'));
    expect(find.byType(BackButton), findsNothing);
    expect(_doc(1), findsNothing);
    await tester.tap(find.text('Hoàn tác'));
    await tester.pumpAndSettle();
    expect(e.pendingList.map((c) => c.action), ['xoa_van_ban', 'khoi_phuc_van_ban']);
  });

  testWidgets('chọn nhiều: giữ dòng để bắt đầu, xoá cả lô, hoàn tác cả lô', (tester) async {
    final e = await _pump(tester);
    await tester.longPress(_doc(1));
    await tester.pumpAndSettle();
    expect(find.text('Đã chọn 1'), findsOneWidget);
    await _tap(tester, _doc(2));
    expect(find.text('Đã chọn 2'), findsOneWidget);
    await _tap(tester, _key('unit-bulk-trash'));
    expect(e.pendingList.map((c) => c.action), ['xoa_van_ban', 'xoa_van_ban']);
    expect(e.pendingList.map((c) => c.id).toSet(), {unitDocId(1), unitDocId(2)});
    expect(_key('unit-bulk-bar'), findsNothing, reason: 'xong thì thôi chọn');
    expect(find.text('Đã chuyển 2 văn bản vào thùng rác.'), findsOneWidget);
    await tester.tap(find.text('Hoàn tác'));
    await tester.pumpAndSettle();
    expect(e.pendingList.skip(2).map((c) => c.action), ['khoi_phuc_van_ban', 'khoi_phuc_van_ban']);
    expect(_doc(1), findsOneWidget);
    expect(_doc(2), findsOneWidget);
  });

  testWidgets('đổi bộ lọc hoặc ô tìm ⇒ bỏ chọn hết: không thao tác trên văn bản không còn nhìn thấy', (tester) async {
    await _pump(tester);
    await _tap(tester, _key('unit-pick-start'));
    await _tap(tester, _key('unit-pick-all'));
    expect(find.text('Đã chọn 8'), findsOneWidget);
    await tester.enterText(_key('unit-doc-search'), 'đất đai');
    await tester.pumpAndSettle();
    expect(find.text('Đã chọn 0'), findsOneWidget);
    await _tap(tester, _key('unit-pick-all'));
    await _tap(tester, _key('unit-filter-done'));
    expect(find.text('Đã chọn 0'), findsOneWidget);
  });

  testWidgets('hoàn thành nhiều: số trên nút là số văn bản làm được, chỉ gửi cho chúng', (tester) async {
    final e = await _pump(tester, role: 'lanh_dao');
    await _tap(tester, _key('unit-pick-start'));
    await _tap(tester, _key('unit-pick-all'));
    // 7 văn bản đang làm + 1 đã xong.
    expect(find.text('Hoàn thành (7)'), findsOneWidget);
    expect(find.text('Mở lại (1)'), findsOneWidget);
    await _tap(tester, _key('unit-bulk-complete'));
    expect(find.text('Áp dụng cho 7 văn bản.'), findsOneWidget);
    await _tap(tester, _key('unit-dialog-save'));
    expect(e.pendingList, hasLength(7));
    expect(e.pendingList.map((c) => c.id), isNot(contains(unitDocId(7))));
    expect(e.commandData(0), {'trang_thai': 'hoan_thanh', 'ngay_hoan_thanh': '2026-12-02'});
  });

  testWidgets('người khác vừa sửa văn bản đang chọn ⇒ rời lựa chọn, thao tác cả lô không đè lên thay đổi đó', (
    tester,
  ) async {
    final e = await _pump(tester, role: 'lanh_dao');
    await _tap(tester, _key('unit-pick-start'));
    await _tap(tester, _doc(1));
    await _tap(tester, _doc(2));
    final old = e.recordList.firstWhere((r) => r.id == unitDocId(2));
    e.put('van_ban', old.id, old.version + 1, jsonDecode(old.dataJson) as Map<String, Object?>);
    await tester.pumpAndSettle();
    expect(find.text('Đã chọn 1'), findsOneWidget);
    await _tap(tester, _key('unit-bulk-trash'));
    expect(e.pendingList.map((c) => c.id), [unitDocId(1)]);
  });

  testWidgets('còn tệp chưa gửi ⇒ hỏi trước khi xoá; thôi thì không gửi gì', (tester) async {
    final e = await _pump(tester);
    seedUnitFiles(e);
    e.emit(UnitEventKind.dataChanged);
    await tester.pumpAndSettle();
    await _tap(tester, _doc(1));
    await _tap(tester, _key('unit-act-trash'));
    expect(find.textContaining('2 tệp đính kèm chưa tới máy chủ'), findsOneWidget);
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextButton)));
    await tester.pumpAndSettle();
    expect(e.pendingList, isEmpty);
    await _tap(tester, _key('unit-act-trash'));
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(FilledButton)));
    await tester.pumpAndSettle();
    expect(e.pendingList.single.action, 'xoa_van_ban');
  });

  testWidgets('huỷ hộp xác nhận ⇒ không gửi gì, lựa chọn còn nguyên', (tester) async {
    final e = await _pump(tester, role: 'lanh_dao');
    await _tap(tester, _key('unit-pick-start'));
    await _tap(tester, _doc(1));
    await _tap(tester, _key('unit-bulk-cancel'));
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextButton)));
    await tester.pumpAndSettle();
    expect(e.pendingList, isEmpty);
    expect(find.text('Đã chọn 1'), findsOneWidget);
  });

  testWidgets('giao nhiều: chỉ gửi trường đã điền, người mới làm chủ trì rời danh sách phối hợp cũ', (tester) async {
    final e = await _pump(tester, role: 'lanh_dao');
    await _tap(tester, _key('unit-pick-start'));
    await _tap(tester, _doc(3)); // phối hợp: unitOfficer2 (Văn hoá)
    await _tap(tester, _doc(5));
    await _tap(tester, _key('unit-bulk-assign'));
    await _tap(tester, _key('unit-assign-dept'));
    await _tap(tester, find.text('Văn hoá - Xã hội').last);
    await _tap(tester, _key('unit-assign-person-$unitDeptCulture'));
    await _tap(tester, find.text('Đỗ Thị Phối Hợp').last);
    await _tap(tester, _key('unit-dialog-save'));
    final byId = {for (var i = 0; i < e.pendingList.length; i++) e.pendingList[i].id: e.commandData(i)};
    final common = {'bo_phan_chu_tri': unitDeptCulture, 'nguoi_chu_tri': unitOfficer2};
    expect(byId, {
      unitDocId(3): {...common, 'nguoi_phoi_hop': <Object?>[]},
      unitDocId(5): common,
    });
  });

  test('giao nhiều: bộ phận mới chủ trì rời bộ phận phối hợp cũ; đã điền phối hợp mới thì giữ theo hộp', () {
    final d = _d({
      'bo_phan_phoi_hop': [unitDeptLand, unitDeptOffice],
    });
    expect(unitBulkAssignData(d, {'bo_phan_chu_tri': unitDeptLand})['bo_phan_phoi_hop'], [unitDeptOffice]);
    expect(unitBulkAssignData(d, {'bo_phan_chu_tri': unitDeptCulture}).containsKey('bo_phan_phoi_hop'), isFalse);
    expect(
      unitBulkAssignData(d, {
        'bo_phan_chu_tri': unitDeptLand,
        'bo_phan_phoi_hop': [unitDeptCulture],
      })['bo_phan_phoi_hop'],
      [unitDeptCulture],
    );
  });

  testWidgets('công chức: không nút xoá, không thùng rác', (tester) async {
    await _pump(tester, role: 'cong_chuc', openDocs: false);
    await _tap(tester, _doc(1));
    expect(_key('unit-act-trash'), findsNothing);
    expect(_key('unit-trash-open'), findsNothing);
  });

  testWidgets('thùng rác: khôi phục ⇒ gửi đúng phiên bản, khoá nút lúc chờ, lấy lại danh sách khi lệnh xong', (
    tester,
  ) async {
    final e = await _pump(tester, trash: [_trashed(41), _trashed(42, canPurge: false, daysAgo: 29)]);
    await _tap(tester, _key('unit-trash-open'));
    expect(find.textContaining('Phạm Thị Văn Thư xoá lúc 09:00 30/11 · còn 28 ngày'), findsOneWidget);
    expect(find.textContaining('còn 1 ngày'), findsOneWidget);
    expect(_key('unit-purge-${unitDocId(42)}'), findsNothing);
    await _tap(tester, _key('unit-restore-${unitDocId(41)}'));
    final c = e.pendingList.single;
    expect((c.action, c.id, c.baseVersion), ('khoi_phuc_van_ban', unitDocId(41), 4));
    expect(_key('unit-restore-${unitDocId(41)}'), findsNothing);
    expect(find.text('Đang gửi lên máy chủ'), findsOneWidget);
    final calls = e.trashCalls;
    e.trashList.removeAt(0);
    _applyFirst(e);
    await tester.pumpAndSettle();
    expect(e.trashCalls, calls + 1);
    expect(_key('unit-trash-${unitDocId(41)}'), findsNothing);
    expect(_key('unit-trash-${unitDocId(42)}'), findsOneWidget);
  });

  testWidgets('thùng rác: xoá hẳn phải xác nhận; quá trần ⇒ nói rõ lý do ngay trên dòng', (tester) async {
    final e = await _pump(tester, role: 'lanh_dao', trash: [_trashed(41)]);
    await _tap(tester, _key('unit-trash-open'));
    await _tap(tester, _key('unit-purge-${unitDocId(41)}'));
    expect(find.textContaining('mất vĩnh viễn'), findsOneWidget);
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextButton)));
    await tester.pumpAndSettle();
    expect(e.pendingList, isEmpty);
    await _tap(tester, _key('unit-purge-${unitDocId(41)}'));
    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(FilledButton)));
    await tester.pumpAndSettle();
    expect(e.pendingList.single.action, 'xoa_han_van_ban');
    e.failedList.add(UnitFailedCommand(command: e.pendingList.single, code: 'qua_nhieu', atMs: 1));
    _applyFirst(e);
    await tester.pumpAndSettle();
    expect(find.textContaining('Bạn đã xoá hẳn 20 văn bản'), findsOneWidget);
    // Thao tác lại trên cùng văn bản ⇒ lời từ chối cũ biến mất.
    await _tap(tester, _key('unit-restore-${unitDocId(41)}'));
    expect(e.failedList, isEmpty);
  });

  testWidgets('thùng rác khi mất mạng: báo lỗi, bấm Thử lại thì có', (tester) async {
    final e = await _pump(tester, trash: [_trashed(41)]);
    e.trashError = const ApiError(code: 'unit.mang', detail: '');
    await _tap(tester, _key('unit-trash-open'));
    expect(find.text('Chưa lấy được thùng rác'), findsOneWidget);
    e.trashError = null;
    await _tap(tester, _key('unit-trash-retry'));
    expect(_key('unit-trash-${unitDocId(41)}'), findsOneWidget);
  });

  testWidgets('khôi phục lúc danh sách đang tải, lệnh xong trước khi danh sách cũ về ⇒ vẫn hỏi lại, dòng biến mất', (
    tester,
  ) async {
    final e = await _pump(tester, trash: [_trashed(8)]);
    await _tap(tester, _key('unit-trash-open'));
    final gate = e.trashGate = Completer<void>();
    await tester.tap(_key('unit-trash-reload'));
    await tester.pump();
    await tester.tap(_key('unit-restore-${unitDocId(8)}'));
    await tester.pump();
    await tester.pump();
    expect(e.pendingList.single.action, 'khoi_phuc_van_ban');
    e.trashList.clear();
    _applyFirst(e);
    await tester.pump();
    e.trashGate = null;
    gate.complete();
    await tester.pumpAndSettle();
    expect(_key('unit-restore-${unitDocId(8)}'), findsNothing);
  });

  testWidgets('đọc hàng gửi lỗi một lần ⇒ báo lỗi, Thử lại được chứ không đứng', (tester) async {
    final e = await _pump(tester, trash: [_trashed(8)]);
    await _tap(tester, _key('unit-trash-open'));
    final calls = e.trashCalls;
    e.pendingErrorOnce = const ApiError(code: 'db.sqlite', detail: '');
    await tester.tap(_key('unit-trash-reload'));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(e.trashCalls, calls);
    await _tap(tester, _key('unit-trash-retry'));
    expect(e.trashCalls, calls + 1);
    expect(_key('unit-restore-${unitDocId(8)}'), findsOneWidget);
  });

  testWidgets('bị thu hồi lúc đang mở thùng rác ⇒ trang đóng, không còn chữ của đơn vị', (tester) async {
    final e = await _pump(tester, trash: [_trashed(41)]);
    await _tap(tester, _key('unit-trash-open'));
    e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await tester.pumpAndSettle();
    expect(find.textContaining('Văn bản đã xoá'), findsNothing);
  });

  group('mô hình', () {
    test('lệnh xoá/hoàn tác xếp sau cùng quyết định văn bản có ở thùng rác không', () {
      expect(_d({}).trashed, isFalse);
      expect(_d({}, pending: ['xoa_van_ban']).trashed, isTrue);
      expect(_d({}, pending: ['xoa_van_ban', 'khoi_phuc_van_ban']).trashed, isFalse);
      expect(_d({}, pending: ['xoa_van_ban', 'khoi_phuc_van_ban', 'xoa_van_ban']).trashed, isTrue);
      expect(_d({'xoa_luc': 1}).trashed, isTrue);
    });

    test(
      'xoá: văn thư mọi văn bản; lãnh đạo phụ trách chỉ khi bộ phận CHỦ TRÌ trong phạm vi; văn bản chưa gửi thì không',
      () {
        UnitPerson p(UnitRole r, {List<String> oversees = const [], String? dept}) =>
            UnitPerson(id: 'x', name: 'x', role: r, oversees: oversees, dept: dept);
        final lead = _d({'bo_phan_chu_tri': unitDeptLand, 'trang_thai': 'dang_xu_ly'});
        final support = _d({
          'bo_phan_chu_tri': unitDeptOffice,
          'bo_phan_phoi_hop': [unitDeptLand],
        });
        bool can(UnitPerson who, UnitDoc d) => UnitPermissions.canBulk(who, d, UnitAction.trash);
        final vice = p(UnitRole.leader, oversees: [unitDeptLand]);
        expect(can(p(UnitRole.clerk), lead), isTrue);
        expect(can(p(UnitRole.leader), support), isTrue);
        expect(can(vice, lead), isTrue);
        expect(can(vice, support), isFalse);
        expect(can(p(UnitRole.deptHead, dept: unitDeptLand), lead), isFalse);
        expect(can(p(UnitRole.officer), lead), isFalse);
        expect(can(p(UnitRole.clerk), _d({}, version: 0)), isFalse);
        expect(can(p(UnitRole.clerk), _d({}, pending: ['xoa_van_ban'])), isFalse);
      },
    );

    test('phân phối nhiều bỏ qua văn bản đã có người chủ trì', () {
      const clerk = UnitPerson(id: 'x', name: 'x', role: UnitRole.clerk);
      expect(UnitPermissions.canBulk(clerk, _d({}), UnitAction.distribute), isTrue);
      expect(UnitPermissions.canBulk(clerk, _d({'nguoi_chu_tri': unitOfficer2}), UnitAction.distribute), isFalse);
    });
  });
}
