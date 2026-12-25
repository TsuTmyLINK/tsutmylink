import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../bridge/generated/api/error.dart';
import '../bridge/generated/api/unit_sync.dart' as rust;
import 'device_key.dart';
import 'key_storage.dart';
import 'unit_mode.dart';

/// Bộ máy đồng bộ một bản đệm (`rust.UnitSync`); test thay bằng bản giả.
abstract interface class UnitEngine {
  /// Bắt đầu đồng bộ; luồng sự kiện tới khi bộ máy dừng (`stopped`).
  Stream<rust.UnitEvent> events();

  /// Dừng (đóng WebSocket); sau đó luồng phát `stopped`.
  void stop();

  Future<List<rust.UnitRecord>> records(String kind);
  Future<rust.UnitRecord?> record(String kind, String id);
  Future<String> enqueue({required String action, String? id, int? baseVersion, required String dataJson});

  /// Xếp cả lô trong một giao dịch: đủ hết hoặc không lệnh nào (tối đa [unitBatchMax]).
  Future<List<String>> enqueueAll(List<rust.UnitNewCommand> commands);

  /// Thùng rác, hỏi thẳng máy chủ (cần mạng); không lưu gì trên máy.
  Future<rust.UnitTrash> trash();

  /// Lịch sử sửa một văn bản, hỏi thẳng máy chủ (cần mạng); không lưu gì trên máy.
  Future<rust.UnitHistory> history(String document, int? before);
  Future<bool> mergePending(String key, String dataJson);
  Future<List<rust.UnitCommand>> pending();
  Future<List<rust.UnitFailedCommand>> failed();
  Future<bool> retryFailed(String key, int? baseVersion);
  Future<bool> dropFailed(String key);

  Future<List<rust.UnitFile>> files(String document);
  Future<List<rust.UnitPendingFile>> pendingFiles();
  Future<String> addFile(String document, String name, Uint8List data);
  Future<bool> retryFile(String id);
  Future<bool> dropFile(String id);
  Future<Uint8List> openFile(String document, String id);
  void cancelOpen();

  /// Nhả đối tượng lõi (sau `stopped`).
  void dispose();
}

/// Số lệnh tối đa của một lô (trần lô của máy chủ, `dong-bo.md` mục 3).
const unitBatchMax = 100;

/// Một lệnh của lô thao tác trên nhiều văn bản.
typedef UnitDraft = ({String action, String? id, int? baseVersion, Map<String, Object?> data});

/// Mở bộ máy trên bản đệm đã kích hoạt. Lỗi: `ApiError` (`unit.*`).
typedef UnitEngineOpener = Future<UnitEngine> Function({
  required rust.UnitEnv env,
  required String cachePath,
  required List<int> dbKey,
  required Future<Uint8List> Function(Uint8List data) sign,
});

final class RustUnitEngine implements UnitEngine {
  RustUnitEngine._(this._s);

  final rust.UnitSync _s;

  static Future<UnitEngine> open({
    required rust.UnitEnv env,
    required String cachePath,
    required List<int> dbKey,
    required Future<Uint8List> Function(Uint8List data) sign,
  }) => _openAs(false, env, cachePath, dbKey, sign);

  /// Cho tác vụ nền: giao diện đang giữ bản đệm ⇒ `ApiError` `unit.busy` (lõi `doc_quyen.rs`).
  static Future<UnitEngine> openBackground({
    required rust.UnitEnv env,
    required String cachePath,
    required List<int> dbKey,
    required Future<Uint8List> Function(Uint8List data) sign,
  }) => _openAs(true, env, cachePath, dbKey, sign);

  static Future<UnitEngine> _openAs(
    bool background,
    rust.UnitEnv env,
    String cachePath,
    List<int> dbKey,
    Future<Uint8List> Function(Uint8List data) sign,
  ) async => RustUnitEngine._(
    await rust.UnitSync.open(env: env, cachePath: cachePath, dbKey: dbKey, background: background, sign: sign),
  );

