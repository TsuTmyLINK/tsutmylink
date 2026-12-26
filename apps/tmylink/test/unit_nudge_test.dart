// Đôn đốc + nhắc việc (TT5 mốc B2): bảng biên nhận phương án A ("Chưa nhận" sau 2 giờ xếp đầu), người nhận hợp lệ theo vai trò, chặn
// 60 phút, nhắc hôm nay; giao diện xếp đúng lệnh `don_doc` / `xac_nhan_da_xem` / `phan_hoi_don_doc` (`docs/api/dong-bo.md` mục 5).

import 'dart:convert';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/features/unit_work/unit_nudge.dart';
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';
import 'unit_fakes.dart';

Future<UnitSnapshot> _snap(String role, {void Function(FakeUnitEngine e)? edit}) async {
  final u = unitPlatform(role: role);
  seedUnitNudges(u.engine);
  edit?.call(u.engine);
  await u.platform.unitData!.start();
  return UnitSnapshot.load(u.platform.unitData!, account: unitAccounts[role]!, unitName: 'tên hồ sơ');
}

Future<FakeUnitEngine> _pump(
  WidgetTester tester, {
  String role = 'lanh_dao',
  Size size = const Size(1366, 768),
  UnitEventKind phase = UnitEventKind.online,
}) async {
  final u = unitPlatform(role: role);
  seedUnitNudges(u.engine);
  await pumpApp(tester, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true}, size: size);
  u.engine.emit(phase);
  await tester.pumpAndSettle();
  return u.engine;
}

/// Lãnh đạo mở văn bản 3 (đang chờ duyệt gia hạn) từ ô số liệu.
Future<void> _openDoc3(WidgetTester tester) async {
  await tester.tap(find.byKey(const ValueKey('unit-kpi-waitingExtension')));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(3)}')));
  await tester.pumpAndSettle();
}

/// Mở danh sách văn bản đơn vị ở chế độ chọn nhiều.
Future<void> _openPicker(WidgetTester tester) async {
  await tester.tap(find.byIcon(Icons.folder_shared_outlined).last);
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const ValueKey('unit-pick-start')));
  await tester.pumpAndSettle();
}

/// Các dòng phạm vi gửi trong hộp đôn đốc nhiều.
List<String?> _bulkLines(WidgetTester tester) => [
  for (final t in tester.widgetList<Text>(find.descendant(of: find.byType(AlertDialog), matching: find.byType(Text))))
    if (RegExp('^(Gửi tới|Bỏ qua|Không gửi lại) ').hasMatch(t.data ?? '')) t.data,
];

String _skipped(int n) =>
    'Bỏ qua $n văn bản: đã xong, chưa có người nhận phù hợp, hoặc người nhận vừa được đôn đốc trong 60 phút qua.';

