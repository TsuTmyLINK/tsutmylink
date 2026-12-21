// Nhập/xuất sổ văn bản CSV/XLSX (P5): cảnh báo văn bản mật, ghép cột, xem trước, lỗi theo dòng, xuất theo bộ lọc.
// Dữ liệu GIẢ; bộ đọc thật (lõi Rust) có test riêng ở crates/tmylink-core + fuzz.
import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/data/directory_repository.dart' show ApiError;
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/data/memory_documents.dart' show MemoryImport;

import 'support.dart';

void main() {
  testWidgets('nút Nhập / Xuất tệp: focus bàn phím có viền nhìn thấy được', (tester) async {
    await pumpApp(tester);
    await openDocuments(tester);
    final nhan = find.text('Nhập / Xuất tệp');
    Container mat() => tester.widget<Container>(find.ancestor(of: nhan, matching: find.byType(Container)).first);
    expect(mat().foregroundDecoration, isNull);
    Focus.of(tester.element(nhan)).requestFocus();
    await tester.pumpAndSettle();
    expect(mat().foregroundDecoration, isNotNull);
  });

  testWidgets('cảnh báo mật luôn hiện trước khi chọn tệp; huỷ thì không mở hộp chọn', (tester) async {
    final p = FakePlatform();
    p.tableFiles.error = StateError('không được gọi');
    await pumpApp(tester, platform: p);
    await openDocuments(tester);
    await openMenu(tester, 'doc-import');
    expect(find.byKey(const ValueKey('import-secret')), findsOneWidget);
    expect(find.textContaining('KHÔNG được chứa văn bản mật'), findsOneWidget);
    await tester.tap(find.text('Huỷ'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('import-secret')), findsNothing);
  });

  testWidgets('ghép cột, xem trước, lỗi theo dòng rồi nhập', (tester) async {
    final p = FakePlatform();
    await pumpApp(tester, platform: p);
    await openDocuments(tester);
    await tester.tap(find.text('Văn bản đi'));
    await tester.pumpAndSettle();
    final draft = await openSampleImport(tester, p);

    expect(find.text('Nhập sổ văn bản từ tệp'), findsOneWidget);
    expect(find.text('XLSX · 3 dòng dữ liệu'), findsOneWidget);
    expect(find.text('2 dòng sẽ được nhập, 1 dòng bị bỏ qua'), findsOneWidget);
    expect(find.text('Dòng 4'), findsOneWidget);
    expect(find.text('Trích yếu: chưa có giá trị'), findsOneWidget);
    expect(find.text('Kế hoạch giả nhập từ tệp'), findsWidgets, reason: 'bảng xem trước');
    expect(draft.last?.$2, DocDirection.outgoing, reason: 'hướng mặc định theo tab đang mở');

    // Bỏ cột trích yếu ⇒ lỗi ánh xạ, nút nhập tắt.
    await tester.tap(find.byKey(const ValueKey('import-map-2')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Bỏ qua cột này').last);
    await tester.pumpAndSettle();
    expect(find.text('Chưa chọn cột "Trích yếu".'), findsOneWidget);
    final commit = find.byKey(const ValueKey('import-commit'));
    expect(tester.widget<ButtonStyleButton>(commit).onPressed, isNull);

    // Chọn lại trích yếu cho cột STT: cột khác đang giữ trường đó (không có) - mỗi trường một cột.
    await tester.tap(find.byKey(const ValueKey('import-map-0')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Trích yếu').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('import-map-1')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Trích yếu').last);
    await tester.pumpAndSettle();
    expect(draft.last?.$1, [
      null,
      DocField.summary,
      null,
      DocField.dueOn,
    ], reason: 'cột 0 bị bỏ khi cột 1 nhận trích yếu');

    await tester.tap(commit);
    await tester.pumpAndSettle();
    expect(find.text('Đã nhập 2 văn bản.'), findsOneWidget);
    expect(draft.disposed, isTrue);
    expect(p.docs.all.where((d) => d.number == '15/GIA'), hasLength(1));
  });

  testWidgets('tệp hỏng báo lỗi đã dịch', (tester) async {
    final p = FakePlatform();
    p.tableFiles.next = Uint8List.fromList([0]);
    await pumpApp(tester, platform: p);
    await openDocuments(tester);
    await openMenu(tester, 'doc-import');
    await tester.tap(find.byKey(const ValueKey('import-pick')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Tệp hỏng hoặc không phải CSV/XLSX'), findsOneWidget);

    p.tableFiles.error = const ApiError(code: 'import.too_large', detail: '');
    await openMenu(tester, 'doc-import');
    await tester.tap(find.byKey(const ValueKey('import-pick')));
    await tester.pumpAndSettle();
    expect(find.text('Tệp quá lớn (tối đa 16 MB).'), findsOneWidget);
  });

  testWidgets('xuất theo bộ lọc đang hiện, tên tệp theo loại + ngày', (tester) async {
    final p = FakePlatform();
    await pumpApp(tester, platform: p);
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('filter-overdue')));
    await tester.pumpAndSettle();
    await openMenu(tester, 'doc-export-xlsx');
    expect(p.tableFiles.saved, hasLength(1));
    final (name, mime, _) = p.tableFiles.saved.single;
    expect(name, 'so-van-ban-den-2026-12-02.xlsx');
    expect(mime, contains('spreadsheetml'));
    final (q, kind) = p.docs.lastExport!;
    expect(kind, TableKind.xlsx);
    expect((q.direction, q.overdueOn), (DocDirection.incoming, '2026-12-02'));
    expect(find.text('Đã lưu tệp xuất.'), findsOneWidget);

    p.tableFiles.cancelSave = true;
    await openMenu(tester, 'doc-export-csv');
    expect(p.tableFiles.saved, hasLength(1), reason: 'huỷ hộp lưu ⇒ không báo đã lưu');
  });

  testWidgets('nhiều trang tính: trang "Tổng hợp" mặc định bỏ, chọn trang được gửi xuống lõi, giữ ít nhất một trang', (
    tester,
  ) async {
    final p = FakePlatform();
    await pumpApp(tester, platform: p);
    await openDocuments(tester);
    final base = sampleImport();
    final draft = MemoryImport(
      preview: ImportPreview(
        kind: TableKind.xlsx,
        headers: base.preview.headers,
        mapping: base.preview.mapping,
        sample: base.preview.sample,
        sampleLines: base.preview.sampleLines,
        rowCount: 9,
        sheets: const ['Tổng hợp', 'Cán bộ Giả A', 'Cán bộ Giả B'],
        sheetRows: Uint32List.fromList([5, 3, 1]),
      ),
      result: base.result,
    );
    p.docs.nextImport = draft;
    p.tableFiles.next = Uint8List.fromList([1, 2, 3]);
    await openMenu(tester, 'doc-import');
    await tester.tap(find.byKey(const ValueKey('import-pick')));
    await tester.pumpAndSettle();

    expect(find.text('Trang tính nhập'), findsOneWidget);
    expect(find.text('Tổng hợp · 5 dòng'), findsOneWidget);
    expect(find.text('XLSX · 4 dòng dữ liệu'), findsOneWidget, reason: 'chỉ đếm trang được chọn');
    expect(draft.last?.$3, [1, 2]);

    await tester.tap(find.byKey(const ValueKey('import-sheet-2')));
    await tester.pumpAndSettle();
    expect(draft.last?.$3, [1]);
    // Trang cuối cùng không bỏ được.
    await tester.tap(find.byKey(const ValueKey('import-sheet-1')));
    await tester.pumpAndSettle();
    expect(draft.last?.$3, [1]);
    await tester.tap(find.byKey(const ValueKey('import-sheet-0')));
    await tester.pumpAndSettle();
    expect(draft.last?.$3, [0, 1]);
    expect(find.text('XLSX · 8 dòng dữ liệu'), findsOneWidget);
  });
}
