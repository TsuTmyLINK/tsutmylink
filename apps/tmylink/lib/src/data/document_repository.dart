import 'dart:typed_data';

import '../bridge/generated/api/attachments.dart';
import '../bridge/generated/api/dashboard.dart';
import '../bridge/generated/api/directory.dart';
import '../bridge/generated/api/documents.dart';
import '../bridge/generated/api/table_io.dart';
import '../bridge/generated/api/table_io.dart' as rust show exportRegistry, exportRegistryPdf;

export '../bridge/generated/api/attachments.dart' show AttachmentContent, AttachmentDto;
export '../bridge/generated/api/dashboard.dart' show DocumentStatsDto, StatusCountsDto;
export '../bridge/generated/api/documents.dart'
    show DocDirection, DocSort, DocStatus, DocValueColumn, DocumentDto, DocumentInput, DocumentPage, DocumentQuery;
export '../bridge/generated/api/table_io.dart'
    show
        DocField,
        ImportCheck,
        ImportIssue,
        ImportIssueKind,
        ImportPreview,
        RegistryExport,
        RegistryPdf,
        RegistryRow,
        RegistrySource,
        TableKind,
        TrackingExport,
        TrackingPeriodKind;
export 'paging.dart';

/// Tệp nhập đã đọc (bảng giữ ở lõi Rust giữa các bước xem trước → kiểm → ghi).
abstract interface class DocumentImport {
  ImportPreview get preview;

  /// Lỗi theo dòng với ánh xạ cột đang chọn. [sheets]: chỉ số trang tính được nhập (`preview.sheets`); rỗng ⇒ mọi trang.
  Future<ImportCheck> check(List<DocField?> mapping, DocDirection defaultDirection, {List<int> sheets = const []});

  /// Ghi mọi dòng hợp lệ (của [sheets]) trong MỘT giao dịch; trả số đã ghi.
  Future<int> commit(List<DocField?> mapping, DocDirection defaultDirection, {List<int> sheets = const []});

  /// Giải phóng bảng ở lõi.
  void dispose();
}

/// Sổ văn bản đến/đi (bản thật bọc lõi Rust; test/golden dùng `MemoryDocumentRepository`).
abstract interface class DocumentRepository {
  /// Lọc + sắp + phân trang (lõi tính tổng thật, không tải sẵn rồi cắt ở máy khách - `DATA_TABLE.md` mục 4).
  Future<DocumentPage> query(DocumentQuery query);
  Future<DocumentDto> get(String id);

  /// Lỗi trường ⇒ `ApiError` mã `record.invalid` kèm `field`.
  Future<DocumentDto> create(DocumentInput input);
  Future<DocumentDto> update(String id, DocumentInput input);
  Future<void> delete(String id);

  /// Đọc tệp CSV/XLSX; lỗi `import.*` (quá lớn, sai mã hoá, hỏng...).
  Future<DocumentImport> openImport(Uint8List bytes);

  /// Mọi văn bản khớp bộ lọc của bảng (bỏ phân trang) thành CSV/XLSX.
  Future<Uint8List> export(DocumentQuery query, TableKind kind);

  /// Bảng theo dõi, đôn đốc đúng mẫu đơn vị (`.xlsx`, mỗi cán bộ một trang tính) - ADR-0015 mục 2.1 điểm 4.
  Future<Uint8List> exportTracking(DocumentQuery query, TrackingExport options);

  /// Mọi văn bản đến/đi trên máy, đổi sang dòng của sổ đăng ký (ADR-0025).
  Future<RegistrySource> registrySource(DocDirection direction);

  /// Dựng sổ đăng ký `.xlsx` theo mẫu Nghị định 30/2020/NĐ-CP từ các dòng bất kỳ (không đọc kho).
  Future<Uint8List> exportRegistry(List<RegistryRow> rows, RegistryExport options);

  /// Cùng sổ đó dạng `.pdf` để in; hai phông là tệp TrueType của app.
  Future<RegistryPdf> exportRegistryPdf(
    List<RegistryRow> rows,
    RegistryExport options, {
    required Uint8List regular,
    required Uint8List bold,
  });

