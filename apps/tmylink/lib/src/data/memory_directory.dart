import '../utils/vi_text.dart';
import 'directory_repository.dart';

/// Danh bạ trong bộ nhớ - CHỈ cho test, golden và ảnh chụp màn hình (dữ liệu giả). Bản thật: lõi Rust.
final class MemoryDirectoryRepository implements DirectoryRepository {
  MemoryDirectoryRepository({
    List<GroupDto>? groups,
    List<SystemDto>? systems,
    this.packs = const {},
    this.health = const [],
  }) : _groups = [...?groups],
       _systems = [...?systems];

  final List<GroupDto> _groups;
  final List<SystemDto> _systems;

  /// Gói giả theo nội dung tệp (chuỗi UTF-8) ⇒ (xem trước, nhóm, hệ thống khi cài).
  final Map<String, (PackPreview, List<GroupDto>, List<SystemDto>)> packs;
  final List<InstalledPackDto> _installed = [];

  /// Tình trạng giám sát giả (trang Tổng quan); khoảng thiếu/thừa so với mốc được đệm rỗng/cắt bớt.
  List<SystemHealthDto> health;

  /// Mốc của lần đọc tình trạng cuối.
  List<int>? lastBounds;

  /// Đếm số lần mở danh bạ (test kiểm tải lại sau khi cài gói).
  int loads = 0;

  @override
  Future<List<GroupDto>> groups() async => [..._groups]..sort((a, b) => a.sortOrder.compareTo(b.sortOrder));

  @override
  Future<List<SystemDto>> systems() async {
    loads++;
    return [..._systems]..sort((a, b) {
      final c = a.sortOrder.compareTo(b.sortOrder);
      return c != 0 ? c : a.name.compareTo(b.name);
    });
  }

  @override
  Future<List<SearchHit>> search(String query, {int limit = 20}) async {
    final q = viNormalize(query);
    final all = await systems();
    final hits = <SearchHit>[];
    for (final s in all) {
      if (q.isNotEmpty && !viNormalize('${s.name} ${s.description}').contains(q)) continue;
      List<Highlight> hl(String t) => [for (final (a, b) in viHighlightRanges(t, query)) Highlight(start: a, end: b)];
      hits.add(SearchHit(system: s, nameHighlights: hl(s.name), descriptionHighlights: hl(s.description)));
    }
    hits.sort((a, b) => (b.system.pinned ? 1 : 0) - (a.system.pinned ? 1 : 0));
    return hits.take(limit).toList();
  }

  @override
  Future<SystemDto> setPinned(String id, {required bool pinned}) async {
    final i = _systems.indexWhere((s) => s.id == id);
    if (i < 0) throw const ApiError(code: 'record.not_found', detail: 'không tìm thấy hệ thống');
    final s = _systems[i];
    final next = SystemDto(
      id: s.id,
      groupId: s.groupId,
      name: s.name,
      url: s.url,
      description: s.description,
      sso: s.sso,
      packId: s.packId,
      sortOrder: s.sortOrder,
      pinned: pinned,
    );
    _systems[i] = next;
    return next;
  }

  (PackPreview, List<GroupDto>, List<SystemDto>) _pack(List<int> bytes) {
    final p = packs[String.fromCharCodes(bytes)];
    if (p == null) throw const ApiError(code: 'pack.malformed', detail: 'gói hỏng');
    return p;
  }

  @override
  Future<PackPreview> checkPack(List<int> bytes) async => _pack(bytes).$1;

  @override
  Future<PackReportDto> installPack(List<int> bytes, {String? confirmFingerprint}) async {
    final (p, groups, systems) = _pack(bytes);
    if (p.status == PackStatus.unchanged) {
      return const PackReportDto(created: 0, updated: 0, removed: 0, unchanged: 0);
    }
    if (p.status == PackStatus.first && !fingerprintMatches(p.fingerprint, confirmFingerprint ?? '')) {
      throw const ApiError(code: 'pack.fingerprint_mismatch', detail: 'vân tay không khớp');
    }
    _groups
      ..removeWhere((g) => groups.any((x) => x.id == g.id))
      ..addAll(groups);
    _systems
      ..removeWhere((s) => systems.any((x) => x.id == s.id))
      ..addAll(systems);
    _installed
      ..removeWhere((x) => x.packId == p.packId)
      ..add(
        InstalledPackDto(
          packId: p.packId,
          publisher: p.publisher,
          serial: p.serial,
          expiresMs: p.expiresMs,
          installedMs: p.issuedMs,
          signerFingerprints: [p.fingerprint],
        ),
      );
    return PackReportDto(created: groups.length + systems.length + 1, updated: 0, removed: 0, unchanged: 0);
  }

  @override
  Future<List<InstalledPackDto>> installedPacks() async => [..._installed];

  @override
  Future<int> removePack(String packId) async {
    if (!_installed.any((x) => x.packId == packId)) {
      throw const ApiError(code: 'pack.not_installed', detail: 'chưa cài');
    }
    final before = _systems.length + _groups.length;
    _systems.removeWhere((s) => s.packId == packId);
    _groups.removeWhere((g) => g.unitId == packId);
    _installed.removeWhere((x) => x.packId == packId);
    return before - _systems.length - _groups.length + 1;
  }

  @override
  Future<List<SystemHealthDto>> monitorOverview(List<int> bounds) async {
    if (bounds.length < 2) throw const ApiError(code: 'record.invalid', detail: 'bounds');
    lastBounds = bounds;
    final n = bounds.length - 1;
    const empty = HealthBucketDto(up: 0, slow: 0, down: 0);
    return [
      for (final h in health)
        SystemHealthDto(
          systemId: h.systemId,
          name: h.name,
          monitor: h.monitor,
          latest: h.latest,
          buckets: [for (var i = 0; i < n; i++) i < h.buckets.length ? h.buckets[i] : empty],
        ),
    ];
  }
}
