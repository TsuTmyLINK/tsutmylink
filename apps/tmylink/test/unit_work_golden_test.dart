// Golden chế độ Đơn vị (TT4 mốc D) ở 4 khổ chuẩn: màn chính Lãnh đạo, Văn bản đơn vị có ngăn chi tiết, Việc của tôi
// (công chức), Sổ đăng ký (văn thư). Golden PHẢI sinh bằng Flutter ghim (~/tools/flutter-3.50.3): `--update-goldens`.
// Dữ liệu là dữ liệu giả (test/unit_fakes.dart).

import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';

import 'support.dart';
import 'unit_fakes.dart';

const _sizes = {
  'dien-thoai-360': Size(360, 800),
  'may-tinh-bang-768': Size(768, 1024),
  'laptop-1366': Size(1366, 768),
  'man-hinh-1920': Size(1920, 1080),
};

Future<void> _pump(
  WidgetTester tester, {
  required String role,
  required Size size,
  String theme = 'light',
  bool nudges = false,
  bool files = false,
  bool trash = false,
  bool history = false,
}) async {
  final u = unitPlatform(role: role);
  if (nudges) seedUnitNudges(u.engine);
  if (files) seedUnitFiles(u.engine);
  if (history) u.engine.historyList = unitHistorySample();
  if (trash) {
    u.engine.trashList = [
      for (final (n, number, summary) in const [
        (41, '402/UBND-NV', 'Rà soát danh sách cán bộ tham gia lớp bồi dưỡng'),
        (42, '', 'Văn bản nhập trùng, đã có trong sổ'),
      ])
        UnitTrashedDoc(
          id: unitDocId(n),
          version: 4,
          incoming: true,
          number: number,
          issuedOn: '2026-11-20',
          issuer: 'UBND tỉnh Giả Lập',
          summary: summary,
          deletedAtMs: unitFakeNow.subtract(Duration(days: n - 40)).millisecondsSinceEpoch,
          deletedBy: unitAccounts['van_thu'],
          canPurge: true,
        ),
    ];
  }
  await pumpApp(tester, platform: u.platform, prefs: {'theme': theme, 'unit.mode_on': true}, size: size);
  u.engine.emit(UnitEventKind.online);
  await tester.pumpAndSettle();
}

