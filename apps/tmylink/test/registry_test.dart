// VB3 (ADR-0025): xuất sổ đăng ký văn bản đến, đi.

import 'dart:async';
import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/features/registry/registry_export.dart';
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';

import 'support.dart';
import 'unit_fakes.dart';

Finder _key(String k) => find.byKey(ValueKey(k));

Future<void> _tap(WidgetTester tester, Finder f) async {
  await tester.ensureVisible(f);
  await tester.pumpAndSettle();
  await tester.tap(f);
  await tester.pumpAndSettle();
}

/// Hạ người đang dùng (văn thư) xuống công chức.
void _demote(FakeUnitEngine e) {
  final me = e.recordList.firstWhere((r) => r.id == unitAccounts['van_thu']);
  e.put('tai_khoan', me.id, me.version + 1, {...unitDocData(me), 'vai_tro': 'cong_chuc'});
}

/// Văn bản đi duy nhất của dữ liệu mẫu.
String _outgoing(FakeUnitEngine e) =>
    e.recordList.singleWhere((r) => r.kind == 'van_ban' && unitDocData(r)['chieu'] == 'di').id;

RegistryRow _row(String number, {String? issued, String? received}) => RegistryRow(
  number: number,
  issuedOn: issued,
  receivedOn: received,
  party: '',
  summary: number,
  receiver: '',
  remark: '',
);

Future<(FakePlatform, FakeUnitEngine)> _unit(
  WidgetTester tester, {
  String role = 'van_thu',
  Size size = const Size(1366, 768),
}) async {
  final u = unitPlatform(role: role);
  await pumpApp(tester, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true}, size: size);
  u.engine.emit(UnitEventKind.online);
  await tester.pumpAndSettle();
  await tester.tap(find.byIcon(Icons.folder_shared_outlined).last);
  await tester.pumpAndSettle();
  return (u.platform, u.engine);
}

