// Bảng đôn đốc (GV2, ADR-0015): lựa chọn "Đôn đốc" ở Sổ văn bản, nhóm việc, lọc người, xuất bảng theo dõi đúng mẫu. Dữ liệu GIẢ.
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
    expect((o.period, o.year, o.index, o.today), (TrackingPeriodKind.quarter, 2026, 4, '2026-12-02'));
    expect(o.dueSoonDays, dueSoonDays - 1);
    final (name, mime, _) = p.tableFiles.saved.single;
    expect(name, 'bang-theo-doi-don-doc-2026-12-02.xlsx');
    expect(mime, contains('spreadsheetml'));
  });
}
