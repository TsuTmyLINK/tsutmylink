import 'dart:async';

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/services/system_directory.dart';

import 'support.dart';

/// Lịch kiểm Danh bạ hệ thống phía giao diện (QT4 mục 2). Chữ ký, chống hạ phiên bản, bản kèm theo và cổng chặn nguồn thử ở bản
/// phát hành kiểm ở `crates/tmylink-core/src/directory/` và `crates/tmylink-ffi/src/api/system_directory.rs`.

SystemDirectoryDto _ban(int so) => SystemDirectoryDto(
  number: so,
  issuedAt: '2026-12-17T03:00:00Z',
  groups: const [SystemGroupDto(key: 'chung', name: 'Chung', icon: '', order: 0)],
  entries: const [
    SystemEntryDto(
      key: 'cong-thong-tin',
      group: 'chung',
      name: 'Cổng thông tin',
      description: '',
      url: 'https://example.gov.vn/',
      keywords: [],
      sso: false,
      order: 0,
    ),
  ],
);

SystemDirectoryCheckDto _updated(int so) =>
    SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.updated, directory: _ban(so));

void main() {
  testWidgets('mở app: hiện bản đang giữ ngay, rồi nhận bản mới từ lượt kiểm', (tester) async {
    final src = FakeSystemDirectory()
      ..held = _ban(1)
      ..checkResult = _updated(2);
    final c = SystemDirectoryController(src, now: DateTime.now);
    var notified = 0;
    c.addListener(() => notified++);
    c.attach();
    await tester.pump();
    expect(c.directory?.number, 2);
    expect(c.lastOutcome, SystemDirectoryOutcome.updated);
    expect(notified, 2, reason: 'bản giữ rồi bản mới');
    expect(src.checks, 1);
    c.dispose();
  });

  testWidgets('mất mạng, bản bị bỏ hay lỗi cầu: giữ nguyên bản tốt cuối', (tester) async {
    final src = FakeSystemDirectory()
      ..held = _ban(3)
      ..checkResult = const SystemDirectoryCheckDto(
        outcome: SystemDirectoryOutcome.rejected,
        reason: 'chữ ký không khớp khoá nào đã ghim',
      );
    final c = SystemDirectoryController(src, now: DateTime.now)..attach();
    await tester.pump();
    expect(c.directory?.number, 3);
    expect(c.lastOutcome, SystemDirectoryOutcome.rejected);

    src.checkError = StateError('cầu hỏng');
    await c.check();
    await tester.pump();
    expect(c.directory?.number, 3);
    expect(c.lastOutcome, SystemDirectoryOutcome.unreachable);
    c.dispose();
  });

  testWidgets('bản dựng không có nguồn: một lượt duy nhất, không lịch định kỳ, không gọi lại khi quay về', (
    tester,
  ) async {
    var clock = DateTime(2026, 12, 17, 8);
    final src = FakeSystemDirectory();
    final c = SystemDirectoryController(src, now: () => clock)..attach();
    await tester.pump();
    expect(c.lastOutcome, SystemDirectoryOutcome.noSource);
    expect(c.directory, isNull);

    await tester.pump(const Duration(hours: 13));
    c.didChangeAppLifecycleState(AppLifecycleState.paused);
    clock = clock.add(const Duration(hours: 1));
    c.didChangeAppLifecycleState(AppLifecycleState.resumed);
    await tester.pump();
    expect(src.checks, 1);
    c.dispose();
  });

  testWidgets('lịch: mỗi 6 giờ, và khi quay lại sau ≥ 30 phút ở nền (dưới 30 phút thì không)', (tester) async {
    var clock = DateTime(2026, 12, 17, 8);
    final src = FakeSystemDirectory()
      ..checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unchanged);
    final c = SystemDirectoryController(src, now: () => clock)..attach();
    await tester.pump();
    expect(src.checks, 1);

    await tester.pump(SystemDirectoryController.period);
    expect(src.checks, 2);

    c.didChangeAppLifecycleState(AppLifecycleState.paused);
    clock = clock.add(const Duration(minutes: 29));
    c.didChangeAppLifecycleState(AppLifecycleState.resumed);
    await tester.pump();
    expect(src.checks, 2);

    c.didChangeAppLifecycleState(AppLifecycleState.hidden);
    clock = clock.add(SystemDirectoryController.backgroundThreshold);
    c.didChangeAppLifecycleState(AppLifecycleState.resumed);
    await tester.pump();
    expect(src.checks, 3);
    c.dispose();

    await tester.pump(SystemDirectoryController.period * 2);
    expect(src.checks, 3, reason: 'đã huỷ thì không kiểm thêm');
  });

  testWidgets('lượt đang chạy thì dùng chung, không gọi mạng chồng', (tester) async {
    final src = FakeSystemDirectory()
      ..checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unchanged);
    final c = SystemDirectoryController(src, now: DateTime.now)..attach();
    unawaited(c.check());
    unawaited(c.check());
    await tester.pump();
    expect(src.checks, 1);
    c.dispose();
  });
}
