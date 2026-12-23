// Thông báo chế độ Đơn vị (TT5 mốc B3): luật mốc bản Dart khớp server/src/nhac.ts (giờ VN quanh nửa đêm, ngày nghỉ gửi sớm, dồn mốc),
// lịch cục bộ dự phòng 14 ngày theo người nhận, thông báo trực tiếp chỉ số đếm, khử trùng lặp theo mã nhắc (văn bản, mốc, ngày).

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/features/unit_work/unit_alerts.dart';
import 'package:tmylink/src/features/unit_work/unit_work_model.dart';
import 'package:tmylink/src/services/reminders.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';

const _me = 'toi';
const _dept = 'bp-dia-chinh';

UnitItem _item(String kind, String id, Map<String, Object?> data, {List<String> pending = const []}) =>
    UnitItem(kind: kind, id: id, version: 1, data: data, pendingActions: pending);

UnitDoc _doc(
  String id,
  String due, {
  String? lead = _me,
  List<String> support = const [],
  String state = 'dang_xu_ly',
}) => UnitDoc(
  _item('van_ban', id, {
    'han_xu_ly': due,
    'trang_thai': state,
    'bo_phan_chu_tri': _dept,
    'nguoi_chu_tri': lead,
    'nguoi_phoi_hop': support,
  }),
);

UnitSnapshot _snap({
  List<UnitDoc> docs = const [],
  List<UnitReminder> reminders = const [],
  List<UnitNudge> nudges = const [],
  UnitRole role = UnitRole.officer,
  String? config,
}) {
  final me = UnitPerson(id: _me, name: 'Tôi', dept: _dept, role: role);
  return UnitSnapshot(
    me: me,
    unitName: 'UBND',
    depts: const [],
    people: {_me: me},
    docs: docs,
    reminders: reminders,
    nudges: nudges,
    reminderConfig: config,
  );
}

UnitReminder _nhac(String id, String doc, String moc, String day, {String to = _me}) =>
    UnitReminder(_item('nhac', id, {'van_ban': doc, 'nguoi_nhan': to, 'moc': moc, 'ngay': day}));

UnitNudge _dd(String id, String doc, DateTime sent, {String to = _me, int? seen, List<String> pending = const []}) =>
    UnitNudge(
      _item('don_doc', id, {
        'van_ban': doc,
        'nguoi_gui': 'lanh-dao',
        'nguoi_nhan': to,
        'gui_luc': sent.millisecondsSinceEpoch,
        'xem_luc': seen,
      }, pending: pending),
    );

final class _Store implements UnitAlertStore {
  String? value;
  @override
  Future<String?> read() async => value;
  @override
  Future<void> write(String? v) async => value = v;
}