void main() {
  for (final MapEntry(key: name, value: size) in _sizes.entries) {
    testWidgets('golden đơn vị - lãnh đạo trễ hạn $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size);
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-lanh-dao-$name-sang.png'));
    });

    testWidgets('golden đơn vị - văn bản + chi tiết $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-van-ban-$name-sang.png'));
    });
  }

  testWidgets('golden đơn vị - lãnh đạo trễ hạn laptop-1366 (tối)', (tester) async {
    await _pump(tester, role: 'lanh_dao', size: const Size(1366, 768), theme: 'dark');
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-lanh-dao-laptop-1366-toi.png'));
  });

  for (final (name, size) in const [('dien-thoai-360', Size(360, 800)), ('laptop-1366', Size(1366, 768))]) {
    testWidgets('golden đơn vị - chọn nhiều văn bản $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-pick-start')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-pick-all')));
      await tester.pumpAndSettle();
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-chon-nhieu-$name-sang.png'));
    });

    testWidgets('golden đơn vị - lịch sử sửa $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size, history: true);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      final open = find.byKey(const ValueKey('unit-history-open'));
      await tester.scrollUntilVisible(
        open,
        200,
        scrollable: find
            .descendant(of: find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), matching: find.byType(Scrollable))
            .first,
      );
      await tester.ensureVisible(open);
      await tester.pumpAndSettle();
      await tester.tap(open);
      await tester.pumpAndSettle();
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-lich-su-$name-sang.png'));
    });

    testWidgets('golden đơn vị - thùng rác $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size, trash: true);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-trash-open')));
      await tester.pumpAndSettle();
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-thung-rac-$name-sang.png'));
    });
  }

  for (final (name, size) in const [('dien-thoai-360', Size(360, 800)), ('laptop-1366', Size(1366, 768))]) {
    testWidgets('golden đơn vị - việc của tôi $name (sáng)', (tester) async {
      await _pump(tester, role: 'cong_chuc', size: size);
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-viec-cua-toi-$name-sang.png'));
    });

    testWidgets('golden đơn vị - sổ đăng ký $name (sáng)', (tester) async {
      await _pump(tester, role: 'van_thu', size: size);
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-so-dang-ky-$name-sang.png'));
    });
  }

  testWidgets('golden đơn vị - hộp giao việc laptop-1366 (tối)', (tester) async {
    await _pump(tester, role: 'lanh_dao', size: const Size(1366, 768), theme: 'dark');
    await tester.tap(find.byKey(const ValueKey('unit-kpi-unassigned')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(5)}')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-act-assign')));
    await tester.pumpAndSettle();
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-giao-viec-laptop-1366-toi.png'));
  });

  // TT5 mốc B2: thẻ Nhắc việc + bảng biên nhận phương án A (máy rộng: bảng; điện thoại: danh sách).
  for (final (name, size) in const [('dien-thoai-360', Size(360, 800)), ('laptop-1366', Size(1366, 768))]) {
    testWidgets('golden đơn vị - nhắc việc lãnh đạo $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size, nudges: true);
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-nhac-viec-$name-sang.png'));
    });

    testWidgets('golden đơn vị - bảng biên nhận $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size, nudges: true);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-waitingExtension')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(3)}')));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.byKey(ValueKey('unit-receipts-${unitDocId(3)}')),
        200,
        scrollable: find
            .descendant(of: find.byKey(ValueKey('unit-detail-${unitDocId(3)}')), matching: find.byType(Scrollable))
            .first,
      );
      await tester.pumpAndSettle();
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-bien-nhan-$name-sang.png'));
    });
  }

  // TT6 mốc C: khu tệp đính kèm (đã gửi, chờ gửi, bị từ chối) + kẹp giấy ở danh sách.
  for (final (name, size) in const [('dien-thoai-360', Size(360, 800)), ('laptop-1366', Size(1366, 768))]) {
    testWidgets('golden đơn vị - tệp đính kèm $name (sáng)', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: size, files: true);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('unit-file-out-t2')),
        200,
        scrollable: find
            .descendant(of: find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), matching: find.byType(Scrollable))
            .first,
      );
      await tester.pumpAndSettle();
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-tep-$name-sang.png'));
    });
  }

  // TT7 mốc A: đưa văn bản trên máy lên đơn vị.
  for (final (name, size, theme) in const [
    ('dien-thoai-360', Size(360, 800), 'dark'),
    ('laptop-1366', Size(1366, 768), 'light'),
  ]) {
    testWidgets('golden đơn vị - đưa văn bản lên $name ($theme)', (tester) async {
      final u = unitPlatform(role: 'van_thu');
      u.platform.docs.addAll([
        fakeDoc(unitDocId(1), number: '125/UBND-ĐC', summary: 'Đã đưa lên trước đó (giả)', issued: '2026-12-02'),
        fakeDoc('m1', number: '9/MẬT', summary: 'Có dấu hiệu mật (giả)', issued: '2026-12-02'),
        fakeDoc('m2', number: '45/snv - tcbc', summary: 'Nhập lặp số 45 (giả)', issued: '2026-11-25'),
      ]);
      await u.platform.docs.addAttachment(unitDocId(1), 'Kế hoạch.pdf', Uint8List(10));
      await pumpApp(tester, platform: u.platform, prefs: {'theme': theme, 'unit.mode_on': true}, size: size);
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Cài đặt').last);
      await tester.pumpAndSettle();
      final entry = find.byKey(const ValueKey('unit-upload-entry'));
      await tester.scrollUntilVisible(entry, 300, scrollable: find.byType(Scrollable).last);
      await tester.ensureVisible(entry);
      await tester.pumpAndSettle();
      await tester.tap(entry);
      await tester.pumpAndSettle();
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-dua-len-$name.png'));
    });
  }

  testWidgets('golden đơn vị - việc của tôi có đôn đốc laptop-1366 (tối)', (tester) async {
    await _pump(tester, role: 'cong_chuc', size: const Size(1366, 768), theme: 'dark', nudges: true);
    await tester.tap(find.byKey(const ValueKey('unit-inbox-nudge-$unitNudgeFresh')));
    await tester.pumpAndSettle();
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/don-vi-don-doc-den-laptop-1366-toi.png'));
  });

  // Không tràn ở khổ cực hẹp/cực rộng (PLAN P4).
  for (final w in const [320.0, 3840.0]) {
    testWidgets('đơn vị không tràn ở $w px', (tester) async {
      await _pump(tester, role: 'lanh_dao', size: Size(w, w < 1000 ? 640 : 2160), nudges: true);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  }
}
