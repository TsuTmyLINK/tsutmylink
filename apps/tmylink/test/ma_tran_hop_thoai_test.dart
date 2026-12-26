// Mọi hộp thoại chính trên màn nhỏ × cỡ chữ, bàn phím đang mở (CN4, phiếu BG-0028): cuộn tới được từng ô nhập, nút luôn bấm được.
import 'dart:io';
import 'dart:ui' as ui;

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';

import 'support.dart';
import 'unit_fakes.dart';

const _kho = [Size(360, 640), Size(640, 360), Size(1024, 700)];
const _coChu = [1.0, 2.0];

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

/// Mở bàn phím rồi kiểm: không tràn, mọi ô chữ và mọi nút của hộp cuộn tới và bấm được.
Future<void> _kiemHop(WidgetTester t, Size kho, String ten) async {
  expect(t.takeException(), isNull, reason: ten);
  if (kho.width < 1000) {
    t.view.viewInsets = FakeViewPadding(bottom: kho.height * 0.42 * t.view.devicePixelRatio);
    addTearDown(t.view.resetViewInsets);
    await t.pumpAndSettle();
  }
  await _luu(t, ten);
  expect(t.takeException(), isNull, reason: ten);
  final hop = find.byType(Dialog);
  expect(hop, findsWidgets, reason: ten);
  for (final loai in [EditableText, FilledButton, TextButton, OutlinedButton]) {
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

      Future<void> mo(WidgetTester t, {String? vaiTro}) async {
        t.platformDispatcher.textScaleFactorTestValue = co;
        addTearDown(t.platformDispatcher.clearTextScaleFactorTestValue);
        if (vaiTro == null) {
          await pumpApp(t, prefs: {'theme': 'light'}, size: kho);
          return;
        }
        final u = unitPlatform(role: vaiTro);
        await pumpApp(t, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true}, size: kho);
        u.engine.emit(UnitEventKind.online);
        await t.pumpAndSettle();
      }

      for (final viec in const ['assign', 'progress', 'complete', 'changeDue', 'register', 'cancel']) {
        testWidgets('đơn vị, hộp $viec, $ten', (t) async {
          await mo(t, vaiTro: 'lanh_dao');
          await _bam(t, find.byKey(const ValueKey('unit-kpi-overdue')));
          await _bam(t, find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
          final nut = find.byKey(ValueKey('unit-act-$viec'));
          if (nut.evaluate().isEmpty) await _bam(t, find.byKey(const ValueKey('unit-act-more')));
          await _bam(t, nut);
          await _kiemHop(t, kho, 'hop-$viec-$ten');
        });
      }

      testWidgets('đơn vị, hộp nhập văn bản và trạng thái đồng bộ, $ten', (t) async {
        await mo(t, vaiTro: 'van_thu');
        await _bam(t, find.byKey(const ValueKey('unit-status-chip')).first);
        await _kiemHop(t, kho, 'hop-dong-bo-$ten');
        t.view.resetViewInsets();
        await t.tapAt(const Offset(2, 2));
        await t.pumpAndSettle();
        await _bam(t, find.byKey(const ValueKey('unit-doc-add')).first);
        await _kiemHop(t, kho, 'hop-nhap-$ten');
      });

      testWidgets('trên máy, biểu mẫu văn bản, $ten', (t) async {
        await mo(t);
        await _bam(t, find.byIcon(Icons.description_outlined).first);
        await _bam(t, find.byKey(const ValueKey('doc-add')));
        await _kiemHop(t, kho, 'hop-van-ban-$ten');
      });
    }
  }
}
