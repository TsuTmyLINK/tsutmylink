// Lớp dữ liệu chế độ Đơn vị (TT4 mốc C): `UnitRepository` với bộ máy đồng bộ GIẢ - trạng thái kết nối, phủ "Chưa gửi" và
// lệnh bị từ chối, ký qua kho khoá (cần xác thực lại / khoá vô hiệu), thu hồi xoá sạch phần đơn vị mà không đụng kho chế
// độ Trên máy, hồ sơ chưa xác nhận ⇒ không đồng bộ.

import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/bridge/generated/api/error.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/services/device_key.dart';
import 'package:tmylink/src/services/key_storage.dart';
import 'package:tmylink/src/services/unit_mode.dart';
import 'package:tmylink/src/services/unit_repository.dart';

final class _Keys implements DeviceKeyStore {
  Object? signError;
  bool authResult = true;
  Object? authError;

  /// Xác nhận có làm mới hạn của khoá không (`false` ⇒ như sinh trắc lớp yếu: hộp báo đạt mà khoá vẫn đòi xác thực).
  bool authRefreshesKey = true;
  int authCalls = 0;
  int deleted = 0;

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
  Future<void> delete() async => deleted++;

  @override
  Future<bool> authenticate({required String title, required String reason}) async {
    authCalls++;
    if (authError case final e?) throw e;
    if (authResult && authRefreshesKey) signError = null;
    return authResult;
  }
}

/// Bộ máy giả: giao diện đẩy sự kiện bằng [emit]; `stop` ⇒ `stopped` (như lõi).
final class _Engine implements UnitEngine {
  _Engine(this.sign);

  final Future<Uint8List> Function(Uint8List) sign;
  final _events = StreamController<UnitEvent>();
  final List<UnitRecord> recordList = [];
  final List<UnitCommand> pendingList = [];
  final List<UnitFailedCommand> failedList = [];
  bool stopped = false;
  bool disposed = false;
  bool stopEmits = true;

  void emit(UnitEventKind kind, {String? code, BigInt? retryMs}) =>
      _events.add(UnitEvent(kind: kind, code: code, retryMs: retryMs, updated: 0, removed: 0, filesDropped: 0));

  @override
  Stream<UnitEvent> events() => _events.stream;

  @override
  void stop() {
    if (stopped) return;
    stopped = true;
    if (stopEmits) emit(UnitEventKind.stopped);
  }

  @override
  Future<List<UnitRecord>> records(String kind) async => recordList.where((r) => r.kind == kind).toList();

  @override
  Future<UnitRecord?> record(String kind, String id) async =>
      recordList.where((r) => r.kind == kind && r.id == id).firstOrNull;

  @override
  Future<String> enqueue({required String action, String? id, int? baseVersion, required String dataJson}) async {
    final key = 'k${pendingList.length + 1}';
    pendingList.add(UnitCommand(key: key, action: action, id: id, baseVersion: baseVersion, dataJson: dataJson));
    return key;
  }

  @override
  Future<List<String>> enqueueAll(List<UnitNewCommand> commands) async => [
    for (final c in commands)
      await enqueue(action: c.action, id: c.id, baseVersion: c.baseVersion, dataJson: c.dataJson),
  ];

  @override
  Future<UnitTrash> trash() async => const UnitTrash(docs: [], more: false);

  @override
  Future<UnitHistory> history(String document, int? before) async => const UnitHistory(edits: [], more: false);

  @override
  Future<bool> mergePending(String key, String dataJson) async => pendingList.any((c) => c.key == key);

  @override
  Future<List<UnitCommand>> pending() async => List.of(pendingList);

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
  void dispose() => disposed = true;

  @override
  Future<List<UnitFile>> files(String document) async => const [];

  @override
  Future<List<UnitPendingFile>> pendingFiles() async => const [];

  @override
  Future<String> addFile(String document, String name, Uint8List data) => throw UnimplementedError();

  @override
  Future<bool> retryFile(String id) async => false;

  @override
  Future<bool> dropFile(String id) async => false;

  @override
  Future<Uint8List> openFile(String document, String id) => throw UnimplementedError();

