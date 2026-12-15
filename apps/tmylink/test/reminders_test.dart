// Nhắc việc (P5): lập lịch thuần, bộ lập lịch với sổ giả, màn Cài đặt + bấm thông báo. Dữ liệu GIẢ.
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
    final now = DateTime(2026, 12, 2, 9);

    List<PlannedReminder> plan({int overdue = 0, List<String> due = const [], int lead = 3, int hour = 8}) =>
        planReminders(now: now, overdueBeforeToday: overdue, openDueDates: due, leadDays: lead, hour: hour);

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

    test('quá hạn cộng dồn, tới hạn đúng ngày, sắp tới hạn trong lead ngày', () {
      final r = plan(overdue: 1, due: ['2026-12-02', '2026-12-04', '2026-12-05']);
      final byDay = {for (final x in r) x.at.day: x};
      // 03/12: quá hạn = 1 + văn bản hạn 02/12; sắp tới hạn (04-06/12) = 2.
      expect(
        byDay[3],
        PlannedReminder(id: reminderIdBase + 1, at: DateTime(2026, 12, 3, 8), overdue: 2, dueToday: 0, dueSoon: 2),
      );
      expect((byDay[4]!.overdue, byDay[4]!.dueToday, byDay[4]!.dueSoon), (2, 1, 1));
      expect((byDay[5]!.overdue, byDay[5]!.dueToday, byDay[5]!.dueSoon), (3, 1, 0));
      expect((byDay[15]!.overdue, byDay[15]!.dueToday, byDay[15]!.dueSoon), (4, 0, 0));
    });

    test('chỉ nhắc từ khi vào khoảng lead; hạn sai định dạng bị bỏ', () {
      final r = plan(due: ['2026-12-10', 'không phải ngày', '2026-02-30'], lead: 2);
      // 08-09/12 sắp tới hạn, 10/12 tới hạn, 11-15/12 quá hạn (hết cửa sổ 14 ngày).
      expect(r.map((x) => x.at.day), [8, 9, 10, 11, 12, 13, 14, 15]);
      expect(r.take(2).every((x) => x.dueSoon == 1 && x.overdue == 0), isTrue);
      expect((r[2].dueToday, r[3].overdue), (1, 1));
    });

    test('qua tháng/năm theo lịch', () {
      final r = planReminders(
        now: DateTime(2026, 12, 30, 9),
        overdueBeforeToday: 0,
        openDueDates: ['2027-01-02'],
        leadDays: 3,
        hour: 8,
      );
      expect(r.take(4).map((x) => x.at), [
        DateTime(2026, 12, 31, 8),
        DateTime(2027, 1, 1, 8),
        DateTime(2027, 1, 2, 8),
        DateTime(2027, 1, 3, 8),
      ]);
      expect((r[2].dueToday, r[3].overdue), (1, 1));
    });

    test('nội dung chỉ có số đếm', () {
      final l = lookupAppLocalizations(const Locale('vi'));
      final n = describeReminder(l, PlannedReminder(id: 1, at: now, overdue: 2, dueToday: 1, dueSoon: 3), 3);
      expect(n.title, 'Nhắc việc văn bản');
      expect(n.body, '2 văn bản quá hạn · 1 tới hạn hôm nay · 3 sắp tới hạn trong 3 ngày');
      final one = describeReminder(l, PlannedReminder(id: 1, at: now, overdue: 1, dueToday: 0, dueSoon: 1), 1);
      expect(one.body, '1 văn bản quá hạn · 1 sắp tới hạn trong 1 ngày');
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
      expect(first.body, '2 văn bản quá hạn · 2 sắp tới hạn trong 3 ngày');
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
      expect(n.scheduled[reminderIdBase + 1]!.body, '2 văn bản quá hạn · 1 sắp tới hạn trong 3 ngày');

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
      // 03/12: 150 tới hạn hôm nay, 300 sắp tới hạn (04-05/12).
      expect(n.scheduled[reminderIdBase + 1]!.body, '150 tới hạn hôm nay · 300 sắp tới hạn trong 3 ngày');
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
