// Giám sát truy cập (P6, ADR-0007): nội dung thông báo, lịch (máy tính/Android), Cài đặt, thẻ hệ thống, màn nạp gói.
// KHÔNG có mạng: kho giả trả kết quả dựng sẵn.
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/data/directory_repository.dart';
import 'package:tmylink/src/services/monitor_service.dart';

import 'support.dart';

MonitorEvent event(String id, MonitorEventKind kind, {int? certMs, int latency = 4200}) => MonitorEvent(
  systemId: id,
  name: 'Hệ thống $id',
  kind: kind,
  probe: ProbeDto(
    checkedMs: DateTime(2026, 12, 3, 9).millisecondsSinceEpoch,
    state: kind == MonitorEventKind.down ? HealthState.down : HealthState.slow,
    latencyMs: latency,
    certExpiresMs: certMs,
  ),
);

void main() {
  final vi = lookupAppLocalizations(const Locale('vi'));
  final en = lookupAppLocalizations(const Locale('en'));

  test('nội dung thông báo: chỉ tên + số đo, mã ổn định, ô chứng thư tách ô tình trạng', () {
    final down = describeMonitorEvent(vi, event('a', MonitorEventKind.down));
    expect(down.title, 'Hệ thống a không truy cập được');
    expect(down.body, isNot(contains('http')));
    final slow = describeMonitorEvent(vi, event('a', MonitorEventKind.slow));
    expect(slow.id, down.id, reason: 'cùng hệ thống ⇒ thông báo mới thay thông báo cũ');
    expect(slow.body, 'Phản hồi sau 4200 ms.');
    final cert = describeMonitorEvent(
      vi,
      event('a', MonitorEventKind.certExpiring, certMs: DateTime(2026, 12, 15).millisecondsSinceEpoch),
    );
    expect(cert.id, isNot(down.id));
    expect(cert.id, inInclusiveRange(monitorCertIdBase, monitorCertIdBase + 499));
    expect(down.id, inInclusiveRange(monitorStateIdBase, monitorStateIdBase + 499));
    expect(cert.body, contains('15/12/2026'));
    expect(
      describeMonitorEvent(
        en,
        event('a', MonitorEventKind.certExpiring, certMs: DateTime(2026, 12, 15).millisecondsSinceEpoch),
      ).body,
      contains('2026-12-15'),
    );
    expect(monitorNoticeId('a', MonitorEventKind.down), monitorNoticeId('a', MonitorEventKind.recovered));
    expect(describeMonitorEvent(en, event('b', MonitorEventKind.recovered)).title, 'Hệ thống b is reachable again');
  });

  group('lịch', () {
    late FakeNotifier notifier;
    late FakeMonitorBackground bg;
    late DirectoryChanges changes;
    setUp(() {
      notifier = FakeNotifier();
      bg = FakeMonitorBackground();
      changes = DirectoryChanges();
    });

    Future<MonitorScheduler> start(
      DirectoryRepository repo, {
      bool os = false,
      Map<String, Object> prefs = const {},
    }) async {
      bg.osScheduled = os;
      final s = await freshSettings({'locale': 'vi', ...prefs});
      final m = MonitorScheduler(repository: repo, settings: s, notifier: notifier, background: bg, changes: changes);
      addTearDown(m.dispose);
      await m.attach();
      return m;
    }

    test('mặc định TẮT: không chạy lượt nào, huỷ lịch nền còn sót', () async {
      final repo = sampleRepository();
      final m = await start(repo, os: true);
      expect(m.enabled, isFalse);
      expect(repo.dueRuns, 0);
      expect(bg.calls, ['cancel']);
    });

    test('máy tính: bật ⇒ chạy ngay trong app, sự kiện ⇒ thông báo, tắt ⇒ dừng', () async {
      final repo = sampleRepository()
        ..nextRun = MonitorRunDto(checked: 2, events: [event('motcua', MonitorEventKind.down)], last: null);
      final m = await start(repo);
      await m.setEnabled(true);
      expect(repo.monitorOn, isTrue);
      expect(repo.dueRuns, 1);
      expect(notifier.shown.values.single.$1, 'Hệ thống motcua không truy cập được');
      expect(notifier.shown.values.single.$3, monitorPayloadDashboard);
      expect(changes.revision, 1);
      await m.setEnabled(false);
      expect(repo.monitorOn, isFalse);
      await m.runDue();
      expect(repo.dueRuns, 1);
      expect(bg.calls, ['cancel', 'cancel'], reason: 'mở app khi tắt + bấm tắt đều huỷ lịch nền');
    });

    test('không được phép thông báo ⇒ vẫn kiểm, không hiện gì', () async {
      notifier.allowed = false;
      final repo = sampleRepository()
        ..nextRun = MonitorRunDto(checked: 1, events: [event('motcua', MonitorEventKind.down)], last: null);
      final m = await start(repo);
      await m.setEnabled(true);
      expect(repo.dueRuns, 1);
      expect(notifier.shown, isEmpty);
    });

    test('Android: lịch của hệ điều hành theo chu kỳ, mặc định chỉ Wi-Fi; đổi cài đặt ⇒ lập lại', () async {
      final repo = sampleRepository();
      final m = await start(repo, os: true, prefs: {'monitor.interval_min': 60});
      await m.setEnabled(true);
      expect(repo.dueRuns, 0, reason: 'Android không hẹn giờ trong app');
      expect(bg.calls.last, 'schedule 60 wifi');
      await m.settings.setMonitorAllowMetered(true);
      await pumpEventQueue();
      expect(bg.calls.last, 'schedule 60 metered');
      await m.settings.setMonitorIntervalMin(7);
      expect(m.settings.monitorIntervalMin, 60, reason: 'giá trị ngoài danh sách bị bỏ qua');
    });
  });

  testWidgets('Cài đặt: bật giám sát phải qua hộp thoại giải thích', (tester) async {
    final (p, _) = await pumpApp(tester);
    await tester.tap(find.text('Cài đặt').last);
    await tester.pumpAndSettle();
    final sw = find.byKey(const ValueKey('monitor-switch'));
    await tester.ensureVisible(sw);
    await tester.pumpAndSettle();
    expect(tester.widget<SwitchListTile>(sw).value, isFalse);
    await tester.tap(sw);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Huỷ').last);
    await tester.pumpAndSettle();
    expect(p.repo.monitorOn, isFalse);
    await tester.tap(sw);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('monitor-confirm')));
    await tester.pumpAndSettle();
    expect(p.repo.monitorOn, isTrue);
    expect(find.byKey(const ValueKey('monitor-interval')), findsOneWidget);
    expect(find.textContaining('chỉ chạy khi app đang mở'), findsOneWidget);
    expect(find.textContaining('Chưa hệ thống nào bật giám sát'), findsOneWidget);
  });

  testWidgets('Danh bạ: menu ⋮ bật giám sát + Kiểm ngay', (tester) async {
    final (p, _) = await pumpApp(tester);
    await tester.tap(find.byKey(const ValueKey('actions-motcua')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bật giám sát'));
    await tester.pumpAndSettle();
    expect((await p.repo.systems()).firstWhere((s) => s.id == 'motcua').monitor, isTrue);
    expect(find.byKey(const ValueKey('monitored-motcua')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('actions-motcua')));
    await tester.pumpAndSettle();
    expect(find.text('Tắt giám sát'), findsOneWidget);
    await tester.tap(find.text('Kiểm ngay'));
    await tester.pumpAndSettle();
    expect(p.repo.checkedNow, ['motcua']);
    expect(find.textContaining('truy cập được (120 ms)'), findsOneWidget);
  });

  testWidgets('nạp gói: ô gợi ý giám sát + quyền nội bộ mặc định KHÔNG chọn', (tester) async {
    final (p, _) = await pumpApp(tester);
    p.packPicker.next = 'goi-noi-bo'.codeUnits;
    await tester.tap(find.text('Nhập gói cấu hình'));
    await tester.pumpAndSettle();
    expect(find.text('Gói gợi ý giám sát 1 hệ thống'), findsOneWidget);
    expect(find.text('Gói xin quyền kiểm 2 địa chỉ trong mạng nội bộ'), findsOneWidget);
    final box = find.byKey(const ValueKey('pack-monitor-moi'));
    expect(tester.widget<CheckboxListTile>(box).value, isFalse);
    expect(tester.widget<CheckboxListTile>(find.byKey(const ValueKey('pack-allow-private'))).value, isFalse);
    // Cài khi không chọn gì.
    await tester.tap(find.byKey(const ValueKey('pack-install')));
    await tester.pumpAndSettle();
    expect(p.repo.lastPackChoice?.monitor, isEmpty);
    expect(p.repo.lastPackChoice?.allowPrivate, isFalse);
    // Lần sau chọn cả hai.
    p.packPicker.next = 'goi-noi-bo'.codeUnits;
    await tester.tap(find.text('Nhập gói cấu hình'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('pack-monitor-moi')));
    await tester.ensureVisible(find.byKey(const ValueKey('pack-allow-private')));
    await tester.tap(find.byKey(const ValueKey('pack-allow-private')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('pack-install')));
    await tester.pumpAndSettle();
    expect(p.repo.lastPackChoice?.monitor, ['moi']);
    expect(p.repo.lastPackChoice?.allowPrivate, isTrue);
  });
}