  /// Giá trị (không trùng, sắp không dấu) của một cột người/đơn vị cho ô lọc bảng đôn đốc.
  Future<List<String>> values(DocValueColumn column);

  /// Đếm cho trang Tổng quan: [today] `YYYY-MM-DD` giờ địa phương, [days] số ngày tới (lõi kẹp 1..31).
  Future<DocumentStatsDto> stats(String today, {int days = 7});

  /// Nháp biểu mẫu sửa dở ghi ngay trước khi tự cập nhật (`APP_INTEGRITY.md` 2.7 bước 4) - trong kho mã hoá, không
  /// đồng bộ. [slot] là hằng số của giao diện (chữ thường, số, `_`, `.`).
  Future<void> putDraft(String slot, String content);

  /// Lấy nháp rồi xoá (đọc một lần).
  Future<String?> takeDraft(String slot);

  /// Xoá nháp (cài đặt lỗi ⇒ nháp đã ghi thành cũ).
  Future<void> clearDraft(String slot);

  /// Tệp đính kèm của văn bản (ADR-0016) - nội dung trong kho mã hoá, chỉ trên máy này.
  Future<List<AttachmentDto>> attachments(String documentId);

  /// Lõi kiểm loại (chữ ký đầu tệp khớp đuôi), tên, cỡ, số tệp, dấu hiệu mật ⇒ lỗi `attachment.*`.
  Future<AttachmentDto> addAttachment(String documentId, String name, Uint8List data);

  /// Nội dung đã kiểm SHA-256; hỏng ⇒ `attachment.corrupt`.
  Future<AttachmentContent> readAttachment(String id);
  Future<void> deleteAttachment(String id);

  /// Số tệp đính kèm theo văn bản (chỉ văn bản có tệp) - biểu tượng kẹp giấy ở bảng văn bản.
  Future<Map<String, int>> attachmentCounts(List<String> documentIds);

  /// Số tệp + tổng dung lượng tệp đính kèm (Cài đặt).
  Future<(int, int)> attachmentUsage();

  /// Từng đoạn chữ có dấu hiệu văn bản mật hay không (cùng luật máy chủ đơn vị).
  Future<List<bool>> looksConfidential(List<String> texts);

  /// Như [looksConfidential] cho một đoạn, trả ngay (kiểm khi gõ).
  bool looksConfidentialNow(String text);
}

final class RustDocumentRepository implements DocumentRepository {
  RustDocumentRepository(this._h);
  final DirectoryHandle _h;

  @override
  Future<DocumentPage> query(DocumentQuery query) => _h.queryDocuments(query: query);
  @override
  Future<List<bool>> looksConfidential(List<String> texts) => textsLookConfidential(texts: texts);
  @override
  bool looksConfidentialNow(String text) => textLooksConfidential(text: text);
  @override
  Future<DocumentDto> get(String id) => _h.getDocument(id: id);
  @override
  Future<DocumentDto> create(DocumentInput input) => _h.createDocument(input: input);
  @override
  Future<DocumentDto> update(String id, DocumentInput input) => _h.updateDocument(id: id, input: input);
  @override
  Future<void> delete(String id) => _h.deleteDocument(id: id);
  @override
  Future<DocumentImport> openImport(Uint8List bytes) async => _RustImport(_h, await ImportDraft.open(bytes: bytes));
  @override
  Future<Uint8List> export(DocumentQuery query, TableKind kind) => _h.exportDocuments(query: query, kind: kind);
  @override
  Future<Uint8List> exportTracking(DocumentQuery query, TrackingExport options) =>
      _h.exportTracking(query: query, options: options);
  @override
  Future<RegistrySource> registrySource(DocDirection direction) => _h.registrySource(direction: direction);
  @override
  Future<Uint8List> exportRegistry(List<RegistryRow> rows, RegistryExport options) =>
      rust.exportRegistry(rows: rows, options: options);
  @override
  Future<RegistryPdf> exportRegistryPdf(
    List<RegistryRow> rows,
    RegistryExport options, {
    required Uint8List regular,
    required Uint8List bold,
  }) => rust.exportRegistryPdf(rows: rows, options: options, regular: regular, bold: bold);
  @override
  Future<List<String>> values(DocValueColumn column) => _h.documentValues(column: column);
  @override
  Future<DocumentStatsDto> stats(String today, {int days = 7}) => _h.documentStats(today: today, days: days);
  @override
  Future<void> putDraft(String slot, String content) => _h.putDraft(slot: slot, content: content);
  @override
  Future<String?> takeDraft(String slot) => _h.takeDraft(slot: slot);
  @override
  Future<void> clearDraft(String slot) => _h.clearDraft(slot: slot);
  @override
  Future<List<AttachmentDto>> attachments(String documentId) => _h.listAttachments(documentId: documentId);
  @override
  Future<AttachmentDto> addAttachment(String documentId, String name, Uint8List data) =>
      _h.addAttachment(documentId: documentId, name: name, data: data);
  @override
  Future<AttachmentContent> readAttachment(String id) => _h.readAttachment(id: id);
  @override
  Future<void> deleteAttachment(String id) => _h.deleteAttachment(id: id);