  @override
  Stream<rust.UnitEvent> events() => _s.events();
  @override
  void stop() => _s.stop();
  @override
  Future<List<rust.UnitRecord>> records(String kind) => _s.records(kind: kind);
  @override
  Future<rust.UnitRecord?> record(String kind, String id) => _s.record(kind: kind, id: id);
  @override
  Future<String> enqueue({required String action, String? id, int? baseVersion, required String dataJson}) =>
      _s.enqueue(action: action, id: id, baseVersion: baseVersion, dataJson: dataJson);
  @override
  Future<List<String>> enqueueAll(List<rust.UnitNewCommand> commands) => _s.enqueueAll(commands: commands);
  @override
  Future<rust.UnitTrash> trash() => _s.trash();
  @override
  Future<rust.UnitHistory> history(String document, int? before) => _s.history(document: document, before: before);
  @override
  Future<bool> mergePending(String key, String dataJson) => _s.mergePending(key: key, dataJson: dataJson);
  @override
  Future<List<rust.UnitCommand>> pending() => _s.pending();
  @override
  Future<List<rust.UnitFailedCommand>> failed() => _s.failed();
  @override
  Future<bool> retryFailed(String key, int? baseVersion) => _s.retryFailed(key: key, baseVersion: baseVersion);
  @override
  Future<bool> dropFailed(String key) => _s.dropFailed(key: key);
  @override
  Future<List<rust.UnitFile>> files(String document) => _s.files(document: document);
  @override
  Future<List<rust.UnitPendingFile>> pendingFiles() => _s.pendingFiles();
  @override
  Future<String> addFile(String document, String name, Uint8List data) =>
      _s.addFile(document: document, name: name, data: data);
  @override
  Future<bool> retryFile(String id) => _s.retryFile(id: id);
  @override
  Future<bool> dropFile(String id) => _s.dropFile(id: id);
  @override
  Future<Uint8List> openFile(String document, String id) => _s.openFile(document: document, id: id);
  @override
  void cancelOpen() => _s.cancelOpen();
  @override
  void dispose() => _s.dispose();
}

/// Trạng thái chế độ Đơn vị trên máy này.
enum UnitPhase {
  /// Chưa kích hoạt hoặc chưa bắt đầu / đã dừng theo yêu cầu.
  inactive,

  /// Đã kích hoạt nhưng người dùng CHƯA xác nhận họ tên + đơn vị: không đồng bộ (`dong-bo.md` mục 2.3).
  unconfirmed,

  /// Đang lấy phiên / ảnh chụp / nối.
  connecting,

  /// Trực tuyến: thay đổi tới ngay.
  online,

  /// Mất kết nối, tự thử lại sau [UnitStatus.retryIn]; lệnh mới nằm trong "Chưa gửi".
  offline,

  /// Khoá thiết bị hết hạn xác thực (Android, `device_key.auth_required`): đã dừng đồng bộ; gọi
  /// [UnitRepository.reauthenticate].
  authRequired,

  /// Khoá thiết bị mất hoặc vô hiệu (đổi màn khoá ⇒ `device_key.invalidated`): không ký được nữa; rời đơn vị rồi kích hoạt
  /// lại bằng mã mới.
  keyLost,

  /// Cùng thiết bị mở kết nối mới ở nơi khác (`4000`): không tự nối lại; [UnitRepository.reconnect].
  replaced,

  /// Thiết bị/tài khoản bị thu hồi: dữ liệu đơn vị trên máy ĐÃ xoá (bản đệm, khoá, hồ sơ); app về chế độ Trên máy.
  revoked,

  /// Lỗi không tự khắc phục ([UnitStatus.code]): bản đệm hỏng, mất khoá bản đệm, app lệch phiên bản giao thức.
  failed,
}

@immutable
final class UnitStatus {
  const UnitStatus(this.phase, {this.code, this.retryIn});

  final UnitPhase phase;

  /// Mã lỗi (`offline`: lỗi cuối; `failed`: nguyên nhân).
  final String? code;

  /// `offline`: thời gian tới lần thử kế.
  final Duration? retryIn;

  @override
  bool operator ==(Object other) =>
      other is UnitStatus && other.phase == phase && other.code == code && other.retryIn == retryIn;

  @override
  int get hashCode => Object.hash(phase, code, retryIn);

  @override
  String toString() => 'UnitStatus($phase, $code, $retryIn)';
}

/// Một bản ghi đơn vị cho giao diện: bản đệm (đã chiếu theo quyền ở máy chủ) PHỦ thêm lệnh của máy này chưa được máy chủ
/// nhận ("Chưa gửi") và lệnh bị từ chối.
@immutable
final class UnitItem {
  const UnitItem({
    required this.kind,
    required this.id,
    required this.version,
    required this.data,
    this.pendingActions = const [],
    this.rejected = const [],
    this.outgoing = const [],
  });

  /// `don_vi` | `bo_phan` | `tai_khoan` | `van_ban`.
  final String kind;
  final String id;

