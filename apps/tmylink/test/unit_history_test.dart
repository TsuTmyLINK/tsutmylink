// VB2 (ADR-0024): lịch sử sửa một văn bản.

import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/data/directory_repository.dart' show ApiError;
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';
import 'unit_fakes.dart';

Finder _key(String k) => find.byKey(ValueKey(k));

Future<FakeUnitEngine> _pump(WidgetTester tester, {Size size = const Size(1366, 768), String role = 'lanh_dao'}) async {
  final u = unitPlatform(role: role);
  await pumpApp(tester, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true}, size: size);
  u.engine.emit(UnitEventKind.online);
  await tester.pumpAndSettle();
  await _tap(tester, find.byIcon(Icons.folder_shared_outlined).last);
  await _tap(tester, _key('unit-doc-${unitDocId(1)}'));
  return u.engine;
}

Future<void> _tap(WidgetTester tester, Finder f) async {
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

Future<void> _open(WidgetTester tester) async {
  await tester.scrollUntilVisible(
    _key('unit-history-open'),
    200,
    scrollable: find.descendant(of: _key('unit-detail-${unitDocId(1)}'), matching: find.byType(Scrollable)).first,
  );
  await _tap(tester, _key('unit-history-open'));
}

String _line(WidgetTester tester, int version) => tester
    .widgetList<RichText>(find.descendant(of: _key('unit-edit-$version'), matching: find.byType(RichText)))
    .map((r) => r.text.toPlainText(includeSemanticsLabels: false))
    .join('\n');

void main() {
  testWidgets('hiện ai sửa, lúc nào, trường nào, cũ và mới bằng chữ người đọc hiểu', (tester) async {
    final e = await _pump(tester);
    e.historyList = unitHistorySample();
    await _open(tester);
    expect(_line(tester, 4), contains('Bộ phận chủ trì: (trống)  →  Văn hoá - Xã hội'));
    expect(_line(tester, 4), contains('Người phối hợp: (trống)  →  (không còn trong danh bạ)'));
    expect(_line(tester, 3), contains('Hạn xử lý: 20/11/2026  →  25/11/2026'));
    expect(_line(tester, 3), contains('Tiến độ: 30%  →  60%'));
    expect(_line(tester, 2), contains('Phạm Thị Văn Thư · 09:00 30/11/2026'));
    expect(_line(tester, 2), contains('Tệp: (trống)  →  Biên bản.pdf'));
    expect(_line(tester, 4), isNot(contains('truong_moi')), reason: 'trường app chưa biết thì không hiện mã thô');
  });

  testWidgets('trang kế nối tiếp; văn bản vừa đổi ⇒ tải lại từ đầu', (tester) async {
    final e = await _pump(tester);
    e
      ..historyList = unitHistorySample()
      ..historyPage = 2;
    await _open(tester);
    expect(_key('unit-edit-2'), findsNothing);
    await _tap(tester, _key('unit-history-more'));
    expect(_key('unit-edit-4'), findsOneWidget);
    expect(_key('unit-edit-1'), findsOneWidget);
    expect(_key('unit-history-more'), findsNothing);
    final calls = e.historyCalls;
    final old = e.recordList.firstWhere((r) => r.id == unitDocId(1));
    e.put('van_ban', old.id, old.version + 1, jsonDecode(old.dataJson) as Map<String, Object?>);
    await tester.pumpAndSettle();
    expect(e.historyCalls, calls + 1);
    expect(_key('unit-edit-1'), findsNothing);
  });

  testWidgets('mất mạng ⇒ báo lỗi, thử lại được; văn bản bị thu hồi ⇒ nội dung cũ biến mất', (tester) async {
    final e = await _pump(tester, size: const Size(360, 800));
    e
      ..historyList = unitHistorySample()
      ..historyError = const ApiError(code: 'unit.mang', detail: '');
    await _open(tester);
    expect(find.text('Chưa lấy được lịch sử sửa'), findsOneWidget);
    e.historyError = null;
    await _tap(tester, _key('unit-history-retry'));
    expect(_key('unit-edit-4'), findsOneWidget);
    e.recordList.removeWhere((r) => r.id == unitDocId(1));
    e.emit(UnitEventKind.dataChanged);
    await tester.pumpAndSettle();
    expect(_key('unit-edit-4'), findsNothing);
  });

  testWidgets('hết quyền xem lúc trang đang mở ⇒ nội dung cũ biến mất, không quay vòng tải', (tester) async {
    for (final reload in [true, false]) {
      final e = await _pump(tester, role: 'cong_chuc');
      e.historyList = unitHistorySample();
      await _open(tester);
      expect(_key('unit-edit-4'), findsOneWidget);
      final calls = e.historyCalls;
      final old = e.recordList.firstWhere((r) => r.id == unitDocId(1));
      // Chỉ còn được chia sẻ; `version` đổi (bị gỡ khỏi việc) hoặc giữ nguyên (ảnh chụp mới sau khi đổi vai trò).
      e.put('van_ban', old.id, old.version + (reload ? 1 : 0), {
        ...unitDocData(old),
        'nguoi_chu_tri': null,
        'nguoi_phoi_hop': <String>[],
        'chia_se': [unitAccounts['cong_chuc']],
      });
      await tester.pumpAndSettle();
      expect(_key('unit-edit-4'), findsNothing);
      expect(find.byType(CircularProgressIndicator), findsNothing);
      expect(e.historyCalls, calls, reason: 'không hỏi máy chủ nữa');
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('văn bản đổi đúng lúc mất mạng ⇒ không giữ danh sách thiếu lần mới nhất, Thử lại tải từ đầu', (
    tester,
  ) async {
    for (final page in [50, 2]) {
      final e = await _pump(tester);
      e
        ..historyList = unitHistorySample()
        ..historyPage = page;
      await _open(tester);
      final old = e.recordList.firstWhere((r) => r.id == unitDocId(1));
      e.historyError = const ApiError(code: 'unit.mang', detail: '');
      e.put('van_ban', old.id, old.version + 1, unitDocData(old));
      await tester.pumpAndSettle();
      expect(_key('unit-edit-4'), findsNothing);
      e
        ..historyError = null
        ..historyList.insert(
          0,
          UnitEdit(version: 5, atMs: 0, by: unitAccounts['lanh_dao']!, action: 'doi_han', changes: const []),
        );
      await _tap(tester, _key('unit-history-retry'));
      expect(_key('unit-edit-5'), findsOneWidget);
      expect(_key('unit-edit-4'), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
    }
  });

  test('ai xem được: như văn bản, trừ người chỉ được chia sẻ', () {
    UnitPerson p(UnitRole r, {String? dept, List<String> oversees = const []}) =>
        UnitPerson(id: 'x', name: 'x', role: r, dept: dept, oversees: oversees);
    UnitDoc d(Map<String, Object?> data, {int version = 2}) =>
        UnitDoc(UnitItem(kind: 'van_ban', id: 'd', version: version, data: data));
    bool can(UnitPerson who, Map<String, Object?> data) => UnitPermissions.canSeeHistory(who, d(data));
    const shared = {
      'chia_se': ['x'],
      'bo_phan_chu_tri': 'b1',
    };
    expect(can(p(UnitRole.clerk), const {}), isTrue);
    expect(can(p(UnitRole.officer, dept: 'b1'), shared), isFalse);
    expect(can(p(UnitRole.officer), const {'nguoi_chu_tri': 'x'}), isTrue);
    expect(
      can(p(UnitRole.officer), const {
        'nguoi_phoi_hop': ['x'],
      }),
      isTrue,
    );
    expect(can(p(UnitRole.deptHead, dept: 'b2'), shared), isFalse);
    expect(can(p(UnitRole.deptHead, dept: 'b1'), shared), isTrue);
    expect(can(p(UnitRole.leader, oversees: ['b2']), shared), isFalse);
    expect(can(p(UnitRole.leader), shared), isTrue);
    expect(UnitPermissions.canSeeHistory(p(UnitRole.clerk), d(const {}, version: 0)), isFalse);
  });
}
