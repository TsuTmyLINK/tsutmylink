// Đồ giả cho giao diện chế độ Đơn vị (TT4 mốc D): bộ máy đồng bộ giả giữ bản ghi + hàng đợi trong bộ nhớ, kho khoá và bộ
// kích hoạt giả, dữ liệu mẫu một xã giả (miền .example, tên giả) quanh [fakeNow] (02/12/2026).

import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/data/directory_repository.dart' show ApiError;
import 'package:tmylink/src/data/memory_documents.dart' show fakeDigest;
import 'package:tmylink/src/services/device_key.dart';
import 'package:tmylink/src/services/key_storage.dart';
import 'package:tmylink/src/services/unit_mode.dart';
import 'package:tmylink/src/services/unit_repository.dart';

import 'support.dart';

final class FakeUnitKeys implements DeviceKeyStore {
  Object? signError;
  int authCalls = 0;

  @override
  String get platform => 'android';

  @override
  Future<DeviceKeyInfo> create() async =>
      DeviceKeyInfo(publicKeySpki: Uint8List(3), hardware: true, deviceName: 'Máy giả');

  @override
  Future<Uint8List> sign(Uint8List data) async {
    if (signError case final e?) throw e;
    return Uint8List(64);
  }

  @override
  Future<void> delete() async {}

  @override
  Future<bool> authenticate({required String title, required String reason}) async {
    authCalls++;
    signError = null;
    return true;
  }
}

/// Bộ máy giả: [emit] đẩy sự kiện như lõi; `enqueue` ghi vào [pendingList] (giao diện đọc lại qua `items`).
final class FakeUnitEngine implements UnitEngine {
  /// Hàm ký repo đưa cho lõi (lõi gọi khi lấy phiên) - test gọi để giả lập lấy phiên.
  Future<Uint8List> Function(Uint8List)? sign;
  int opens = 0;
  final _events = StreamController<UnitEvent>.broadcast();
  final List<UnitRecord> recordList = [];
  final List<UnitCommand> pendingList = [];
  final List<UnitFailedCommand> failedList = [];

  void emit(UnitEventKind kind, {String? code, BigInt? retryMs, int filesDropped = 0}) => _events.add(
    UnitEvent(kind: kind, code: code, retryMs: retryMs, updated: 0, removed: 0, filesDropped: filesDropped),
  );

  /// Tệp chờ gửi/bị từ chối; tệp máy chủ đã nhận đọc từ `tep` của bản ghi văn bản (như lõi).
  final List<UnitPendingFile> outgoing = [];
  final Map<String, Uint8List> contents = {};
  Object? addFileError;

  /// Giữ lần mở tệp lại tới khi hoàn tất hoặc [cancelOpen].
  Completer<void>? openGate;
  int cancels = 0;

  @override
  Future<List<UnitFile>> files(String document) async {
    final r = await record('van_ban', document);
    final d = r == null ? const <String, Object?>{} : unitDocData(r);
    return [
      for (final f in (d['tep'] as List? ?? const []).cast<Map<String, Object?>>())
        UnitFile(
          id: f['id']! as String,
          name: f['ten']! as String,
          mime: f['mime']! as String,
          size: f['co']! as int,
          sha256: f['sha256'] as String? ?? '',
          uploader: f['nguoi_tai_len']! as String,
          uploadedAtMs: f['tai_len_luc']! as int,
          downloaded: contents.containsKey(f['id']),
        ),
    ];
  }

  @override
  Future<List<UnitPendingFile>> pendingFiles() async => List.of(outgoing);

  @override
  Future<String> addFile(String document, String name, Uint8List data) async {
    if (addFileError case final e?) throw e;
    final id = 'tep-${outgoing.length + 1}';
    outgoing.add(UnitPendingFile(id: id, document: document, name: name, size: data.length, sha256: fakeDigest(data)));
    return id;
  }

  /// Như lõi: gửi lại có thể dùng mã tệp MỚI.
  @override
  Future<bool> retryFile(String id) async {
    final i = outgoing.indexWhere((f) => f.id == id && f.code != null);
    if (i < 0) return false;
    final f = outgoing[i];
    outgoing[i] = UnitPendingFile(id: '$id-lai', document: f.document, name: f.name, size: f.size, sha256: f.sha256);
    return true;
  }