  /// Phiên bản ở máy chủ (gửi làm `base_version` khi sửa); `0` ⇒ bản ghi mới tạo ở máy này, máy chủ chưa nhận.
  final int version;

  /// Trường của bản ghi; bản ghi mới chưa gửi ⇒ dữ liệu của lệnh tạo.
  final Map<String, Object?> data;

  /// Hành động đang chờ gửi trên bản ghi này, theo thứ tự xếp.
  final List<String> pendingActions;

  /// Lệnh trên bản ghi này bị máy chủ từ chối, mới nhất trước.
  final List<UnitRejection> rejected;

  /// Tệp đính kèm ở máy này máy chủ chưa nhận (chờ gửi hoặc bị từ chối - [UnitOutgoingFile.code]).
  final List<UnitOutgoingFile> outgoing;

  /// Có thay đổi của máy này máy chủ chưa nhận.
  bool get unsent => pendingActions.isNotEmpty || outgoing.any((f) => f.code == null);

  /// Chỉ có ở máy này (lệnh tạo chưa gửi).
  bool get localOnly => version == 0;
}

/// Tệp ở máy này chờ gửi ([code] null) hoặc bị máy chủ từ chối.
typedef UnitOutgoingFile = rust.UnitPendingFile;

/// Tệp đính kèm máy chủ đã nhận.
@immutable
final class UnitAttachment {
  const UnitAttachment(this.file, {this.deleting = false});

  final rust.UnitFile file;

  /// Lệnh xoá của máy này chưa tới máy chủ.
  final bool deleting;
}

/// Lệnh bị máy chủ từ chối.
@immutable
final class UnitRejection {
  const UnitRejection({required this.key, required this.action, required this.code, required this.at, this.id});

  final String key;
  final String action;

  /// Bản ghi lệnh nhắm tới (nếu có).
  final String? id;

  /// `xung_dot` | `khong_du_quyen` | `khong_tim_thay` | `du_lieu_sai` | ...
  final String code;
  final DateTime at;
}

/// Chữ trên hộp xác nhận màn khoá (giao diện truyền vào, đã dịch).
typedef UnitAuthText = ({String title, String reason});

/// Dữ liệu chế độ Đơn vị (ADR-0022, TT4 mốc C): bọc bộ máy đồng bộ `tmylink-sync`, ký thách thức phiên bằng khoá thiết bị
/// ([DeviceKeyStore], khoá riêng không vào Dart), phủ "Chưa gửi"/lệnh bị từ chối lên bản đệm, xử lý thu hồi.
///
/// Hai chế độ không lẫn dữ liệu: bản đệm đơn vị là tệp riêng ([unitCachePath]) với khoá riêng ([UnitSecretKeys]); lớp này
/// KHÔNG đụng kho chế độ Trên máy. Thu hồi chỉ xoá phần đơn vị.
///
/// Giao diện nghe [ChangeNotifier]: [status] đổi hoặc [revision] tăng (bản đệm/hàng đợi đổi ⇒ đọc lại [items]).
final class UnitRepository extends ChangeNotifier {
  UnitRepository({
    required this.env,
    required this.activator,
    required this.keys,
    required this.storage,
    required this.cachePath,
    UnitEngineOpener? open,
    this.stopTimeout = const Duration(seconds: 15),
  }) : _open = open ?? RustUnitEngine.open;

  final rust.UnitEnv env;
  final UnitActivator activator;
  final DeviceKeyStore keys;
  final KeyStorage storage;
  final String cachePath;
  final UnitEngineOpener _open;

  /// Chờ bộ máy báo `stopped` tối đa chừng này khi dừng (rồi vẫn nhả đối tượng).
  final Duration stopTimeout;

  /// Chạy ngay trước khi xoá dữ liệu vì bị thu hồi (tác vụ nền ghi cờ báo người dùng: tiến trình có thể bị giết giữa lúc xoá).
  Future<void> Function()? beforeRevokedWipe;

  UnitStatus _status = const UnitStatus(UnitPhase.inactive);
  int _revision = 0;
  UnitEngine? _engine;
  StreamSubscription<rust.UnitEvent>? _sub;
  Completer<void>? _stopped;

  /// Lý do dừng đã biết (thu hồi, cần xác thực...): giữ tới khi bộ máy dừng, không để `offline` đè lên.
  UnitStatus? _halt;
  bool _disposed = false;
  Future<void>? _starting;

  /// Đang dọn sau `stopped` (nhả đối tượng, xoá khi thu hồi): start/stop/leave chờ xong mới làm, không chen vào giữa.
  Future<void>? _stopping;