  @override
  void cancelOpen() {}
}

/// Bộ kích hoạt giả: hồ sơ trong kho bí mật, `leave` ghi lại thứ tự dọn như bản thật.
final class _Activator implements UnitActivator {
  _Activator(this.storage);

  final KeyStorage storage;
  final List<String> calls = [];

  /// Giữ `leave` lại tới khi hoàn tất (thử chen việc khác vào giữa).
  Completer<void>? gate;
  Object? leaveError;
  int _active = 0;
  int maxConcurrentLeaves = 0;

  @override
  String? parseCode(String input) => null;

  @override
  Future<UnitProfile?> current() async {
    final raw = await storage.read(UnitSecretKeys.profile);
    return raw == null ? null : UnitProfile.fromJson(jsonDecode(raw));
  }

  @override
  Future<bool> hasLocalData() async => await storage.read(UnitSecretKeys.profile) != null;

  @override
  Future<void> finishInterruptedWipe() async {}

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
    calls.add('leave');
    _active++;
    if (_active > maxConcurrentLeaves) maxConcurrentLeaves = _active;
    try {
      await storage.delete(UnitSecretKeys.profile);
      if (gate case final g?) await g.future;
      await storage.delete(UnitSecretKeys.dbKey);
      if (leaveError case final e?) throw e;
    } finally {
      _active--;
    }
  }
}

const _profile = UnitProfile(
  device: 'tb',
  account: 'tk',
  unit: 'dv',
  fullName: 'Nguyễn Văn Giả',
  unitName: 'UBND xã Giả Lập',
  hardwareKey: true,
);

const _auth = (title: 'Xác thực', reason: 'Để tiếp tục đồng bộ');

final class _Harness {
  _Harness({bool confirmed = true, bool withDbKey = true, this.openError}) {
    storage.values[UnitSecretKeys.profile] = jsonEncode(_profile.copyWith(confirmed: confirmed).toJson());
    if (withDbKey) storage.values[UnitSecretKeys.dbKey] = base64Encode(List.filled(32, 7));
    // Kho chế độ Trên máy dùng chung kho bí mật: thu hồi không được đụng.
    storage.values[SecretKeys.dbKey] = 'khoa-tren-may';
    activator = _Activator(storage);
    repo = UnitRepository(
      env: UnitEnv.staging,
      activator: activator,
      keys: keys,
      storage: storage,
      cachePath: '/gia/don-vi/ban-dem.db',
      stopTimeout: const Duration(milliseconds: 200),
      open: ({required env, required cachePath, required dbKey, required sign}) async {
        opens.add((cachePath, dbKey));
        if (openError case final e?) throw e;
        return engine = _Engine(sign);
      },
    );
  }

  final storage = MemoryKeyStorage();
  final keys = _Keys();
  final Object? openError;
  late final _Activator activator;
  late final UnitRepository repo;
  final opens = <(String, List<int>)>[];
  _Engine? engine;

  _Engine get e => engine!;
}

Future<void> _flush() => Future<void>.delayed(Duration.zero);

UnitRecord _vb(String id, int version, Map<String, Object?> data) =>
    UnitRecord(kind: 'van_ban', id: id, version: version, seq: version, dataJson: jsonEncode(data));

