// Nhắc việc (P5): lập lịch thuần, bộ lập lịch với sổ giả, màn Cài đặt + bấm thông báo. Dữ liệu GIẢ.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/data/memory_documents.dart';
import 'package:tmylink/src/services/reminders.dart';

import 'support.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('planReminders', () {
    // Thứ Tư 02/12/2026, 9 giờ.
    final now = DateTime(2026, 12, 2, 9);

    List<PlannedReminder> plan({
      int overdue = 0,
      List<String> due = const [],
      Set<int> milestones = const {3, 1, 0},
      int hour = 8,
      int noDue = 0,
    }) => planReminders(
      now: now,
      overdueBeforeToday: overdue,
      openDueDates: due,
      milestones: milestones,
      hour: hour,
      noDueCount: noDue,
    );

    test('không có gì ⇒ không thông báo', () {
      expect(plan(), isEmpty);
    });

    test('giờ nhắc hôm nay đã qua ⇒ bỏ ô hôm nay; chưa qua ⇒ giữ', () {
      expect(plan(overdue: 1).first.at, DateTime(2026, 12, 3, 8));
      final later = plan(overdue: 1, hour: 13);
      expect(later.first.at, DateTime(2026, 12, 2, 13));
      expect(later.first.id, reminderIdBase);
      expect(later, hasLength(reminderHorizonDays));
    });

    test('mặc định 3/1/0: nhắc đúng mốc, không dồn mỗi ngày; quá hạn cộng dồn hằng ngày', () {
      final r = plan(due: ['2026-12-10']);
      final byDay = {for (final x in r) x.at.day: x};
      // 07/12 (trước 3 ngày), 09/12 (trước 1 ngày), 10/12 (đúng hạn), 11-15/12 quá hạn; 08/12 không nhắc.
      expect(byDay.keys, [7, 9, 10, 11, 12, 13, 14, 15]);
      expect(byDay[7]!.ahead, [(3, 1)]);
      expect(byDay[9]!.ahead, [(1, 1)]);
      expect((byDay[10]!.dueToday, byDay[10]!.overdue), (1, 0));
      expect(byDay[10]!.ahead, isEmpty);
      expect(byDay[11]!.overdue, 1);
    });

    test('mốc tuỳ chọn: bỏ "đúng hạn" ⇒ ngày hạn không nhắc; mốc 7 + 2', () {
      final r = plan(due: ['2026-12-10'], milestones: {7, 2});
      expect(r.map((x) => x.at.day).take(3), [3, 8, 11]);
      expect(r[0].ahead, [(7, 1)]);
      expect(r[1].ahead, [(2, 1)]);
      expect(r[2].overdue, 1);
    });

    test('nhiều văn bản trong một ngày: gộp theo mốc, mốc gần trước', () {
      final r = plan(overdue: 1, due: ['2026-12-03', '2026-12-04', '2026-12-06', '2026-12-06']);
      final d3 = r.firstWhere((x) => x.at.day == 3);
      // 03/12: quá hạn 1, tới hạn hôm nay 1 (03/12), sau 1 ngày 1 (04/12), sau 3 ngày 2 (06/12).
      expect(
        d3,
        PlannedReminder(
          id: reminderIdBase + 1,
          at: DateTime(2026, 12, 3, 8),
          overdue: 1,
          dueToday: 1,
          ahead: const [(1, 1), (3, 2)],
        ),
      );
    });

    test('không chọn mốc nào ⇒ chỉ nhắc quá hạn', () {
      final r = plan(due: ['2026-12-05'], milestones: {});
      expect(r.map((x) => x.at.day).first, 6);
      expect(r.every((x) => x.ahead.isEmpty && x.dueToday == 0), isTrue);
    });

    test('chưa có hạn: chỉ thứ Hai, kể cả khi không có gì khác', () {
      final r = plan(noDue: 4);
      expect(r.map((x) => x.at), [DateTime(2026, 12, 7, 8), DateTime(2026, 12, 14, 8)]);
      expect(r.every((x) => x.noDue == 4 && x.overdue == 0), isTrue);
      expect(plan(overdue: 1, noDue: 4).where((x) => x.noDue > 0).map((x) => x.at.weekday).toSet(), {DateTime.monday});
    });

    test('hạn sai định dạng bị bỏ; qua tháng/năm theo lịch', () {
      expect(plan(due: ['không phải ngày', '2026-02-30']), isEmpty);
      final r = planReminders(
        now: DateTime(2026, 12, 30, 9),
        overdueBeforeToday: 0,
        openDueDates: ['2027-01-02'],
        milestones: {3, 1, 0},
        hour: 8,
      );
      expect(r.take(3).map((x) => x.at), [DateTime(2027, 1, 1, 8), DateTime(2027, 1, 2, 8), DateTime(2027, 1, 3, 8)]);
      expect(r[0].ahead, [(1, 1)]);
      expect((r[1].dueToday, r[2].overdue), (1, 1));
    });

    test('nội dung chỉ có số đếm', () {
      final l = lookupAppLocalizations(const Locale('vi'));
      final n = describeReminder(
        l,
        PlannedReminder(id: 1, at: now, overdue: 2, dueToday: 1, ahead: const [(1, 4), (3, 3)], noDue: 5),
      );
      expect(n.title, 'Nhắc việc văn bản');
      expect(
        n.body,
        '2 văn bản quá hạn · 1 tới hạn hôm nay · 4 tới hạn sau 1 ngày · 3 tới hạn sau 3 ngày · 5 chưa có hạn xử lý',
      );
      final one = describeReminder(l, PlannedReminder(id: 1, at: now, overdue: 1, dueToday: 0, ahead: const [(1, 1)]));
      expect(one.body, '1 văn bản quá hạn · 1 tới hạn sau 1 ngày');
    });
  });

  group('cài đặt mốc nhắc', () {
    test('mặc định 3/1/0 + nhắc chưa có hạn; khoá cũ lead_days chuyển sang mốc', () async {
      final s = await freshSettings({});
      expect(s.reminderMilestones, {3, 1, 0});
      expect(s.reminderNoDue, isTrue);
      final old = await freshSettings({'reminders.lead_days': 7});
      expect(old.reminderMilestones, {7, 1, 0});
      final bad = await freshSettings({
        'reminders.milestones': <String>['3', 'x', '99', '0'],
      });
      expect(bad.reminderMilestones, {3, 0});
    });

    test('bật/tắt mốc lưu lại; mốc lạ bị bỏ; rỗng hợp lệ', () async {
      final s = await freshSettings({});
      await s.setReminderMilestone(7, on: true);
      await s.setReminderMilestone(99, on: true);
      await s.setReminderMilestone(3, on: false);
      expect(s.reminderMilestones, {7, 1, 0});
      for (final d in [7, 1, 0]) {
        await s.setReminderMilestone(d, on: false);
      }
      expect(s.reminderMilestones, isEmpty);
    });
  });

  group('ReminderScheduler', () {
    Future<(ReminderScheduler, FakeNotifier, DirectoryChanges, MemoryDocumentRepository)> make({
      Map<String, Object> prefs = const {'reminders.enabled': true},
      MemoryDocumentRepository? docs,
    }) async {
      final s = await freshSettings({'locale': 'vi', ...prefs});
      final n = FakeNotifier();
      final changes = DirectoryChanges();
      final d = docs ?? sampleDocuments();
      final r = ReminderScheduler(documents: d, settings: s, notifier: n, changes: changes, now: () => fakeNow);
      addTearDown(r.dispose);
      addTearDown(changes.dispose);
      return (r, n, changes, d);
    }

    test('bật ⇒ lập lịch theo sổ (văn bản đã xong/không hạn bị bỏ), không lộ trích yếu', () async {
      final (r, n, _, _) = await make();
      await r.reschedule();
      expect(r.state, ReminderState.active);
      // Mẫu: quá hạn 28/11, hạn 02/12 (hôm nay, giờ nhắc 8 giờ đã qua lúc 9 giờ), 04/12, 05/12; 31/12 ngoài cửa sổ.
      expect(r.scheduledCount, 13);
      final first = n.scheduled[reminderIdBase + 1]!;
      expect(first.at, DateTime(2026, 12, 3, 8));
      // Mốc mặc định 3/1/0: 03/12 nhắc văn bản hạn 04/12 (trước 1 ngày); thứ Hai 07/12 thêm văn bản chưa có hạn.
      expect(first.body, '2 văn bản quá hạn · 1 tới hạn sau 1 ngày');
      expect(n.scheduled[reminderIdBase + 2]!.body, '2 văn bản quá hạn · 1 tới hạn hôm nay · 1 tới hạn sau 1 ngày');
      expect(n.scheduled[reminderIdBase + 5]!.body, '4 văn bản quá hạn · 1 chưa có hạn xử lý');
      expect(n.scheduled[reminderIdBase + 6]!.body, '4 văn bản quá hạn');
      for (final x in n.scheduled.values) {
        expect(x.body, isNot(contains('giả')));
        expect(x.body, isNot(contains('UBND')));
      }
    });

    test('tắt ⇒ huỷ hết; hệ điều hành chặn ⇒ huỷ + báo bị chặn; lỗi ⇒ trạng thái lỗi', () async {
      final (r, n, _, _) = await make();
      await r.reschedule();
      expect(n.scheduled, isNotEmpty);
      await r.settings.setRemindersEnabled(false);
      await r.reschedule();
      expect(r.state, ReminderState.off);
      expect(n.scheduled, isEmpty);

      await r.settings.setRemindersEnabled(true);
      n.allowed = false;
      await r.reschedule();
      expect(r.state, ReminderState.blocked);
      expect(n.scheduled, isEmpty);

      n
        ..allowed = true
        ..failWith = StateError('giả lỗi');
      await r.reschedule();
      expect(r.state, ReminderState.failed);
      expect(r.lastError, isA<StateError>());
      n.failWith = null;
      await r.reschedule();
      expect(r.state, ReminderState.active);
    });

    test('nền tảng chưa hỗ trợ ⇒ không gọi hệ điều hành', () async {
      final (r, n, _, _) = await make();
      n.supported = false;
      await r.reschedule();
      expect(r.state, ReminderState.unsupported);
      expect(n.replaces, 0);
    });

    test('sổ đổi / đổi cài đặt ⇒ lập lại; gọi chồng được gộp', () async {
      final (r, n, changes, docs) = await make();
      r.attach();
      await pumpEventQueue();
      final before = n.replaces;
      final d3 = inputOf(await docs.get('d3'));
      await docs.update(
        'd3',
        DocumentInput(
          direction: d3.direction,
          number: d3.number,
          issuer: d3.issuer,
          summary: d3.summary,
          assignee: d3.assignee,
          department: d3.department,
          dueOn: d3.dueOn,
          status: DocStatus.done,
          priority: d3.priority,
          doneOn: '2026-12-02',
          leader: '',
          coDepartments: '',
          expectedOutput: '',
          remark: '',
        ),
      );
      changes.bump();
      await pumpEventQueue();
      expect(n.replaces, greaterThan(before));
      expect(n.scheduled[reminderIdBase + 1]!.body, '2 văn bản quá hạn');
      expect(n.scheduled[reminderIdBase + 2]!.body, '2 văn bản quá hạn · 1 tới hạn sau 1 ngày');

      await r.settings.setReminderNoDue(false);
      await pumpEventQueue();
      expect(n.scheduled[reminderIdBase + 5]!.body, '3 văn bản quá hạn');

      await r.settings.setReminderHour(14);
      await pumpEventQueue();
      expect(n.scheduled[reminderIdBase]!.at, DateTime(2026, 12, 2, 14));

      final calls = n.replaces;
      await Future.wait([r.reschedule(), r.reschedule(), r.reschedule()]);
      expect(n.replaces - calls, 2, reason: 'một lượt đang chạy + đúng một lượt gộp');
    });

    test('nhiều văn bản: phân trang đủ, đếm đúng', () async {
      final many = MemoryDocumentRepository([
        for (var i = 0; i < 450; i++) fakeDoc('x$i', due: '2026-12-0${3 + i % 3}'),
      ]);
      final (r, n, _, _) = await make(docs: many);
      await r.reschedule();
      // 03/12: 150 tới hạn hôm nay, 150 tới hạn 04/12 (mốc 1 ngày); 05/12 không trúng mốc 3 ngày.
      expect(n.scheduled[reminderIdBase + 1]!.body, '150 tới hạn hôm nay · 150 tới hạn sau 1 ngày');
    });
  });

  group('giao diện', () {
    testWidgets('bật nhắc việc: giải thích trước rồi mới xin quyền; huỷ thì không xin', (tester) async {
      final p = FakePlatform()..notifier.allowed = false;
      final (_, s) = await pumpApp(tester, platform: p);
      await tester.tap(find.text('Cài đặt').last);
      await tester.pumpAndSettle();
      final sw = find.byKey(const ValueKey('reminder-switch'));
      await tester.scrollUntilVisible(sw, 200, scrollable: find.byType(Scrollable).last);
      await tester.tap(sw);
      await tester.pumpAndSettle();
      expect(find.text('Cho phép thông báo?'), findsOneWidget);
      await tester.tap(find.text('Huỷ'));
      await tester.pumpAndSettle();
      expect(p.notifier.requests, 0);
      expect(s.remindersEnabled, isFalse);

      await tester.tap(sw);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tiếp tục'));
      await tester.pumpAndSettle();
      expect(p.notifier.requests, 1);
      expect(s.remindersEnabled, isTrue);
      expect(find.text('Đã lập 13 lời nhắc trong 14 ngày tới.'), findsOneWidget);
      expect(p.notifier.scheduled, hasLength(13));
    });

    testWidgets('bị từ chối ⇒ hiện "bị chặn" + Thử lại; đã có quyền ⇒ không hỏi', (tester) async {
      final p = FakePlatform()..notifier.allowed = false;
      p.notifier.grantOnRequest = false;
      await pumpApp(tester, platform: p);
      await tester.tap(find.text('Cài đặt').last);
      await tester.pumpAndSettle();
      final sw = find.byKey(const ValueKey('reminder-switch'));
      await tester.scrollUntilVisible(sw, 200, scrollable: find.byType(Scrollable).last);
      await tester.tap(sw);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Tiếp tục'));
      await tester.pumpAndSettle();
      expect(find.textContaining('đang chặn thông báo'), findsOneWidget);
      p.notifier.allowed = true;
      await tester.tap(find.text('Thử lại'));
      await tester.pumpAndSettle();
      expect(find.text('Đã lập 13 lời nhắc trong 14 ngày tới.'), findsOneWidget);
    });

    testWidgets('đã cho phép sẵn (Windows) ⇒ bật thẳng, chọn giờ nhắc', (tester) async {
      final (p, s) = await pumpApp(tester);
      await tester.tap(find.text('Cài đặt').last);
      await tester.pumpAndSettle();
      final sw = find.byKey(const ValueKey('reminder-switch'));
      await tester.scrollUntilVisible(sw, 200, scrollable: find.byType(Scrollable).last);
      await tester.tap(sw);
      await tester.pumpAndSettle();
      expect(find.text('Cho phép thông báo?'), findsNothing);
      expect(s.remindersEnabled, isTrue);
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('reminder-hour')),
        200,
        scrollable: find.byType(Scrollable).last,
      );
      await tester.tap(find.byKey(const ValueKey('reminder-hour')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('13 giờ').last);
      await tester.pumpAndSettle();
      expect(s.reminderHour, 13);
      expect(p.notifier.scheduled[reminderIdBase]!.at, DateTime(2026, 12, 2, 13));

      // Mốc nhắc: bỏ "Đúng hạn", thêm 7 ngày; tắt nhắc chưa có hạn.
      final onDue = find.byKey(const ValueKey('reminder-milestone-0'));
      await tester.ensureVisible(onDue);
      await tester.pumpAndSettle();
      expect(find.text('Đúng hạn'), findsOneWidget);
      await tester.tap(onDue);
      await tester.tap(find.byKey(const ValueKey('reminder-milestone-7')));
      await tester.pumpAndSettle();
      expect(s.reminderMilestones, {7, 3, 1});
      // 02/12 13 giờ: văn bản hạn 02/12 không còn nhắc "tới hạn hôm nay".
      expect(p.notifier.scheduled[reminderIdBase]!.body, '1 văn bản quá hạn · 1 tới hạn sau 3 ngày');
      final noDue = find.byKey(const ValueKey('reminder-no-due'));
      await tester.ensureVisible(noDue);
      await tester.pumpAndSettle();
      await tester.tap(noDue);
      await tester.pumpAndSettle();
      expect(s.reminderNoDue, isFalse);
    });

    testWidgets('bấm thông báo ⇒ mở Sổ văn bản', (tester) async {
      final (p, _) = await pumpApp(tester, prefs: {'reminders.enabled': true});
      expect(find.byKey(const ValueKey('table-summary')), findsNothing);
      p.notifier.tapController.add(reminderPayloadDocuments);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('table-summary')), findsOneWidget);
    });
  });
}