  UnitStatus get status => _status;

  /// Số tệp chưa gửi bị bỏ khỏi máy vì người dùng không còn được xem văn bản, chờ báo; [ackDroppedFiles] khi đã báo.
  int get droppedFiles => _droppedFiles;
  int _droppedFiles = 0;

  /// Mã lỗi của lần ký gần nhất (`device_key.*`); null khi ký được.
  String? get lastSignError => _lastSignError;
  String? _lastSignError;

  /// Máy chủ báo gửi quá nhiều: thời gian tới lần tự gửi lại; null khi gửi bình thường. Độc lập với [status]: kết nối vẫn mở.
  Duration? get sendPaused => _sendPaused;
  Duration? _sendPaused;

  /// Tăng mỗi khi bản đệm hoặc hàng đợi lệnh đổi.
  int get revision => _revision;

  /// Bộ máy đang chạy (kể cả đang mất mạng).
  bool get running => _engine != null;

  void _set(UnitStatus s) {
    if (_disposed || s == _status) return;
    _status = s;
    notifyListeners();
  }

  void _setSendPaused(Duration? d) {
    if (_disposed || d == _sendPaused) return;
    _sendPaused = d;
    notifyListeners();
  }

  void _bump() {
    if (_disposed) return;
    _revision++;
    notifyListeners();
  }

  /// Bắt đầu đồng bộ nếu máy đã kích hoạt VÀ đã xác nhận. Gọi lại khi đang chạy ⇒ không làm gì.
  Future<void> start() => _starting ??= _afterStopping(_start).whenComplete(() => _starting = null);

  Future<void> _afterStopping(Future<void> Function() f) async {
    if (_stopping case final s?) await s;
    await f();
  }

  Future<void> _start() async {
    if (_engine != null || _disposed) return;
    final profile = await activator.current();
    if (profile == null) {
      // Vừa bị thu hồi: giữ `revoked` để giao diện báo người dùng, không đè bằng `inactive`.
      if (_status.phase != UnitPhase.revoked) _set(const UnitStatus(UnitPhase.inactive));
      return;
    }
    if (!profile.confirmed) return _set(const UnitStatus(UnitPhase.unconfirmed));
    final stored = await storage.read(UnitSecretKeys.dbKey);
    if (stored == null) return _set(const UnitStatus(UnitPhase.failed, code: 'unit.db_key_missing'));
    final List<int> dbKey;
    try {
      dbKey = base64Decode(stored);
    } on FormatException {
      return _set(const UnitStatus(UnitPhase.failed, code: 'unit.db_key_missing'));
    }
    _halt = null;
    _sendPaused = null;
    _set(const UnitStatus(UnitPhase.connecting));
    final UnitEngine engine;
    try {
      engine = await _open(env: env, cachePath: cachePath, dbKey: dbKey, sign: _sign);
    } on ApiError catch (e) {
      if (e.code == 'unit.not_activated') {
        // Hồ sơ đã xác nhận mà bản đệm không còn danh tính: lõi đã xoá sạch vì thu hồi nhưng app bị tắt trước khi dọn hồ sơ và khoá ⇒
        // dọn nốt và báo, nếu không máy kẹt ở lỗi mở mãi.
        await _wipeRevoked();
        _set(const UnitStatus(UnitPhase.revoked));
        return _bump();
      }
      return _set(UnitStatus(UnitPhase.failed, code: e.code));
    }
    if (_disposed) {
      engine.dispose();
      return;
    }
    _engine = engine;
    _stopped = Completer<void>();
    _sub = engine.events().listen(
      _onEvent,
      // Luồng hỏng/đóng mà chưa báo `stopped` (cầu nối hoảng): coi như đã dừng để không treo.
      onError: (Object _) => unawaited(_onStopped()),
      onDone: () => unawaited(_onStopped()),
    );
    _bump();
  }

  /// Ký thách thức phiên. Lõi Rust chờ hàm này; thất bại PHẢI trả rỗng, không ném.
  Future<Uint8List> _sign(Uint8List data) async {
    try {
      final signature = await keys.sign(data);
      _lastSignError = null;
      return signature;
    } on DeviceKeyException catch (e) {
      _lastSignError = e.code;
      switch (e.code) {
        case 'device_key.auth_required':
          _haltWith(const UnitStatus(UnitPhase.authRequired));
        case 'device_key.invalidated' || 'device_key.missing':
          _haltWith(UnitStatus(UnitPhase.keyLost, code: e.code));
        default:
        // Lỗi tạm của kho khoá (máy đang khoá màn hình `device_key.locked`...) ⇒ lõi lùi dần rồi thử lại.
      }
      return Uint8List(0);
    } on Object {
      return Uint8List(0);
    }
  }

