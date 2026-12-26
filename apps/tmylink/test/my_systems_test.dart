// "Hệ thống của tôi" (CN5, ADR-0028): chọn, xem phần của tôi, trạng thái, đồng ý giám sát; danh bạ giống nhau ở hai chế độ; lối vào theo vai trò.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/data/directory_repository.dart';
import 'package:tmylink/src/features/directory/my_systems.dart';
import 'package:tmylink/src/features/directory/system_tile.dart';
import 'package:tmylink/src/features/shell/home_shell.dart';

import 'support.dart';
import 'unit_fakes.dart';

Finder _key(String k) => find.byKey(ValueKey(k));

Future<void> _tap(WidgetTester t, Finder f) async {
  await t.ensureVisible(f);
  await t.pumpAndSettle();
  await t.tap(f);
  await t.pumpAndSettle();
}

/// Tên các thẻ hệ thống theo thứ tự trên màn.
List<String> _tiles(WidgetTester t) => [for (final w in t.widgetList<SystemTile>(find.byType(SystemTile))) w.system.id];

void main() {
  testWidgets('chưa chọn thì hiện tất cả; chọn rồi thì mở vào phần của tôi, luôn xem được tất cả', (t) async {
    final (p, _) = await pumpApp(t, size: const Size(1366, 1600));
    expect(_tiles(t), hasLength(6));
    expect(_key('mine-view'), findsNothing);
    expect(_key('mine-status'), findsNothing);

    await _tap(t, _key('mine-open'));
    await _tap(t, _key('mine-group-g1'));
    await _tap(t, _key('mine-vanban'));
    expect(p.repo.mine, {'motcua', 'dvc', 'vanban'});
    expect(find.text('Đã chọn 3/6 hệ thống'), findsOneWidget);
    final g3 = t.widget<CheckboxListTile>(_key('mine-group-g3'));
    expect(g3.value, isNull, reason: 'nhóm chọn một phần');

    await t.tap(find.byType(BackButton));
    await t.pumpAndSettle();
    expect(_tiles(t), ['motcua', 'dvc', 'vanban']);
    await _tap(t, find.text('Tất cả (6)'));
    expect(_tiles(t), hasLength(6));
    await _tap(t, find.text('Của tôi (3)'));
    expect(_tiles(t), hasLength(3));
  });

  testWidgets('tìm trong màn chọn, chọn nhóm chỉ tính mục đang hiện', (t) async {
    final (p, _) = await pumpApp(t);
    await _tap(t, _key('mine-open'));
    await t.enterText(_key('mine-search'), 'thu dien tu');
    await t.pumpAndSettle();
    expect(_key('mine-thudientu'), findsOneWidget);
    expect(_key('mine-vanban'), findsNothing);
    await _tap(t, _key('mine-group-g3'));
    expect(p.repo.mine, {'thudientu'});
    await t.enterText(_key('mine-search'), 'zzz');
    await t.pumpAndSettle();
    expect(find.text('Không có hệ thống nào khớp.'), findsOneWidget);
  });

  testWidgets('ghi lỗi thì báo và ô đánh dấu trở về đúng thứ đang lưu', (t) async {
    final (p, _) = await pumpApp(t);
    await _tap(t, _key('mine-open'));
    p.repo.mineError = const ApiError(code: 'db.sqlite', detail: '');
    await _tap(t, _key('mine-dvc'));
    expect(t.widget<CheckboxListTile>(_key('mine-dvc')).value, isFalse);
    expect(p.repo.mine, isEmpty);
    expect(find.byType(SnackBar), findsOneWidget);
  });

  testWidgets('mục đã ghim vẫn hiện dù không nằm trong phần của tôi', (t) async {
    final p = FakePlatform();
    p.repo.mine.add('dvc');
    await p.repo.setPinned('hotich', pinned: true);
    await pumpApp(t, platform: p);
    expect(_tiles(t), ['hotich', 'dvc']);
  });

  testWidgets('lựa chọn đồng bộ từ máy khác tới thì danh bạ đổi theo', (t) async {
    final (p, _) = await pumpApp(t);
    p.repo.mine.add('hotich');
    AppScope.of(t.element(find.byType(HomeShell))).changes.bump();
    await t.pumpAndSettle();
    expect(_tiles(t), ['hotich']);
  });

  group('trạng thái', () {
    test('đếm theo lượt kiểm cuối trong 24 giờ, lượt cũ hơn là chưa kiểm', () {
      final systems = sampleSystems();
      final s = MySystemsStatus.of(systems, sampleHealth(), fakeNow);
      expect((s.total, s.up, s.slow.length, s.down.length, s.unchecked), (6, 1, 1, 1, 3));
      expect(s.last, fakeNow.subtract(const Duration(minutes: 12)));
      final late = MySystemsStatus.of(systems, sampleHealth(), fakeNow.add(const Duration(hours: 25)));
      expect((late.up, late.unchecked, late.last), (0, 6, null));
    });

    testWidgets('thẻ trạng thái ở Danh bạ và Tổng quan nêu tên hệ thống lỗi', (t) async {
      final p = FakePlatform();
      p.repo.mine.addAll(['motcua', 'hotich', 'vanban']);
      await pumpApp(t, platform: p);
      expect(find.text('Trạng thái 3 hệ thống của tôi'), findsOneWidget);
      expect(find.text('1 hoạt động'), findsOneWidget);
      expect(find.text('1 chưa kiểm'), findsOneWidget);
      expect(find.text('Không truy cập được: Hộ tịch điện tử (mẫu)'), findsOneWidget);
      expect(find.textContaining('Kiểm gần nhất lúc 08:48 02/12'), findsOneWidget);
      await openDashboard(t);
      await t.scrollUntilVisible(
        find.text('Trạng thái 3 hệ thống của tôi'),
        200,
        scrollable: find.byType(Scrollable).last,
      );
      expect(find.text('Không truy cập được: Hộ tịch điện tử (mẫu)'), findsOneWidget);
    });

    testWidgets('bật theo dõi: hỏi trước, chỉ bật các mục đã chọn, bỏ qua mục vừa đổi tên miền', (t) async {
      final repo = sampleRepository(empty: true)
        ..pendingSystemDirectory = (
          sampleGroups(),
          [
            fakeSystem('a', 'Hệ thống A', group: 'g1'),
            fakeSystem('b', 'Hệ thống B', group: 'g1', movedFrom: 'cu.example'),
            fakeSystem('c', 'Hệ thống C', group: 'g1'),
          ],
        );
      await repo.applySystemDirectory();
      repo.mine.addAll(['a', 'b']);
      final p = FakePlatform(repo: repo);
      await pumpApp(t, platform: p);
      await _tap(t, _key('mine-monitor'));
      expect(find.text('Theo dõi 1 hệ thống của tôi'), findsOneWidget);
      await _tap(t, find.text('Huỷ'));
      expect(repo.monitorOn, isFalse);
      expect((await repo.systems()).any((s) => s.monitor), isFalse, reason: 'không đồng ý thì không đổi gì');

      await _tap(t, _key('mine-monitor'));
      await _tap(t, _key('monitor-confirm'));
      expect(repo.monitorOn, isTrue);
      expect(
        [
          for (final s in await repo.systems())
            if (s.monitor) s.id,
        ],
        ['a'],
      );
      expect(find.textContaining('1 hệ thống vừa đổi tên miền'), findsOneWidget);
    });
  });

  testWidgets('liên kết đổi trong lúc hộp đồng ý đang mở ⇒ không giám sát tên miền mới', (t) async {
    final repo = sampleRepository(empty: true)
      ..pendingSystemDirectory = (sampleGroups(), [fakeSystem('a', 'Hệ thống A', group: 'g1')]);
    await repo.applySystemDirectory();
    repo.mine.add('a');
    await pumpApp(t, platform: FakePlatform(repo: repo));
    await _tap(t, _key('mine-monitor'));
    await repo.removeSystems();
    repo.pendingSystemDirectory = (const [], [fakeSystem('a', 'Hệ thống A', group: 'g1', movedFrom: 'cu.example')]);
    await repo.applySystemDirectory();
    await _tap(t, _key('monitor-confirm'));
    expect((await repo.systems()).single.monitor, isFalse);
    expect(repo.monitorOn, isFalse);
    expect(find.textContaining('1 hệ thống vừa đổi tên miền'), findsOneWidget);
  });

  testWidgets('hộp đồng ý nêu cả hệ thống khác đã bật cờ từ trước', (t) async {
    final p = FakePlatform();
    p.repo.mine.add('dvc');
    for (final s in await p.repo.systems()) {
      await p.repo.setSystemMonitor(s.id, on: s.id == 'hotich' || s.id == 'vanban');
    }
    await pumpApp(t, platform: p);
    await _tap(t, _key('mine-monitor'));
    expect(find.text('Theo dõi 1 hệ thống của tôi'), findsOneWidget);
    expect(find.textContaining('2 hệ thống khác bạn đã bật giám sát từ trước'), findsOneWidget);
  });

  testWidgets('hai chế độ cùng một danh bạ, cùng thứ tự, cùng lựa chọn', (t) async {
    final u = unitPlatform(role: 'cong_chuc');
    u.platform.repo.mine.addAll(['vanban', 'motcua']);
    final (_, s) = await pumpApp(t, platform: u.platform);
    u.engine.emit(UnitEventKind.online);
    await t.pumpAndSettle();
    final local = _tiles(t);
    expect(local, ['motcua', 'vanban']);
    await s.setUnitModeOn(true);
    await t.pumpAndSettle();
    await _tap(t, find.byIcon(Icons.apps_outlined).first);
    expect(_tiles(t), local);
  });

  for (final (role, documents, upload) in const [
    ('lanh_dao', true, true),
    ('truong_bo_phan', true, false),
    ('van_thu', true, true),
    ('cong_chuc', true, false),
    ('quan_tri', false, false),
  ]) {
    testWidgets(
      'vai trò $role: mục Văn bản ${documents ? 'có' : 'không'}, đưa văn bản lên ${upload ? 'có' : 'không'}',
      (t) async {
        final u = unitPlatform(role: role);
        await pumpApp(t, platform: u.platform, prefs: {'unit.mode_on': true});
        u.engine.emit(UnitEventKind.online);
        await t.pumpAndSettle();
        expect(find.byIcon(Icons.folder_shared_outlined), documents ? findsWidgets : findsNothing);
        await _tap(t, find.byIcon(Icons.settings_outlined).first);
        expect(find.text('Cài đặt'), findsWidgets);
        expect(_key('settings-mine'), findsOneWidget);
        expect(_key('unit-entry'), findsOneWidget);
        expect(_key('unit-upload-entry'), upload ? findsOneWidget : findsNothing);
        await _tap(t, find.byIcon(Icons.apps_outlined).first);
        expect(find.byType(SystemTile), findsWidgets);
      },
    );
  }
}