  @override
  Future<bool> dropFile(String id) async {
    final n = outgoing.length;
    outgoing.removeWhere((f) => f.id == id);
    return outgoing.length < n;
  }

  @override
  Future<Uint8List> openFile(String document, String id) async {
    if (openGate case final g?) await g.future;
    return contents[id] ??= Uint8List.fromList([1, 2, 3]);
  }

  @override
  void cancelOpen() {
    cancels++;
    openGate?.completeError(const ApiError(code: 'unit.cancelled', detail: ''));
    openGate = null;
  }

  /// Thay một bản ghi (như máy chủ đẩy thay đổi) rồi báo `dataChanged`.
  void put(String kind, String id, int version, Map<String, Object?> data, {bool notify = true}) {
    recordList.removeWhere((r) => r.kind == kind && r.id == id);
    recordList.add(UnitRecord(kind: kind, id: id, version: version, seq: version, dataJson: jsonEncode(data)));
    if (notify) emit(UnitEventKind.dataChanged);
  }

  Map<String, Object?> commandData(int i) => jsonDecode(pendingList[i].dataJson) as Map<String, Object?>;

  @override
  Stream<UnitEvent> events() => _events.stream;

  @override
  void stop() => emit(UnitEventKind.stopped);

  @override
  Future<List<UnitRecord>> records(String kind) async => recordList.where((r) => r.kind == kind).toList();

  @override
  Future<UnitRecord?> record(String kind, String id) async =>
      recordList.where((r) => r.kind == kind && r.id == id).firstOrNull;

  @override
  Future<String> enqueue({required String action, String? id, int? baseVersion, required String dataJson}) async {
    final key = 'k${pendingList.length + failedList.length + 1}';
    pendingList.add(UnitCommand(key: key, action: action, id: id, baseVersion: baseVersion, dataJson: dataJson));
    return key;
  }

  @override
  Future<List<String>> enqueueAll(List<UnitNewCommand> commands) async => [
    for (final c in commands)
      await enqueue(action: c.action, id: c.id, baseVersion: c.baseVersion, dataJson: c.dataJson),
  ];

  /// Thùng rác máy chủ giả trả về; [trashError] ⇒ ném.
  List<UnitTrashedDoc> trashList = [];
  Object? trashError;
  int trashCalls = 0;

  /// Giữ câu trả lời thùng rác (danh sách chụp lúc hỏi) tới khi hoàn tất.
  Completer<void>? trashGate;

  /// Lần đọc hàng gửi kế ném lỗi này, một lần.
  Object? pendingErrorOnce;

  @override
  Future<UnitTrash> trash() async {
    trashCalls++;
    if (trashError case final e?) throw e;
    final docs = List.of(trashList);
    if (trashGate case final g?) await g.future;
    return UnitTrash(docs: docs, more: false);
  }

  /// Lịch sử máy chủ giả giữ (mới nhất trước), trả mỗi lần [historyPage] dòng; [historyError] ⇒ ném.
  List<UnitEdit> historyList = [];
  int historyPage = 50;
  Object? historyError;
  int historyCalls = 0;

  @override
  Future<UnitHistory> history(String document, int? before) async {
    historyCalls++;
    if (historyError case final e?) throw e;
    final rest = historyList.where((e) => before == null || e.version < before).toList();
    return UnitHistory(edits: rest.take(historyPage).toList(), more: rest.length > historyPage);
  }

  @override
  Future<bool> mergePending(String key, String dataJson) async => false;

  @override
  Future<List<UnitCommand>> pending() async {
    if (pendingErrorOnce case final e?) {
      pendingErrorOnce = null;
      throw e;
    }
    return List.of(pendingList);
  }

  @override
  Future<List<UnitFailedCommand>> failed() async => List.of(failedList);

  @override
  Future<bool> retryFailed(String key, int? baseVersion) async {
    final i = failedList.indexWhere((f) => f.command.key == key);
    if (i < 0) return false;
    pendingList.add(failedList.removeAt(i).command);
    return true;
  }

  @override
  Future<bool> dropFailed(String key) async {
    final n = failedList.length;
    failedList.removeWhere((f) => f.command.key == key);
    return failedList.length < n;
  }

  @override
  void dispose() {}
}

final class FakeUnitActivator implements UnitActivator {
  FakeUnitActivator(this.storage);

  final KeyStorage storage;

