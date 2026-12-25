import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import '../bridge/generated/api/error.dart';
import '../services/attachment_files.dart' show attachmentExt, checkAttachmentBeforeRead;
import '../utils/vi_text.dart';
import 'document_repository.dart';

/// Băm giả (chỉ để phân biệt nội dung trong test).
String fakeDigest(Uint8List data) => Object.hashAll(data).toRadixString(16);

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

  /// Đặt lỗi cho lần đếm Tổng quan kế.
  Object? failStatsNext;

  /// Đặt lỗi cho lần ghi kế (test lỗi trường lõi trả về).
  Object? failNextWrite;

  /// Đặt lỗi cho lần đính kèm tệp kế (test lỗi khi ghi tệp chờ sau khi đã tạo văn bản).
  Object? failAttachmentNext;

  void _maybeFailWrite() {
    if (failNextWrite case final e?) {
      failNextWrite = null;
      throw e;
    }
  }

  List<DocumentDto> get all => List.unmodifiable(_docs);

  /// Thêm văn bản dựng sẵn (giữ nguyên mã).
  void addAll(List<DocumentDto> docs) => _docs.addAll(docs);

  /// Nháp biểu mẫu (mô phỏng bảng `meta` của lõi).
  final drafts = <String, String>{};

  /// Đặt lỗi cho lần ghi nháp kế.
  Object? failNextDraft;

  @override
  Future<void> putDraft(String slot, String content) async {
    if (failNextDraft case final e?) {
      failNextDraft = null;
      throw e;
    }
    drafts[slot] = content;
  }

  @override
  Future<String?> takeDraft(String slot) async => drafts.remove(slot);

  @override
  Future<void> clearDraft(String slot) async => drafts.remove(slot);

  /// Tệp đính kèm (mô phỏng lõi: chỉ kiểm đuôi + văn bản còn sống; loại theo chữ ký do test Rust phủ).
  final files = <AttachmentContent>[];

  @override
  Future<List<AttachmentDto>> attachments(String documentId) async => [
    for (final f in files)
      if (f.meta.documentId == documentId) f.meta,
  ];

  @override
  Future<AttachmentDto> addAttachment(String documentId, String name, Uint8List data) async {
    if (failAttachmentNext case final e?) {
      failAttachmentNext = null;
      throw e;
    }
    _maybeFailWrite();
    if (!_docs.any((d) => d.id == documentId)) {
      throw const ApiError(code: 'record.not_found', detail: 'không tìm thấy văn bản');
    }
    checkAttachmentBeforeRead(name, data.length);
    final ext = attachmentExt(name);
    final meta = AttachmentDto(
      id: 'tep-${++_seq}',
      documentId: documentId,
      name: name,
      mime: ext == 'pdf' ? 'application/pdf' : 'application/octet-stream',
      size: BigInt.from(data.length),
      sha256: fakeDigest(data),
      createdMs: _seq,
    );
    files.add(AttachmentContent(meta: meta, data: data));
    return meta;
  }

  @override
  Future<AttachmentContent> readAttachment(String id) async => files.firstWhere(
    (f) => f.meta.id == id,
    orElse: () => throw const ApiError(code: 'attachment.not_found', detail: 'không tìm thấy tệp'),
  );

  @override
  Future<void> deleteAttachment(String id) async => files.removeWhere((f) => f.meta.id == id);

  /// Mô phỏng tối giản (luật thật: `tmylink-core` `text_looks_confidential`, test Rust phủ).
  @override
  Future<List<bool>> looksConfidential(List<String> texts) async => [for (final t in texts) looksConfidentialNow(t)];

  @override
  bool looksConfidentialNow(String text) => RegExp('MẬT|[Đđ]ộ mật').hasMatch(text);

  @override
  Future<(int, int)> attachmentUsage() async => (files.length, files.fold<int>(0, (n, f) => n + f.meta.size.toInt()));

  @override
  Future<Map<String, int>> attachmentCounts(List<String> documentIds) async {
    final out = <String, int>{};
    for (final f in files) {
      if (documentIds.contains(f.meta.documentId)) out[f.meta.documentId] = (out[f.meta.documentId] ?? 0) + 1;
    }
    return out;
  }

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
      if (q.leader case final a? when a.isNotEmpty && d.leader != a) return false;
      if (q.department case final a? when a.isNotEmpty && d.department != a) return false;
      if (q.noDue && d.dueOn != null) return false;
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
  Future<void> delete(String id) async {
    _docs.removeWhere((d) => d.id == id);
    files.removeWhere((f) => f.meta.documentId == id);
  }

  /// Tệp nhập giả cho lần mở kế (test). `null` ⇒ lõi giả báo `import.malformed`.
  MemoryImport? nextImport;

  /// Truy vấn + định dạng của lần xuất cuối (test).
  (DocumentQuery, TableKind)? lastExport;

  @override
  Future<DocumentImport> openImport(Uint8List bytes) async {
    final i = nextImport;
    if (i == null) throw const ApiError(code: 'import.malformed', detail: '');
    i._repo = this;
    return i;
  }

  @override
  Future<Uint8List> export(DocumentQuery query, TableKind kind) async {
    lastExport = (query, kind);
    final all = await this.query(
      DocumentQuery(
        direction: query.direction,
        statuses: query.statuses,
        noDue: query.noDue,
        leader: query.leader,
        department: query.department,
        assignee: query.assignee,
        overdueOn: query.overdueOn,
        dueFrom: query.dueFrom,
        dueTo: query.dueTo,
        text: query.text,
        sort: query.sort,
        descending: query.descending,
        page: 1,
        pageSize: 200,
      ),
    );
    return utf8.encode(all.items.map((d) => d.summary).join('\n'));
  }

  /// Lần xuất bảng theo dõi gần nhất (test).
  (DocumentQuery, TrackingExport)? lastTrackingExport;

  @override
  Future<Uint8List> exportTracking(DocumentQuery query, TrackingExport options) async {
    lastTrackingExport = (query, options);
    return Uint8List.fromList(utf8.encode('tracking'));
  }

  /// Giữ lượt dựng PDF lại cho tới khi hoàn tất, và các ký tự báo không in được (test).
  Completer<void>? registryGate;
  List<String> registryMissing = const [];

  /// Lần xuất sổ đăng ký gần nhất (test).
  (List<RegistryRow>, RegistryExport)? lastRegistryExport;

  @override
  Future<RegistrySource> registrySource(DocDirection direction) async => RegistrySource(
    unitName: 'UBND xã Giả Lập',
    entries: [
      for (final d in _docs)
        if (d.direction == direction)
          RegistryRow(
            number: d.number,
            issuedOn: d.issuedOn,
            receivedOn: d.receivedOn,
            party: d.issuer,
            summary: d.summary,
            receiver: [d.department, d.assignee].where((s) => s.isNotEmpty).join(', '),
            remark: d.remark,
          ),
    ],
  );

  @override
  Future<Uint8List> exportRegistry(List<RegistryRow> rows, RegistryExport options) async {
    lastRegistryExport = (rows, options);
    return Uint8List.fromList(utf8.encode('registry'));
  }

  @override
  Future<RegistryPdf> exportRegistryPdf(
    List<RegistryRow> rows,
    RegistryExport options, {
    required Uint8List regular,
    required Uint8List bold,
  }) async {
    if (regular.isEmpty || bold.isEmpty) throw StateError('thiếu phông');
    lastRegistryExport = (rows, options);
    await registryGate?.future;
    return RegistryPdf(bytes: Uint8List.fromList(utf8.encode('registry-pdf')), missing: registryMissing);
  }

  @override
  Future<List<String>> values(DocValueColumn column) async {
    final out = {
      for (final d in _docs)
        switch (column) {
          DocValueColumn.leader => d.leader,
          DocValueColumn.department => d.department,
          DocValueColumn.assignee => d.assignee,
        },
    }..remove('');
    return out.toList()..sort((a, b) => viNormalize(a).compareTo(viNormalize(b)));
  }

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
      leader: i.leader.trim(),
      coDepartments: i.coDepartments.trim(),
      expectedOutput: i.expectedOutput.trim(),
      remark: i.remark.trim(),
      updatedMs: 1_800_000_000_000 + _seq++,
    );
  }

  @override
  Future<DocumentStatsDto> stats(String today, {int days = 7}) async {
    if (failStatsNext case final e?) {
      failStatsNext = null;
      throw e;
    }
    final n = days.clamp(1, 31);
    final t = parseCivilDate(today);
    if (t == null) throw const ApiError(code: 'record.invalid', detail: 'today');
    final counts = {DocDirection.incoming: <DocStatus, int>{}, DocDirection.outgoing: <DocStatus, int>{}};
    var overdue = 0;
    final due = Uint32List(n);
    for (final d in _docs) {
      final c = counts[d.direction]!;
      c[d.status] = (c[d.status] ?? 0) + 1;
      final open = d.status == DocStatus.new_ || d.status == DocStatus.inProgress;
      final on = parseCivilDate(d.dueOn);
      if (!open || on == null) continue;
      final k = on.difference(t).inDays;
      if (k < 0) {
        overdue++;
      } else if (k < n) {
        due[k]++;
      }
    }
    StatusCountsDto dto(Map<DocStatus, int> c) => StatusCountsDto(
      new_: c[DocStatus.new_] ?? 0,
      inProgress: c[DocStatus.inProgress] ?? 0,
      done: c[DocStatus.done] ?? 0,
      cancelled: c[DocStatus.cancelled] ?? 0,
    );
    return DocumentStatsDto(
      incoming: dto(counts[DocDirection.incoming]!),
      outgoing: dto(counts[DocDirection.outgoing]!),
      overdue: overdue,
      dueByDay: due,
    );
  }
}

