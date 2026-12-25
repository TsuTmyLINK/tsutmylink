import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import '../bridge/generated/api/system_directory.dart';

export '../bridge/generated/api/system_directory.dart'
    show SystemDirectoryCheckDto, SystemDirectoryDto, SystemDirectoryOutcome, SystemEntryDto, SystemGroupDto;

/// Nguồn Danh bạ hệ thống (QT4); test thay bằng bản giả.
abstract interface class SystemDirectorySource {
  /// Bản đang giữ hoặc bản mang theo bộ cài - không mạng. `null` ⇒ chưa có.
  Future<SystemDirectoryDto?> current();

  /// Một lượt kiểm qua mạng (E1 `signed_feed`). Không ném khi mất mạng: lõi trả `unreachable`.
  Future<SystemDirectoryCheckDto> check();
}

/// Bản thật trên lõi Rust (`api/system_directory.rs`). Nguồn phát (URL, khoá, bản kèm theo) ghim lúc dựng trong lõi.
final class RustSystemDirectorySource implements SystemDirectorySource {
  const RustSystemDirectorySource({required this.dir});

  /// Thư mục giữ bản tốt cuối (`danhba.bin` + trạng thái chống hạ phiên bản).
  final String dir;

  @override
  Future<SystemDirectoryDto?> current() => systemDirectoryCurrent(dir: dir);

  @override
  Future<SystemDirectoryCheckDto> check() => systemDirectoryCheck(dir: dir);
}

/// Lịch kiểm Danh bạ hệ thống, cùng nhịp cổng phiên bản (`update_gate.dart`): khi mở app, khi quay lại sau ≥ 30 phút ở nền,
/// mỗi 6 giờ khi đang chạy. Bản dựng không có nguồn (`noSource`) thì dừng hẳn lịch, không thêm lượt nào.
class SystemDirectoryController extends ChangeNotifier with WidgetsBindingObserver {
  SystemDirectoryController(this._source, {required this.now, this._lastVerified, this.onVerified});

  static const backgroundThreshold = Duration(minutes: 30);
  static const period = Duration(hours: 6);

  /// Lâu hơn mức này không kiểm được bản phát ⇒ cảnh báo: có thể có ai đang chặn để giữ máy ở bản cũ (THREAT_MODEL T43).
  static const staleAfter = Duration(days: 14);

  final SystemDirectorySource _source;

  /// Đồng hồ (test dùng đồng hồ giả).
  final DateTime Function() now;

  /// Báo mỗi lượt kiểm THÀNH CÔNG (có bản mới hoặc xác nhận không đổi) để lưu qua các lần mở app.
  final void Function(DateTime at)? onVerified;
  DateTime? _lastVerified;
  SystemDirectoryDto? _directory;
  final ValueNotifier<SystemDirectoryOutcome?> _last = ValueNotifier(null);
  final ValueNotifier<int> _checked = ValueNotifier(0);
  Timer? _timer;
  DateTime? _backgroundSince;
  Future<void>? _running;
  bool _attached = false;
  bool _disposed = false;
  bool _stopped = false;

  /// Danh bạ hệ thống đang dùng; `null` ⇒ chưa có (giao diện chỉ hiện mục riêng trên máy).
  SystemDirectoryDto? get directory => _directory;

  /// Kết quả lượt kiểm gần nhất (`null` ⇒ chưa kiểm xong lượt nào).
  SystemDirectoryOutcome? get lastOutcome => _last.value;

  /// Số ngày chưa kiểm được bản phát, khi đã quá [staleAfter]; `null` ⇒ không cần cảnh báo. Tính theo lần kiểm thành công cuối, không theo
  /// ngày phát (danh bạ ít đổi thì ngày phát cũ là bình thường); chưa kiểm được lần nào thì tính từ ngày phát của bản đang giữ.
  int? get staleDays {
    final d = _directory;
    if (d == null || _last.value == null || _last.value == SystemDirectoryOutcome.noSource) return null;
    final since = _lastVerified ?? DateTime.tryParse(d.issuedAt);
    if (since == null) return null;
    final age = now().difference(since);
    return age >= staleAfter ? age.inDays : null;
  }

  /// Chưa kiểm được bản phát lần nào trên máy này (bản đang giữ đi kèm bộ cài).
  bool get neverVerified => _lastVerified == null;

  /// Báo sau MỌI lượt kiểm, kể cả khi kết quả giống lượt trước (cảnh báo theo tuổi phải tính lại); không kích hoạt việc ghép danh bạ.
  Listenable get checked => _checked;

  /// Báo riêng khi kết quả lượt kiểm đổi (bộ này chỉ báo khi có danh bạ mới để ghép).
  ValueListenable<SystemDirectoryOutcome?> get outcome => _last;

  /// Nạp bản đang giữ rồi kiểm qua mạng; đặt lịch định kỳ.
  void attach() {
    if (_attached) return;
    _attached = true;
    WidgetsBinding.instance.addObserver(this);
    _running = _start().whenComplete(() => _running = null);
  }

  Future<void> _start() async {
    try {
      _setDirectory(await _source.current());
    } on Object {
      // Đọc hỏng không chặn app: lượt kiểm dưới đây vẫn có thể nhận bản mới.
    }
    if (_disposed) return;
    // Đặt lịch trước lượt đầu: lỗi ở lượt đầu (kể cả từ người nghe) không làm mất lịch định kỳ.
    _timer = Timer.periodic(period, (_) => unawaited(check()));
    await _run();
  }

  /// Một lượt kiểm; lượt đang chạy thì dùng chung.
  Future<void> check() {
    if (_stopped || _disposed) return Future.value();
    return _running ??= _run().whenComplete(() => _running = null);
  }

  Future<void> _run() async {
    try {
      await _runOnce();
    } on Object {
      // Người nghe ném lỗi không được thành lỗi không bắt của vùng chạy; bản đã nạp vẫn dùng được.
    }
  }

  Future<void> _runOnce() async {
    SystemDirectoryCheckDto r;
    try {
      r = await _source.check();
    } on Object {
      r = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.unreachable);
    }
    if (_disposed) return;
    if (r.outcome case SystemDirectoryOutcome.updated || SystemDirectoryOutcome.unchanged) {
      final at = now();
      _lastVerified = at;
      onVerified?.call(at);
    }
    _last.value = r.outcome;
    _checked.value++;
    switch (r.outcome) {
      case SystemDirectoryOutcome.noSource:
        _stopped = true;
        _timer?.cancel();
      case SystemDirectoryOutcome.updated:
        final d = r.directory;
        if (d != null) _setDirectory(d);
      case SystemDirectoryOutcome.unchanged || SystemDirectoryOutcome.unreachable || SystemDirectoryOutcome.rejected:
        break;
    }
  }

  void _setDirectory(SystemDirectoryDto? d) {
    if (_disposed || d == null || d == _directory) return;
    _directory = d;
    notifyListeners();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    switch (state) {
      case AppLifecycleState.resumed:
        final since = _backgroundSince;
        _backgroundSince = null;
        if (since != null && now().difference(since) >= backgroundThreshold) unawaited(check());
      case AppLifecycleState.hidden || AppLifecycleState.paused:
        _backgroundSince ??= now();
      case AppLifecycleState.inactive || AppLifecycleState.detached:
        break;
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    if (_attached) WidgetsBinding.instance.removeObserver(this);
    _last.dispose();
    _checked.dispose();
    super.dispose();
  }
}
