// Các màn con và hộp còn lại trên màn nhỏ × cỡ chữ (CN4, phiếu BG-0028): vuốt từ đầu tới cuối màn, mọi lỗi tràn làm test đỏ.
import 'dart:io';
import 'dart:ui' as ui;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/features/shell/home_shell.dart';

import 'support.dart';
import 'unit_activation_test.dart' show FakeUnit;
import 'unit_fakes.dart';

const _kho = [Size(360, 640), Size(640, 360), Size(1024, 700)];
const _coChu = [1.0, 2.0];

Finder _key(String k) => find.byKey(ValueKey(k));

Future<void> _luu(WidgetTester t, String ten) async {
  final thuMuc = Platform.environment['ANH'];
  if (thuMuc == null) return;
  final e = find.byType(MaterialApp).evaluate().single;
  await t.runAsync(() async {
    final i = await captureImage(e);
    final b = await i.toByteData(format: ui.ImageByteFormat.png);
    await File('$thuMuc/$ten.png').writeAsBytes(b!.buffer.asUint8List());
  });
}

Future<void> _vuot(WidgetTester t, double dy) async {
  final kho = t.view.physicalSize;
  await t.dragFrom(Offset(kho.width * 0.85, kho.height * 0.6), Offset(0, dy));
  await t.pumpAndSettle();
}

Future<void> _bam(WidgetTester t, Finder f) async {
  for (var i = 0; i < 60 && f.evaluate().isEmpty; i++) {
    await _vuot(t, -100);
  }
  await t.ensureVisible(f.first);
  await t.pumpAndSettle();
  await t.tap(f.first);
  await t.pumpAndSettle();
}

/// Chụp đầu màn, vuốt tới cuối, chụp cuối màn; không lỗi tràn ở bất kỳ đoạn nào.
Future<void> _cuonHet(WidgetTester t, String ten) async {
  expect(t.takeException(), isNull, reason: ten);
  await _luu(t, 'con-$ten-dau');
  for (var i = 0; i < 25; i++) {
    await _vuot(t, -200);
  }
  await _luu(t, 'con-$ten-cuoi');
  expect(t.takeException(), isNull, reason: ten);
}

/// Bàn phím mở: mọi ô chữ và nút của hộp trên cùng cuộn tới và bấm được.
Future<void> _kiemHop(WidgetTester t, String ten) async {
  expect(t.takeException(), isNull, reason: ten);
  final kho = t.view.physicalSize;
  if (kho.width < 1000) {
    t.view.viewInsets = FakeViewPadding(bottom: kho.height * 0.42);
    await t.pumpAndSettle();
  }
  await _luu(t, 'con-$ten');
  final hop = find.byType(Dialog);
  expect(hop, findsWidgets, reason: ten);
  for (final loai in [EditableText, FilledButton, TextButton]) {
    final o = find.descendant(of: hop.last, matching: find.byType(loai, skipOffstage: false));
    for (var i = 0; i < o.evaluate().length; i++) {
      await t.ensureVisible(o.at(i));
      await t.pumpAndSettle();
      expect(o.at(i).hitTestable(), findsOneWidget, reason: '$ten: $loai thứ $i');
    }
  }
  expect(t.takeException(), isNull, reason: ten);
}

