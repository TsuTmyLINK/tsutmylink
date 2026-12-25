// Mô hình giao diện chế độ Đơn vị (TT4 mốc D): số liệu trễ hạn, bảng theo bộ phận theo phạm vi vai trò, bộ lọc + thứ tự,
// "Việc của tôi", gợi ý nút bám quyen.json + mục 3a, mã UUIDv7.

import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';
import 'unit_fakes.dart';

UnitDoc _doc(Map<String, Object?> data, {String id = 'x', int version = 2}) =>
    UnitDoc(UnitItem(kind: 'van_ban', id: id, version: version, data: data));

Future<UnitSnapshot> _snap(String role) async {
  final u = unitPlatform(role: role);
  await u.platform.unitData!.start();
  return UnitSnapshot.load(u.platform.unitData!, account: unitAccounts[role]!, unitName: 'tên hồ sơ');
}

void main() {
  final day = UnitDay(fakeNow); // 02/12/2026

  test('ngày: hôm nay + mốc sắp hạn 3 ngày (kể cả hôm nay)', () {
    expect(day.today, '2026-12-02');
    expect(day.soonUntil, '2026-12-04');
  });

  test('giờ Việt Nam: bất kể múi giờ máy (UTC+9 lúc 23:30 giờ VN vẫn là hôm nay theo VN)', () {
    // 16:30 UTC = 23:30 giờ VN = 01:30 hôm sau ở UTC+9.
    final v = vietnamWallClock(DateTime.utc(2026, 12, 2, 16, 30));
    expect(UnitDay(v).today, '2026-12-02');
    expect(UnitDay(vietnamWallClock(DateTime.utc(2026, 12, 2, 17))).today, '2026-12-03');
  });

  test('quá hạn / sắp hạn chỉ tính việc đang làm; số ngày quá hạn', () {
    final late = _doc({'han_xu_ly': '2026-11-25', 'trang_thai': 'dang_xu_ly'});
    expect(late.overdueOn(day.today), isTrue);
    expect(late.daysOverdue(day.date), 7);
    final today = _doc({'han_xu_ly': '2026-12-02'});
    expect(today.overdueOn(day.today), isFalse, reason: 'hạn hôm nay chưa quá hạn');
    expect(today.dueWithin(day.today, day.soonUntil), isTrue);
    final done = _doc({'han_xu_ly': '2026-11-01', 'trang_thai': 'hoan_thanh'});
    expect(done.overdueOn(day.today), isFalse);
    expect(done.daysOverdue(day.date), 0);
    expect(_doc({'trang_thai': 'huy'}).unassigned, isFalse);
    expect(_doc({'trang_thai': 'moi'}).unassigned, isTrue);
  });

  test('ảnh chụp: tên đơn vị từ máy chủ, vai trò từ tài khoản của máy này, bộ phận theo thứ tự', () async {
    final s = await _snap('lanh_dao');
    expect(s.unitName, 'UBND xã Giả Lập');
    expect(s.role, UnitRole.leader);
    expect(s.depts.map((d) => d.id), [unitDeptOffice, unitDeptLand, unitDeptCulture]);
    expect(s.docs, hasLength(8));
  });

  test('số liệu lãnh đạo: 2 quá hạn, 2 sắp hạn, 1 chờ duyệt gia hạn, 2 chưa giao', () async {
    final s = await _snap('lanh_dao');
    final st = UnitStats.of(s.live, day);
    expect(st.overdue, 2);
    expect(st.dueSoon, 2);
    expect(st.waitingExtension, 1);
    expect(st.unassigned, 2);
    expect(st.open, 7);
  });

  test(
    'bảng theo bộ phận: tính văn bản bộ phận CHỦ TRÌ; lãnh đạo phụ trách / trưởng bộ phận chỉ thấy phạm vi mình',
    () async {
      final s = await _snap('lanh_dao');
      final rows = {for (final r in s.deptRows(day)) r.dept.id: r.stats};
      expect(rows.keys, [unitDeptOffice, unitDeptLand, unitDeptCulture]);
      expect(rows[unitDeptLand]!.overdue, 1);
      expect(rows[unitDeptLand]!.dueSoon, 1);
      expect(rows[unitDeptLand]!.open, 3);
      expect(rows[unitDeptCulture]!.overdue, 1);

      final head = await _snap('truong_bo_phan');
      expect(head.deptRows(day).map((r) => r.dept.id), [unitDeptLand]);

      final pt = UnitSnapshot(
        me: const UnitPerson(id: 'ld2', name: 'PCT', role: UnitRole.leader, oversees: [unitDeptCulture]),
        unitName: '',
        depts: s.depts,
        people: s.people,
        docs: s.docs,
      );
      expect(pt.scopeDepts.map((d) => d.id), [unitDeptCulture]);
    },
  );

  test('ô số liệu khớp số dòng khi bấm lọc, kể cả trưởng bộ phận thấy văn bản của bộ phận khác', () async {
    final s = await _snap('lanh_dao');
    final head = await _snap('truong_bo_phan');
    // Trưởng bộ phận thấy CẢ văn bản bộ phận khác (vd. liên quan/chia sẻ): ô số liệu chỉ tính bộ phận mình, danh sách phải khớp.
    final wide = UnitSnapshot(me: head.me, unitName: '', depts: s.depts, people: s.people, docs: s.docs);
    expect(wide.homeScope.length, lessThan(wide.live.length), reason: 'dữ liệu thử có văn bản ngoài bộ phận');
    for (final snap in [s, wide]) {
      final st = UnitStats.of(snap.homeScope, day);
      expect(snap.filter(UnitDocFilter.overdue, day), hasLength(st.overdue));
      expect(snap.filter(UnitDocFilter.dueSoon, day), hasLength(st.dueSoon));
      expect(snap.filter(UnitDocFilter.waitingExtension, day), hasLength(st.waitingExtension));
      expect(snap.filter(UnitDocFilter.unassigned, day), hasLength(st.unassigned));
    }
  });

  test('bộ lọc + thứ tự: quá hạn lâu nhất trước, không hạn sau, đã xong cuối; lọc bộ phận và tìm', () async {
    final s = await _snap('lanh_dao');
    final all = s.filter(UnitDocFilter.all, day);
    expect(all.first.id, unitDocId(1), reason: 'hạn 25/11 sớm nhất');
    expect(all.last.state, UnitDocState.done);
    final noDue = all.indexWhere((d) => d.due == null);
    expect(all.skip(noDue).takeWhile((d) => d.state.open).every((d) => d.due == null), isTrue);
    expect(s.filter(UnitDocFilter.overdue, day).map((d) => d.id), [unitDocId(1), unitDocId(2)]);
    expect(s.filter(UnitDocFilter.all, day, dept: unitDeptCulture).map((d) => d.id), [unitDocId(2)]);
    expect(s.filter(UnitDocFilter.all, day, query: 'thiên tai').map((d) => d.id), [unitDocId(5)]);
    expect(s.filter(UnitDocFilter.outgoing, day).map((d) => d.id), [unitDocId(4)]);
  });

  test('việc của tôi (công chức): chủ trì hoặc phối hợp, nhóm theo hạn', () async {
    final s = await _snap('cong_chuc');
    final w = s.myWork(day);
    expect(w.overdue.map((d) => d.id), [unitDocId(1)]);
    expect(w.soon.map((d) => d.id), [unitDocId(3)]);
    expect(w.doing, isEmpty);
    expect(w.done.map((d) => d.id), [unitDocId(7)]);
  });

  group('gợi ý nút theo vai trò', () {
    const ld = UnitPerson(id: 'ld', name: '', role: UnitRole.leader);
    const pct = UnitPerson(id: 'pct', name: '', role: UnitRole.leader, oversees: ['b2']);
    const tbp = UnitPerson(id: 'tbp', name: '', role: UnitRole.deptHead, dept: 'b1');
    const vt = UnitPerson(id: 'vt', name: '', role: UnitRole.clerk, dept: 'b0');
    const cc = UnitPerson(id: 'cc', name: '', role: UnitRole.officer, dept: 'b1');
    final open = _doc({
      'bo_phan_chu_tri': 'b1',
      'bo_phan_phoi_hop': ['b2'],
      'nguoi_chu_tri': 'cc',
      'han_xu_ly': '2026-12-10',
      'trang_thai': 'dang_xu_ly',
    });

    test('lãnh đạo (Chủ tịch): giao việc, đổi hạn, hoàn thành, huỷ; đã xong ⇒ chỉ mở lại + sửa sổ + xoá', () {
      expect(
        UnitPermissions.of(ld, open),
        containsAll([UnitAction.assign, UnitAction.changeDue, UnitAction.complete, UnitAction.cancel]),
      );
      final done = _doc({'bo_phan_chu_tri': 'b1', 'trang_thai': 'hoan_thanh'});
      expect(UnitPermissions.of(ld, done), {UnitAction.register, UnitAction.reopen, UnitAction.trash});
    });

    test('lãnh đạo phụ trách bộ phận PHỐI HỢP: tiến độ được; giao việc + việc của cả văn bản thì không (mục 3a)', () {
      final a = UnitPermissions.of(pct, open);
      expect(a, contains(UnitAction.progress));
      expect(
        a.intersection({UnitAction.assign, UnitAction.complete, UnitAction.changeDue, UnitAction.cancel}),
        isEmpty,
        reason: 'máy chủ từ chối giao việc khi bộ phận chủ trì ngoài phạm vi (TRUONG_GIAO_PHAM_VI)',
      );
      expect(UnitPermissions.of(pct, _doc({'bo_phan_chu_tri': 'b9', 'trang_thai': 'moi'})), isEmpty);
    });

    test('lãnh đạo phụ trách: giao việc khi bộ phận chủ trì trống (tự chỉ đạo) hoặc trong phạm vi', () {
      final mine = _doc({'lanh_dao_chi_dao': 'pct', 'trang_thai': 'moi'});
      expect(UnitPermissions.of(pct, mine), contains(UnitAction.assign));
      final inScope = _doc({...open.item.data, 'bo_phan_chu_tri': 'b2', 'bo_phan_phoi_hop': <String>[]});
      expect(UnitPermissions.of(pct, inScope), containsAll([UnitAction.assign, UnitAction.complete]));
    });

    test(
      'tạo văn bản: lãnh đạo phụ trách tự làm lãnh đạo chỉ đạo để thấy văn bản mình tạo; vai trò khác không thêm',
      () {
        expect(UnitPermissions.createExtras(pct), {'lanh_dao_chi_dao': 'pct'});
        expect(UnitPermissions.createExtras(ld), isEmpty);
        expect(UnitPermissions.createExtras(vt), isEmpty);
      },
    );

    test('đề nghị/duyệt gia hạn đang chờ gửi ⇒ ẩn nút (không bấm hai lần khi ngoại tuyến)', () {
      final pending = UnitDoc(
        UnitItem(kind: 'van_ban', id: 'x', version: 2, data: open.item.data, pendingActions: const ['de_nghi_gia_han']),
      );
      expect(UnitPermissions.of(cc, pending), isNot(contains(UnitAction.requestExtension)));
      expect(UnitPermissions.of(tbp, pending), isNot(contains(UnitAction.requestExtension)));
      final waiting = {
        ...open.item.data,
        'gia_han': [
          {'id': 'g', 'han_de_nghi': '2026-12-20', 'trang_thai': 'cho', 'version': 1},
        ],
      };
      final reviewing = UnitDoc(
        UnitItem(kind: 'van_ban', id: 'x', version: 3, data: waiting, pendingActions: const ['duyet_gia_han']),
      );
      expect(UnitPermissions.of(ld, reviewing), isNot(contains(UnitAction.reviewExtension)));
    });

    test('duyệt gia hạn chỉ khi có đề nghị chờ', () {
      expect(UnitPermissions.of(ld, open), isNot(contains(UnitAction.reviewExtension)));
      final waiting = _doc({
        ...open.item.data,
        'gia_han': [
          {'id': 'g', 'han_de_nghi': '2026-12-20', 'trang_thai': 'cho'},
        ],
      });
      expect(UnitPermissions.of(ld, waiting), contains(UnitAction.reviewExtension));
      expect(
        UnitPermissions.of(cc, waiting),
        isNot(contains(UnitAction.requestExtension)),
        reason: 'đã có đề nghị chờ',
      );
    });

    test('trưởng bộ phận chủ trì: phân công, tiến độ, hoàn thành, đề nghị gia hạn; không giao việc, không đổi hạn', () {
      final a = UnitPermissions.of(tbp, open);
      expect(
        a,
        containsAll([UnitAction.delegate, UnitAction.progress, UnitAction.complete, UnitAction.requestExtension]),
      );
      expect(a.intersection({UnitAction.assign, UnitAction.changeDue, UnitAction.cancel}), isEmpty);
      const other = UnitPerson(id: 't2', name: '', role: UnitRole.deptHead, dept: 'b2');
      expect(UnitPermissions.of(other, open), {UnitAction.delegate, UnitAction.progress}, reason: 'bộ phận phối hợp');
    });

    test('văn thư: sửa sổ + phân phối + xoá; không tiến độ', () {
      expect(UnitPermissions.of(vt, open), {UnitAction.register, UnitAction.distribute, UnitAction.trash});
      expect(UnitPermissions.canCreate(UnitRole.clerk), isTrue);
      expect(UnitPermissions.canCreate(UnitRole.officer), isFalse);
    });

    test('công chức: chủ trì ⇒ tiến độ, hoàn thành, đề nghị gia hạn; phối hợp ⇒ chỉ tiến độ; chia sẻ ⇒ chỉ xem', () {
      expect(UnitPermissions.of(cc, open), {UnitAction.progress, UnitAction.complete, UnitAction.requestExtension});
      final support = _doc({
        ...open.item.data,
        'nguoi_chu_tri': 'khac',
        'nguoi_phoi_hop': ['cc'],
      });
      expect(UnitPermissions.of(cc, support), {UnitAction.progress});
      final shared = _doc({
        ...open.item.data,
        'nguoi_chu_tri': 'khac',
        'chia_se': ['cc'],
      });
      expect(UnitPermissions.of(cc, shared), isEmpty);
    });

    test('quản trị / vai trò lạ: không nút nào', () {
      expect(UnitPermissions.of(const UnitPerson(id: 'qt', name: '', role: UnitRole.admin), open), isEmpty);
      expect(UnitRole.parse('vai_moi'), UnitRole.unknown);
    });
  });

  test('UUIDv7: đúng khuôn máy chủ, mang mốc thời gian, không trùng', () {
    final re = RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$');
    final at = DateTime.utc(2026, 12, 2, 9);
    final id = newUnitId(now: at, random: Random(1));
    expect(id, matches(re));
    final ms = int.parse(id.replaceAll('-', '').substring(0, 12), radix: 16);
    expect(ms, at.millisecondsSinceEpoch);
    final many = {for (var i = 0; i < 1000; i++) newUnitId()};
    expect(many, hasLength(1000));
    expect(many.every(re.hasMatch), isTrue);
  });
}