  @override
  Future<(int, int)> attachmentUsage() async {
    final u = await _h.attachmentUsage();
    return (u.count.toInt(), u.bytes.toInt());
  }

  @override
  Future<Map<String, int>> attachmentCounts(List<String> documentIds) async => {
    for (final c in await _h.attachmentCounts(documentIds: documentIds)) c.documentId: c.count,
  };
}

final class _RustImport implements DocumentImport {
  _RustImport(this._h, this._draft) : preview = _draft.preview();
  final DirectoryHandle _h;
  final ImportDraft _draft;
  @override
  final ImportPreview preview;
  @override
  Future<ImportCheck> check(List<DocField?> mapping, DocDirection defaultDirection, {List<int> sheets = const []}) =>
      _h.checkImport(draft: _draft, mapping: mapping, defaultDirection: defaultDirection, sheets: sheets);
  @override
  Future<int> commit(List<DocField?> mapping, DocDirection defaultDirection, {List<int> sheets = const []}) =>
      _h.commitImport(draft: _draft, mapping: mapping, defaultDirection: defaultDirection, sheets: sheets);
  @override
  void dispose() => _draft.dispose();
}

/// Ngày `YYYY-MM-DD` theo giờ địa phương (lõi không biết múi giờ - "hôm nay" do giao diện quyết).
String civilDate(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Đọc `YYYY-MM-DD` thành ngày địa phương (0 giờ); sai ⇒ `null`.
DateTime? parseCivilDate(String? s) {
  if (s == null) return null;
  final m = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(s);
  if (m == null) return null;
  final (y, mo, d) = (int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
  final v = DateTime(y, mo, d);
  return v.year == y && v.month == mo && v.day == d ? v : null;
}

/// Tình trạng hạn xử lý so với hôm nay (chỉ với văn bản chưa xong/huỷ).
enum DueState {
  /// Không có hạn, hoặc đã xong/huỷ.
  none,

  /// Còn hơn [dueSoonDays] ngày.
  normal,

  /// Tới hạn trong [dueSoonDays] ngày (gồm hôm nay).
  soon,

  /// Đã quá hạn.
  overdue,
}

/// Số ngày coi là "sắp tới hạn".
const dueSoonDays = 3;

DueState dueState(DocumentDto d, DateTime today) {
  if (d.status == DocStatus.done || d.status == DocStatus.cancelled) return DueState.none;
  final due = parseCivilDate(d.dueOn);
  if (due == null) return DueState.none;
  final t = DateTime(today.year, today.month, today.day);
  final days = due.difference(t).inDays;
  if (days < 0) return DueState.overdue;
  if (days < dueSoonDays) return DueState.soon;
  return DueState.normal;
}

/// Bản sao [DocumentDto] thành dữ liệu biểu mẫu.
DocumentInput inputOf(DocumentDto d) => DocumentInput(
  direction: d.direction,
  number: d.number,
  issuedOn: d.issuedOn,
  receivedOn: d.receivedOn,
  issuer: d.issuer,
  summary: d.summary,
  assignee: d.assignee,
  department: d.department,
  dueOn: d.dueOn,
  status: d.status,
  priority: d.priority,
  doneOn: d.doneOn,
  leader: d.leader,
  coDepartments: d.coDepartments,
  expectedOutput: d.expectedOutput,
  remark: d.remark,
);
