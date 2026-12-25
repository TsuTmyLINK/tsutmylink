// Ma trận khổ màn × cỡ chữ (CN4, phiếu BG-0028): lỗi tràn là test đỏ, nội dung không bị phần ghim cố định che.
// Đặt ANH=<thư mục> để xuất ảnh từng bước (không chạy trong CI).
import 'dart:io';
import 'dart:ui' as ui;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';

import 'support.dart';
import 'unit_fakes.dart';

const _dienThoai = [Size(360, 640), Size(390, 844), Size(640, 360), Size(844, 390)];
const _mayTinh = [Size(1024, 700), Size(2560, 1440)];
const _coChu = [1.0, 1.3, 2.0];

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

Future<void> _bam(WidgetTester t, Finder f) async {
  // Dòng nằm dưới màn chưa được dựng: vuốt như người dùng, tối đa 20 lần.
  for (var i = 0; i < 20 && f.evaluate().isEmpty; i++) {
    await t.dragFrom(t.getCenter(find.byType(MaterialApp)), const Offset(0, -80));
    await t.pumpAndSettle();
  }
  await t.ensureVisible(f);
  await t.pumpAndSettle();
  await t.tap(f);
  await t.pumpAndSettle();
}

void main() {
  for (final kho in _dienThoai + _mayTinh) {
    for (final co in _coChu) {
      final ten = '${kho.width.toInt()}x${kho.height.toInt()}-$co';

      Future<void> mo(WidgetTester t, {required bool donVi}) async {
        t.platformDispatcher.textScaleFactorTestValue = co;
        addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
        if (!donVi) {
          await pumpApp(t, prefs: {'theme': 'light'}, size: kho);
          return;
        }
        final u = unitPlatform(role: 'lanh_dao');
        seedUnitNudges(u.engine);
        await pumpApp(t, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true}, size: kho);
        u.engine.emit(UnitEventKind.online);
        await t.pumpAndSettle();
      }

      testWidgets('chế độ Trên máy, bốn mục, $ten', (t) async {
        await mo(t, donVi: false);
        const muc = [Icons.description_outlined, Icons.space_dashboard_outlined, Icons.settings_outlined];
        for (final (i, icon) in muc.indexed) {
          await _bam(t, find.byIcon(icon).first);
          expect(t.takeException(), isNull);
          await _luu(t, 'may-$i-$ten');
        }
      });

      testWidgets('chế độ Đơn vị: đọc được văn bản và gửi được đôn đốc, $ten', (t) async {
        await mo(t, donVi: true);
        await _luu(t, 'dv-chinh-$ten');
        await _bam(t, find.byKey(const ValueKey('unit-kpi-overdue')));
        await _luu(t, 'dv-ds-$ten');
        await _bam(t, find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
        await _luu(t, 'dv-chi-tiet-$ten');

        // Vùng đọc văn bản chiếm ít nhất nửa màn và cuộn được tới dòng cuối.
        final chiTiet = find.byKey(ValueKey('unit-detail-${unitDocId(1)}'));
        final cuon = find.descendant(of: chiTiet, matching: find.byType(Scrollable)).first;
        expect(t.getSize(cuon).height, greaterThanOrEqualTo(kho.height * 0.5));
        final cuoi = find.byKey(const ValueKey('unit-history-open'));
        await t.scrollUntilVisible(cuoi, 200, scrollable: cuon);
        await t.ensureVisible(cuoi);
        await t.pumpAndSettle();
        expect(t.getBottomLeft(cuoi).dy, lessThanOrEqualTo(t.getBottomLeft(cuon).dy + 1));

        final donDoc = find.byKey(const ValueKey('unit-act-nudge'));
        if (donDoc.evaluate().isEmpty) await _bam(t, find.byKey(const ValueKey('unit-act-more')));
        await t.tap(donDoc);
        await t.pumpAndSettle();
        // Bàn phím mở: ô lời nhắn vẫn hiện trên bàn phím, nút gửi bấm được.
        if (_dienThoai.contains(kho)) {
          t.view.viewInsets = FakeViewPadding(bottom: kho.height * 0.42 * t.view.devicePixelRatio);
          addTearDown(t.view.resetViewInsets);
        }
        final loiNhan = find.byKey(const ValueKey('unit-nudge-message'));
        await t.ensureVisible(loiNhan);
        await t.pumpAndSettle();
        await t.enterText(loiNhan, 'Báo cáo trước 16 giờ');
        await t.pumpAndSettle();
        await _luu(t, 'dv-don-doc-$ten');
        expect(t.takeException(), isNull);
        expect(find.byKey(const ValueKey('unit-nudge-send')).hitTestable(), findsOneWidget);
        expect(find.descendant(of: loiNhan, matching: find.byType(EditableText)).hitTestable(), findsOneWidget);
      });
    }
  }
}