/// Tệp nhập giả: xem trước + kết quả kiểm cố định; ghi thêm [toInsert] vào kho bộ nhớ.
final class MemoryImport implements DocumentImport {
  MemoryImport({required this.preview, required this.result, this.toInsert = const []});

  @override
  final ImportPreview preview;

  /// Kết quả kiểm trả về (mọi ánh xạ có cột trích yếu); thiếu trích yếu ⇒ `import.summary_not_mapped`.
  final ImportCheck result;
  final List<DocumentInput> toInsert;
  MemoryDocumentRepository? _repo;

  /// Ánh xạ + hướng mặc định + trang được chọn của lần kiểm/ghi cuối.
  (List<DocField?>, DocDirection, List<int>)? last;
  bool disposed = false;

  void _guard(List<DocField?> m) {
    if (!m.contains(DocField.summary)) throw const ApiError(code: 'import.summary_not_mapped', detail: '');
  }

  @override
  Future<ImportCheck> check(
    List<DocField?> mapping,
    DocDirection defaultDirection, {
    List<int> sheets = const [],
  }) async {
    last = (mapping, defaultDirection, sheets);
    _guard(mapping);
    return result;
  }

  @override
  Future<int> commit(List<DocField?> mapping, DocDirection defaultDirection, {List<int> sheets = const []}) async {
    last = (mapping, defaultDirection, sheets);
    _guard(mapping);
    for (final i in toInsert) {
      await _repo!.create(i);
    }
    return toInsert.length;
  }

  @override
  void dispose() => disposed = true;
}