void main() {
  for (final kho in _kho) {
    for (final co in _coChu) {
      final ten = '${kho.width.toInt()}x${kho.height.toInt()}-$co';
      Future<FakePlatform> moMay(WidgetTester t) async {
        t.platformDispatcher.textScaleFactorTestValue = co;
        addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
        final p = FakePlatform()..unit = FakeUnit();
        await pumpApp(t, platform: p, prefs: {'theme': 'light'}, size: kho);
        return p;
      }

      Future<void> moDonVi(WidgetTester t, String vaiTro) async {
        t.platformDispatcher.textScaleFactorTestValue = co;
        addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
        final docs = [
          fakeDoc(unitDocId(1), number: '125/UBND-ĐC', summary: 'Đã đưa lên trước đó (giả)', issued: '2026-12-02'),
          fakeDoc('m2', number: '45/snv - tcbc', summary: 'Nhập lặp số 45 (giả)', issued: '2026-11-25'),
        ];
        final u = unitPlatform(role: vaiTro);
        u.platform.docs.addAll(docs);
        seedUnitNudges(u.engine);
        u.engine
          ..historyList = unitHistorySample()
          ..trashList = [
            for (final n in [41, 42])
              UnitTrashedDoc(
                id: unitDocId(n),
                version: 4,
                incoming: true,
                number: '$n/UBND-NV',
                issuer: 'UBND tỉnh Giả Lập',
                summary: 'Rà soát danh sách cán bộ tham gia lớp bồi dưỡng',
                deletedAtMs: unitFakeNow.subtract(const Duration(days: 2)).millisecondsSinceEpoch,
                deletedBy: unitAccounts['van_thu'],
                canPurge: true,
              ),
          ];
        await pumpApp(t, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true}, size: kho);
        u.engine.emit(UnitEventKind.online);
        await t.pumpAndSettle();
      }

      testWidgets('trên máy: danh bạ, bảng lệnh, tổng quan, cài đặt cuộn hết, $ten', (t) async {
        await moMay(t);
        await _cuonHet(t, 'danh-ba-$ten');
        await _bam(t, find.byIcon(Icons.space_dashboard_outlined));
        await _cuonHet(t, 'tong-quan-$ten');
        await _bam(t, find.byIcon(Icons.settings_outlined));
        await _cuonHet(t, 'cai-dat-$ten');
      });

      testWidgets('trên máy: hệ thống của tôi, thẻ trạng thái, $ten', (t) async {
        final p = await moMay(t);
        await _bam(t, _key('mine-open'));
        await _bam(t, _key('mine-group-g1'));
        await _bam(t, _key('mine-group-g2'));
        await _cuonHet(t, 'cua-toi-chon-$ten');
        expect(p.repo.mine, hasLength(3));
        await t.tap(find.byType(BackButton));
        await t.pumpAndSettle();
        await _cuonHet(t, 'cua-toi-danh-ba-$ten');
      });

      testWidgets('trên máy: nhập tệp văn bản, $ten', (t) async {
        final p = await moMay(t);
        await _bam(t, find.byIcon(Icons.description_outlined));
        await openSampleImport(t, p);
        await _cuonHet(t, 'nhap-tep-$ten');
      });

      testWidgets('trên máy: hộp đặt PIN, trang kích hoạt đơn vị, $ten', (t) async {
        await moMay(t);
        await _bam(t, find.byIcon(Icons.settings_outlined));
        await _bam(t, _key('lock-switch'));
        await _kiemHop(t, 'pin-$ten');
        t.view.resetViewInsets();
        Navigator.of(t.element(find.byType(Dialog).last)).pop();
        await t.pumpAndSettle();
        await AppScope.of(t.element(find.byType(HomeShell))).lock.setPin('1234');
        await t.pump();
        await _bam(t, _key('unit-entry'));
        await _cuonHet(t, 'kich-hoat-$ten');
      });

      testWidgets('đơn vị: thùng rác, $ten', (t) async {
        await moDonVi(t, 'lanh_dao');
        await _bam(t, find.byIcon(Icons.folder_shared_outlined));
        await _bam(t, _key('unit-trash-open'));
        await _cuonHet(t, 'thung-rac-$ten');
      });

      testWidgets('đơn vị: chọn nhiều, đôn đốc cả lô, $ten', (t) async {
        await moDonVi(t, 'lanh_dao');
        await _bam(t, _key('unit-kpi-overdue'));
        await _bam(t, _key('unit-pick-start'));
        await _bam(t, _key('unit-pick-all'));
        await _luu(t, 'con-chon-nhieu-$ten');
        if (_key('unit-bulk-nudge').evaluate().isEmpty) await _bam(t, _key('unit-bulk-more'));
        await _bam(t, _key('unit-bulk-nudge'));
        await _kiemHop(t, 'don-doc-lo-$ten');
      });

      testWidgets('đơn vị: lịch sử sửa, $ten', (t) async {
        await moDonVi(t, 'lanh_dao');
        await _bam(t, _key('unit-kpi-overdue'));
        await _bam(t, _key('unit-doc-${unitDocId(1)}'));
        await _bam(t, _key('unit-history-open'));
        await _cuonHet(t, 'lich-su-$ten');
      });

      testWidgets('đơn vị: xuất sổ, đưa văn bản lên, $ten', (t) async {
        await moDonVi(t, 'van_thu');
        await _bam(t, find.byIcon(Icons.folder_shared_outlined));
        await _bam(t, _key('unit-registry-open'));
        await _kiemHop(t, 'xuat-so-$ten');
        t.view.resetViewInsets();
        Navigator.of(t.element(find.byType(Dialog).last)).pop();
        await t.pumpAndSettle();
        await _bam(t, find.byIcon(Icons.settings_outlined));
        await _bam(t, _key('unit-upload-entry'));
        await _cuonHet(t, 'dua-len-$ten');
      });

      testWidgets('công chức: việc của tôi, phản hồi đôn đốc, đề nghị gia hạn, $ten', (t) async {
        await moDonVi(t, 'cong_chuc');
        await _bam(t, _key('unit-inbox-nudge-$unitNudgeFresh'));
        await _bam(t, _key('unit-nudge-reply-$unitNudgeFresh'));
        await _kiemHop(t, 'phan-hoi-$ten');
        t.view.resetViewInsets();
        Navigator.of(t.element(find.byType(Dialog).last)).pop();
        await t.pumpAndSettle();
        final nut = _key('unit-act-requestExtension');
        if (nut.evaluate().isEmpty) await _bam(t, _key('unit-act-more'));
        await _bam(t, nut);
        await _kiemHop(t, 'gia-han-$ten');
      });
    }
  }
}