void main() {
  final leader = unitAccounts['lanh_dao']!;
  final officer = unitAccounts['cong_chuc']!;

  group('mô hình', () {
    test('đọc bản ghi don_doc: giờ mili-giây UTC, lời nhắn rỗng ⇒ null', () async {
      final s = await _snap('lanh_dao');
      final n = s.nudges.firstWhere((n) => n.id == unitNudgeAnswered);
      expect(n.sender, leader);
      expect(n.recipient, officer);
      expect(n.message, isNull);
      expect(unitTime(n.sentAt), '14:00 01/12');
      expect(unitTime(n.arrivedAt), '14:01 01/12');
      expect(n.reply, 'Đang chờ số liệu thôn');
      expect(unitTime(null), '—');
    });

    test('"Chưa nhận" đúng mốc 2 giờ kể từ gui_luc, chỉ khi toi_luc trống', () async {
      final s = await _snap('lanh_dao');
      final fresh = s.nudges.firstWhere((n) => n.id == unitNudgeFresh);
      final sent = fresh.sentAt!;
      expect(fresh.notArrivedAt(sent.add(const Duration(hours: 2) - const Duration(seconds: 1))), isFalse);
      expect(fresh.notArrivedAt(sent.add(const Duration(hours: 2))), isTrue);
      final answered = s.nudges.firstWhere((n) => n.id == unitNudgeAnswered);
      expect(answered.notArrivedAt(unitFakeNow.add(const Duration(days: 3))), isFalse);
    });

    test('bảng biên nhận (phương án A): một dòng mỗi người nhận, "Chưa nhận" đầu, rồi lần gửi mới trước', () async {
      final s = await _snap('lanh_dao');
      final rows = s.receipts(unitDocId(3), unitFakeNow);
      expect([for (final r in rows) r.person.id], [unitOfficer2, officer]);
      expect(rows.first.notArrived, isTrue);
      expect(rows.last.notArrived, isFalse);
      expect(rows.last.latest.id, unitNudgeAnswered);
      expect(s.receipts(unitDocId(2), unitFakeNow), isEmpty);
    });

    test('đôn đốc mình gửi "Chưa nhận" + mốc vẽ lại kế tiếp', () async {
      final s = await _snap('lanh_dao');
      expect([for (final n in s.notArrived(unitFakeNow)) n.id], [unitNudgeLate]);
      // Đôn đốc 08:15 chuyển sang "Chưa nhận" lúc 10:15 giờ VN.
      expect(s.nextNotArrived(unitFakeNow), DateTime.fromMillisecondsSinceEpoch(unitVnMs(2, 10, 15), isUtc: true));
      final officerSnap = await _snap('cong_chuc');
      expect(officerSnap.notArrived(unitFakeNow), isEmpty, reason: 'chỉ đôn đốc chính mình gửi');
    });

    test('người nhận chọn được: chủ trì + phối hợp đang hoạt động; trưởng bộ phận chỉ người bộ phận mình', () async {
      final s = await _snap('lanh_dao');
      final doc3 = s.doc(unitDocId(3))!;
      expect([for (final p in s.nudgeTargets(doc3)) p.id], [officer, unitOfficer2]);
      final head = await _snap('truong_bo_phan');
      expect([for (final p in head.nudgeTargets(head.doc(unitDocId(3))!)) p.id], [officer]);
      expect(s.nudgeTargets(s.doc(unitDocId(5))!), isEmpty, reason: 'chưa có người chủ trì');
    });

    test('chặn 60 phút cùng văn bản + người nhận (máy chủ `qua_nhieu`)', () async {
      final s = await _snap('lanh_dao');
      expect(s.recentNudge(unitDocId(1), officer, unitFakeNow)?.id, unitNudgeFresh);
      expect(s.recentNudge(unitDocId(1), officer, unitFakeNow.add(const Duration(hours: 1))), isNull);
      expect(s.recentNudge(unitDocId(3), unitOfficer2, unitFakeNow), isNull, reason: '3,5 giờ trước');
      final sent = s.nudges.firstWhere((n) => n.id == unitNudgeFresh).sentAt!;
      // Máy chủ chặn khi `gui_luc > lúc - 60 phút` ⇒ đúng 60 phút là gửi lại được.
      expect(s.recentNudge(unitDocId(1), officer, sent.add(unitNudgeCooldown)), isNull);
      expect(s.recentNudge(unitDocId(1), officer, sent.add(unitNudgeCooldown - const Duration(seconds: 1))), isNotNull);
    });

    test('quyền Đôn đốc theo quyen.json: lãnh đạo trong phạm vi, trưởng bộ phận theo bộ phận, việc đang làm', () async {
      final s = await _snap('lanh_dao');
      expect(UnitPermissions.canNudge(s.me, s.doc(unitDocId(1))!), isTrue);
      expect(UnitPermissions.canNudge(s.me, s.doc(unitDocId(7))!), isFalse, reason: 'đã hoàn thành');
      final head = await _snap('truong_bo_phan');
      expect(UnitPermissions.canNudge(head.me, head.doc(unitDocId(1))!), isTrue);
      expect(UnitPermissions.canNudge(head.me, head.doc(unitDocId(2))!), isFalse, reason: 'bộ phận khác');
      for (final role in ['cong_chuc', 'van_thu']) {
        final o = await _snap(role);
        expect(UnitPermissions.canNudge(o.me, o.doc(unitDocId(1))!), isFalse, reason: role);
      }
      const phamVi = UnitPerson(id: 'pct', name: 'PCT', role: UnitRole.leader, oversees: [unitDeptCulture]);
      expect(UnitPermissions.canNudge(phamVi, s.doc(unitDocId(1))!), isFalse, reason: 'ngoài bộ phận phụ trách');
      expect(UnitPermissions.canNudge(phamVi, s.doc(unitDocId(2))!), isTrue, reason: 'bộ phận phụ trách chủ trì');
    });

    test('nhắc hôm nay của chính mình; tổng hợp lãnh đạo không có văn bản', () async {
      final o = await _snap('cong_chuc');
      expect([for (final r in o.remindersOn('2026-12-02')) r.id], [unitReminderOverdue]);
      expect(o.remindersOn('2026-12-02').single.mark, UnitReminderMark.overdue);
      final s = await _snap('lanh_dao');
      final sum = s.remindersOn('2026-12-02').single;
      expect(sum.id, unitReminderSummary);
      expect(sum.mark, UnitReminderMark.summary);
    });

    test('văn bản không còn trên máy ⇒ không hiện đôn đốc/nhắc của nó; tổng hợp (không văn bản) vẫn giữ', () async {
      const gone = '01900000-0000-7000-8000-0000000001ff';
      final s = await _snap(
        'cong_chuc',
        edit: (e) {
          e.put('don_doc', '01900000-0000-7000-8000-0000000003c1', 1, {
            'van_ban': gone,
            'nguoi_gui': leader,
            'nguoi_nhan': officer,
            'gui_luc': unitVnMs(2, 8, 30),
          }, notify: false);
          e.put('nhac', '01900000-0000-7000-8000-0000000003c2', 1, {
            'van_ban': gone,
            'nguoi_nhan': officer,
            'moc': 'qua_han',
            'ngay': '2026-12-02',
          }, notify: false);
        },
      );
      expect(s.nudges.where((n) => n.doc == gone), isEmpty);
      expect(s.reminders.where((r) => r.doc == gone), isEmpty);
      expect(s.reminders.where((r) => r.id == unitReminderSummary), hasLength(1));
    });

    test('văn bản đã xong/huỷ ⇒ thôi "Chưa nhận" và thôi nhắc đôn đốc chưa phản hồi; thẻ trống', () async {
      void done(FakeUnitEngine e) {
        for (final n in [1, 3]) {
          final r = e.recordList.firstWhere((r) => r.kind == 'van_ban' && r.id == unitDocId(n));
          final d = jsonDecode(r.dataJson) as Map<String, Object?>;
          e.put('van_ban', r.id, 4, {...d, 'trang_thai': n == 1 ? 'hoan_thanh' : 'huy'}, notify: false);
        }
        e.recordList.removeWhere((r) => r.kind == 'nhac');
      }

      final s = await _snap('lanh_dao', edit: done);
      expect(s.notArrived(unitFakeNow), isEmpty);
      expect(unitInboxEmpty(s.inbox(unitFakeNow)), isTrue);
      final o = await _snap('cong_chuc', edit: done);
      expect(o.inbox(unitFakeNow).toMe, isEmpty);
      expect(
        unitInboxEmpty(o.inbox(unitFakeNow)),
        isTrue,
        reason: 'tab Việc của tôi dùng cùng điều kiện ⇒ hiện màn trống',
      );
      final live = await _snap('cong_chuc');
      expect([for (final n in live.inbox(unitFakeNow).toMe) n.id], [unitNudgeFresh]);
    });

    test('nhắc hôm nay: tổng hợp trước, mốc gấp trước, mốc lạ cuối', () async {
      final s = await _snap(
        'cong_chuc',
        edit: (e) {
          for (final (id, moc, doc) in [
            ('01900000-0000-7000-8000-0000000003d1', 'moc_moi', 2),
            ('01900000-0000-7000-8000-0000000003d2', 'truoc_3', 8),
          ]) {
            e.put('nhac', id, 1, {
              'van_ban': unitDocId(doc),
              'nguoi_nhan': officer,
              'moc': moc,
              'ngay': '2026-12-02',
            }, notify: false);
          }
        },
      );
      expect(
        [for (final r in s.remindersOn('2026-12-02')) r.mark],
        [UnitReminderMark.overdue, UnitReminderMark.threeDays, UnitReminderMark.other],
      );
    });

    test('hẹn vẽ lại theo văn bản tính cả đôn đốc người khác gửi (bảng biên nhận)', () async {
      final head = await _snap('truong_bo_phan');
      expect(head.nextNotArrived(unitFakeNow), isNull, reason: 'trưởng bộ phận không gửi đôn đốc nào');
      expect(
        head.nextNotArrived(unitFakeNow, doc: unitDocId(1)),
        DateTime.fromMillisecondsSinceEpoch(unitVnMs(2, 10, 15), isUtc: true),
      );
    });

    test('đã xem tính cả lệnh xem/phản hồi đang chờ gửi', () {
      UnitNudge n(List<String> pending, {Map<String, Object?> data = const {}}) =>
          UnitNudge(UnitItem(kind: 'don_doc', id: 'n', version: 1, data: data, pendingActions: pending));
      expect(n(const []).seen, isFalse);
      expect(n(const ['xac_nhan_da_xem']).seen, isTrue);
      expect(n(const ['phan_hoi_don_doc']).seen, isTrue);
      expect(n(const ['phan_hoi_don_doc']).replyPending, isTrue);
      expect(n(const [], data: {'xem_luc': 1}).seen, isTrue);
    });
  });

  group('giao diện', () {
    testWidgets('lãnh đạo: bảng biên nhận - "Chưa nhận" đầu, cột Tới/Xem/Phản hồi ghi giờ, phản hồi hiện dưới dòng', (
      tester,
    ) async {
      await _pump(tester);
      await _openDoc3(tester);
      final late = find.byKey(ValueKey('unit-receipt-$unitOfficer2'));
      final done = find.byKey(ValueKey('unit-receipt-$officer'));
      await tester.scrollUntilVisible(
        done,
        100,
        scrollable: find
            .descendant(of: find.byKey(ValueKey('unit-detail-${unitDocId(3)}')), matching: find.byType(Scrollable))
            .first,
      );
      await tester.pumpAndSettle();
      expect(late, findsOneWidget);
      expect(tester.getTopLeft(late).dy, lessThan(tester.getTopLeft(done).dy), reason: 'Chưa nhận xếp đầu');
      expect(find.descendant(of: late, matching: find.text('Chưa nhận')), findsOneWidget);
      expect(find.descendant(of: done, matching: find.text('14:01 01/12')), findsOneWidget);
      expect(find.descendant(of: done, matching: find.text('14:35 01/12')), findsOneWidget);
      expect(find.descendant(of: done, matching: find.textContaining('Đang chờ số liệu thôn')), findsOneWidget);
    });

    testWidgets('lãnh đạo: thẻ Nhắc việc ở màn chính có "Chưa nhận" + tổng hợp quá hạn; bấm ⇒ mở văn bản', (
      tester,
    ) async {
      await _pump(tester);
      expect(find.byKey(const ValueKey('unit-inbox')), findsOneWidget);
      expect(find.byKey(const ValueKey('unit-inbox-late-$unitNudgeLate')), findsOneWidget);
      expect(find.text('Tổng hợp quá hạn hôm nay: 2 văn bản'), findsOneWidget);
      expect(find.byKey(const ValueKey('unit-inbox-late-$unitNudgeFresh')), findsNothing, reason: 'mới 45 phút');
      await tester.tap(find.byKey(const ValueKey('unit-inbox-late-$unitNudgeLate')));
      await tester.pumpAndSettle();
      expect(find.byKey(ValueKey('unit-detail-${unitDocId(3)}')), findsOneWidget);
    });

    testWidgets(
      'lãnh đạo đôn đốc ⇒ lệnh don_doc không mã/không base, người chủ trì chọn sẵn; nút ẩn khi đang chờ gửi',
      (tester) async {
        final e = await _pump(tester, phase: UnitEventKind.offline);
        await _openDoc3(tester);
        await tester.tap(find.byKey(const ValueKey('unit-act-nudge')));
        await tester.pumpAndSettle();
        expect(tester.widget<CheckboxListTile>(find.byKey(ValueKey('unit-nudge-to-$officer'))).value, isTrue);
        await tester.tap(find.byKey(ValueKey('unit-nudge-to-$unitOfficer2')));
        await tester.enterText(find.byKey(const ValueKey('unit-nudge-message')), '  Gửi số liệu trước 15 giờ  ');
        await tester.tap(find.byKey(const ValueKey('unit-nudge-send')));
        await tester.pumpAndSettle();
        final c = e.pendingList.single;
        expect(c.action, 'don_doc');
        expect(c.id, isNull);
        expect(c.baseVersion, isNull);
        expect(e.commandData(0), {
          'van_ban': unitDocId(3),
          'nguoi_nhan': [officer, unitOfficer2],
          'loi_nhan': 'Gửi số liệu trước 15 giờ',
        });
        expect(find.byKey(const ValueKey('unit-act-nudge')), findsNothing, reason: 'không gửi hai lần');
        expect(find.text('Chưa gửi'), findsWidgets, reason: 'lệnh đôn đốc hiện ở văn bản được đôn đốc');
      },
    );

    testWidgets('đôn đốc trong 60 phút: người nhận bị khoá, không gửi được; không lời nhắn ⇒ bỏ trường', (
      tester,
    ) async {
      await _pump(tester);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-nudge')));
      await tester.pumpAndSettle();
      final tile = tester.widget<CheckboxListTile>(find.byKey(ValueKey('unit-nudge-to-$officer')));
      expect(tile.onChanged, isNull);
      expect(tile.value, isFalse);
      expect(find.text('Đã đôn đốc lúc 08:15 02/12'), findsOneWidget);
      expect(
        tester
            .widget<FilledButton>(
              find.descendant(of: find.byKey(const ValueKey('unit-nudge-send')), matching: find.byType(FilledButton)),
            )
            .onPressed,
        isNull,
      );
    });

    testWidgets(
      'công chức: thẻ Nhắc việc (đôn đốc mới + nhắc quá hạn); Đã xem ⇒ xac_nhan_da_xem; Phản hồi ⇒ phan_hoi_don_doc',
      (tester) async {
        final e = await _pump(tester, role: 'cong_chuc');
        expect(find.byKey(const ValueKey('unit-inbox-nudge-$unitNudgeFresh')), findsOneWidget);
        expect(find.byKey(const ValueKey('unit-inbox-nudge-$unitNudgeAnswered')), findsNothing, reason: 'đã phản hồi');
        expect(find.byKey(const ValueKey('unit-inbox-reminder-$unitReminderOverdue')), findsOneWidget);
        expect(find.byKey(const ValueKey('unit-inbox-reminder-$unitReminderYesterday')), findsNothing);
        expect(find.text('Đã quá hạn'), findsOneWidget);
        await tester.tap(find.byKey(const ValueKey('unit-inbox-nudge-$unitNudgeFresh')));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('unit-nudge-$unitNudgeFresh')), findsOneWidget);
        expect(find.text('Đề nghị báo cáo tiến độ trước 11 giờ'), findsWidgets);
        expect(find.byKey(const ValueKey('unit-act-nudge')), findsNothing, reason: 'công chức không đôn đốc');
        await tester.tap(find.byKey(const ValueKey('unit-nudge-seen-$unitNudgeFresh')));
        await tester.pumpAndSettle();
        expect(e.pendingList.single.action, 'xac_nhan_da_xem');
        expect(e.pendingList.single.id, unitNudgeFresh);
        expect(e.pendingList.single.baseVersion, isNull);
        expect(e.commandData(0), isEmpty);
        expect(find.byKey(const ValueKey('unit-nudge-seen-$unitNudgeFresh')), findsNothing, reason: 'đã xem (chờ gửi)');
        await tester.tap(find.byKey(const ValueKey('unit-nudge-reply-$unitNudgeFresh')));
        await tester.pumpAndSettle();
        expect(
          tester
              .widget<FilledButton>(
                find.descendant(of: find.byKey(const ValueKey('unit-reply-send')), matching: find.byType(FilledButton)),
              )
              .onPressed,
          isNull,
        );
        await tester.enterText(find.byKey(const ValueKey('unit-reply-text')), ' Đã gửi báo cáo ');
        await tester.pump();
        await tester.tap(find.byKey(const ValueKey('unit-reply-send')));
        await tester.pumpAndSettle();
        expect(e.pendingList[1].action, 'phan_hoi_don_doc');
        expect(e.pendingList[1].id, unitNudgeFresh);
        expect(e.commandData(1), {'phan_hoi': 'Đã gửi báo cáo'});
      },
    );

    testWidgets('đôn đốc bị máy chủ từ chối `qua_nhieu` ⇒ hiện ở văn bản được đôn đốc với lý do rõ', (tester) async {
      final u = unitPlatform();
      seedUnitNudges(u.engine);
      u.engine.failedList.add(
        UnitFailedCommand(
          command: UnitCommand(
            key: 'f1',
            action: 'don_doc',
            dataJson: jsonEncode({
              'van_ban': unitDocId(3),
              'nguoi_nhan': [officer],
            }),
          ),
          code: 'qua_nhieu',
          atMs: 0,
        ),
      );
      await pumpApp(tester, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true});
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      await _openDoc3(tester);
      expect(find.text('Đôn đốc: Người nhận vừa được đôn đốc văn bản này trong 60 phút qua.'), findsOneWidget);
    });

    testWidgets('đôn đốc mới chen lên đầu sau khi bấm Đã xem thẻ cũ ⇒ thẻ mới vẫn có nút Đã xem', (tester) async {
      final e = await _pump(tester, role: 'cong_chuc');
      await tester.tap(find.byKey(const ValueKey('unit-inbox-nudge-$unitNudgeFresh')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-nudge-seen-$unitNudgeFresh')));
      await tester.pumpAndSettle();
      const newer = '01900000-0000-7000-8000-0000000003a4';
      e.put('don_doc', newer, 1, {
        'van_ban': unitDocId(1),
        'nguoi_gui': leader,
        'nguoi_nhan': officer,
        'gui_luc': unitVnMs(2, 8, 50),
      });
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-nudge-seen-$newer')), findsOneWidget);
      expect(find.byKey(const ValueKey('unit-nudge-seen-$unitNudgeFresh')), findsNothing);
    });

    testWidgets('điện thoại: bảng biên nhận gập thành danh sách', (tester) async {
      await _pump(tester, size: const Size(360, 800));
      await _openDoc3(tester);
      await tester.scrollUntilVisible(find.byKey(ValueKey('unit-receipt-$unitOfficer2')), 200);
      final late = find.byKey(ValueKey('unit-receipt-$unitOfficer2'));
      expect(find.descendant(of: late, matching: find.text('Gửi 05:30 02/12 · Tới — · Xem —')), findsOneWidget);
      expect(find.descendant(of: late, matching: find.text('Chưa nhận')), findsOneWidget);
      expect(find.text('Người nhận'), findsNothing, reason: 'không có hàng tiêu đề bảng');
      expect(tester.takeException(), isNull);
    });
  });

  group('đôn đốc nhiều văn bản', () {
    test('người nhận: chủ trì, thêm phối hợp khi chọn; bỏ người vừa được đôn đốc văn bản đó', () async {
      final s = await _snap('lanh_dao');
      UnitDoc doc(int n) => s.docs.firstWhere((d) => d.id == unitDocId(n));
      List<String> to(int n, {bool support = false, Duration later = Duration.zero}) =>
          s.bulkNudgeTargets(doc(n), unitFakeNow.add(later), support: support);
      // Văn bản 1 vừa đôn đốc công chức; hết 60 phút thì nhận lại được.
      expect(to(1), isEmpty);
      expect(to(1, later: const Duration(hours: 2)), [officer]);
      expect(to(3), [officer]);
      expect(to(3, support: true), [officer, unitOfficer2]);
      // Văn bản đã xong không đôn đốc được.
      expect(to(7, support: true), isEmpty);
    });

    testWidgets('điện thoại 360: hai nút + menu, xoá và huỷ nằm trong menu và vẫn chạy được', (tester) async {
      await _pump(tester, size: const Size(360, 800));
      await _openPicker(tester);
      await tester.tap(find.byKey(const ValueKey('unit-pick-all')));
      await tester.pumpAndSettle();
      expect(
        find.descendant(of: find.byKey(const ValueKey('unit-bulk-bar')), matching: find.byType(OutlinedButton)),
        findsNWidgets(2),
      );
      expect(find.byKey(const ValueKey('unit-bulk-nudge')), findsOneWidget);
      expect(find.byKey(const ValueKey('unit-bulk-trash')), findsNothing);
      expect(tester.getSize(find.byKey(const ValueKey('unit-bulk-bar'))).height, lessThan(90));
      await tester.tap(find.byKey(const ValueKey('unit-bulk-more')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-bulk-trash')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('unit-bulk-cancel')));
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
    });

    testWidgets('chọn hết ⇒ mỗi văn bản một lệnh, đúng người, không mã bản ghi; nói rõ số bị bỏ qua', (tester) async {
      final e = await _pump(tester);
      await _openPicker(tester);
      await tester.tap(find.byKey(const ValueKey('unit-pick-all')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-bulk-nudge')));
      await tester.pumpAndSettle();
      expect(_bulkLines(tester), ['Gửi tới 2 người, về 2 văn bản. Mỗi văn bản một đôn đốc riêng.', _skipped(6)]);
      await tester.enterText(find.byKey(const ValueKey('unit-nudge-message')), 'Báo cáo trước 11 giờ');
      await tester.tap(find.byKey(const ValueKey('unit-bulk-nudge-support')));
      await tester.pumpAndSettle();
      expect(_bulkLines(tester), ['Gửi tới 2 người, về 2 văn bản. Mỗi văn bản một đôn đốc riêng.', _skipped(6)]);
      await tester.tap(find.byKey(const ValueKey('unit-nudge-send')));
      await tester.pumpAndSettle();
      expect(e.pendingList, isNotEmpty);
      final byDoc = <Object?, Object?>{};
      for (var i = 0; i < e.pendingList.length; i++) {
        final c = e.pendingList[i];
        expect((c.action, c.id, c.baseVersion), ('don_doc', null, null));
        final data = e.commandData(i);
        expect(data['loi_nhan'], 'Báo cáo trước 11 giờ');
        byDoc[data['van_ban']] = data['nguoi_nhan'];
      }
      expect(byDoc, hasLength(e.pendingList.length));
      expect(byDoc[unitDocId(3)], [officer, unitOfficer2]);
      expect(byDoc.keys, isNot(contains(unitDocId(1))), reason: 'vừa đôn đốc trong 60 phút');
      expect(byDoc.keys, isNot(contains(unitDocId(7))), reason: 'đã xong');
      expect(find.byKey(const ValueKey('unit-bulk-bar')), findsNothing, reason: 'xong thì thôi chọn');
    });

    testWidgets('huỷ ⇒ không gửi gì, lựa chọn còn nguyên', (tester) async {
      final e = await _pump(tester);
      await _openPicker(tester);
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(3)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-bulk-nudge')));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.byType(TextButton)));
      await tester.pumpAndSettle();
      expect(e.pendingList, isEmpty);
      expect(find.byKey(const ValueKey('unit-bulk-bar')), findsOneWidget);
    });

    testWidgets('chủ trì vừa được đôn đốc, còn người phối hợp ⇒ chọn sẵn phối hợp và nói rõ ai không nhận lại', (
      tester,
    ) async {
      final e = await _pump(tester);
      e.put('don_doc', '01900000-0000-7000-8000-0000000003a9', 1, {
        'van_ban': unitDocId(3),
        'nguoi_gui': leader,
        'nguoi_nhan': officer,
        'loi_nhan': '',
        'gui_luc': unitVnMs(2, 8, 50),
      });
      await tester.pumpAndSettle();
      await _openPicker(tester);
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(3)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-bulk-nudge')));
      await tester.pumpAndSettle();
      expect(_bulkLines(tester), [
        'Gửi tới 1 người, về 1 văn bản. Mỗi văn bản một đôn đốc riêng.',
        'Không gửi lại 1 lượt vì người nhận vừa được đôn đốc văn bản đó trong 60 phút qua.',
      ]);
      await tester.tap(find.byKey(const ValueKey('unit-nudge-send')));
      await tester.pumpAndSettle();
      expect(e.commandData(0), {
        'van_ban': unitDocId(3),
        'nguoi_nhan': [unitOfficer2],
      });
    });

    testWidgets('văn thư không có nút đôn đốc nhiều', (tester) async {
      await _pump(tester, role: 'van_thu');
      await _openPicker(tester);
      await tester.tap(find.byKey(const ValueKey('unit-pick-all')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-bulk-bar')), findsOneWidget);
      expect(find.byKey(const ValueKey('unit-bulk-nudge')), findsNothing);
    });
  });
}
