import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/data/directory_repository.dart';
import 'package:tmylink/src/data/memory_directory.dart';
import 'package:tmylink/src/features/directory/directory_page.dart';
import 'package:tmylink/src/services/system_directory.dart';

import 'support.dart';

/// Ghép Danh bạ hệ thống vào kho khi mở app và khi có bản mới (QT4 mục 3). Luật ghép (giữ ghim, tắt giám sát khi đổi liên kết) test ở
/// `crates/tmylink-core/tests/system_directory.rs`.

(List<GroupDto>, List<SystemDto>) _noiDung(String ten) => (
  const [],
  [
    SystemDto(
      id: 'hb-$ten',
      name: ten,
      url: 'https://example.gov.vn/$ten',
      description: '',
      sso: false,
      packId: '@danhba',
      sortOrder: 0,
      pinned: false,
      monitor: false,
    ),
  ],
);

Future<void> _moDanhBa(WidgetTester tester) async {
  await tester.tap(find.text('Danh bạ').first);
  await tester.pumpAndSettle();
  expect(find.byType(DirectoryPage), findsOneWidget);
}

void main() {
  testWidgets('mở app: bản đang giữ được ghép vào kho, màn Danh bạ hiện ngay', (tester) async {
    final repo = MemoryDirectoryRepository()..pendingSystemDirectory = _noiDung('cong-thong-tin');
    await pumpApp(tester, platform: FakePlatform(repo: repo));
    await _moDanhBa(tester);
    expect(find.text('cong-thong-tin'), findsOneWidget);
  });

  testWidgets('có bản mới khi app đang chạy: ghép lại và màn đang mở tự tải lại', (tester) async {
    final repo = MemoryDirectoryRepository();
    final p = FakePlatform(repo: repo);
    p.systemDirectory.checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unchanged);
    await pumpApp(tester, platform: p);
    await _moDanhBa(tester);
    expect(find.text('muc-moi'), findsNothing);
    final before = repo.applies;

    repo.pendingSystemDirectory = _noiDung('muc-moi');
    p.systemDirectory.checkResult = const SystemDirectoryCheckDto(
      outcome: SystemDirectoryOutcome.updated,
      directory: SystemDirectoryDto(number: 2, issuedAt: '2026-12-18T00:00:00Z', groups: [], entries: []),
    );
    await tester.pump(SystemDirectoryController.period);
    await tester.pumpAndSettle();
    expect(repo.applies, before + 1);
    expect(find.text('muc-moi'), findsOneWidget);
  });

  testWidgets('ghép lỗi không chặn mở app', (tester) async {
    final repo = sampleRepository()..applyError = StateError('hỏng');
    await pumpApp(tester, platform: FakePlatform(repo: repo));
    expect(repo.applies, 1);
    await _moDanhBa(tester);
    expect(tester.takeException(), isNull);
  });
}
