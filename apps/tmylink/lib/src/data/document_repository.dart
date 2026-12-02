import '../bridge/generated/api/directory.dart';
import '../bridge/generated/api/documents.dart';

export '../bridge/generated/api/documents.dart'
    show DocDirection, DocSort, DocStatus, DocumentDto, DocumentInput, DocumentPage, DocumentQuery;
export 'paging.dart';

/// Sổ văn bản đến/đi (bản thật bọc lõi Rust; test/golden dùng `MemoryDocumentRepository`).
abstract interface class DocumentRepository {
  /// Lọc + sắp + phân trang (lõi tính tổng thật, không tải sẵn rồi cắt ở máy khách - `DATA_TABLE.md` mục 4).
  Future<DocumentPage> query(DocumentQuery query);
  Future<DocumentDto> get(String id);

  /// Lỗi trường ⇒ `ApiError` mã `record.invalid` kèm `field`.
  Future<DocumentDto> create(DocumentInput input);
  Future<DocumentDto> update(String id, DocumentInput input);
  Future<void> delete(String id);
}

final class RustDocumentRepository implements DocumentRepository {
  RustDocumentRepository(this._h);
  final DirectoryHandle _h;

  @override
  Future<DocumentPage> query(DocumentQuery query) => _h.queryDocuments(query: query);
  @override
  Future<DocumentDto> get(String id) => _h.getDocument(id: id);
  @override
  Future<DocumentDto> create(DocumentInput input) => _h.createDocument(input: input);
  @override
  Future<DocumentDto> update(String id, DocumentInput input) => _h.updateDocument(id: id, input: input);
  @override
  Future<void> delete(String id) => _h.deleteDocument(id: id);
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
);