  /// Dừng bộ máy với lý do `s` (không tự thử lại vô ích: ký sẽ hỏng tới khi người dùng làm gì đó).
  void _haltWith(UnitStatus s) {
    if (_halt != null) return;
    _halt = s;
    _set(s);
    _engine?.stop();
  }

  void _onEvent(rust.UnitEvent e) {
    switch (e.kind) {
      case rust.UnitEventKind.connecting:
        if (_halt == null) _set(const UnitStatus(UnitPhase.connecting));
      case rust.UnitEventKind.online:
        if (_halt == null) _set(const UnitStatus(UnitPhase.online));
      case rust.UnitEventKind.offline:
        if (_halt == null) {
          final ms = e.retryMs;
          _set(
            UnitStatus(
              UnitPhase.offline,
              code: e.code,
              retryIn: ms == null ? null : Duration(milliseconds: ms.toInt()),
            ),
          );
        }
      case rust.UnitEventKind.dataChanged || rust.UnitEventKind.commandRejected || rust.UnitEventKind.fileRejected:
        _droppedFiles += e.filesDropped;
        _bump();
      case rust.UnitEventKind.sendPaused:
        _setSendPaused(Duration(milliseconds: e.retryMs?.toInt() ?? 0));
      case rust.UnitEventKind.sendResumed:
        _setSendPaused(null);
      case rust.UnitEventKind.revoked:
        _halt = const UnitStatus(UnitPhase.revoked);
      case rust.UnitEventKind.replaced:
        _halt ??= const UnitStatus(UnitPhase.replaced);
      case rust.UnitEventKind.error:
        // Lệch phiên bản giao thức (`cau_hinh`) hay bản đệm hỏng: thu hồi/xác thực (nếu đã biết) vẫn được ưu tiên.
        _halt ??= UnitStatus(UnitPhase.failed, code: e.code);
      case rust.UnitEventKind.stopped:
        unawaited(_onStopped());
    }
  }

  /// Bộ máy đã nhả bản đệm: nhả đối tượng, rồi (khi thu hồi) xoá tệp + khoá + hồ sơ. Gọi nhiều lần (sự kiện `stopped`,
  /// luồng đóng, hết hạn chờ) ⇒ chỉ lần đầu dọn, các lần sau chờ cùng việc đó.
  Future<void> _onStopped() {
    final engine = _engine;
    final done = _stopped;
    if (engine == null || done == null) return _stopping ?? Future<void>.value();
    _engine = null;
    _stopped = null;
    final f = _finishStop(engine, done);
    _stopping = f;
    return f.whenComplete(() {
      if (identical(_stopping, f)) _stopping = null;
    });
  }

  Future<void> _finishStop(UnitEngine engine, Completer<void> done) async {
    final sub = _sub;
    _sub = null;
    unawaited(sub?.cancel());
    engine.dispose();
    final halt = _halt ?? const UnitStatus(UnitPhase.inactive);
    if (halt.phase == UnitPhase.revoked) await _wipeRevoked();
    _set(halt);
    _bump();
    done.complete();
  }

  Future<void> _wipeRevoked() async {
    _droppedFiles = 0;
    try {
      await beforeRevokedWipe?.call();
    } on Object {
      // Không chặn việc xoá.
    }
    try {
      await activator.leave();
    } on Object {
      // `leave` vẫn làm mọi bước dù một bước hỏng: hồ sơ, khoá bản đệm, khoá thiết bị đã xoá thì máy không còn dùng
      // được dữ liệu đơn vị. Tệp bản đệm xoá hỏng (Windows: lõi chưa nhả tệp khi hết hạn chờ) chỉ còn bản mã không khoá;
      // lần kích hoạt sau xoá tệp trước tiên (`RustUnitActivator.activate`).
    }
  }

  /// Dừng đồng bộ (hàng đợi lệnh giữ nguyên trong bản đệm).
  Future<void> stop() async {
    await _starting;
    final engine = _engine;
    final done = _stopped;
    if (engine != null && done != null) {
      _halt ??= const UnitStatus(UnitPhase.inactive);
      engine.stop();
      await done.future.timeout(stopTimeout, onTimeout: _onStopped);
    }
    if (_stopping case final s?) await s;
  }