void main() {
  late AppLocalizations l;
  setUpAll(() async => l = await AppLocalizations.delegate.load(const Locale('vi')));

  const cfg = UnitReminderConfig();

  group('luật mốc (bản Dart của nhac.ts)', () {
    test('hạn thứ hai 28/12: truoc_1 (chủ nhật) và truoc_3 (thứ sáu) dồn về thứ sáu ⇒ chỉ mốc gấp nhất', () {
      expect(cfg.markOn('2026-12-28', '2026-12-25'), UnitReminderMark.oneDay);
      expect(cfg.markOn('2026-12-28', '2026-12-26'), isNull, reason: 'thứ bảy nghỉ');
      expect(cfg.markOn('2026-12-28', '2026-12-27'), isNull, reason: 'chủ nhật nghỉ');
      expect(cfg.markOn('2026-12-28', '2026-12-28'), UnitReminderMark.dueToday);
      expect(cfg.markOn('2026-12-28', '2026-12-29'), UnitReminderMark.overdue);
      expect(cfg.markOn('2026-12-28', '2026-12-24'), isNull);
    });

    test('hạn thứ năm 31/12: truoc_3 thứ hai, truoc_1 thứ tư; ngày lễ đẩy sớm về ngày làm việc liền trước', () {
      expect(cfg.markOn('2026-12-31', '2026-12-28'), UnitReminderMark.threeDays);
      expect(cfg.markOn('2026-12-31', '2026-12-30'), UnitReminderMark.oneDay);
      const holiday = UnitReminderConfig(holidays: {'2026-12-31'});
      expect(
        holiday.markOn('2026-12-31', '2026-12-30'),
        UnitReminderMark.dueToday,
        reason: 'hạn rơi ngày lễ ⇒ dồn với truoc_1',
      );
      expect(holiday.markOn('2026-12-31', '2026-12-31'), isNull);
    });

    test('cấu hình: đọc trường hợp lệ, trường hỏng ⇒ mặc định của trường đó; quá hạn "khong" ⇒ không nhắc sau hạn', () {
      final c = UnitReminderConfig.parse(
        '{"truoc_ngay":[1],"gio":"08:15","qua_han":"khong","ngay_nghi":[7],"ngay_le":["x"]}',
      );
      expect(c.before, {1});
      expect((c.hour, c.minute, c.overdue), (8, 15, false));
      expect(c.weekend, {7});
      expect(c.holidays, isEmpty);
      expect(c.markOn('2026-12-28', '2026-12-29'), isNull);
      final bad = UnitReminderConfig.parse('{"gio":"25:00","ngay_nghi":[1,2,3,4,5,6,7]}');
      expect((bad.hour, bad.minute), (7, 30));
      expect(bad.weekend, {6, 7});
      expect(UnitReminderConfig.parse('không phải JSON').before, {3, 1});
    });

    test('giờ Việt Nam quanh nửa đêm: 16:59 UTC vẫn là hôm nay, 17:00 UTC sang ngày mới; 07:30 VN = 00:30 UTC', () {
      expect(vietnamDay(DateTime.utc(2026, 12, 24, 16, 59)), '2026-12-24');
      expect(vietnamDay(DateTime.utc(2026, 12, 24, 17)), '2026-12-25');
      expect(cfg.at('2026-12-25'), DateTime.utc(2026, 12, 25, 0, 30));
    });
  });

  group('lịch cục bộ dự phòng', () {
    // 25/12 06:00 giờ VN (trước giờ nhắc).
    final now = DateTime.utc(2026, 12, 24, 23);

    test('người nhận như máy chủ: chủ trì mọi mốc, phối hợp chỉ đúng hạn, trưởng bộ phận nhận thay khi chưa giao + quá hạn', () {
      final s = _snap(
        docs: [
          _doc('A', '2026-12-28'),
          _doc('B', '2026-12-28', lead: 'nguoi-khac', support: [_me]),
          _doc('C', '2026-12-28', lead: 'nguoi-khac'),
          _doc('D', '2026-12-28', state: 'hoan_thanh'),
        ],
      );
      final slots = planUnitSlots(snapshot: s, config: cfg, now: now);
      final byDay = {for (final x in slots) x.day: x.keys};
      expect(byDay['2026-12-25'], {unitReminderKey('A', UnitReminderMark.oneDay, '2026-12-25')});
      expect(byDay['2026-12-28'], {
        unitReminderKey('A', UnitReminderMark.dueToday, '2026-12-28'),
        unitReminderKey('B', UnitReminderMark.dueToday, '2026-12-28'),
      });
      expect(byDay['2026-12-29'], {unitReminderKey('A', UnitReminderMark.overdue, '2026-12-29')});
      expect(byDay.containsKey('2026-12-26'), isFalse, reason: 'không nhắc ngày nghỉ');
      expect(slots.first.at, DateTime.utc(2026, 12, 25, 0, 30));
      expect(slots.first.id, unitSlotIdBase);
      expect(slots.every((x) => x.id < unitSlotIdBase + unitSlotDays), isTrue);

      final head = _snap(
        role: UnitRole.deptHead,
        docs: [
          _doc('C', '2026-12-28', lead: 'nguoi-khac'),
          _doc('E', '2026-12-28', lead: null),
        ],
      );
      final h = {for (final x in planUnitSlots(snapshot: head, config: cfg, now: now)) x.day: x.keys};
      expect(h['2026-12-25'], {
        unitReminderKey('E', UnitReminderMark.oneDay, '2026-12-25'),
      }, reason: 'chưa giao ⇒ nhận thay');
      expect(h['2026-12-29'], {
        unitReminderKey('C', UnitReminderMark.overdue, '2026-12-29'),
        unitReminderKey('E', UnitReminderMark.overdue, '2026-12-29'),
      });
    });

    test('đã qua giờ nhắc hôm nay ⇒ bỏ ô hôm nay; khoá đã thông báo ⇒ bỏ khỏi ô', () {
      final s = _snap(docs: [_doc('A', '2026-12-25'), _doc('B', '2026-12-30')]);
      final after = planUnitSlots(snapshot: s, config: cfg, now: DateTime.utc(2026, 12, 25, 1));
      expect(after.first.day, '2026-12-28');
      final done = {unitReminderKey('A', UnitReminderMark.dueToday, '2026-12-25')};
      final before = planUnitSlots(snapshot: s, config: cfg, now: now, done: done);
      expect(before.first.day, '2026-12-25');
      expect(before.first.keys, {unitReminderKey('B', UnitReminderMark.threeDays, '2026-12-25')});
    });

    test('nội dung chỉ số đếm, mốc gấp trước', () {
      final body = describeUnitCounts(l, {UnitReminderMark.threeDays: 2, UnitReminderMark.overdue: 1});
      expect(body, '${l.reminderOverdue(1)} · ${l.reminderDueIn(2, 3)}');
    });
  });

  group('thông báo trực tiếp', () {
    final now = DateTime.utc(2026, 12, 25, 2); // 09:00 giờ VN 25/12.

    test('chỉ nhắc hôm nay của mình + đôn đốc tới mình trong 24 giờ chưa xem, văn bản còn đang làm', () {
      final s = _snap(
        docs: [
          _doc('A', '2026-12-25'),
          _doc('X', '2026-12-25', state: 'hoan_thanh'),
        ],
        reminders: [
          _nhac('n1', 'A', 'dung_han', '2026-12-25'),
          _nhac('n2', 'A', 'truoc_1', '2026-12-24'),
          _nhac('n3', '', 'tong_hop', '2026-12-25'),
          _nhac('n4', 'X', 'dung_han', '2026-12-25'),
        ],
        nudges: [
          _dd('d1', 'A', now.subtract(const Duration(minutes: 5))),
          _dd('d2', 'A', now.subtract(const Duration(hours: 25))),
          _dd('d3', 'A', now.subtract(const Duration(minutes: 5)), seen: 1),
          _dd('d4', 'A', now.subtract(const Duration(minutes: 5)), pending: ['xac_nhan_da_xem']),
          _dd('d5', 'A', now.subtract(const Duration(minutes: 5)), to: 'nguoi-khac'),
          _dd('d6', 'X', now.subtract(const Duration(minutes: 5))),
        ],
      );
      final f = freshUnitAlerts(snapshot: s, now: now);
      expect(f.reminders.map((r) => r.id), ['n1', 'n3']);
      expect(f.nudges.map((n) => n.id), ['d1']);
      final again = freshUnitAlerts(
        snapshot: s,
        now: now,
        done: {unitReminderKey('A', UnitReminderMark.dueToday, '2026-12-25'), unitNudgeKey('d1')},
      );
      expect(again.reminders.map((r) => r.id), ['n3']);
      expect(again.nudges, isEmpty);
    });
  });

  group('bộ điều phối', () {
    late FakeNotifier n;
    late _Store store;
    late ValueNotifier<UnitSnapshot?> snap;
    late DateTime clock;
    late UnitAlerts alerts;

    setUp(() {
      n = FakeNotifier();
      store = _Store();
      snap = ValueNotifier(null);
      clock = DateTime.utc(2026, 12, 24, 23); // 06:00 VN 25/12.
      alerts = UnitAlerts(
        source: snap,
        read: () => snap.value,
        notifier: n,
        store: store,
        localizations: l,
        now: () => clock,
      );
    });

    test('đôn đốc mới ⇒ một thông báo kênh đôn đốc, chỉ số đếm; lượt sau không lặp', () async {
      snap.value = _snap(docs: [_doc('A', '2027-01-20')], nudges: [_dd('d1', 'A', clock), _dd('d2', 'A', clock)]);
      await alerts.sync();
      expect(n.shown[unitNudgeNoticeId], (l.unitNotifyNudgeTitle, l.unitNotifyNudgeBody(2), unitPayloadHome));
      expect(n.channels[unitNudgeNoticeId], NoticeChannel.nudges);
      expect(n.shown[unitNudgeNoticeId]!.$2, isNot(contains('A')), reason: 'không lộ mã/nội dung');
      n.shown.clear();
      await alerts.sync();
      expect(n.shown, isEmpty);
    });

    test(
      'ô cục bộ đã tới giờ ⇒ nhắc máy chủ cùng khoá không hiện lại; nhắc máy chủ tới trước ⇒ ô cục bộ bỏ khoá đó',
      () async {
        snap.value = _snap(docs: [_doc('A', '2026-12-28'), _doc('B', '2026-12-25')]);
        await alerts.sync();
        final first = n.scheduled[unitSlotIdBase]!;
        expect(first.at, DateTime.utc(2026, 12, 25, 0, 30));
        expect(first.payload, unitPayloadHome);
        expect(first.body, '${l.reminderDueToday(1)} · ${l.reminderDueIn(1, 1)}');

        // 07:31 VN: ô hôm nay đã hiện; nhắc máy chủ của B (dung_han hôm nay) về ⇒ không thông báo lại.
        clock = DateTime.utc(2026, 12, 25, 0, 31);
        snap.value = _snap(
          docs: [_doc('A', '2026-12-28'), _doc('B', '2026-12-25')],
          reminders: [_nhac('n1', 'B', 'dung_han', '2026-12-25')],
        );
        await alerts.sync();
        expect(n.shown, isEmpty);
        expect(n.scheduled.containsKey(unitSlotIdBase), isFalse, reason: 'ô hôm nay đã qua');

        // Nhắc máy chủ của A cho 28/12 về sớm (trước giờ ô cục bộ 28/12) ⇒ hiện ngay, ô 28/12 bỏ khoá đó.
        clock = DateTime.utc(2026, 12, 28, 0, 29);
        snap.value = _snap(docs: [_doc('A', '2026-12-28')], reminders: [_nhac('n2', 'A', 'dung_han', '2026-12-28')]);
        await alerts.sync();
        expect(n.shown[unitReminderNoticeId]?.$2, l.reminderDueToday(1));
        expect(n.channels[unitReminderNoticeId], NoticeChannel.reminders);
        expect(n.scheduled.values.where((x) => x.at == DateTime.utc(2026, 12, 28, 0, 30)), isEmpty);
      },
    );

    test('chưa được phép ⇒ không hiện, không lập lịch, không ghi sổ; rời đơn vị ⇒ huỷ lịch + xoá sổ', () async {
      snap.value = _snap(docs: [_doc('A', '2026-12-28')], nudges: [_dd('d1', 'A', clock)]);
      n.allowed = false;
      await alerts.sync();
      expect(n.shown, isEmpty);
      expect(n.scheduled, isEmpty);
      expect(store.value, isNull);
      n.allowed = true;
      await alerts.sync();
      expect(n.shown, isNotEmpty);
      expect(n.scheduled, isNotEmpty);
      expect(store.value, isNotNull);
      await clearUnitAlerts(n, store);
      expect(n.scheduled, isEmpty);
      expect(store.value, isNull);
    });

    test('sổ dọn khoá cũ hơn 60 ngày; sổ hỏng ⇒ bắt đầu sổ mới', () {
      final lg = UnitAlertLedger(done: {'d|cu': '2026-10-01', 'd|moi': '2026-12-01'})
        ..prune(DateTime.utc(2026, 12, 25));
      expect(lg.done.keys, ['d|moi']);
      expect(UnitAlertLedger.parse('{rác').done, isEmpty);
      final back = UnitAlertLedger.parse(lg.encode());
      expect(back.done, lg.done);
    });

    test('lỗi hệ điều hành ⇒ nuốt, không ném ra', () async {
      snap.value = _snap(nudges: [_dd('d1', 'A', clock)], docs: [_doc('A', '2027-01-20')]);
      n.failWith = StateError('giả lỗi');
      await expectLater(alerts.sync(), completes);
    });
  });
}
