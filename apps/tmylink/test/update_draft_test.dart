// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/features/documents/document_form.dart';
import 'package:tmylink/src/features/shell/home_shell.dart';
import 'package:tmylink/src/services/app_updater.dart';

import 'backup_test.dart' show FakeDataBackup;
import 'support.dart';

/// Biểu mẫu đang sửa dở khi app tự cập nhật (DP-0003 M3b, `APP_INTEGRITY.md` mục 2.7 bước 4): modal khoá che biểu mẫu
/// ⇒ ghi nháp (kho mã hoá) TRƯỚC khi chạy bộ cài, mở lại đúng nội dung sau cập nhật.

Finder _key(String k) => find.byKey(ValueKey(k));

final _pkg = UpdatePackage(
  version: '26.12.1501',
  asset: 'tsutmylink_26.12.1501_windows-x64-setup.exe',
  size: BigInt.from(1024),
  sha256: 'ab',
);

/// Mở biểu mẫu thêm văn bản, (tuỳ chọn) gõ dở, rồi lượt kiểm 6 giờ thấy bản mới ⇒ modal khoá phủ lên biểu mẫu.
Future<FakePlatform> _editingThenLocked(WidgetTester tester, {bool type = true}) async {
  final p = FakePlatform(docs: sampleDocuments(empty: true))..backup = FakeDataBackup();
  await pumpApp(tester, platform: p);
  await openDocuments(tester);
  await tester.tap(_key('doc-add').first);
  await tester.pumpAndSettle();
  if (type) {
    await tester.enterText(_key('doc-summary'), 'Kế hoạch giả đang gõ dở');
    await tester.enterText(_key('doc-due'), '31/02'); // ngày chưa gõ xong vẫn giữ nguyên chữ
  }
  p.updates.checkResult = fakeGate(behind: 1);
  await tester.pump(const Duration(hours: 6));
  await tester.pumpAndSettle();
  expect(_key('update-lock'), findsOneWidget);
  return p;
}

Future<void> _installNow(WidgetTester tester, FakePlatform p) async {
  await tester.tap(_key('update-now'));
  await tester.pump();
  p.updater.events!.add(UpdateProgressEvent(1024, 1024, _pkg));
  await tester.pump();
  await tester.pump();
  await tester.pump();
}