  /// Nối lại sau [UnitPhase.replaced] hoặc khi người dùng bấm "Thử lại".
  Future<void> reconnect() async {
    await stop();
    await start();
  }

  /// Hỏi xác nhận người dùng rồi đồng bộ lại (sau [UnitPhase.authRequired]). `false` ⇒ người dùng huỷ, hoặc kiểu xác thực
  /// không làm mới được khoá ([UnitStatus.code] = `device_key.auth_weak`: dùng mật khẩu/PIN màn khoá hoặc sinh trắc mạnh).
  Future<bool> reauthenticate(UnitAuthText text) async {
    if (_status.phase != UnitPhase.authRequired) return false;
    final bool ok;
    try {
      ok = await keys.authenticate(title: text.title, reason: text.reason);
    } on DeviceKeyException catch (e) {
      if (e.code == 'device_key.no_lock_screen') _haltLost(e.code);
      return false;
    }
    if (!ok) return false;
    // Ký thử TRƯỚC khi mở lại bộ máy: xác nhận thành công mà khoá vẫn đòi xác thực (kiểu xác thực không đủ) ⇒ báo rõ, không
    // mở lại rồi rơi về `authRequired` mãi. Chuỗi thử khác hẳn khuôn chuỗi ký phiên (có miền + thách thức) nên vô dụng
    // với máy chủ; chữ ký bỏ ngay.
    try {
      await keys.sign(Uint8List.fromList(utf8.encode('tmylink.kiem-xac-thuc.v1')));
    } on DeviceKeyException catch (e) {
      switch (e.code) {
        case 'device_key.auth_required':
          _halt = const UnitStatus(UnitPhase.authRequired, code: 'device_key.auth_weak');
          _set(_halt!);
          return false;
        case 'device_key.invalidated' || 'device_key.missing':
          _haltLost(e.code);
          return false;
        default:
        // Lỗi tạm: vẫn mở lại, bộ máy lùi dần như thường.
      }
    }
    await stop();
    await start();
    return true;
  }

  void _haltLost(String code) {
    _halt = UnitStatus(UnitPhase.keyLost, code: code);
    _set(_halt!);
  }

  /// Người dùng xác nhận họ tên + đơn vị ⇒ bắt đầu đồng bộ.
  Future<void> confirm() async {
    await activator.confirm();
    await start();
  }

  /// Rời đơn vị trên máy này: dừng, xoá bản đệm + khoá + hồ sơ. Máy chủ giữ thiết bị tới khi quản trị thu hồi.
  Future<void> leave() async {
    await stop();
    try {
      await activator.leave();
    } finally {
      // `stop` đã báo `inactive` TRƯỚC khi hồ sơ bị xoá ⇒ luôn báo lần nữa để giao diện đọc lại hồ sơ.
      _halt = null;
      _set(const UnitStatus(UnitPhase.inactive));
      _bump();
    }
  }

  UnitEngine _need() => _engine ?? (throw StateError('chế độ Đơn vị chưa chạy'));

