import '../bridge/generated/api/error.dart';
import '../utils/vi_text.dart';
import 'document_repository.dart';

/// Sổ văn bản trong bộ nhớ - CHỈ cho test, golden và ảnh chụp màn hình (dữ liệu giả). Bản thật: lõi Rust
/// (`query_documents`), mô phỏng đúng hợp đồng lọc/sắp/phân trang của lõi.
final class MemoryDocumentRepository implements DocumentRepository {
  MemoryDocumentRepository([List<DocumentDto> docs = const []]) : _docs = [...docs];

  final List<DocumentDto> _docs;
  int _seq = 0;

  /// Số lần truy vấn (test kiểm đổi cỡ trang tải lại từ kho, không cắt ở máy khách).
  int queries = 0;
  DocumentQuery? lastQuery;

  /// Đặt lỗi cho lần truy vấn kế (test trạng thái lỗi).
  Object? failNext;

  /// Đặt lỗi cho lần ghi kế (test lỗi trường lõi trả về).
  Object? failNextWrite;

  void _maybeFailWrite() {
    if (failNextWrite case final e?) {
      failNextWrite = null;
      throw e;
    }
  }

  List<DocumentDto> get all => List.unmodifiable(_docs);

  @override
  Future<DocumentPage> query(DocumentQuery q) async {
    queries++;
    lastQuery = q;
    if (failNext case final e?) {
      failNext = null;
      throw e;
    }
    final size = normalizePageSizeLocal(q.pageSize);
    final page = q.page < 1 ? 1 : q.page;
    final base = _docs.where((d) => q.direction == null || d.direction == q.direction).toList();
    final text = viNormalize(q.text ?? '');
    final rows = base.where((d) {
      if (text.isNotEmpty &&
          !text
              .split(' ')
              .every(
                (w) => viNormalize('${d.number} ${d.summary} ${d.issuer} ${d.assignee} ${d.department}').contains(w),
              )) {
        return false;
      }
      if (q.statuses.isNotEmpty && !q.statuses.contains(d.status)) return false;
      if (q.assignee case final a? when a.isNotEmpty && d.assignee != a) return false;
      if (q.dueFrom case final f? when (d.dueOn == null || d.dueOn!.compareTo(f) < 0)) return false;
      if (q.dueTo case final t? when (d.dueOn == null || d.dueOn!.compareTo(t) > 0)) return false;
      if (q.overdueOn case final o?) {
        final open = d.status == DocStatus.new_ || d.status == DocStatus.inProgress;
        if (!open || d.dueOn == null || d.dueOn!.compareTo(o) >= 0) return false;
      }
      return true;
    }).toList();
    int byNullable(String? a, String? b) {
      if (a == null && b == null) return 0;
      if (a == null) return 1;
      if (b == null) return -1;
      return q.descending ? b.compareTo(a) : a.compareTo(b);
    }

    rows.sort(
      (a, b) => switch (q.sort) {
        DocSort.dueOn => byNullable(a.dueOn, b.dueOn),
        DocSort.issuedOn => byNullable(a.issuedOn, b.issuedOn),
        DocSort.number => q.descending ? b.number.compareTo(a.number) : a.number.compareTo(b.number),
        DocSort.updated ||
        DocSort.relevance => q.descending ? b.updatedMs.compareTo(a.updatedMs) : a.updatedMs.compareTo(b.updatedMs),
      },
    );
    final start = (page - 1) * size;
    return DocumentPage(
      items: start >= rows.length ? const [] : rows.sublist(start, (start + size).clamp(0, rows.length)),
      total: rows.length,
      unfilteredTotal: base.length,
      page: page,
      pageSize: size,
      totalPages: rows.isEmpty ? 1 : (rows.length + size - 1) ~/ size,
    );
  }

  @override
  Future<DocumentDto> get(String id) async => _docs.firstWhere(
    (d) => d.id == id,
    orElse: () => throw const ApiError(code: 'record.not_found', detail: ''),
  );

  @override
  Future<DocumentDto> create(DocumentInput input) async {
    _maybeFailWrite();
    final d = _dto('mem-${++_seq}', input);
    _docs.add(d);
    return d;
  }

  @override
  Future<DocumentDto> update(String id, DocumentInput input) async {
    _maybeFailWrite();
    final i = _docs.indexWhere((d) => d.id == id);
    if (i < 0) throw const ApiError(code: 'record.not_found', detail: '');
    return _docs[i] = _dto(id, input);
  }

  @override
  Future<void> delete(String id) async => _docs.removeWhere((d) => d.id == id);

  DocumentDto _dto(String id, DocumentInput i) {
    String? date(String field, String? v) {
      if (v == null || v.trim().isEmpty) return null;
      if (parseCivilDate(v.trim()) == null) throw ApiError(code: 'record.invalid', detail: '', field: field);
      return v.trim();
    }

    if (i.summary.trim().isEmpty) throw const ApiError(code: 'record.invalid', detail: '', field: 'summary');
    final issued = date('issued_on', i.issuedOn);
    final received = date('received_on', i.receivedOn);
    final due = date('due_on', i.dueOn);
    final done = i.status == DocStatus.done ? date('done_on', i.doneOn) : null;
    for (final (f, v) in [('received_on', received), ('due_on', due), ('done_on', done)]) {
      if (issued != null && v != null && v.compareTo(issued) < 0) {
        throw ApiError(code: 'record.invalid', detail: '', field: f);
      }
    }
    return DocumentDto(
      id: id,
      direction: i.direction,
      number: i.number.trim(),
      issuedOn: issued,
      receivedOn: received,
      issuer: i.issuer.trim(),
      summary: i.summary.trim(),
      assignee: i.assignee.trim(),
      department: i.department.trim(),
      dueOn: due,
      status: i.status,
      priority: i.priority,
      doneOn: done,
      updatedMs: 1_800_000_000_000 + _seq++,
    );
  }
}