  /// Kho bí mật lỗi tạm thời.
  Exception? currentError;

  @override
  String? parseCode(String input) => null;

  @override
  Future<UnitProfile?> current() async {
    if (currentError case final e?) throw e;
    final raw = await storage.read(UnitSecretKeys.profile);
    return raw == null ? null : UnitProfile.fromJson(jsonDecode(raw));
  }

  @override
  Future<bool> hasLocalData() async => await storage.read(UnitSecretKeys.profile) != null;

  @override
  Future<void> finishInterruptedWipe() async => finished++;
  int finished = 0;

  @override
  Future<UnitProfile> confirm() async {
    final c = (await current())!.copyWith(confirmed: true);
    await storage.write(UnitSecretKeys.profile, jsonEncode(c.toJson()));
    return c;
  }

  @override
  Future<UnitProfile> activate(String code) => throw UnimplementedError();

  @override
  Future<void> leave() async {
    await storage.delete(UnitSecretKeys.profile);
    await storage.delete(UnitSecretKeys.dbKey);
  }
}

// ---- Dữ liệu mẫu ----

/// Mã tài khoản mẫu theo vai trò.
const unitAccounts = {
  'lanh_dao': '01900000-0000-7000-8000-000000000001',
  'truong_bo_phan': '01900000-0000-7000-8000-000000000002',
  'van_thu': '01900000-0000-7000-8000-000000000003',
  'cong_chuc': '01900000-0000-7000-8000-000000000004',
  'quan_tri': '01900000-0000-7000-8000-000000000009',
};

/// 09:00 giờ Việt Nam ngày 02/12/2026 (= [fakeNow] khi máy ở giờ VN).
final unitFakeNow = DateTime.utc(2026, 12, 2, 2);
const unitOfficer2 = '01900000-0000-7000-8000-000000000005';
const unitDeptOffice = '01900000-0000-7000-8000-0000000000a1';
const unitDeptLand = '01900000-0000-7000-8000-0000000000a2';
const unitDeptCulture = '01900000-0000-7000-8000-0000000000a3';

String unitDocId(int n) => '01900000-0000-7000-8000-0000000001${n.toString().padLeft(2, '0')}';