  /// Mọi bản ghi loại `kind`, phủ lệnh chờ gửi + lệnh bị từ chối; bản ghi mới tạo ở máy (`tao_<kind>` chưa gửi) đứng đầu.
  Future<List<UnitItem>> items(String kind) async {
    final e = _need();
    final records = await e.records(kind);
    final pending = await e.pending();
    final failed = await e.failed();
    final outgoing = <String, List<UnitOutgoingFile>>{};
    if (kind == 'van_ban') {
      for (final f in await e.pendingFiles()) {
        (outgoing[f.document] ??= []).add(f);
      }
    }
    final byId = <String, List<String>>{};
    final created = <rust.UnitCommand>[];
    final known = {for (final r in records) r.id};
    // Đề nghị gia hạn đi qua đồng bộ nhúng trong `van_ban.gia_han[]`: lệnh mang mã đề nghị, nhưng "Chưa gửi"/"bị từ chối" phải hiện ở
    // văn bản chứa nó (rà độc lập TT4 mốc D).
    final extToDoc = <String, String>{
      if (kind == 'van_ban')
        for (final r in records)
          for (final g in _list(_object(r.dataJson)['gia_han']))
            if (g is Map && g['id'] is String) g['id'] as String: r.id,
    };
    final fileToDoc = <String, String>{
      if (kind == 'van_ban')
        for (final r in records)
          for (final f in _list(_object(r.dataJson)['tep']))
            if (f is Map && f['id'] is String) f['id'] as String: r.id,
    };
    String? target(rust.UnitCommand c) {
      if (kind != 'van_ban') return c.id;
      // Đôn đốc không có mã bản ghi (máy chủ tạo một bản ghi mỗi người nhận) ⇒ "Chưa gửi"/"bị từ chối" hiện ở văn bản được đôn đốc.
      if (c.action == 'de_nghi_gia_han' || c.action == 'don_doc') {
        final v = _object(c.dataJson)['van_ban'];
        return v is String ? v : null;
      }
      if (c.action == 'duyet_gia_han') return extToDoc[c.id] ?? c.id;
      if (c.action == 'xoa_tep') return fileToDoc[c.id] ?? c.id;
      return c.id;
    }

    for (final c in pending) {
      final id = target(c);
      if (id == null) continue;
      if (!known.contains(id) && c.action == 'tao_$kind') {
        created.add(c);
      } else {
        (byId[id] ??= []).add(c.action);
      }
    }
    final rejectedById = <String, List<UnitRejection>>{};
    for (final f in failed) {
      final id = target(f.command);
      if (id == null) continue;
      (rejectedById[id] ??= []).add(_rejection(f));
    }
    return [
      for (final c in created)
        UnitItem(
          kind: kind,
          id: c.id!,
          version: 0,
          data: _object(c.dataJson),
          pendingActions: [c.action, ...?byId[c.id]],
          rejected: rejectedById[c.id] ?? const [],
        ),
      for (final r in records)
        UnitItem(
          kind: kind,
          id: r.id,
          version: r.version,
          data: _object(r.dataJson),
          pendingActions: byId[r.id] ?? const [],
          rejected: rejectedById[r.id] ?? const [],
          outgoing: outgoing[r.id] ?? const [],
        ),
    ];
  }

  /// Một bản ghi (chưa phủ lệnh chờ).
  Future<UnitItem?> item(String kind, String id) async {
    final r = await _need().record(kind, id);
    if (r == null) return null;
    return UnitItem(kind: kind, id: r.id, version: r.version, data: _object(r.dataJson));
  }

  /// Xếp lệnh người dùng vừa thao tác (gửi ngay nếu trực tuyến; không thì nằm "Chưa gửi"). Trả khoá lệnh.
  Future<String> send(String action, {String? id, int? baseVersion, Map<String, Object?> data = const {}}) async {
    final k = await _need().enqueue(action: action, id: id, baseVersion: baseVersion, dataJson: jsonEncode(data));
    _bump();
    return k;
  }

  /// Xếp cả lô thao tác trong một giao dịch ở lõi: đủ hết hoặc không lệnh nào.
  Future<List<String>> sendAll(List<UnitDraft> drafts) async {
    final k = await _need().enqueueAll([
      for (final d in drafts)
        rust.UnitNewCommand(action: d.action, id: d.id, baseVersion: d.baseVersion, dataJson: jsonEncode(d.data)),
    ]);
    _bump();
    return k;
  }

  /// Danh sách thùng rác của đơn vị (cần mạng; lỗi `ApiError` `unit.*`).
  Future<rust.UnitTrash> trash() => _need().trash();

  /// Các lần sửa một văn bản, mới nhất trước (cần mạng); `before` ⇒ trang kế.
  Future<rust.UnitHistory> history(String document, {int? before}) => _need().history(document, before);

  /// Lệnh chờ gửi có hành động trong `actions`: khoá lệnh ⇒ mã bản ghi.
  Future<Map<String, String>> pendingOn(Set<String> actions) async => {
    for (final c in await _need().pending())
      if (c.id case final id? when actions.contains(c.action)) c.key: id,
  };

  /// Gộp thêm trường vào lệnh chưa gửi `key` (sửa tiếp khi đang ngoại tuyến); `false` ⇒ lệnh đã rời máy, gọi [send].
  Future<bool> amend(String key, Map<String, Object?> data) async {
    final ok = await _need().mergePending(key, jsonEncode(data));
    if (ok) _bump();
    return ok;
  }

  /// Lệnh bị từ chối, mới nhất trước.
  Future<List<UnitRejection>> rejections() async => [for (final f in await _need().failed()) _rejection(f)];

  /// Số lệnh chờ gửi.
  Future<int> unsentCount() async => (await _need().pending()).length;

  /// Số lệnh + tệp chưa gửi sẽ mất nếu xoá dữ liệu đơn vị; `null` khi không đọc được (bộ máy đã dừng).
  Future<int?> unsentWork() async {
    try {
      return await unsentCount() + (await pendingFiles()).where((f) => f.code == null).length;
    } on Object {
      return null;
    }
  }

