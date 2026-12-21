// Trang Tổng quan (P6): ô số liệu, biểu đồ trạng thái/hạn, tình trạng hệ thống 7 ngày - dữ liệu giả, chỉ đọc kho.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/data/directory_repository.dart';
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/features/dashboard/dashboard_page.dart';

import 'support.dart';

Finder _kpi(String label) => find.ancestor(of: find.text(label), matching: find.byType(MergeSemantics)).first;

void main() {
  group('dayBounds + bucketState', () {
    test('8 mốc 0 giờ địa phương, ngày cuối là hôm nay', () {
      final b = dayBounds(DateTime(2026, 12, 2, 9));
      expect(b, hasLength(8));
      expect(DateTime.fromMillisecondsSinceEpoch(b.first), DateTime(2026, 11, 26));
      expect(DateTime.fromMillisecondsSinceEpoch(b[6]), DateTime(2026, 12, 2));
      expect(DateTime.fromMillisecondsSinceEpoch(b.last), DateTime(2026, 12, 3));
      for (var i = 1; i < b.length; i++) {
        expect(b[i], greaterThan(b[i - 1]));
      }
    });

    test('qua tháng/năm theo lịch', () {
      final b = dayBounds(DateTime(2027, 1, 2, 23, 59));
      expect(DateTime.fromMillisecondsSinceEpoch(b.first), DateTime(2026, 12, 27));
      expect(DateTime.fromMillisecondsSinceEpoch(b.last), DateTime(2027, 1, 3));
    });

    test('gộp tình trạng một ngày', () {
      expect(bucketState(fakeBucket(0)), isNull);
      expect(bucketState(fakeBucket(10)), HealthState.up);
      expect(bucketState(fakeBucket(10, 1)), HealthState.slow);
      expect(bucketState(fakeBucket(10, 0, 1)), HealthState.slow, reason: 'có lượt sập nhưng vẫn mở được ⇒ vàng');
      expect(bucketState(fakeBucket(0, 0, 3)), HealthState.down);
    });
  });

  test('kho bộ nhớ đếm như lõi: trạng thái, quá hạn, hạn theo ngày', () async {
    final s = await sampleDocuments().stats('2026-12-02');
    expect((s.incoming.new_, s.incoming.inProgress, s.incoming.done, s.incoming.cancelled), (4, 1, 1, 0));
    expect((s.outgoing.new_, s.outgoing.inProgress), (1, 0));
    expect(s.overdue, 1);
    expect(s.dueByDay, [1, 0, 1, 1, 0, 0, 0]);
    expect((await sampleDocuments().stats('2026-12-02', days: 99)).dueByDay, hasLength(31));
  });

  testWidgets('ô số liệu + biểu đồ + tình trạng hệ thống', (tester) async {
    final semantics = tester.ensureSemantics();
    final (p, _) = await pumpApp(tester);
    await openDashboard(tester);
    expect(find.text('Tổng quan'), findsWidgets);
    // Mốc gửi xuống lõi: 7 ngày theo giờ địa phương.
    expect(p.repo.lastBounds, dayBounds(fakeNow));

    expect(find.descendant(of: _kpi('Đang xử lý'), matching: find.text('6')), findsOneWidget);
    expect(find.descendant(of: _kpi('Quá hạn'), matching: find.text('1')), findsOneWidget);
    expect(find.descendant(of: _kpi('Sắp tới hạn'), matching: find.text('2')), findsOneWidget);
    expect(find.descendant(of: _kpi('Đã xong'), matching: find.text('1')), findsOneWidget);

    // Thanh trạng thái có nhãn đọc màn hình đủ số liệu (không chỉ màu).
    expect(find.bySemanticsLabel(RegExp(r'^Văn bản đến: 6\. Mới 4, Đang xử lý 1, Đã xong 1$')), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp(r'^Văn bản đi: 1\. Mới 1$')), findsOneWidget);
    // Cột hạn: hôm nay 1 văn bản.
    expect(find.bySemanticsLabel('02/12: 1 văn bản tới hạn'), findsOneWidget);

    // Hệ thống: nhãn chữ cho từng tình trạng, chứng thư sắp hết hạn, đã tắt giám sát.
    await tester.scrollUntilVisible(find.text('Trang tự thêm của tôi'), 200);
    expect(find.text('Hoạt động'), findsOneWidget);
    expect(find.text('Chậm'), findsOneWidget);
    expect(find.text('Không truy cập được'), findsOneWidget);
    expect(find.text('Chưa kiểm tra'), findsOneWidget);
    expect(find.text('Đã tắt giám sát'), findsOneWidget);
    expect(find.text('Chứng thư hết hạn sau 9 ngày'), findsOneWidget);
    expect(find.textContaining('4200 ms'), findsOneWidget);
    expect(find.textContaining('15000 ms'), findsNothing, reason: 'lượt sập không hiện thời gian phản hồi');
    expect(find.bySemanticsLabel('01/12: 288 lượt kiểm - 0 tốt, 0 chậm, 288 lỗi'), findsOneWidget);
    expect(find.bySemanticsLabel('02/12: chưa có lượt kiểm'), findsWidgets);
    semantics.dispose();
  });

  testWidgets('không có dữ liệu: trạng thái rỗng, không lỗi', (tester) async {
    final p = FakePlatform(repo: sampleRepository(empty: true), docs: sampleDocuments(empty: true));
    await pumpApp(tester, platform: p);
    await openDashboard(tester);
    expect(find.text('Chưa có văn bản nào trong sổ.'), findsOneWidget);
    expect(find.text('Không có văn bản nào tới hạn trong 7 ngày tới.'), findsOneWidget);
    expect(find.text('Chưa có hệ thống nào được giám sát'), findsOneWidget);
  });

  testWidgets('sổ văn bản đổi ⇒ số liệu tải lại', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openDashboard(tester);
    await p.docs.create(
      const DocumentInput(
        direction: DocDirection.outgoing,
        number: '',
        issuer: '',
        summary: 'Văn bản giả mới',
        assignee: '',
        department: '',
        dueOn: '2026-11-01',
        status: DocStatus.inProgress,
        priority: 0,
        leader: '',
        coDepartments: '',
        expectedOutput: '',
        remark: '',
      ),
    );
    // Màn khác báo sổ đổi (như biểu mẫu/nhập tệp làm).
    AppScope.of(tester.element(find.byType(DashboardPage))).documentChanges.bump();
    await tester.pumpAndSettle();
    expect(find.descendant(of: _kpi('Quá hạn'), matching: find.text('2')), findsOneWidget);
    expect(find.descendant(of: _kpi('Đang xử lý'), matching: find.text('7')), findsOneWidget);
  });

  testWidgets('lỗi đọc ⇒ thông báo + tải lại được', (tester) async {
    final p = FakePlatform();
    p.docs.failStatsNext = const ApiError(code: 'internal', detail: 'giả');
    await pumpApp(tester, platform: p);
    await openDashboard(tester);
    expect(find.text('Không tải được số liệu'), findsOneWidget);
    await tester.tap(find.widgetWithText(OutlinedButton, 'Tải lại'));
    await tester.pumpAndSettle();
    expect(find.text('Không tải được số liệu'), findsNothing);
    expect(find.text('Văn bản theo trạng thái'), findsOneWidget);
  });

  for (final size in const [Size(320, 640), Size(3840, 2160)]) {
    testWidgets('không tràn bố cục ở ${size.width.toInt()}', (tester) async {
      await pumpApp(tester, size: size);
      await openDashboard(tester);
      expect(tester.takeException(), isNull);
    });
  }
}