/// Bản ghi mẫu: 3 bộ phận, 6 tài khoản, 8 văn bản (2 quá hạn, 2 sắp hạn, 1 chờ duyệt gia hạn, 2 chưa giao, 1 đã xong).
void seedUnit(FakeUnitEngine e) {
  e.put('don_vi', '01900000-0000-7000-8000-0000000000d1', 1, {'ten': 'UBND xã Giả Lập'}, notify: false);
  for (final (id, ten, tt) in const [
    (unitDeptOffice, 'Văn phòng HĐND - UBND', 1),
    (unitDeptLand, 'Địa chính - Xây dựng', 2),
    (unitDeptCulture, 'Văn hoá - Xã hội', 3),
  ]) {
    e.put('bo_phan', id, 1, {'ten': ten, 'thu_tu': tt}, notify: false);
  }
  for (final (role, ten, chucVu, boPhan) in const [
    ('lanh_dao', 'Trần Thị Chủ Tịch', 'Chủ tịch UBND', null),
    ('truong_bo_phan', 'Lê Văn Trưởng', 'Trưởng bộ phận', unitDeptLand),
    ('van_thu', 'Phạm Thị Văn Thư', 'Văn thư', unitDeptOffice),
    ('cong_chuc', 'Nguyễn Văn Công', 'Công chức địa chính', unitDeptLand),
    ('quan_tri', 'Quản Trị Giả', 'Quản trị', unitDeptOffice),
  ]) {
    e.put('tai_khoan', unitAccounts[role]!, 1, {
      'ho_ten': ten,
      'chuc_vu': chucVu,
      'bo_phan': ?boPhan,
      'vai_tro': role,
      'trang_thai': 'hoat_dong',
    }, notify: false);
  }
  e.put('tai_khoan', unitOfficer2, 1, {
    'ho_ten': 'Đỗ Thị Phối Hợp',
    'chuc_vu': 'Công chức văn hoá',
    'bo_phan': unitDeptCulture,
    'vai_tro': 'cong_chuc',
    'trang_thai': 'hoat_dong',
  }, notify: false);
  final officer = unitAccounts['cong_chuc']!;
  final docs = <Map<String, Object?>>[
    {
      'so_ky_hieu': '125/UBND-ĐC',
      'trich_yeu': 'Rà soát hồ sơ cấp giấy chứng nhận quyền sử dụng đất tồn đọng năm 2026',
      'co_quan_ban_hanh': 'UBND tỉnh Giả Lập',
      'ngay_den': '2026-11-10',
      'bo_phan_chu_tri': unitDeptLand,
      'nguoi_chu_tri': officer,
      'han_xu_ly': '2026-11-25',
      'trang_thai': 'dang_xu_ly',
      'tien_do_phan_tram': 60,
      'do_khan': 1,
    },
    {
      'so_ky_hieu': '88/SVHTT-QLVH',
      'trich_yeu': 'Báo cáo kết quả xây dựng đời sống văn hoá ở khu dân cư',
      'co_quan_ban_hanh': 'Sở Văn hoá giả',
      'ngay_den': '2026-11-05',
      'bo_phan_chu_tri': unitDeptCulture,
      'nguoi_chu_tri': unitOfficer2,
      'han_xu_ly': '2026-11-30',
      'trang_thai': 'moi',
    },
    {
      'so_ky_hieu': '301/STNMT-QLĐĐ',
      'trich_yeu': 'Thống kê đất đai năm 2026 trên địa bàn xã',
      'co_quan_ban_hanh': 'Sở Nông nghiệp và Môi trường giả',
      'ngay_den': '2026-11-20',
      'bo_phan_chu_tri': unitDeptLand,
      'nguoi_chu_tri': officer,
      'nguoi_phoi_hop': [unitOfficer2],
      'han_xu_ly': '2026-12-03',
      'trang_thai': 'dang_xu_ly',
      'tien_do_phan_tram': 30,
      'gia_han': [
        {
          'id': '01900000-0000-7000-8000-0000000002e1',
          'version': 1,
          'nguoi_de_nghi': officer,
          'han_de_nghi': '2026-12-15',
          'ly_do': 'Chờ số liệu thôn gửi về',
          'trang_thai': 'cho',
        },
      ],
    },
    {
      'so_ky_hieu': '45/UBND-VP',
      'trich_yeu': 'Chuẩn bị nội dung kỳ họp HĐND cuối năm',
      'co_quan_ban_hanh': 'UBND xã Giả Lập',
      'chieu': 'di',
      'ngay_ban_hanh': '2026-11-28',
      'bo_phan_chu_tri': unitDeptOffice,
      'han_xu_ly': '2026-12-02',
      'trang_thai': 'dang_xu_ly',
    },
    {
      'so_ky_hieu': '1520/UBND-KT',
      'trich_yeu': 'Triển khai kế hoạch phòng chống thiên tai mùa mưa bão',
      'co_quan_ban_hanh': 'UBND tỉnh Giả Lập',
      'ngay_den': '2026-12-01',
      'trang_thai': 'moi',
      'do_khan': 2,
    },
    {
      'so_ky_hieu': '77/BHXH',
      'trich_yeu': 'Đôn đốc phát triển người tham gia bảo hiểm xã hội tự nguyện',
      'co_quan_ban_hanh': 'Bảo hiểm xã hội giả',
      'ngay_den': '2026-12-02',
      'trang_thai': 'moi',
    },
    {
      'so_ky_hieu': '12/UBND-ĐC',
      'trich_yeu': 'Giải quyết đơn đề nghị cấp lại giấy chứng nhận bị mất',
      'co_quan_ban_hanh': 'UBND xã Giả Lập',
      'ngay_den': '2026-10-15',
      'bo_phan_chu_tri': unitDeptLand,
      'nguoi_chu_tri': officer,
      'han_xu_ly': '2026-11-15',
      'trang_thai': 'hoan_thanh',
      'ngay_hoan_thanh': '2026-11-12',
      'tien_do_phan_tram': 100,
      'ket_qua': 'Đã cấp lại',
    },
    {
      'so_ky_hieu': '56/PNN',
      'trich_yeu': 'Khảo sát hiện trạng kênh mương nội đồng',
      'co_quan_ban_hanh': 'Phòng Kinh tế giả',
      'ngay_den': '2026-11-25',
      'bo_phan_chu_tri': unitDeptLand,
      'han_xu_ly': '2026-12-20',
      'trang_thai': 'moi',
    },
  ];
  for (final (i, d) in docs.indexed) {
    e.put('van_ban', unitDocId(i + 1), 3, {'chieu': 'den', ...d}, notify: false);
  }
}

