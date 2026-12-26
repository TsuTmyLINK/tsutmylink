// Giao diện chế độ Đơn vị (TT4 mốc D): công tắc chế độ (hai sổ không hiện chung), màn chính theo vai trò, danh sách +
// ngăn chi tiết, thao tác xếp đúng lệnh (tên + dữ liệu theo `docs/api/dong-bo.md` mục 3/3a), chip trạng thái + "Chưa gửi",
// dải cảnh báo chỉ khi cần, thu hồi ⇒ về Trên máy.

import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations_vi.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/features/unit_work/unit_status.dart' show unitLeaveText;
import 'package:tmylink/src/services/device_key.dart';

import 'support.dart';
import 'unit_fakes.dart';

Future<FakeUnitEngine> _pump(
  WidgetTester tester, {
  String role = 'lanh_dao',
  Size size = const Size(1366, 768),
  bool modeOn = true,
  UnitEventKind? phase = UnitEventKind.online,
}) async {
  final u = unitPlatform(role: role);
  await pumpApp(tester, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': modeOn}, size: size);
  if (phase != null) u.engine.emit(phase);
  await tester.pumpAndSettle();
  return u.engine;
}

void main() {
  testWidgets('lãnh đạo: thẻ theo vai trò, 4 ô số liệu + bảng bộ phận; KHÔNG có thẻ Văn bản + Tổng quan Trên máy', (
    tester,
  ) async {
    await _pump(tester);
    expect(find.text('Trễ hạn'), findsWidgets);
    expect(find.text('Văn bản đơn vị'), findsOneWidget);
    expect(find.text('Văn bản'), findsNothing, reason: 'hai chế độ không hiện chung');
    expect(find.text('Tổng quan'), findsNothing);
    final overdue = find.byKey(const ValueKey('unit-kpi-overdue'));
    expect(find.descendant(of: overdue, matching: find.text('2')), findsOneWidget);
    expect(
      find.descendant(of: find.byKey(const ValueKey('unit-kpi-unassigned')), matching: find.text('2')),
      findsOneWidget,
    );
    expect(find.byKey(const ValueKey('unit-dept-$unitDeptLand')), findsOneWidget);
    expect(find.textContaining('Đã kết nối'), findsOneWidget);
    expect(
      find.byKey(const ValueKey('unit-alert')),
      findsNothing,
      reason: 'không có việc cần làm ⇒ không dải cảnh báo',
    );
  });

  testWidgets('bấm ô Quá hạn ⇒ Văn bản đơn vị đã lọc; chọn văn bản ⇒ ngăn chi tiết bên phải', (tester) async {
    await _pump(tester);
    await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
    await tester.pumpAndSettle();
    final chip = tester.widget<ChoiceChip>(find.byKey(const ValueKey('unit-filter-overdue')));
    expect(chip.selected, isTrue);
    expect(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')), findsOneWidget);
    expect(find.byKey(ValueKey('unit-doc-${unitDocId(5)}')), findsNothing);
    expect(find.text('Chọn một văn bản để xem chi tiết.'), findsOneWidget);
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
    await tester.pumpAndSettle();
    expect(find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), findsOneWidget);
    expect(find.text('Quá hạn 7 ngày'), findsWidgets);
  });

  testWidgets('bấm dòng bộ phận ⇒ lọc theo bộ phận chủ trì (bỏ lọc được)', (tester) async {
    await _pump(tester);
    await tester.tap(find.byKey(const ValueKey('unit-dept-$unitDeptCulture')));
    await tester.pumpAndSettle();
    expect(find.text('Bộ phận: Văn hoá - Xã hội'), findsOneWidget);
    expect(find.byKey(ValueKey('unit-doc-${unitDocId(2)}')), findsOneWidget);
    expect(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')), findsNothing);
  });

  testWidgets('lãnh đạo giao việc văn bản chưa giao ⇒ lệnh giao_viec đúng base_version và trường', (tester) async {
    final e = await _pump(tester);
    await tester.tap(find.byKey(const ValueKey('unit-kpi-unassigned')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(5)}')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-act-assign')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-assign-dept')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Địa chính - Xây dựng').last);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('unit-assign-instruction')), 'Triển khai ngay');
    await tester.tap(find.byKey(const ValueKey('unit-dialog-save')));
    await tester.pumpAndSettle();
    expect(e.pendingList, hasLength(1));
    final c = e.pendingList.single;
    expect(c.action, 'giao_viec');
    expect(c.id, unitDocId(5));
    expect(c.baseVersion, 3);
    final d = e.commandData(0);
    expect(d['bo_phan_chu_tri'], unitDeptLand);
    expect(d['lanh_dao_chi_dao'], unitAccounts['lanh_dao']);
    expect(d['y_kien_chi_dao'], 'Triển khai ngay');
    // Máy chủ không nhận null ở trường chữ (rỗng = xoá).
    expect(d['ket_qua_du_kien'], '');
    expect(
      d.entries.where((e) => e.value == null).map((e) => e.key),
      everyElement(isIn(['nguoi_chu_tri', 'han_xu_ly'])),
    );
    // "Chưa gửi" phủ lên văn bản + chip đếm.
    expect(find.text('Chưa gửi'), findsWidgets);
    expect(find.textContaining('1 chưa gửi'), findsOneWidget);
  });

  testWidgets('lãnh đạo duyệt gia hạn ⇒ duyet_gia_han với mã + phiên bản của ĐỀ NGHỊ', (tester) async {
    final e = await _pump(tester);
    await tester.tap(find.byKey(const ValueKey('unit-kpi-waitingExtension')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(3)}')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-act-reviewExtension')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Chờ số liệu thôn gửi về'), findsWidgets);
    await tester.tap(find.byKey(const ValueKey('unit-ext-approve')));
    await tester.pumpAndSettle();
    final c = e.pendingList.single;
    expect(c.action, 'duyet_gia_han');
    expect(c.id, '01900000-0000-7000-8000-0000000002e1');
    expect(c.baseVersion, 1);
    expect(e.commandData(0), {'dong_y': true});
  });

  testWidgets('công chức: "Việc của tôi" nhóm theo hạn; cập nhật tiến độ ⇒ cap_nhat_tien_do', (tester) async {
    final e = await _pump(tester, role: 'cong_chuc');
    expect(find.text('Việc của tôi'), findsWidgets);
    expect(find.text('Quá hạn (1)'), findsOneWidget);
    expect(find.text('Sắp đến hạn (1)'), findsOneWidget);
    expect(find.text('Đã xong (1)'), findsOneWidget);
    expect(find.byKey(const ValueKey('unit-doc-add')), findsNothing, reason: 'công chức không nhập văn bản');
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
    await tester.pumpAndSettle();
    expect(find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), findsOneWidget);
    expect(find.byKey(const ValueKey('unit-act-assign')), findsNothing);
    expect(find.byKey(const ValueKey('unit-act-changeDue')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('unit-act-progress')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('unit-progress-note')), 'Đã rà 40 hồ sơ');
    await tester.tap(find.byKey(const ValueKey('unit-dialog-save')));
    await tester.pumpAndSettle();
    final c = e.pendingList.single;
    expect(c.action, 'cap_nhat_tien_do');
    expect(e.commandData(0), {
      'tien_do_phan_tram': 60,
      'trang_thai': 'dang_xu_ly',
      'ghi_chu_tien_do': 'Đã rà 40 hồ sơ',
    });
  });

  testWidgets('văn thư: Sổ đăng ký Đến|Đi, chờ phân phối; nhập văn bản ⇒ tao_van_ban với mã UUIDv7', (tester) async {
    final e = await _pump(tester, role: 'van_thu');
    expect(find.text('Sổ đăng ký'), findsWidgets);
    expect(find.text('Chờ phân phối: 2'), findsOneWidget);
    expect(find.byKey(ValueKey('unit-doc-${unitDocId(4)}')), findsNothing, reason: 'văn bản đi ở thẻ Đi');
    await tester.tap(find.text('Đi').first);
    await tester.pumpAndSettle();
    expect(find.byKey(ValueKey('unit-doc-${unitDocId(4)}')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('unit-doc-add')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-form-save')));
    await tester.pumpAndSettle();
    expect(find.text('Bắt buộc nhập'), findsOneWidget, reason: 'thiếu trích yếu');
    await tester.enterText(find.byKey(const ValueKey('unit-form-number')), '99/UBND');
    await tester.enterText(find.byKey(const ValueKey('unit-form-summary')), 'Văn bản giả mới nhập');
    await tester.tap(find.byKey(const ValueKey('unit-form-save')));
    await tester.pumpAndSettle();
    final c = e.pendingList.single;
    expect(c.action, 'tao_van_ban');
    expect(c.id, matches(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')));
    expect(c.baseVersion, isNull);
    expect(e.commandData(0), {
      'chieu': 'den',
      'so_ky_hieu': '99/UBND',
      'ngay_den': '2026-12-02',
      'trich_yeu': 'Văn bản giả mới nhập',
      'do_khan': 0,
    });
  });

  testWidgets('văn thư sửa thông tin sổ ⇒ chỉ trường đổi; xoá trường chữ gửi chuỗi rỗng (không null)', (tester) async {
    final e = await _pump(tester, role: 'van_thu');
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(5)}')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-act-register')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('unit-form-issuer')), '');
    await tester.enterText(find.byKey(const ValueKey('unit-form-summary')), 'Trích yếu đã sửa');
    await tester.tap(find.byKey(const ValueKey('unit-form-save')));
    await tester.pumpAndSettle();
    final c = e.pendingList.single;
    expect(c.action, 'sua_thong_tin_so');
    expect(c.baseVersion, 3);
    expect(e.commandData(0), {'co_quan_ban_hanh': '', 'trich_yeu': 'Trích yếu đã sửa'});
  });

  testWidgets('trưởng bộ phận: "Việc của bộ phận", phân công chỉ người bộ phận mình', (tester) async {
    final e = await _pump(tester, role: 'truong_bo_phan');
    expect(find.text('Việc của bộ phận'), findsWidgets);
    expect(find.byKey(const ValueKey('unit-dept-$unitDeptLand')), findsOneWidget);
    expect(find.byKey(const ValueKey('unit-dept-$unitDeptOffice')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('unit-dept-$unitDeptLand')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(8)}')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-act-delegate')));
    await tester.pumpAndSettle();
    expect(find.text('Đỗ Thị Phối Hợp'), findsNothing, reason: 'người bộ phận khác không chọn được');
    await tester.tap(find.byKey(ValueKey('unit-assign-person-$unitDeptLand')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Nguyễn Văn Công').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-dialog-save')));
    await tester.pumpAndSettle();
    final c = e.pendingList.single;
    expect(c.action, 'phan_cong_trong_bo_phan');
    expect(e.commandData(0), {'nguoi_chu_tri': unitAccounts['cong_chuc'], 'nguoi_phoi_hop': <Object?>[]});
  });

  testWidgets('công tắc chế độ: về Trên máy ⇒ 4 thẻ cũ, không còn thẻ đơn vị; bật lại ⇒ thẻ đơn vị', (tester) async {
    await _pump(tester);
    await tester.tap(find.byKey(const ValueKey('unit-mode-switch')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-mode-local')));
    await tester.pumpAndSettle();
    expect(find.text('Văn bản'), findsOneWidget);
    expect(find.text('Văn bản đơn vị'), findsNothing);
    expect(find.byKey(const ValueKey('unit-status-chip')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('unit-mode-switch')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('unit-mode-unit')));
    await tester.pumpAndSettle();
    expect(find.text('Văn bản đơn vị'), findsOneWidget);
  });

  testWidgets('máy chưa kích hoạt: không có công tắc chế độ, giữ nguyên 4 thẻ', (tester) async {
    await pumpApp(tester, prefs: {'unit.mode_on': true});
    expect(find.byKey(const ValueKey('unit-mode-switch')), findsNothing);
    expect(find.text('Văn bản'), findsOneWidget);
  });

  testWidgets('điện thoại: công tắc ở đầu màn, chi tiết mở thành trang riêng', (tester) async {
    await _pump(tester, size: const Size(360, 800));
    expect(find.byKey(const ValueKey('unit-mode-switch')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
    await tester.pumpAndSettle();
    expect(find.byType(BackButton), findsOneWidget);
    expect(find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), findsOneWidget);
  });

  testWidgets('ngoại tuyến ⇒ chip "Ngoại tuyến", bảng chi tiết có Nối lại; không dải cảnh báo', (tester) async {
    await _pump(tester, phase: UnitEventKind.offline);
    expect(find.textContaining('Ngoại tuyến'), findsOneWidget);
    expect(find.byKey(const ValueKey('unit-alert')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('unit-status-chip')));
    await tester.pumpAndSettle();
    expect(find.text('Nối lại'), findsOneWidget);
    expect(find.text('Thao tác chưa gửi: 0'), findsOneWidget);
  });

  testWidgets('máy chủ báo gửi quá nhiều ⇒ chip và bảng chi tiết nói đang hoãn gửi; gửi được lại thì hết', (
    tester,
  ) async {
    final u = unitPlatform();
    await pumpApp(tester, platform: u.platform, prefs: {'theme': 'light', 'unit.mode_on': true});
    final e = u.engine
      ..emit(UnitEventKind.online)
      ..emit(UnitEventKind.sendPaused, retryMs: BigInt.from(3600000));
    await tester.pumpAndSettle();
    expect(find.textContaining('Tạm hoãn gửi'), findsNothing, reason: 'không có việc chờ thì không báo');
    await u.platform.unitData!.send('huy_viec', id: unitDocId(1), baseVersion: 1, data: {'trang_thai': 'huy'});
    await tester.pumpAndSettle();
    expect(find.textContaining('Tạm hoãn gửi'), findsOneWidget);
    expect(find.textContaining('Đã kết nối'), findsNothing);
    expect(find.byKey(const ValueKey('unit-alert')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('unit-status-chip')));
    await tester.pumpAndSettle();
    expect(find.textContaining('hết lượt gửi trong ngày'), findsOneWidget);
    e.emit(UnitEventKind.sendPaused, retryMs: BigInt.from(60000));
    await tester.pumpAndSettle();
    expect(find.textContaining('tự gửi sau ít phút'), findsOneWidget);
    e.emit(UnitEventKind.sendResumed);
    await tester.pumpAndSettle();
    expect(find.textContaining('Tạm hoãn gửi'), findsNothing);
    expect(find.textContaining('gửi lên máy chủ đơn vị ngay khi bấm'), findsOneWidget);
  });

  testWidgets('lệnh bị từ chối ⇒ dải cảnh báo + nhãn trên văn bản; Bỏ trong bảng chi tiết', (tester) async {
    final u = unitPlatform();
    u.engine.failedList.add(
      UnitFailedCommand(
        command: UnitCommand(key: 'f1', action: 'doi_han', id: unitDocId(1), baseVersion: 2, dataJson: '{}'),
        code: 'xung_dot',
        atMs: 0,
      ),
    );
    await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
    u.engine.emit(UnitEventKind.online);
    await tester.pumpAndSettle();
    expect(find.text('1 thao tác bị máy chủ từ chối.'), findsOneWidget);
    await tester.tap(find.text('Xem'));
    await tester.pumpAndSettle();
    expect(find.text('Đổi hạn'), findsOneWidget);
    expect(find.textContaining('Người khác vừa sửa'), findsOneWidget);
    await tester.tap(find.text('Bỏ'));
    await tester.pumpAndSettle();
    expect(u.engine.failedList, isEmpty);
  });

  testWidgets('cần xác thực lại ⇒ dải cảnh báo có Mở khoá; xác thực xong ⇒ đồng bộ lại', (tester) async {
    final u = unitPlatform();
    await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
    u.engine.emit(UnitEventKind.online);
    await tester.pumpAndSettle();
    expect(u.engine.opens, 1);
    // Lõi ký thách thức phiên ⇒ kho khoá đòi xác thực ⇒ repo dừng đồng bộ.
    u.keys.signError = const DeviceKeyException('device_key.auth_required');
    await tester.runAsync(() => u.engine.sign!(Uint8List(8)));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('unit-alert')), findsOneWidget);
    expect(find.textContaining('mở khoá màn hình'), findsOneWidget);
    expect(find.textContaining('Tạm dừng đồng bộ'), findsOneWidget);
    await tester.tap(find.text('Mở khoá'));
    await tester.pumpAndSettle();
    expect(u.keys.authCalls, 1);
    expect(u.engine.opens, 2, reason: 'mở lại bộ máy sau khi xác thực');
    expect(find.byKey(const ValueKey('unit-alert')), findsNothing);
  });

  testWidgets('thu hồi ⇒ báo, xoá phần đơn vị, về chế độ Trên máy', (tester) async {
    final u = unitPlatform();
    final (_, settings) = await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
    u.engine.emit(UnitEventKind.online);
    await tester.pumpAndSettle();
    expect(find.text('Văn bản đơn vị'), findsOneWidget);
    u.engine
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await tester.pumpAndSettle();
    expect(settings.unitModeOn, isFalse);
    expect(find.text('Văn bản'), findsOneWidget);
    expect(find.text('Văn bản đơn vị'), findsNothing);
    expect(find.byKey(const ValueKey('unit-mode-switch')), findsNothing, reason: 'hồ sơ đã xoá');
    await tester.pump(const Duration(seconds: 5));
  });

  testWidgets('thu hồi khi còn việc chưa gửi ⇒ báo số việc đã mất; rời đơn vị cũng báo trước', (tester) async {
    final u = unitPlatform();
    final (_, settings) = await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
    u.engine.emit(UnitEventKind.online);
    await tester.pumpAndSettle();
    await u.platform.unitData!.send('huy_viec', id: unitDocId(1), baseVersion: 1, data: {'trang_thai': 'huy'});
    await tester.pumpAndSettle();
    expect(await u.platform.unitData!.unsentWork(), 1);
    final l = AppLocalizationsVi();
    expect(unitLeaveText(l, 1), allOf(contains('Còn 1 thao tác'), contains(l.unitLeaveBody)));
    expect(unitLeaveText(l, 0), l.unitLeaveBody);
    expect(unitLeaveText(l, null), contains('Có thể còn thao tác'));
    await settings.setUnitRevokedUnread(true, unsent: 3);
    await settings.setUnitRevokedUnread(true);
    expect(settings.unitRevokedUnsent, 3, reason: 'không đè số lớn hơn đang chờ báo');
    await settings.setUnitRevokedUnread(false);
    u.engine
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text(l.uwRevokedNoticeUnsent(1)), findsOneWidget);
    await tester.pumpAndSettle(const Duration(seconds: 1));
    expect(settings.unitRevokedUnread, isFalse);
    expect(settings.unitRevokedUnsent, 0);
  });

  testWidgets('không thấy khoá thiết bị ⇒ có Thử lại trước khi phải rời đơn vị', (tester) async {
    final u = unitPlatform();
    await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
    u.keys.signError = const DeviceKeyException('device_key.missing');
    await u.engine.sign!(Uint8List(8));
    await tester.pumpAndSettle();
    expect(find.text(AppLocalizationsVi().uwBannerKeyMissing), findsOneWidget);
    u.keys.signError = null;
    await tester.tap(find.byKey(const ValueKey('unit-key-retry')));
    await tester.pumpAndSettle();
    expect(u.engine.opens, 2);
    expect(find.byKey(const ValueKey('unit-alert')), findsNothing);
  });

  group('rà độc lập TT4 mốc D', () {
    Future<void> openDoc(WidgetTester tester, int n) async {
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      if (find.byKey(ValueKey('unit-doc-${unitDocId(n)}')).evaluate().isEmpty) {
        await tester.tap(find.byKey(const ValueKey('unit-filter-all')));
        await tester.pumpAndSettle();
      }
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(n)}')));
      await tester.pumpAndSettle();
    }

    testWidgets('giao việc: đưa người phối hợp lên chủ trì ⇒ rời danh sách phối hợp; không gửi lại hạn cũ', (
      tester,
    ) async {
      final e = await _pump(tester);
      await tester.tap(find.byKey(const ValueKey('unit-kpi-waitingExtension')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(3)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-assign')));
      await tester.pumpAndSettle();
      // Người phối hợp sẵn có ở bộ phận khác vẫn hiện (bỏ chọn được), không bị gửi ngầm.
      expect(find.widgetWithText(FilterChip, 'Đỗ Thị Phối Hợp'), findsOneWidget);
      await tester.tap(find.widgetWithText(FilterChip, 'Lê Văn Trưởng'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-assign-person-$unitDeptLand')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Lê Văn Trưởng').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-dialog-save')));
      await tester.pumpAndSettle();
      final d = e.commandData(0);
      expect(e.pendingList.single.action, 'giao_viec');
      expect(d['nguoi_chu_tri'], unitAccounts['truong_bo_phan']);
      expect(d['nguoi_phoi_hop'], [unitOfficer2], reason: 'người chủ trì không đồng thời phối hợp (kiemGiao)');
      expect(d.containsKey('han_xu_ly'), isFalse, reason: 'hạn không đổi ⇒ không gửi (máy chủ kiểm lại hạn ⇒ han_sai)');
    });

    testWidgets('văn thư phân phối văn bản đã có người chủ trì ⇒ khoá bộ phận chủ trì, không gửi trường đó', (
      tester,
    ) async {
      final e = await _pump(tester, role: 'van_thu');
      await tester.tap(find.byIcon(Icons.folder_shared_outlined).first);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-distribute')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Đã có người chủ trì'), findsOneWidget);
      final dd = tester.widget<DropdownButton<String>>(
        find.descendant(
          of: find.byKey(const ValueKey('unit-assign-dept')),
          matching: find.byType(DropdownButton<String>),
        ),
      );
      expect(dd.onChanged, isNull);
      await tester.tap(find.byKey(const ValueKey('unit-dialog-save')));
      await tester.pumpAndSettle();
      expect(e.pendingList.single.action, 'phan_phoi');
      expect(e.commandData(0).containsKey('bo_phan_chu_tri'), isFalse);
    });

    testWidgets('công chức hoàn thành ⇒ hoan_thanh hôm nay, bỏ kết quả rỗng', (tester) async {
      final e = await _pump(tester, role: 'cong_chuc');
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-complete')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-dialog-save')));
      await tester.pumpAndSettle();
      final c = e.pendingList.single;
      expect((c.action, c.id, c.baseVersion), ('hoan_thanh', unitDocId(1), 3));
      expect(e.commandData(0), {'trang_thai': 'hoan_thanh', 'ngay_hoan_thanh': '2026-12-02'});
    });

    testWidgets('công chức đề nghị gia hạn ⇒ mã mới, không base, gắn vào văn bản; nút ẩn khi đang chờ gửi', (
      tester,
    ) async {
      final e = await _pump(tester, role: 'cong_chuc', phase: UnitEventKind.offline);
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-requestExtension')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-ext-date')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-dialog-save')));
      await tester.pumpAndSettle();
      final c = e.pendingList.single;
      expect(c.action, 'de_nghi_gia_han');
      expect(c.id, isNot(unitDocId(1)));
      expect(c.baseVersion, isNull);
      expect(e.commandData(0), {'van_ban': unitDocId(1), 'han_de_nghi': '2026-11-26'});
      expect(find.byKey(const ValueKey('unit-act-requestExtension')), findsNothing, reason: 'không bấm hai lần');
      expect(find.text('Chưa gửi'), findsWidgets, reason: 'lệnh gia hạn hiện ở văn bản chứa nó');
    });

    testWidgets('lãnh đạo huỷ việc ⇒ huy_viec; đã xong ⇒ mở lại với ngay_hoan_thanh null', (tester) async {
      final e = await _pump(tester);
      await openDoc(tester, 1);
      await tester.tap(find.byKey(const ValueKey('unit-act-cancel')));
      await tester.pumpAndSettle();
      await tester.tap(
        find.descendant(of: find.byType(AlertDialog), matching: find.widgetWithText(FilledButton, 'Huỷ việc')),
      );
      await tester.pumpAndSettle();
      expect(e.pendingList.single.action, 'huy_viec');
      expect(e.commandData(0), {'trang_thai': 'huy'});
      await tester.pump(const Duration(seconds: 6)); // thông báo "đã xếp lệnh" che chân ngăn
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('unit-filter-done')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-filter-done')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(7)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-reopen')));
      await tester.pumpAndSettle();
      await tester.tap(
        find.descendant(of: find.byType(AlertDialog), matching: find.widgetWithText(FilledButton, 'Mở lại')),
      );
      await tester.pumpAndSettle();
      expect(e.pendingList.last.action, 'mo_lai');
      expect(e.commandData(1), {'trang_thai': 'dang_xu_ly', 'ngay_hoan_thanh': null});
    });

    testWidgets('lãnh đạo đổi hạn ⇒ doi_han ngày chọn', (tester) async {
      final e = await _pump(tester);
      await openDoc(tester, 1);
      await tester.tap(find.byKey(const ValueKey('unit-act-changeDue')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      expect(e.pendingList.single.action, 'doi_han');
      expect(e.commandData(0), {'han_xu_ly': '2026-11-25'});
    });

    testWidgets('điện thoại: thu hồi khi đang mở trang chi tiết ⇒ trang đóng, không còn dữ liệu đơn vị', (
      tester,
    ) async {
      final u = unitPlatform();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true}, size: const Size(360, 800));
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      expect(find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('unit-act-more')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-cancel')));
      await tester.pumpAndSettle();
      u.engine
        ..emit(UnitEventKind.revoked)
        ..emit(UnitEventKind.stopped);
      await tester.pumpAndSettle();
      expect(find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), findsNothing);
      expect(find.byType(BackButton), findsNothing);
      expect(find.text('Huỷ việc'), findsNothing, reason: 'hộp thoại phía trên trang cũng đóng');
      expect(find.text('Văn bản'), findsOneWidget);
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('điện thoại: thu hồi khi menu Thao tác khác đang mở ⇒ menu và trang cùng đóng, không ném lỗi', (
      tester,
    ) async {
      final u = unitPlatform();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true}, size: const Size(360, 800));
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-more')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-act-cancel')), findsOneWidget);
      u.engine
        ..emit(UnitEventKind.revoked)
        ..emit(UnitEventKind.stopped);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-act-cancel')), findsNothing);
      expect(find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), findsNothing);
      expect(tester.takeException(), isNull);
      expect(u.engine.pendingList, isEmpty);
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('máy rộng: thu hồi khi hộp giao việc đang mở ⇒ hộp tự đóng, không còn dữ liệu đơn vị, không ném lỗi', (
      tester,
    ) async {
      final u = unitPlatform();
      await pumpApp(tester, platform: u.platform, prefs: {'unit.mode_on': true});
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-kpi-unassigned')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(5)}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-act-assign')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-assign-dept')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Địa chính - Xây dựng').last);
      await tester.pumpAndSettle();
      u.engine
        ..emit(UnitEventKind.revoked)
        ..emit(UnitEventKind.stopped);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-dialog-save')), findsNothing);
      expect(find.text('Địa chính - Xây dựng'), findsNothing);
      expect(tester.takeException(), isNull);
      expect(u.engine.pendingList, isEmpty);
      await tester.pump(const Duration(seconds: 5));
    });

    testWidgets('điện thoại: tắt chế độ Đơn vị (vd. bấm thông báo) khi đang mở chi tiết ⇒ trang đóng', (tester) async {
      final u = unitPlatform();
      final (_, settings) = await pumpApp(
        tester,
        platform: u.platform,
        prefs: {'unit.mode_on': true},
        size: const Size(360, 800),
      );
      u.engine.emit(UnitEventKind.online);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-kpi-overdue')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('unit-doc-${unitDocId(1)}')));
      await tester.pumpAndSettle();
      await settings.setUnitModeOn(false);
      await tester.pumpAndSettle();
      expect(find.byKey(ValueKey('unit-detail-${unitDocId(1)}')), findsNothing);
      expect(find.text('Văn bản'), findsOneWidget);
    });
  });
}