  /// Gửi lại lệnh bị từ chối (vd. sau `xung_dot`, với `baseVersion` mới người dùng đã xem).
  Future<bool> retry(String key, {int? baseVersion}) async {
    final ok = await _need().retryFailed(key, baseVersion);
    if (ok) _bump();
    return ok;
  }

  /// Bỏ hẳn lệnh bị từ chối.
  Future<bool> discard(String key) async {
    final ok = await _need().dropFailed(key);
    if (ok) _bump();
    return ok;
  }

  /// Tệp máy chủ đã nhận của văn bản.
  Future<List<UnitAttachment>> files(String document) async {
    final e = _need();
    final deleting = {
      for (final c in await e.pending())
        if (c.action == 'xoa_tep') c.id,
    };
    return [for (final f in await e.files(document)) UnitAttachment(f, deleting: deleting.contains(f.id))];
  }

  /// Mọi tệp ở máy này máy chủ chưa nhận (chờ gửi hoặc bị từ chối).
  Future<List<UnitOutgoingFile>> pendingFiles() => _need().pendingFiles();

  /// Kiểm tệp rồi xếp vào hàng gửi (mã hoá trong bản đệm; mất mạng thì gửi sau). Lỗi: `ApiError` `attachment.*`.
  Future<void> addFile(String document, String name, Uint8List data) async {
    await _need().addFile(document, name, data);
    _bump();
  }

  /// Gửi lại tệp bị từ chối.
  Future<bool> retryFile(String id) async {
    final ok = await _need().retryFile(id);
    if (ok) _bump();
    return ok;
  }

  /// Bỏ tệp chưa gửi hoặc bị từ chối.
  Future<bool> dropFile(String id) async {
    final ok = await _need().dropFile(id);
    if (ok) _bump();
    return ok;
  }

  /// Nội dung tệp (có sẵn trên máy, hoặc tải về rồi giữ lại). [cancelOpen] ⇒ `ApiError` `unit.cancelled`.
  Future<Uint8List> openFile(String document, String id) async {
    final data = await _need().openFile(document, id);
    _bump();
    return data;
  }

  /// Thôi tải tệp đang mở.
  void cancelOpen() => _engine?.cancelOpen();

  /// Đã báo người dùng về [droppedFiles].
  void ackDroppedFiles() {
    if (_droppedFiles == 0) return;
    _droppedFiles = 0;
    if (!_disposed) notifyListeners();
  }

  static UnitRejection _rejection(rust.UnitFailedCommand f) => UnitRejection(
    key: f.command.key,
    action: f.command.action,
    id: f.command.id,
    code: f.code,
    at: DateTime.fromMillisecondsSinceEpoch(f.atMs, isUtc: true),
  );

  static List<Object?> _list(Object? v) => v is List ? v : const [];

  static Map<String, Object?> _object(String json) {
    try {
      final v = jsonDecode(json);
      if (v is Map<String, Object?>) return v;
    } on FormatException {
      // Lõi chỉ lưu đối tượng JSON; hỏng ⇒ bản ghi rỗng thay vì làm sập cả danh sách.
    }
    return const {};
  }

  @override
  void dispose() {
    _disposed = true;
    final engine = _engine;
    _engine = null;
    unawaited(_sub?.cancel());
    if (engine != null) {
      engine.stop();
      engine.dispose();
    }
    super.dispose();
  }
}

/// Bộ kích hoạt cho giao diện: như `inner` nhưng xác nhận ⇒ bắt đầu đồng bộ, rời đơn vị ⇒ DỪNG đồng bộ trước rồi mới xoá
/// (Windows không xoá được bản đệm đang mở).
final class UnitSyncActivator implements UnitActivator {
  const UnitSyncActivator(this.inner, this.data);

  final UnitActivator inner;
  final UnitRepository data;

  @override
  String? parseCode(String input) => inner.parseCode(input);

  @override
  Future<UnitProfile?> current() => inner.current();

  @override
  Future<bool> hasLocalData() => inner.hasLocalData();

  @override
  Future<void> finishInterruptedWipe() => inner.finishInterruptedWipe();

  @override
  Future<UnitProfile> activate(String code) => inner.activate(code);

  @override
  Future<UnitProfile> confirm() async {
    final p = await inner.confirm();
    await data.start();
    return p;
  }

  @override
  Future<void> leave() => data.leave();
}
