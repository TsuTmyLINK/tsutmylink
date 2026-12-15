// Tệp đính kèm của văn bản (ADR-0016): biểu mẫu sửa ghi thẳng vào kho, biểu mẫu thêm ghi sau khi tạo văn bản; nhắc văn
// bản mật trước khi chọn tệp; lỗi lõi hiện bằng tiếng Việt. Loại tệp theo chữ ký đầu tệp do test Rust phủ.
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/features/documents/document_attachments.dart';
import 'package:tmylink/src/services/attachment_files.dart';

import 'support.dart';

final _pdf = Uint8List.fromList('%PDF-1.7 giả'.codeUnits);

Future<void> _upload(WidgetTester tester) async {
  await tester.ensureVisible(find.byKey(const ValueKey('attachment-upload')));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const ValueKey('attachment-upload')));
  await tester.pumpAndSettle();
}

void main() {
  test('cỡ tệp kiểu Việt', () {
    expect(formatBytes(900), '900 B');
    expect(formatBytes(1536), '1,5 KB');
    expect(formatBytes(50 * 1024 * 1024), '50,0 MB');
  });

  testWidgets('sửa văn bản: nhắc văn bản mật, đính kèm, mở, xoá', (tester) async {
    final (p, _) = await pumpApp(tester);
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('doc-row-d2')));
    await tester.pumpAndSettle();
    expect(find.text('Chưa có tệp nào.'), findsOneWidget);

    // Huỷ ở hộp nhắc ⇒ không mở hộp chọn tệp.
    p.attachmentFiles.next = [PickedAttachment('Công văn giả.pdf', _pdf)];
    await _upload(tester);
    expect(find.text('Trước khi đính kèm'), findsOneWidget);
    await tester.tap(find.text('Huỷ').last);
    await tester.pumpAndSettle();
    expect(p.docs.files, isEmpty);

    await _upload(tester);
    await tester.tap(find.byKey(const ValueKey('attachment-warn-continue')));
    await tester.pumpAndSettle();
    expect(p.docs.files.single.meta.documentId, 'd2');
    expect(find.text('Công văn giả.pdf'), findsOneWidget);
    expect(find.text('Đã đính kèm 1 tệp.'), findsOneWidget);

    // Lần thứ hai trong cùng biểu mẫu không hỏi lại; lỗi loại tệp hiện bằng tiếng Việt.
    p.attachmentFiles.next = [PickedAttachment('chay.exe', _pdf)];
    await _upload(tester);
    expect(find.text('Trước khi đính kèm'), findsNothing);
    expect(find.text('Loại tệp không được hỗ trợ, hoặc nội dung không khớp đuôi tệp.'), findsOneWidget);
    expect(p.docs.files, hasLength(1));

    await tester.tap(find.byTooltip('Mở'));
    await tester.pumpAndSettle();
    expect(p.attachmentFiles.opened.single.$1, 'Công văn giả.pdf');

    await tester.tap(find.byTooltip('Xoá tệp'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('attachment-delete-confirm')));
    await tester.pumpAndSettle();
    expect(p.docs.files, isEmpty);
    expect(find.text('Chưa có tệp nào.'), findsOneWidget);
  });

  testWidgets('thêm văn bản: tệp chờ được ghi sau khi tạo văn bản', (tester) async {
    final (p, _) = await pumpApp(tester, platform: FakePlatform(docs: sampleDocuments(empty: true)));
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('doc-add')).first);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('doc-summary')), 'Kế hoạch giả có tệp');
    p.attachmentFiles.next = [PickedAttachment('Phụ lục.pdf', _pdf)];
    await _upload(tester);
    await tester.tap(find.byKey(const ValueKey('attachment-warn-continue')));
    await tester.pumpAndSettle();
    expect(find.text('Tệp được lưu cùng văn bản khi bấm Lưu.'), findsOneWidget);
    expect(p.docs.files, isEmpty, reason: 'chưa có văn bản để gắn');
    await tester.tap(find.byKey(const ValueKey('doc-save')));
    await tester.pumpAndSettle();
    final d = p.docs.all.single;
    expect(p.docs.files.single.meta.documentId, d.id);
    expect(p.docs.files.single.meta.name, 'Phụ lục.pdf');
  });

  testWidgets('quá 20 tệp một văn bản ⇒ báo lỗi ngay, không giữ tệp chờ', (tester) async {
    final (p, _) = await pumpApp(tester, platform: FakePlatform(docs: sampleDocuments(empty: true)));
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('doc-add')).first);
    await tester.pumpAndSettle();
    p.attachmentFiles.next = [for (var i = 0; i < 21; i++) PickedAttachment('tep-$i.pdf', _pdf)];
    await _upload(tester);
    await tester.tap(find.byKey(const ValueKey('attachment-warn-continue')));
    await tester.pumpAndSettle();
    expect(find.text('Tệp được lưu cùng văn bản khi bấm Lưu.'), findsNothing);
    expect(find.byKey(const ValueKey('attachment-pending-0')), findsNothing);
  });

  testWidgets('lỗi lạ khi ghi tệp chờ: văn bản đã lưu, không tạo trùng', (tester) async {
    final (p, _) = await pumpApp(tester, platform: FakePlatform(docs: sampleDocuments(empty: true)));
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('doc-add')).first);
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('doc-summary')), 'Văn bản giả');
    p.attachmentFiles.next = [PickedAttachment('a.pdf', _pdf)];
    await _upload(tester);
    await tester.tap(find.byKey(const ValueKey('attachment-warn-continue')));
    await tester.pumpAndSettle();
    final save = find.byKey(const ValueKey('doc-save'));
    // Ghi văn bản thành công, ghi tệp ném lỗi không phải ApiError.
    final docs = p.docs;
    docs.failAttachmentNext = StateError('kênh hỏng');
    await tester.tap(save);
    await tester.pumpAndSettle();
    expect(docs.all, hasLength(1));
    expect(save, findsNothing, reason: 'biểu mẫu đã đóng');
    expect(find.text('Văn bản đã lưu; 1 tệp không đính kèm được.'), findsOneWidget);
  });

  testWidgets('xoá văn bản có tệp: hộp xác nhận báo số tệp bị xoá', (tester) async {
    final (p, _) = await pumpApp(tester);
    await p.docs.addAttachment('d2', 'a.pdf', _pdf);
    await p.docs.addAttachment('d2', 'b.pdf', _pdf);
    await openDocuments(tester);
    await tester.tap(find.byTooltip('Thao tác cho văn bản 45/SNV-TCBC'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Xoá').last);
    await tester.pumpAndSettle();
    expect(find.textContaining('2 tệp đính kèm của văn bản cũng bị xoá vĩnh viễn'), findsOneWidget);
  });

  testWidgets('độ khẩn: Thường / Khẩn / Hoả tốc', (tester) async {
    await pumpApp(tester);
    await openDocuments(tester);
    await tester.tap(find.byKey(const ValueKey('doc-row-d2')));
    await tester.pumpAndSettle();
    expect(find.text('Độ khẩn'), findsWidgets);
    await tester.ensureVisible(find.byKey(const ValueKey('doc-priority')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('doc-priority')));
    await tester.pumpAndSettle();
    for (final s in ['Thường', 'Khẩn', 'Hoả tốc']) {
      expect(find.text(s), findsWidgets, reason: s);
    }
    expect(find.text('Cao'), findsNothing);
  });
}