void main() {
  test('lọc theo khoảng: gồm cả hai đầu, sổ đến theo ngày đến, sổ đi theo ngày ban hành, thiếu ngày thì không vào', () {
    final rows = {
      DocDirection.incoming: [
        _row('dau', received: '2026-11-01', issued: '2025-01-01'),
        _row('cuoi', received: '2026-11-30'),
        _row('ngoai', received: '2026-12-01', issued: '2026-11-15'),
        _row('thieu', issued: '2026-11-15'),
      ],
      DocDirection.outgoing: [_row('di', issued: '2026-11-15'), _row('di-thieu')],
    };
    List<String> of(DocDirection d, {String? from = '2026-11-01', String? to = '2026-11-30'}) => [
      for (final r in registryRowsIn(rows, RegistryExport(direction: d, unitName: '', from: from, to: to))) r.number,
    ];
    expect(of(DocDirection.incoming), ['dau', 'cuoi']);
    expect(of(DocDirection.outgoing), ['di']);
    expect(of(DocDirection.incoming, from: null, to: null), hasLength(4));
  });

  testWidgets('chế độ Trên máy: mặc định từ đầu năm tới hôm nay, lưu đúng tên tệp', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openDocuments(tester);
    // Dữ liệu mẫu chưa ghi ngày đến: không văn bản nào vào sổ ⇒ không cho xuất.
    await openMenu(tester, 'doc-export-registry');
    expect(tester.widget<FilledButton>(_key('registry-export')).onPressed, isNull);
    await _tap(tester, find.text('Huỷ'));
    final d = (await p.docs.registrySource(DocDirection.incoming)).entries.first;
    await p.docs.create(
      DocumentInput(
        direction: DocDirection.incoming,
        number: '77/DEN',
        issuedOn: d.issuedOn,
        receivedOn: '2026-12-01',
        issuer: 'Sở giả',
        summary: 'Có ngày đến',
        assignee: '',
        department: '',
        status: DocStatus.new_,
        priority: 0,
        leader: '',
        coDepartments: '',
        expectedOutput: '',
        remark: '',
      ),
    );
    await openMenu(tester, 'doc-export-registry');
    await _tap(tester, _key('registry-export'));
    final (rows, o) = p.docs.lastRegistryExport!;
    expect((o.direction, o.from, o.to), (DocDirection.incoming, '2026-01-01', '2026-12-02'));
    expect(o.unitName, 'UBND xã Giả Lập');
    expect(rows.single.number, '77/DEN');
    expect(p.tableFiles.saved.single.$1, 'so-dang-ky-van-ban-den-2026-12-02.xlsx');
  });

  testWidgets('chế độ Đơn vị: nói rõ số văn bản thiếu ngày; đổi chiều thì đếm lại; không có văn bản thì không xuất', (
    tester,
  ) async {
    final (p, e) = await _unit(tester);
    e.recordList.removeWhere((r) => r.id == _outgoing(e)); // văn bản đi duy nhất
    e.put('van_ban', unitDocId(61), 1, {
      'chieu': 'den',
      'so_ky_hieu': '61/THIEU',
      'trich_yeu': 'Thiếu ngày đến',
      'trang_thai': 'moi',
    });
    await tester.pumpAndSettle();
    await _tap(tester, _key('unit-registry-open'));
    expect(tester.widget<Text>(_key('registry-undated')).data, contains('chưa ghi ngày đến'));
    await _tap(tester, find.descendant(of: _key('registry-direction'), matching: find.text('Văn bản đi')));
    expect(find.text('0 văn bản vào sổ'), findsOneWidget);
    expect(tester.widget<FilledButton>(_key('registry-export')).onPressed, isNull);
    await _tap(tester, find.descendant(of: _key('registry-direction'), matching: find.text('Văn bản đến')));
    await _tap(tester, _key('registry-export-pdf'));
    expect(p.tableFiles.saved.single.$1, 'so-dang-ky-van-ban-den-2026-12-02.pdf');
    final (rows, _) = p.docs.lastRegistryExport!;
    expect(rows.map((r) => r.number), isNot(contains('61/THIEU')));
    final first = rows.firstWhere((r) => r.number == '125/UBND-ĐC');
    expect(first.receiver, 'Địa chính - Xây dựng, Nguyễn Văn Công');
  });

  testWidgets('đang chọn nhiều ⇒ xuất đúng các dòng đã chọn, không hỏi khoảng ngày', (tester) async {
    final (p, e) = await _unit(tester);
    final id = _outgoing(e);
    e.put('van_ban', id, 4, {
      'chieu': 'di',
      'so_ky_hieu': '62/DI',
      'trich_yeu': 'Văn bản đi chưa ghi ngày',
      'co_quan_ban_hanh': 'Các thôn',
      'han_xu_ly': '2026-11-01',
      'trang_thai': 'moi',
    });
    await tester.pumpAndSettle();
    await _tap(tester, _key('unit-pick-start'));
    await _tap(tester, _key('unit-doc-$id'));
    await _tap(tester, _key('unit-registry-open'));
    expect(_key('registry-from'), findsNothing);
    await _tap(tester, _key('registry-export'));
    final (rows, o) = p.docs.lastRegistryExport!;
    expect(rows.single.number, '62/DI');
    expect(rows.single.party, 'Các thôn');
    expect((o.direction, o.from, o.to), (DocDirection.outgoing, null, null));
    expect(p.tableFiles.saved.single.$1, startsWith('so-dang-ky-van-ban-di-'));
  });

  testWidgets('bị thu hồi lúc hộp đang mở ⇒ hộp đóng, không lưu gì', (tester) async {
    final (p, e) = await _unit(tester);
    await _tap(tester, _key('unit-registry-open'));
    e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await tester.pumpAndSettle();
    expect(_key('registry-export'), findsNothing);
    expect(p.tableFiles.saved, isEmpty);
  });

  testWidgets('thu hồi, khoá app, mất quyền hoặc huỷ lúc đang dựng tệp ⇒ không lưu gì', (tester) async {
    for (final what in ['thu-hoi', 'khoa', 'vai-tro', 'huy', 'binh-thuong']) {
      final (p, e) = await _unit(tester);
      final gate = p.docs.registryGate = Completer<void>();
      final lock = AppScope.of(tester.element(_key('unit-registry-open'))).lock;
      await _tap(tester, _key('unit-registry-open'));
      await tester.tap(_key('registry-export-pdf'));
      await tester.pump();
      expect(_key('registry-busy'), findsOneWidget);
      expect(tester.widget<FilledButton>(_key('registry-export')).onPressed, isNull, reason: 'không chạy hai lượt');
      switch (what) {
        case 'thu-hoi':
          e
            ..emit(UnitEventKind.revoked)
            ..emit(UnitEventKind.stopped);
        case 'khoa':
          await lock.setPin('1357');
          lock.lock();
        case 'vai-tro':
          _demote(e);
        case 'huy':
          await tester.tap(find.text('Huỷ'));
      }
      await tester.pump();
      await tester.pump(const Duration(seconds: 1));
      gate.complete();
      await tester.pumpAndSettle();
      expect(p.tableFiles.saved, hasLength(what == 'binh-thuong' ? 1 : 0), reason: what);
      expect(tester.takeException(), isNull, reason: what);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('tệp xong đúng lúc hộp đang chạy hiệu ứng đóng ⇒ không lưu, không đóng nhầm trang bên dưới', (
    tester,
  ) async {
    for (final ms in [1, 60, 140]) {
      for (final byBarrier in [false, true]) {
        final (p, _) = await _unit(tester);
        final gate = p.docs.registryGate = Completer<void>();
        await _tap(tester, _key('unit-registry-open'));
        await tester.tap(_key('registry-export-pdf'));
        await tester.pump();
        if (byBarrier) {
          await tester.tapAt(const Offset(5, 5));
        } else {
          await tester.tap(find.text('Huỷ'));
        }
        await tester.pump();
        await tester.pump(Duration(milliseconds: ms));
        gate.complete();
        await tester.pumpAndSettle();
        expect(p.tableFiles.saved, isEmpty, reason: '$ms ms');
        expect(_key('unit-registry-open'), findsOneWidget, reason: '$ms ms');
        await tester.pumpWidget(const SizedBox());
      }
    }
  });

  testWidgets('mất quyền lúc đang chọn ngày ⇒ đóng cả hộp chọn ngày lẫn hộp xuất', (tester) async {
    for (final revoke in [false, true]) {
      final (_, e) = await _unit(tester);
      await _tap(tester, _key('unit-registry-open'));
      await _tap(tester, _key('registry-from'));
      expect(find.byType(DatePickerDialog), findsOneWidget);
      if (revoke) {
        e
          ..emit(UnitEventKind.revoked)
          ..emit(UnitEventKind.stopped);
      } else {
        _demote(e);
      }
      await tester.pumpAndSettle();
      expect(find.byType(DatePickerDialog), findsNothing);
      expect(_key('registry-export'), findsNothing);
      expect(find.byType(Scaffold), findsWidgets);
      expect(tester.takeException(), isNull);
      await tester.pumpWidget(const SizedBox());
    }
  });

  testWidgets('đổi vai trò lúc hộp đang mở ⇒ hộp đóng, trang bên dưới còn nguyên', (tester) async {
    final (p, e) = await _unit(tester);
    await _tap(tester, _key('unit-registry-open'));
    _demote(e);
    await tester.pumpAndSettle();
    expect(_key('registry-export'), findsNothing);
    expect(_key('unit-registry-open'), findsNothing);
    expect(find.text('Văn bản đơn vị'), findsWidgets);
    expect(p.tableFiles.saved, isEmpty);
  });

  testWidgets('văn bản rút khi hộp đang mở ⇒ không vào sổ; bản chưa gửi máy chủ thì nói rõ', (tester) async {
    final (p, e) = await _unit(tester);
    await _tap(tester, _key('unit-registry-open'));
    e.recordList.removeWhere((r) => r.id == unitDocId(1));
    e.put('van_ban', unitDocId(63), 0, {
      'chieu': 'den',
      'so_ky_hieu': '63/CHO',
      'trich_yeu': 'Chưa gửi',
      'ngay_den': '2026-11-20',
      'trang_thai': 'moi',
    });
    await tester.pumpAndSettle();
    expect(find.text('1 văn bản chưa gửi lên máy chủ nên không vào sổ.'), findsOneWidget);
    await _tap(tester, _key('registry-export'));
    final numbers = p.docs.lastRegistryExport!.$1.map((r) => r.number);
    expect(numbers, isNot(contains('125/UBND-ĐC')));
    expect(numbers, isNot(contains('63/CHO')));
  });

  testWidgets('chọn cả đến và đi ⇒ nói rõ phần thuộc sổ kia; bộ phận đã xoá vẫn ghi tên', (tester) async {
    final (p, e) = await _unit(tester);
    final dept = e.recordList.firstWhere((r) => r.id == unitDeptLand);
    e.put('bo_phan', dept.id, 2, {...unitDocData(dept), 'da_xoa': true});
    await tester.pumpAndSettle();
    await _tap(tester, _key('unit-pick-start'));
    await _tap(tester, _key('unit-doc-${unitDocId(1)}'));
    await _tap(tester, _key('unit-doc-${_outgoing(e)}'));
    await _tap(tester, _key('unit-registry-open'));
    expect(find.text('1 văn bản đi đã chọn thuộc sổ đi, cần xuất riêng.'), findsOneWidget);
    await _tap(tester, _key('registry-export'));
    expect(p.docs.lastRegistryExport!.$1.single.receiver, startsWith('Địa chính - Xây dựng'));
  });

  testWidgets('lưu lỗi ⇒ báo trong hộp, thử lại được; ký tự không in được ⇒ báo sau khi lưu', (tester) async {
    final (p, _) = await _unit(tester);
    p.docs.registryMissing = ['☐', '➢'];
    p.tableFiles.cancelSave = true;
    await _tap(tester, _key('unit-registry-open'));
    await _tap(tester, _key('registry-export-pdf'));
    expect(_key('registry-export-pdf'), findsOneWidget, reason: 'thôi chọn nơi lưu ⇒ còn ở hộp');
    p.tableFiles
      ..cancelSave = false
      ..error = StateError('đĩa đầy');
    await _tap(tester, _key('registry-export-pdf'));
    expect(_key('registry-error'), findsOneWidget);
    p.tableFiles.error = null;
    await _tap(tester, _key('registry-export-pdf'));
    expect(p.tableFiles.saved, hasLength(1));
    expect(find.textContaining('☐ ➢'), findsOneWidget);
  });

  test('chỉ văn thư và lãnh đạo xem cả đơn vị được xuất', () {
    bool can(UnitRole r, {List<String> oversees = const []}) =>
        UnitPermissions.canExportRegistry(UnitPerson(id: 'x', name: 'x', role: r, dept: 'b1', oversees: oversees));
    expect(can(UnitRole.clerk), isTrue);
    expect(can(UnitRole.leader), isTrue);
    expect(can(UnitRole.leader, oversees: ['b1']), isFalse);
    expect(can(UnitRole.deptHead), isFalse);
    expect(can(UnitRole.officer), isFalse);
  });

  for (final (name, size) in const [('dien-thoai-360', Size(360, 800)), ('laptop-1366', Size(1366, 768))]) {
    testWidgets('golden hộp xuất sổ đăng ký $name (sáng)', (tester) async {
      final (_, e) = await _unit(tester, size: size);
      final old = e.recordList.firstWhere((r) => r.id == unitDocId(1));
      e.put('van_ban', old.id, old.version, {...jsonDecode(old.dataJson) as Map<String, Object?>, 'ngay_den': null});
      await tester.pumpAndSettle();
      await _tap(tester, _key('unit-registry-open'));
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-xuat-so-$name-sang.png'));
    });
  }
}