void main() {
  testWidgets('sửa dở ⇒ ghi nháp rồi mới chạy bộ cài', (tester) async {
    final p = await _editingThenLocked(tester);
    await _installNow(tester, p);
    expect(p.updater.installed, [_pkg]);
    expect(p.updater.quits, 1);
    final draft = DocumentDraft.fromJson(p.docs.drafts[documentFormDraftSlot]!)!;
    expect(draft.id, isNull);
    expect(draft.texts['summary'], 'Kế hoạch giả đang gõ dở');
    expect(draft.texts['due'], '31/02');
    expect(p.docs.all, isEmpty, reason: 'không tự ghi bản ghi thật khi người dùng chưa bấm Lưu');
  });

  testWidgets('ẩn xuống khay khi đang sửa dở ⇒ ghi nháp; mở lại cửa sổ ⇒ bỏ nháp, biểu mẫu còn nguyên', (tester) async {
    final p = FakePlatform(docs: sampleDocuments(empty: true));
    final tray = p.tray = FakeTray();
    await pumpApp(tester, platform: p);
    await openDocuments(tester);
    await tester.tap(_key('doc-add').first);
    await tester.pumpAndSettle();
    await tester.enterText(_key('doc-summary'), 'Kế hoạch giả đang gõ dở');
    tray.visible.value = false;
    await tester.pumpAndSettle();
    expect(DocumentDraft.fromJson(p.docs.drafts[documentFormDraftSlot]!)!.texts['summary'], 'Kế hoạch giả đang gõ dở');
    tray.visible.value = true;
    await tester.pumpAndSettle();
    expect(p.docs.drafts, isEmpty);
    expect(find.text('Kế hoạch giả đang gõ dở'), findsOneWidget);
  });

  testWidgets('app mở ẩn ở khay ⇒ nháp còn nguyên trong kho; hiện cửa sổ ⇒ mở lại đúng nội dung', (tester) async {
    final p = FakePlatform(docs: sampleDocuments(empty: true));
    final tray = p.tray = FakeTray();
    await pumpApp(tester, platform: p);
    await openDocuments(tester);
    await tester.tap(_key('doc-add').first);
    await tester.pumpAndSettle();
    await tester.enterText(_key('doc-summary'), 'Kế hoạch giả đang gõ dở');
    tray.visible.value = false;
    await tester.pumpAndSettle();
    final saved = p.docs.drafts[documentFormDraftSlot];
    expect(saved, isNotNull);

    // Máy khởi động lại, Windows mở app bằng `--tray`.
    await tester.pumpWidget(const SizedBox());
    final next = FakeTray(startedHidden: true);
    await pumpApp(tester, platform: FakePlatform(docs: p.docs)..tray = next);
    expect(find.byType(HomeShell), findsOneWidget);
    expect(p.docs.drafts[documentFormDraftSlot], saved);
    expect(_key('doc-summary'), findsNothing);
    next.visible.value = true;
    await tester.pumpAndSettle();
    expect(find.text('Kế hoạch giả đang gõ dở'), findsOneWidget);
  });

  testWidgets('mở biểu mẫu mà chưa sửa gì ⇒ không ghi nháp', (tester) async {
    final p = await _editingThenLocked(tester, type: false);
    await _installNow(tester, p);
    expect(p.updater.installed, [_pkg]);
    expect(p.docs.drafts, isEmpty);
  });

  testWidgets('không ghi được nháp ⇒ KHÔNG chạy bộ cài, báo một câu + Thử lại', (tester) async {
    final p = await _editingThenLocked(tester);
    p.docs.failNextDraft = Exception('đĩa đầy');
    await _installNow(tester, p);
    expect(p.updater.installed, isEmpty);
    expect(p.updater.quits, 0);
    expect(find.text('Không lưu tạm được biểu mẫu đang sửa nên chưa cài bản cập nhật.'), findsOneWidget);
    expect(_key('update-retry'), findsOneWidget);
  });

  testWidgets('bộ cài lỗi ⇒ bỏ nháp vừa ghi (biểu mẫu vẫn mở bên dưới)', (tester) async {
    final p = await _editingThenLocked(tester);
    p.updater.installError = const UpdateFailure('update.io');
    await _installNow(tester, p);
    expect(p.updater.quits, 0);
    expect(p.docs.drafts, isEmpty, reason: 'lần mở sau không mở lại nháp cũ');
    expect(find.text('Kế hoạch giả đang gõ dở', skipOffstage: false), findsOneWidget);
  });

  testWidgets('mở lại sau cập nhật ⇒ sang Sổ văn bản, biểu mẫu đúng nội dung + dải báo; Lưu ghi vào kho', (
    tester,
  ) async {
    final docs = sampleDocuments();
    final doc = docs.all.first;
    final p = FakePlatform(docs: docs);
    docs.drafts[documentFormDraftSlot] = DocumentDraft(
      id: doc.id,
      direction: doc.direction,
      status: DocStatus.inProgress,
      priority: 2,
      texts: {'summary': 'Trích yếu sửa dở', 'number': doc.number},
    ).toJson();
    await pumpApp(tester, platform: p, size: const Size(1366, 900));

    expect(_key('doc-draft-restored'), findsOneWidget);
    expect(find.text('Trích yếu sửa dở'), findsOneWidget);
    expect(tester.widget<NavigationRail>(find.byType(NavigationRail)).selectedIndex, 1);
    expect(docs.drafts, isEmpty, reason: 'nháp đọc một lần');

    await tester.tap(_key('doc-save'));
    await tester.pumpAndSettle();
    final saved = docs.all.firstWhere((d) => d.id == doc.id);
    expect(saved.summary, 'Trích yếu sửa dở');
    expect(saved.status, DocStatus.inProgress);
    expect(saved.priority, 2);
    expect(find.text('Đã lưu văn bản.'), findsOneWidget);
  });

  testWidgets('nháp trỏ văn bản đã xoá ⇒ cảnh báo, không mở biểu mẫu', (tester) async {
    final p = FakePlatform(docs: sampleDocuments(empty: true));
    p.docs.drafts[documentFormDraftSlot] = const DocumentDraft(
      id: 'khong-con',
      direction: DocDirection.incoming,
      status: DocStatus.new_,
      priority: 0,
      texts: {'summary': 'x'},
    ).toJson();
    await pumpApp(tester, platform: p);
    expect(_key('doc-draft-restored'), findsNothing);
    expect(
      find.text('Không mở lại được văn bản đang sửa trước khi cập nhật (văn bản có thể đã bị xoá).'),
      findsOneWidget,
    );
  });

  test('nháp hỏng/định dạng lạ ⇒ bỏ qua', () {
    for (final raw in ['', 'null', '[]', '{"v":2,"texts":{}}', '{"v":1,"direction":"x","status":"new_","texts":{}}']) {
      expect(DocumentDraft.fromJson(raw), isNull, reason: raw);
    }
    const d = DocumentDraft(
      direction: DocDirection.outgoing,
      status: DocStatus.done,
      priority: 1,
      texts: {'number': '1/QĐ', 'la': 'bỏ'},
    );
    final back = DocumentDraft.fromJson(d.toJson())!;
    expect(back.direction, DocDirection.outgoing);
    expect(back.texts, {'number': '1/QĐ'}, reason: 'chỉ nhận ô đã biết');
  });

  test('nháp v1 của bản cũ: Khẩn (2) ⇒ Khẩn (1), không tự nâng lên Hoả tốc (ADR-0016)', () {
    String v1(int p) => '{"v":1,"direction":"incoming","status":"new_","priority":$p,"texts":{}}';
    expect(DocumentDraft.fromJson(v1(2))!.priority, 1);
    expect(DocumentDraft.fromJson(v1(1))!.priority, 1);
    expect(DocumentDraft.fromJson(v1(0))!.priority, 0);
    const d = DocumentDraft(direction: DocDirection.incoming, status: DocStatus.new_, priority: 2, texts: {});
    expect(DocumentDraft.fromJson(d.toJson())!.priority, 2, reason: 'nháp v2 giữ Hoả tốc');
  });
}