void main() {
  test('hồ sơ chưa xác nhận ⇒ không mở bản đệm, không đồng bộ; xác nhận ⇒ bắt đầu', () async {
    final h = _Harness(confirmed: false);
    await h.repo.start();
    expect(h.repo.status.phase, UnitPhase.unconfirmed);
    expect(h.opens, isEmpty);
    await h.repo.confirm();
    expect(h.opens, hasLength(1));
    expect(h.opens.single.$1, '/gia/don-vi/ban-dem.db');
    expect(h.opens.single.$2, List.filled(32, 7));
    expect(h.repo.status.phase, UnitPhase.connecting);
  });

  test('chưa kích hoạt ⇒ inactive; mất khoá bản đệm ⇒ failed, không mở', () async {
    final none = _Harness();
    await none.storage.delete(UnitSecretKeys.profile);
    await none.repo.start();
    expect(none.repo.status.phase, UnitPhase.inactive);

    final noKey = _Harness(withDbKey: false);
    await noKey.repo.start();
    expect(noKey.repo.status, const UnitStatus(UnitPhase.failed, code: 'unit.db_key_missing'));
    expect(noKey.opens, isEmpty);
  });

  test('lõi không mở được bản đệm ⇒ failed với mã lõi', () async {
    final h = _Harness(
      openError: const ApiError(code: 'unit.sqlite', detail: 'hỏng'),
    );
    await h.repo.start();
    expect(h.repo.status, const UnitStatus(UnitPhase.failed, code: 'unit.sqlite'));
    expect(h.repo.running, isFalse);
  });

  test('sự kiện kết nối ⇒ trạng thái; dữ liệu đổi ⇒ revision tăng; gọi start hai lần chỉ mở một lần', () async {
    final h = _Harness();
    await Future.wait([h.repo.start(), h.repo.start()]);
    expect(h.opens, hasLength(1));
    h.e.emit(UnitEventKind.online);
    await _flush();
    expect(h.repo.status.phase, UnitPhase.online);
    h.e.emit(UnitEventKind.offline, code: 'mang', retryMs: BigInt.from(4000));
    await _flush();
    expect(h.repo.status, const UnitStatus(UnitPhase.offline, code: 'mang', retryIn: Duration(seconds: 4)));
    // Báo hoãn tới trước `online` (lõi gửi lệnh trước khi mở WebSocket) ⇒ không được mất khi trạng thái nối đổi.
    h.e.emit(UnitEventKind.sendPaused, retryMs: BigInt.from(3600000));
    h.e.emit(UnitEventKind.online);
    await _flush();
    expect(h.repo.sendPaused, const Duration(hours: 1));
    expect(h.repo.status.phase, UnitPhase.online);
    h.e.emit(UnitEventKind.sendResumed);
    await _flush();
    expect(h.repo.sendPaused, isNull);
    final r0 = h.repo.revision;
    h.e.emit(UnitEventKind.dataChanged);
    h.e.emit(UnitEventKind.commandRejected, code: 'xung_dot');
    await _flush();
    expect(h.repo.revision, r0 + 2);
  });

  test('phủ "Chưa gửi" + lệnh bị từ chối lên bản đệm; bản ghi mới tạo ở máy đứng đầu', () async {
    final h = _Harness();
    await h.repo.start();
    h.e.recordList.addAll([
      _vb('a', 3, {'trich_yeu': 'A'}),
      _vb('b', 1, {'trich_yeu': 'B'}),
      const UnitRecord(kind: 'bo_phan', id: 'bp', version: 1, seq: 1, dataJson: '{}'),
    ]);
    await h.repo.send('cap_nhat_tien_do', id: 'a', baseVersion: 3, data: {'tien_do': 50});
    await h.repo.send('tao_van_ban', id: 'moi', data: {'trich_yeu': 'Mới'});
    await h.repo.send('giao_viec', id: 'moi', data: {'chu_tri': 'bp'});
    h.e.failedList.add(
      UnitFailedCommand(
        command: const UnitCommand(key: 'kx', action: 'doi_han', id: 'b', baseVersion: 1, dataJson: '{}'),
        code: 'khong_du_quyen',
        atMs: 1766448000000,
      ),
    );
    final items = await h.repo.items('van_ban');
    expect(items.map((i) => i.id), ['moi', 'a', 'b']);
    final moi = items[0];
    expect(moi.localOnly, isTrue);
    expect(moi.data['trich_yeu'], 'Mới');
    expect(moi.pendingActions, ['tao_van_ban', 'giao_viec']);
    expect(items[1].unsent, isTrue);
    expect(items[1].pendingActions, ['cap_nhat_tien_do']);
    expect(items[1].version, 3);
    expect(items[2].unsent, isFalse);
    expect(items[2].rejected.single.code, 'khong_du_quyen');
    expect(items[2].rejected.single.at, DateTime.utc(2025, 12, 23));
    expect(await h.repo.unsentCount(), 3);

    // Gửi lại ⇒ rời danh sách từ chối, vào hàng đợi; bỏ khoá lạ ⇒ false.
    expect(await h.repo.retry('kx', baseVersion: 2), isTrue);
    expect(await h.repo.rejections(), isEmpty);
    expect(await h.repo.discard('kx'), isFalse);
    expect((await h.repo.items('bo_phan')).single.id, 'bp');
  });

  test(
    'lệnh gia hạn (mang mã đề nghị) gắn vào văn bản chứa nó: đề nghị theo du_lieu.van_ban, duyệt theo gia_han[]',
    () async {
      final h = _Harness();
      await h.repo.start();
      h.e.recordList.addAll([
        _vb('a', 3, {'trich_yeu': 'A'}),
        _vb('b', 4, {
          'trich_yeu': 'B',
          'gia_han': [
            {'id': 'g1', 'trang_thai': 'cho', 'version': 1},
          ],
        }),
      ]);
      await h.repo.send('de_nghi_gia_han', id: 'g-moi', data: {'van_ban': 'a', 'han_de_nghi': '2026-12-30'});
      h.e.failedList.add(
        UnitFailedCommand(
          command: const UnitCommand(key: 'kd', action: 'duyet_gia_han', id: 'g1', baseVersion: 1, dataJson: '{}'),
          code: 'xung_dot',
          atMs: 1766448000000,
        ),
      );
      final items = await h.repo.items('van_ban');
      expect(items.map((i) => i.id), ['a', 'b'], reason: 'không sinh bản ghi ảo theo mã đề nghị');
      expect(items[0].pendingActions, ['de_nghi_gia_han']);
      expect(items[1].rejected.single.action, 'duyet_gia_han');
    },
  );

  test('chưa chạy ⇒ đọc/ghi báo StateError, không lặng lẽ mất lệnh', () async {
    final h = _Harness(confirmed: false);
    await h.repo.start();
    expect(() => h.repo.send('tao_van_ban', id: 'x'), throwsStateError);
    expect(() => h.repo.items('van_ban'), throwsStateError);
  });

  test('khoá cần xác thực lại ⇒ dừng đồng bộ, authRequired không bị offline đè; xác thực ⇒ mở lại', () async {
    final h = _Harness();
    await h.repo.start();
    final first = h.e;
    h.keys.signError = const DeviceKeyException('device_key.auth_required');
    expect(await first.sign(Uint8List(8)), isEmpty, reason: 'ký hỏng trả rỗng, không ném vào lõi');
    // Lõi báo mất kết nối do ký hỏng TRƯỚC khi kịp dừng.
    first.emit(UnitEventKind.offline, code: 'ky', retryMs: BigInt.one);
    await _flush();
    expect(first.stopped, isTrue);
    expect(first.disposed, isTrue);
    expect(h.repo.status.phase, UnitPhase.authRequired);

    h.keys.authResult = false;
    expect(await h.repo.reauthenticate(_auth), isFalse);
    expect(h.opens, hasLength(1));

    h.keys.authResult = true;
    expect(await h.repo.reauthenticate(_auth), isTrue);
    expect(h.keys.authCalls, 2);
    expect(h.opens, hasLength(2));
    expect(identical(h.e, first), isFalse);
    expect(h.repo.status.phase, UnitPhase.connecting);
    expect(await h.e.sign(Uint8List(8)), hasLength(64));
  });

  test('khoá vô hiệu (đổi màn khoá) ⇒ keyLost, dừng; lỗi tạm của kho khoá ⇒ chỉ trả rỗng cho lõi lùi dần', () async {
    final h = _Harness();
    await h.repo.start();
    h.keys.signError = const DeviceKeyException('device_key.os');
    expect(await h.e.sign(Uint8List(8)), isEmpty);
    expect(h.e.stopped, isFalse);
    h.keys.signError = const DeviceKeyException('device_key.invalidated');
    await h.e.sign(Uint8List(8));
    await _flush();
    expect(h.repo.status, const UnitStatus(UnitPhase.keyLost, code: 'device_key.invalidated'));
    expect(h.repo.running, isFalse);
    expect(await h.repo.reauthenticate(_auth), isFalse, reason: 'xác thực không cứu được khoá vô hiệu');
  });

  test('thu hồi ⇒ chờ stopped rồi mới nhả + xoá phần đơn vị; kho chế độ Trên máy còn nguyên', () async {
    final h = _Harness();
    await h.repo.start();
    final e = h.e..emit(UnitEventKind.online);
    e.emit(UnitEventKind.revoked);
    e.emit(UnitEventKind.offline, code: 'thu_hoi');
    await _flush();
    // Chưa `stopped`: tệp còn mở ⇒ chưa được xoá.
    expect(h.activator.calls, isEmpty);
    expect(e.disposed, isFalse);
    e.emit(UnitEventKind.stopped);
    await _flush();
    await _flush();
    expect(e.disposed, isTrue);
    expect(h.activator.calls, ['leave']);
    expect(h.repo.status.phase, UnitPhase.revoked);
    expect(h.storage.values.keys, [SecretKeys.dbKey]);
    // Gọi start lại sau thu hồi: không còn hồ sơ ⇒ không mở gì, vẫn báo revoked (lần mở app sau là inactive).
    await h.repo.start();
    expect(h.repo.status.phase, UnitPhase.revoked);
    expect(h.opens, hasLength(1));
  });

  test('bị thay thế ⇒ replaced, không tự nối; reconnect ⇒ mở lại', () async {
    final h = _Harness();
    await h.repo.start();
    h.e
      ..emit(UnitEventKind.replaced)
      ..emit(UnitEventKind.stopped);
    await _flush();
    expect(h.repo.status.phase, UnitPhase.replaced);
    expect(h.opens, hasLength(1));
    await h.repo.reconnect();
    expect(h.opens, hasLength(2));
    expect(h.repo.status.phase, UnitPhase.connecting);
  });

  test('lỗi lõi (lệch phiên bản giao thức) ⇒ failed kèm mã', () async {
    final h = _Harness();
    await h.repo.start();
    h.e
      ..emit(UnitEventKind.error, code: 'cau_hinh')
      ..emit(UnitEventKind.stopped);
    await _flush();
    expect(h.repo.status, const UnitStatus(UnitPhase.failed, code: 'cau_hinh'));
  });

  test('stop giữ hàng đợi; lõi không báo stopped ⇒ hết hạn chờ vẫn nhả đối tượng', () async {
    final h = _Harness();
    await h.repo.start();
    await h.repo.send('tao_van_ban', id: 'x');
    h.e.stopEmits = false;
    await h.repo.stop();
    expect(h.e.disposed, isTrue);
    expect(h.repo.status.phase, UnitPhase.inactive);
    expect(h.e.pendingList, hasLength(1));
    expect(h.activator.calls, isEmpty, reason: 'dừng thường không xoá dữ liệu');
  });

  test('rời đơn vị ⇒ dừng rồi xoá; chỉ khoá đơn vị bị xoá', () async {
    final h = _Harness();
    await h.repo.start();
    await h.repo.leave();
    expect(h.e.stopped, isTrue);
    expect(h.activator.calls, ['leave']);
    expect(h.repo.status.phase, UnitPhase.inactive);
    expect(h.storage.values.keys, [SecretKeys.dbKey]);
  });

  test('hai chế độ tách tệp + khoá: bản đệm đơn vị nằm thư mục riêng, khoá bí mật khác tên kho Trên máy', () {
    final p = unitCachePath('/du-lieu/tmylink.tmydb');
    expect(p, isNot('/du-lieu/tmylink.tmydb'));
    expect(p, endsWith('don-vi/ban-dem.db'));
    expect({UnitSecretKeys.dbKey, UnitSecretKeys.profile}.intersection({SecretKeys.dbKey}), isEmpty);
  });
  test('bộ kích hoạt cho giao diện: xác nhận ⇒ bắt đầu đồng bộ; rời ⇒ dừng TRƯỚC rồi mới xoá', () async {
    final h = _Harness(confirmed: false);
    final ui = UnitSyncActivator(h.activator, h.repo);
    await ui.confirm();
    expect(h.opens, hasLength(1));
    final e = h.e;
    expect((await ui.current())!.confirmed, isTrue);
    await ui.leave();
    expect(e.stopped && e.disposed, isTrue);
    expect(h.activator.calls, ['leave']);
    expect(await ui.hasLocalData(), isFalse);
  });
  test(
    'xác thực lại: huỷ ⇒ false; máy bỏ màn khoá ⇒ keyLost; kiểu xác thực không đủ ⇒ auth_weak, không mở lại',
    () async {
      final h = _Harness();
      await h.repo.start();
      expect(await h.repo.reauthenticate(_auth), isFalse, reason: 'không ở authRequired ⇒ không hỏi');
      expect(h.keys.authCalls, 0);

      h.keys.signError = const DeviceKeyException('device_key.auth_required');
      await h.e.sign(Uint8List(8));
      await _flush();
      h.keys.authRefreshesKey = false;
      expect(await h.repo.reauthenticate(_auth), isFalse);
      expect(h.repo.status, const UnitStatus(UnitPhase.authRequired, code: 'device_key.auth_weak'));
      expect(h.opens, hasLength(1), reason: 'không mở lại bộ máy để rồi rơi về authRequired');

      h.keys.authError = const DeviceKeyException('device_key.no_lock_screen');
      expect(await h.repo.reauthenticate(_auth), isFalse);
      expect(h.repo.status, const UnitStatus(UnitPhase.keyLost, code: 'device_key.no_lock_screen'));
      expect(await h.repo.reauthenticate(_auth), isFalse);
    },
  );

  test('thu hồi đúng lúc người dùng rời đơn vị: hai lượt xoá KHÔNG chồng nhau; kết thúc inactive', () async {
    final h = _Harness();
    await h.repo.start();
    h.activator.gate = Completer<void>();
    h.e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await _flush();
    final leaving = h.repo.leave();
    await _flush();
    expect(h.activator.calls, ['leave'], reason: 'leave của người dùng chờ lượt xoá do thu hồi');
    h.activator.gate!.complete();
    await leaving;
    expect(h.activator.calls, ['leave', 'leave']);
    expect(h.activator.maxConcurrentLeaves, 1);
    expect(h.repo.status.phase, UnitPhase.inactive);
  });

  test('start chen vào lúc đang xoá do thu hồi ⇒ chờ xoá xong, không mở bản đệm đang bị xoá', () async {
    final h = _Harness();
    await h.repo.start();
    h.activator.gate = Completer<void>();
    h.e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await _flush();
    // Hồ sơ đã xoá nhưng khoá bản đệm chưa: start chen vào giữa không được mở.
    final starting = h.repo.start();
    await _flush();
    h.activator.gate!.complete();
    await starting;
    expect(h.opens, hasLength(1));
    expect(h.repo.status.phase, UnitPhase.revoked, reason: 'không đè thông báo thu hồi');
  });

  test('thu hồi mà xoá hỏng một bước ⇒ vẫn revoked, không ném ra ngoài', () async {
    final h = _Harness();
    await h.repo.start();
    h.activator.leaveError = StateError('unit.wipe');
    h.e
      ..emit(UnitEventKind.revoked)
      ..emit(UnitEventKind.stopped);
    await _flush();
    await _flush();
    expect(h.repo.status.phase, UnitPhase.revoked);
    expect(await h.activator.hasLocalData(), isFalse);
  });

  test('start và stop gọi đồng thời ⇒ dừng sau khi mở xong, không rò bộ máy', () async {
    final h = _Harness();
    final a = h.repo.start();
    final b = h.repo.stop();
    await Future.wait([a, b]);
    expect(h.opens, hasLength(1));
    expect(h.e.stopped && h.e.disposed, isTrue);
    expect(h.repo.running, isFalse);
  });

  test('dispose khi đang chạy ⇒ dừng + nhả bộ máy; sự kiện đến sau không làm gì', () async {
    final h = _Harness();
    await h.repo.start();
    final e = h.e;
    h.repo.dispose();
    expect(e.stopped && e.disposed, isTrue);
    e.emit(UnitEventKind.online);
    await _flush();
  });
}