/// Nền tảng giả đã kích hoạt + xác nhận chế độ Đơn vị với vai trò `role`; trả kèm bộ máy giả (đã nạp dữ liệu mẫu).
({FakePlatform platform, FakeUnitEngine engine, FakeUnitKeys keys}) unitPlatform({
  String role = 'lanh_dao',
  bool seed = true,
}) {
  // Giờ chế độ Đơn vị tính theo giờ Việt Nam (`vietnamWallClock`) ⇒ đồng hồ giả là thời điểm UTC tuyệt đối 09:00 giờ VN 02/12/2026, để
  // test không đổi theo múi giờ máy chạy (rà độc lập TT4 mốc D lượt 2: `fakeNow` giờ địa phương đỏ ở UTC-10).
  final p = FakePlatform(now: unitFakeNow);
  final storage = MemoryKeyStorage();
  final profile = UnitProfile(
    device: 'tb-gia',
    account: unitAccounts[role]!,
    unit: 'dv-gia',
    fullName: 'Người Dùng Giả',
    unitName: 'UBND xã Giả Lập',
    hardwareKey: true,
    confirmed: true,
  );
  storage.values[UnitSecretKeys.profile] = jsonEncode(profile.toJson());
  storage.values[UnitSecretKeys.dbKey] = base64Encode(List.filled(32, 7));
  final activator = FakeUnitActivator(storage);
  final keys = FakeUnitKeys();
  final engine = FakeUnitEngine();
  if (seed) seedUnit(engine);
  final repo = UnitRepository(
    env: UnitEnv.staging,
    activator: activator,
    keys: keys,
    storage: storage,
    cachePath: '/gia/don-vi/ban-dem.db',
    stopTimeout: const Duration(milliseconds: 50),
    open: ({required env, required cachePath, required dbKey, required sign}) async => engine
      ..sign = sign
      ..opens += 1,
  );
  p
    ..unit = UnitSyncActivator(activator, repo)
    ..unitData = repo;
  return (platform: p, engine: engine, keys: keys);
}

const unitNudgeFresh = '01900000-0000-7000-8000-0000000003a1';
const unitNudgeLate = '01900000-0000-7000-8000-0000000003a2';
const unitNudgeAnswered = '01900000-0000-7000-8000-0000000003a3';
const unitReminderOverdue = '01900000-0000-7000-8000-0000000003b1';
const unitReminderSummary = '01900000-0000-7000-8000-0000000003b2';
const unitReminderYesterday = '01900000-0000-7000-8000-0000000003b3';

/// Mili-giây của giờ Việt Nam `h:m` ngày `day` tháng 12/2026.
int unitVnMs(int day, int h, int m) => DateTime.utc(2026, 12, day, h - 7, m).millisecondsSinceEpoch;

