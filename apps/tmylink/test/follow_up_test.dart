// Bảng đôn đốc (GV2, ADR-0015): lựa chọn "Đôn đốc" ở Sổ văn bản, nhóm việc, lọc người, xuất bảng theo dõi đúng mẫu. Dữ liệu GIẢ.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/data/document_repository.dart';

import 'support.dart';

Future<void> openFollowUp(WidgetTester tester) async {
  await openDocuments(tester);
  await tester.tap(find.byKey(const ValueKey('doc-tab-follow-up')));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('Đôn đốc: mọi hướng, chỉ việc còn mở, hiện cột lãnh đạo chỉ đạo', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openFollowUp(tester);
    expect(find.text('88/UBND-VP'), findsOneWidget, reason: 'văn bản đi cũng vào bảng đôn đốc');
    expect(find.text('101/UBND-VP'), findsOneWidget);
    expect(find.text('07/CV-VP'), findsNothing, reason: 'việc đã xong không đôn đốc');
    expect(find.text('Lãnh đạo chỉ đạo'), findsWidgets);
    final q = p.docs.lastQuery!;
    expect(q.direction, isNull);
    expect(q.statuses, [DocStatus.new_, DocStatus.inProgress]);
  });

  testWidgets('nhóm "Chưa có hạn" và "Quá hạn"', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openFollowUp(tester);
    await tester.tap(find.byKey(const ValueKey('group-no-due')));
    await tester.pumpAndSettle();
    expect(p.docs.lastQuery!.noDue, isTrue);
    expect(find.text('Giấy mời họp giao ban (giả, chưa có số)'), findsOneWidget);
    expect(find.text('101/UBND-VP'), findsNothing);

    await tester.tap(find.byKey(const ValueKey('group-overdue')));
    await tester.pumpAndSettle();
    expect(p.docs.lastQuery!.noDue, isFalse);
    expect(p.docs.lastQuery!.overdueOn, '2026-12-02');
    expect(find.text('101/UBND-VP'), findsOneWidget);
    expect(find.text('12/TB-UBND'), findsNothing);
  });

  testWidgets('lọc theo chuyên viên', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openFollowUp(tester);
    await tester.tap(find.byKey(const ValueKey('filter-assignee')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Trần Thị Thử').last);
    await tester.pumpAndSettle();
    expect(p.docs.lastQuery!.assignee, 'Trần Thị Thử');
    expect(find.text('45/SNV-TCBC'), findsOneWidget);
    expect(find.text('101/UBND-VP'), findsNothing);
  });

  testWidgets('xuất bảng theo dõi theo quý, theo bộ lọc đang hiện', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('doc-transfer')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('doc-export-tracking')), findsNothing, reason: 'chỉ có ở bảng đôn đốc');
    await tester.tapAt(Offset.zero);
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('doc-tab-follow-up')));
    await tester.pumpAndSettle();
    await openMenu(tester, 'doc-export-tracking');
    expect(find.text('Xuất bảng theo dõi, đôn đốc'), findsOneWidget);
    await tester.tap(find.text('Quý'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('tracking-export')));
    await tester.pumpAndSettle();
    final (q, o) = p.docs.lastTrackingExport!;
    expect(q.direction, isNull);
    expect(
      q.statuses,
      isEmpty,
      reason: 'bảng theo dõi gồm cả việc đã xong trong kỳ - không áp mặc định "chỉ việc còn mở"',
    );
    expect(p.docs.lastQuery!.statuses, [
      DocStatus.new_,
      DocStatus.inProgress,
    ], reason: 'bảng trên màn vẫn chỉ việc còn mở');
    expect((o.period, o.year, o.index, o.today), (TrackingPeriodKind.quarter, 2026, 4, '2026-12-02'));
    expect(o.dueSoonDays, dueSoonDays - 1);
    final (name, mime, _) = p.tableFiles.saved.single;
    expect(name, 'bang-theo-doi-don-doc-2026-12-02.xlsx');
    expect(mime, contains('spreadsheetml'));
  });

  testWidgets('thao tác nhanh từ menu dòng: đổi tình trạng, ghi sản phẩm, gia hạn', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openFollowUp(tester);
    Future<void> menu(String id, String action) async {
      await tester.tap(find.byKey(ValueKey('doc-menu-$id')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('quick-menu-$action')));
      await tester.pumpAndSettle();
    }

    // Ghi sản phẩm; trong lúc hộp thoại mở, bản ghi bị sửa nơi khác (đồng bộ) ⇒ không bị ghi đè bằng ảnh chụp cũ.
    await menu('d3', 'output');
    final old = inputOf(await p.docs.get('d3'));
    await p.docs.update(
      'd3',
      DocumentInput(
        direction: old.direction,
        number: old.number,
        issuedOn: old.issuedOn,
        receivedOn: old.receivedOn,
        issuer: old.issuer,
        summary: old.summary,
        assignee: old.assignee,
        department: old.department,
        dueOn: old.dueOn,
        status: old.status,
        priority: old.priority,
        doneOn: old.doneOn,
        leader: old.leader,
        coDepartments: old.coDepartments,
        expectedOutput: old.expectedOutput,
        remark: 'Ghi chú từ máy khác (giả)',
      ),
    );
    await tester.enterText(find.byKey(const ValueKey('quick-output')), '  Báo cáo giả số 5  ');
    await tester.tap(find.byKey(const ValueKey('quick-output-save')));
    await tester.pumpAndSettle();
    expect((await p.docs.get('d3')).expectedOutput, 'Báo cáo giả số 5');
    expect((await p.docs.get('d3')).remark, 'Ghi chú từ máy khác (giả)');
    expect(find.text('Đã lưu văn bản.'), findsOneWidget);

    // Gia hạn: chọn ngày 20 của tháng đang hiện (hạn cũ 04/12/2026).
    await menu('d3', 'extend');
    expect(find.text('Chọn hạn xử lý mới'), findsOneWidget);
    await tester.tap(find.text('20'));
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    expect((await p.docs.get('d3')).dueOn, '2026-12-20');

    // Đổi tình trạng sang Đã xong ⇒ ghi ngày xong = hôm nay, văn bản rời bảng đôn đốc (chỉ việc còn mở).
    await menu('d3', 'status');
    await tester.tap(find.byKey(const ValueKey('quick-status-done')));
    await tester.pumpAndSettle();
    final d3 = await p.docs.get('d3');
    expect((d3.status, d3.doneOn, d3.expectedOutput), (DocStatus.done, '2026-12-02', 'Báo cáo giả số 5'));
    expect(find.text('12/TB-UBND'), findsNothing);

    // Huỷ hộp thoại ⇒ không ghi.
    final before = await p.docs.get('d2');
    await menu('d2', 'status');
    await tester.tapAt(const Offset(5, 5));
    await tester.pumpAndSettle();
    expect((await p.docs.get('d2')).status, before.status);
  });
}
