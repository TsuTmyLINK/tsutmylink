// Sổ văn bản (P5): bảng theo DATA_TABLE.md, biểu mẫu có kiểm hợp lệ, trạng thái + hạn. Dữ liệu GIẢ.
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tmylink/src/data/directory_repository.dart' show ApiError;
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/data/memory_documents.dart';
import 'package:tmylink/src/features/documents/document_labels.dart';
import 'package:tmylink/src/ui/widgets/record_footer.dart';

import 'support.dart';

String summaryText(WidgetTester tester) => tester.widget<Text>(find.byKey(const ValueKey('table-summary'))).data!;

MemoryDocumentRepository manyDocs(int n) => MemoryDocumentRepository([
  for (var i = 1; i <= n; i++)
    fakeDoc(
      'm$i',
      number: '$i/GIA',
      summary: 'Văn bản giả số $i',
      due: '2027-01-${(i % 28 + 1).toString().padLeft(2, '0')}',
      updated: i,
    ),
]);

void main() {
  group('hàm thuần', () {
    test('dải phân trang tối đa 7 ô', () {
      expect(pageCells(1, 5).join(' '), '1 2 3 4 5');
      expect(pageCells(1, 13).join(' '), '1 2 3 4 5 … 13');
      expect(pageCells(6, 13).join(' '), '1 … 5 6 7 … 13');
      expect(pageCells(12, 13).join(' '), '1 … 9 10 11 12 13');
      for (var cur = 1; cur <= 40; cur++) {
        expect(pageCells(cur, 40).length, lessThanOrEqualTo(7));
        expect(pageCells(cur, 40), contains(PageNumber(cur)));
      }
    });

    test('đổi cỡ trang giữ bản ghi đầu đang thấy', () {
      // Đang xem trang 35 cỡ 10 (dòng 341) ⇒ cỡ 50: trang 7 (dòng 301-350 chứa dòng 341).
      expect(pageKeepingFirstRow(page: 35, oldSize: 10, newSize: 50), 7);
      expect(pageKeepingFirstRow(page: 1, oldSize: 10, newSize: 200), 1);
      expect(pageKeepingFirstRow(page: 2, oldSize: 200, newSize: 10), 21);
      expect(normalizePageSizeLocal(33), 20);
      expect(normalizePageSizeLocal(1), 10);
      expect(normalizePageSizeLocal(9999), 200);
    });

    test('ngày dd/mm/yyyy ⇄ YYYY-MM-DD', () {
      expect(civilFromDisplay('2/12/2026'), '2026-12-02');
      expect(civilFromDisplay('02-12-2026'), '2026-12-02');
      expect(civilFromDisplay(' '), isNull);
      for (final bad in ['31/02/2026', '2026-12-02', '12/2026', '00/01/2026', '01/01/1899']) {
        expect(() => civilFromDisplay(bad), throwsFormatException, reason: bad);
      }
      expect(displayDate('2026-12-02'), '02/12/2026');
      expect(displayDate(null), '');
      expect(parseCivilDate('2026-02-29'), isNull);
    });

    test('tình trạng hạn so với hôm nay', () {
      final today = DateTime(2026, 12, 2, 23, 59);
      DueState s(String? due, [DocStatus st = DocStatus.new_]) => dueState(fakeDoc('x', due: due, status: st), today);
      expect(s('2026-12-01'), DueState.overdue);
      expect(s('2026-12-02'), DueState.soon);
      expect(s('2026-12-04'), DueState.soon);
      expect(s('2026-12-05'), DueState.normal);
      expect(s(null), DueState.none);
      expect(s('2026-11-01', DocStatus.done), DueState.none);
      expect(s('2026-11-01', DocStatus.cancelled), DueState.none);
    });
  });

  group('bảng văn bản', () {
    testWidgets('hiện văn bản đến kèm trạng thái + nhãn hạn; tab đi', (tester) async {
      await pumpApp(tester);
      await openDocuments(tester);
      expect(find.text('Sổ văn bản'), findsOneWidget);
      expect(find.text('101/UBND-VP'), findsOneWidget);
      expect(find.text('88/UBND-VP'), findsNothing, reason: 'văn bản đi không ở tab đến');
      expect(find.text('Quá hạn 4 ngày'), findsOneWidget);
      expect(find.text('Hạn hôm nay'), findsOneWidget);
      expect(find.text('Còn 2 ngày'), findsOneWidget);
      expect(find.text('(chưa có số)'), findsOneWidget);
      expect(summaryText(tester), '6 mục');
      // Hạn sớm xếp trước, không hạn xếp cuối.
      double y(String t) => tester.getTopLeft(find.text(t)).dy;
      expect(y('07/CV-VP'), lessThan(y('101/UBND-VP')));
      expect(y('230/QĐ-UBND'), lessThan(y('(chưa có số)')));

      await tester.tap(find.text('Văn bản đi').first);
      await tester.pumpAndSettle();
      expect(find.text('88/UBND-VP'), findsOneWidget);
      expect(find.text('101/UBND-VP'), findsNothing);
      expect(find.text('Nơi nhận'), findsOneWidget, reason: 'cột cơ quan đổi nhãn theo hướng');
    });

    testWidgets('lọc quá hạn / sắp tới hạn / trạng thái / tìm không dấu; xoá bộ lọc', (tester) async {
      await pumpApp(tester);
      await openDocuments(tester);
      await tester.tap(find.byKey(const ValueKey('filter-overdue')));
      await tester.pumpAndSettle();
      expect(find.text('101/UBND-VP'), findsOneWidget);
      expect(find.text('07/CV-VP'), findsNothing, reason: 'đã xong thì không quá hạn');
      expect(summaryText(tester), '1 mục (lọc từ 6)');

      await tester.tap(find.byKey(const ValueKey('filter-soon')));
      await tester.pumpAndSettle();
      expect(find.text('45/SNV-TCBC'), findsOneWidget);
      expect(find.text('12/TB-UBND'), findsOneWidget);
      expect(find.text('101/UBND-VP'), findsNothing);

      await tester.tap(find.byKey(const ValueKey('filter-clear')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('filter-done')));
      await tester.pumpAndSettle();
      expect(find.text('07/CV-VP'), findsOneWidget);
      expect(summaryText(tester), '1 mục (lọc từ 6)');

      await tester.tap(find.byKey(const ValueKey('filter-clear')));
      await tester.enterText(find.byKey(const ValueKey('doc-search')), 'chuyen doi so');
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();
      expect(find.text('101/UBND-VP'), findsOneWidget);
      expect(summaryText(tester), '1 mục (lọc từ 6)');

      await tester.enterText(find.byKey(const ValueKey('doc-search')), 'khong co gi');
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pumpAndSettle();
      expect(find.text('Không có kết quả khớp bộ lọc'), findsOneWidget);
      await tester.tap(find.widgetWithText(OutlinedButton, 'Xoá bộ lọc'));
      await tester.pumpAndSettle();
      expect(summaryText(tester), '6 mục');
    });

    testWidgets('sắp theo đầu cột: bấm lại đổi chiều', (tester) async {
      await pumpApp(tester);
      await openDocuments(tester);
      await tester.tap(find.byKey(const ValueKey('sort-number')));
      await tester.pumpAndSettle();
      double y(String t) => tester.getTopLeft(find.text(t)).dy;
      expect(y('07/CV-VP'), lessThan(y('45/SNV-TCBC')));
      await tester.tap(find.byKey(const ValueKey('sort-number')));
      await tester.pumpAndSettle();
      expect(y('07/CV-VP'), greaterThan(y('45/SNV-TCBC')));
    });

    testWidgets('phân trang + đổi cỡ trang giữ dòng đầu, tải lại từ kho, nhớ theo bảng', (tester) async {
      final docs = manyDocs(25);
      final (_, _) = await pumpApp(
        tester,
        platform: FakePlatform(docs: docs),
        size: const Size(1366, 900),
      );
      await openDocuments(tester);
      expect(summaryText(tester), '1-10 / 25');
      expect(docs.lastQuery!.pageSize, 10, reason: 'mặc định 10');
      await tester.tap(find.byKey(const ValueKey('page-3')));
      await tester.pumpAndSettle();
      expect(summaryText(tester), '21-25 / 25');
      final before = docs.queries;
      await tester.tap(find.byKey(const ValueKey('page-size')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('20').last);
      await tester.pumpAndSettle();
      expect(docs.queries, greaterThan(before), reason: 'đổi mốc tải lại từ kho');
      expect(docs.lastQuery!.pageSize, 20);
      expect(docs.lastQuery!.page, 2, reason: 'dòng 21 nằm ở trang 2 khi cỡ 20');
      expect(summaryText(tester), '21-25 / 25');
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getInt('tsumind.pagesize.documents'), 20);

      // Đổi bộ lọc ⇒ về trang 1, giữ cỡ trang.
      await tester.tap(find.byKey(const ValueKey('filter-new_')));
      await tester.pumpAndSettle();
      expect((docs.lastQuery!.page, docs.lastQuery!.pageSize), (1, 20));
      // Nút Trước ở trang đầu: vô hiệu nhưng vẫn hiện.
      expect(find.byKey(const ValueKey('page-prev')), findsOneWidget);
    });

    testWidgets('cỡ trang đã nhớ được kiểm hợp lệ', (tester) async {
      final docs = manyDocs(3);
      await pumpApp(
        tester,
        platform: FakePlatform(docs: docs),
        prefs: {'tsumind.pagesize.documents': 33},
      );
      await openDocuments(tester);
      expect(docs.lastQuery!.pageSize, 10);
    });

    testWidgets('chọn cột: ẩn cột được nhớ; trích yếu không ẩn được', (tester) async {
      await pumpApp(tester);
      await openDocuments(tester);
      expect(find.text('Cơ quan ban hành'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('doc-columns')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Cơ quan ban hành').last);
      await tester.pumpAndSettle();
      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getStringList('tsumind.columns.hidden.documents'), contains('issuer'));
      expect(find.text('Cơ quan ban hành'), findsNothing);
    });

    testWidgets('kho rỗng: trạng thái rỗng + nút thêm, bộ chọn vô hiệu', (tester) async {
      await pumpApp(tester, platform: FakePlatform(docs: sampleDocuments(empty: true)));
      await openDocuments(tester);
      expect(find.text('Chưa có văn bản nào'), findsOneWidget);
      final dd = tester.widget<DropdownButton<int>>(find.byKey(const ValueKey('page-size')));
      expect(dd.onChanged, isNull);
    });

    testWidgets('lỗi tải: thông báo + thử lại', (tester) async {
      final docs = sampleDocuments()..failNext = StateError('hỏng');
      await pumpApp(tester, platform: FakePlatform(docs: docs));
      await openDocuments(tester);
      expect(find.text('Không tải được dữ liệu'), findsOneWidget);
      await tester.tap(find.text('Thử lại'));
      await tester.pumpAndSettle();
      expect(find.text('101/UBND-VP'), findsOneWidget);
    });

    testWidgets('điện thoại: dạng thẻ, chân bảng hai hàng Trước/Sau', (tester) async {
      await pumpApp(
        tester,
        platform: FakePlatform(docs: manyDocs(15)),
        size: const Size(360, 800),
      );
      await openDocuments(tester);
      expect(find.text('Trước'), findsOneWidget);
      expect(find.text('Sau'), findsOneWidget);
      expect(find.byKey(const ValueKey('sort-number')), findsNothing, reason: 'thẻ, không phải bảng');
      await tester.tap(find.byKey(const ValueKey('page-next')));
      await tester.pumpAndSettle();
      expect(summaryText(tester), '11-15 / 15');
      expect(tester.takeException(), isNull);
    });
  });

  group('biểu mẫu', () {
    testWidgets('thêm: cảnh báo văn bản mật, bắt buộc trích yếu, ngày không trước ngày ban hành', (tester) async {
      final (p, _) = await pumpApp(tester, platform: FakePlatform(docs: sampleDocuments(empty: true)));
      await openDocuments(tester);
      await tester.tap(find.byKey(const ValueKey('doc-add')).first);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('doc-secret-warning')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('doc-save')));
      await tester.pumpAndSettle();
      expect(find.text('Bắt buộc nhập'), findsOneWidget);
      expect(p.docs.all, isEmpty);

      await tester.enterText(find.byKey(const ValueKey('doc-summary')), '  Kế hoạch giả  ');
      await tester.enterText(find.byKey(const ValueKey('doc-number')), '9/KH-UBND');
      await tester.enterText(find.byKey(const ValueKey('doc-issued')), '10/12/2026');
      await tester.enterText(find.byKey(const ValueKey('doc-due')), '01/12/2026');
      await tester.tap(find.byKey(const ValueKey('doc-save')));
      await tester.pumpAndSettle();
      expect(find.text('Không được trước ngày ban hành'), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('doc-due')), '31/02/2026');
      await tester.pumpAndSettle();
      expect(find.text('Ngày không hợp lệ (dd/mm/yyyy)'), findsOneWidget);

      await tester.enterText(find.byKey(const ValueKey('doc-due')), '20/12/2026');
      await tester.tap(find.byKey(const ValueKey('doc-save')));
      await tester.pumpAndSettle();
      expect(p.docs.all, hasLength(1));
      final d = p.docs.all.single;
      expect((d.summary, d.number, d.issuedOn, d.dueOn), ('Kế hoạch giả', '9/KH-UBND', '2026-12-10', '2026-12-20'));
      expect(find.text('Đã lưu văn bản.'), findsOneWidget);
      expect(find.text('9/KH-UBND'), findsOneWidget, reason: 'bảng tải lại sau khi lưu');
    });

    testWidgets('sửa: chuyển Đã xong ⇒ ngày xong mặc định hôm nay', (tester) async {
      final (p, _) = await pumpApp(tester);
      await openDocuments(tester);
      await tester.tap(find.byKey(const ValueKey('doc-row-d2')));
      await tester.pumpAndSettle();
      expect(find.text('Sửa văn bản'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const ValueKey('doc-status')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('doc-status')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Đã xong').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('doc-save')));
      await tester.pumpAndSettle();
      final d = p.docs.all.firstWhere((d) => d.id == 'd2');
      expect((d.status, d.doneOn), (DocStatus.done, '2026-12-02'));
      expect(find.text('Hạn hôm nay'), findsNothing, reason: 'đã xong thì không nhắc hạn');
    });

    testWidgets('lỗi trường từ lõi hiện dưới đúng ô; khoảng trắng không qua', (tester) async {
      final (p, _) = await pumpApp(tester, platform: FakePlatform(docs: sampleDocuments(empty: true)));
      await openDocuments(tester);
      await tester.tap(find.byKey(const ValueKey('doc-add')).first);
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('doc-summary')), '   ');
      await tester.tap(find.byKey(const ValueKey('doc-save')));
      await tester.pumpAndSettle();
      expect(find.text('Bắt buộc nhập'), findsOneWidget);

      p.docs.failNextWrite = const ApiError(code: 'record.invalid', detail: '', field: 'due_on');
      await tester.enterText(find.byKey(const ValueKey('doc-summary')), 'Văn bản giả');
      await tester.tap(find.byKey(const ValueKey('doc-save')));
      await tester.pumpAndSettle();
      expect(find.text('Không được trước ngày ban hành'), findsOneWidget);
      expect(find.text('Sửa văn bản'), findsNothing);
      expect(find.text('Thêm văn bản'), findsWidgets, reason: 'biểu mẫu vẫn mở');
      expect(p.docs.all, isEmpty);

      await tester.tap(find.byKey(const ValueKey('doc-save')));
      await tester.pumpAndSettle();
      expect(p.docs.all, hasLength(1), reason: 'lưu lại thì lỗi cũ của lõi được xoá');
    });

    testWidgets('xoá có xác nhận', (tester) async {
      final (p, _) = await pumpApp(tester);
      await openDocuments(tester);
      await tester.tap(find.byTooltip('Thao tác cho văn bản 45/SNV-TCBC'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Xoá').last);
      await tester.pumpAndSettle();
      expect(find.text('Xoá văn bản?'), findsOneWidget);
      await tester.tap(find.widgetWithText(FilledButton, 'Xoá'));
      await tester.pumpAndSettle();
      expect(p.docs.all.any((d) => d.id == 'd2'), isFalse);
      expect(find.text('45/SNV-TCBC'), findsNothing);
      expect(find.text('Đã xoá văn bản.'), findsOneWidget);
    });
  });
}