/// Đôn đốc + nhắc mẫu (TT5 mốc B2), đồng hồ giả 09:00 giờ VN 02/12/2026:
/// - văn bản 1: lãnh đạo đôn đốc công chức lúc 08:15 (45 phút trước, chưa tới - chưa tới mốc "Chưa nhận", còn trong 60 phút chặn);
/// - văn bản 3: lãnh đạo đôn đốc người phối hợp lúc 05:30 (3,5 giờ, chưa tới ⇒ "Chưa nhận") và công chức chiều 01/12 (đã tới, xem,
///   phản hồi);
/// - nhắc: công chức quá hạn văn bản 1 hôm nay, lãnh đạo tổng hợp hôm nay, công chức văn bản 3 hôm qua (không hiện).
void seedUnitNudges(FakeUnitEngine e) {
  final leader = unitAccounts['lanh_dao']!;
  final officer = unitAccounts['cong_chuc']!;
  e.put('don_doc', unitNudgeFresh, 1, {
    'van_ban': unitDocId(1),
    'nguoi_gui': leader,
    'nguoi_nhan': officer,
    'loi_nhan': 'Đề nghị báo cáo tiến độ trước 11 giờ',
    'gui_luc': unitVnMs(2, 8, 15),
  }, notify: false);
  e.put('don_doc', unitNudgeLate, 1, {
    'van_ban': unitDocId(3),
    'nguoi_gui': leader,
    'nguoi_nhan': unitOfficer2,
    'loi_nhan': '',
    'gui_luc': unitVnMs(2, 5, 30),
  }, notify: false);
  e.put('don_doc', unitNudgeAnswered, 2, {
    'van_ban': unitDocId(3),
    'nguoi_gui': leader,
    'nguoi_nhan': officer,
    'loi_nhan': '',
    'gui_luc': unitVnMs(1, 14, 0),
    'toi_luc': unitVnMs(1, 14, 1),
    'xem_luc': unitVnMs(1, 14, 30),
    'phan_hoi': 'Đang chờ số liệu thôn',
    'phan_hoi_luc': unitVnMs(1, 14, 35),
  }, notify: false);
  e.put('nhac', unitReminderOverdue, 1, {
    'van_ban': unitDocId(1),
    'nguoi_nhan': officer,
    'moc': 'qua_han',
    'ngay': '2026-12-02',
  }, notify: false);
  e.put('nhac', unitReminderSummary, 1, {
    'van_ban': '',
    'nguoi_nhan': leader,
    'moc': 'tong_hop',
    'ngay': '2026-12-02',
  }, notify: false);
  e.put('nhac', unitReminderYesterday, 1, {
    'van_ban': unitDocId(3),
    'nguoi_nhan': officer,
    'moc': 'truoc_1',
    'ngay': '2026-12-01',
  }, notify: false);
}

Map<String, Object?> unitDocData(UnitRecord r) => jsonDecode(r.dataJson) as Map<String, Object?>;

/// Văn bản 1 có hai tệp đã gửi, một tệp chờ gửi, một tệp bị từ chối.
void seedUnitFiles(FakeUnitEngine e) {
  final old = e.recordList.firstWhere((r) => r.id == unitDocId(1));
  e.put('van_ban', old.id, old.version, {
    ...unitDocData(old),
    'tep': [
      for (final (n, ten, mime, co) in const [
        (1, 'Kế hoạch rà soát hồ sơ đất đai năm 2026.pdf', 'application/pdf', 2516582),
        (2, 'Danh sách hồ sơ.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 48210),
      ])
        {
          'id': '01900000-0000-7000-8000-0000000003f$n',
          'ten': ten,
          'mime': mime,
          'co': co,
          'nguoi_tai_len': unitAccounts['van_thu'],
          'tai_len_luc': unitFakeNow.millisecondsSinceEpoch,
        },
    ],
  }, notify: false);
  e.outgoing
    ..add(UnitPendingFile(id: 't1', document: old.id, name: 'Biên bản họp.docx', size: 81920, sha256: ''))
    ..add(
      UnitPendingFile(
        id: 't2',
        document: old.id,
        name: 'Ảnh hiện trạng.jpg',
        size: 3145728,
        sha256: '',
        code: 'vuot_tran_tep',
      ),
    );
}

/// Lịch sử giả của văn bản 1 (VB2): đủ loại trường, có người đã rời danh bạ và một trường app chưa biết.
List<UnitEdit> unitHistorySample() {
  UnitEdit edit(
    int version,
    String by,
    String action,
    int daysAgo,
    Map<String, (List<String>, List<String>)> changes,
  ) => UnitEdit(
    version: version,
    atMs: unitFakeNow.subtract(Duration(days: daysAgo)).millisecondsSinceEpoch,
    by: unitAccounts[by]!,
    action: action,
    changes: [
      for (final MapEntry(:key, :value) in changes.entries)
        UnitFieldChange(field: key, before: value.$1, after: value.$2),
    ],
  );
  return [
    edit(4, 'lanh_dao', 'giao_viec', 0, {
      'bo_phan_chu_tri': (const [], [unitDeptCulture]),
      'nguoi_phoi_hop': (const [], const ['nguoi-da-roi']),
      'truong_moi': (const [], const ['x']),
    }),
    edit(3, 'lanh_dao', 'doi_han', 1, {
      'han_xu_ly': (const ['2026-11-20'], const ['2026-11-25']),
      'tien_do_phan_tram': (const ['30'], const ['60']),
    }),
    edit(2, 'van_thu', 'them_tep', 2, {
      'tep': (const [], const ['Biên bản.pdf']),
    }),
    edit(1, 'van_thu', 'tao_van_ban', 5, const {}),
  ];
}
