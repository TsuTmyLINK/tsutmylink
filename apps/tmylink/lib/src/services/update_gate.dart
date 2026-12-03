import 'dart:async';

import 'package:flutter/widgets.dart';

import '../bridge/generated/api/integrity.dart';

export '../bridge/generated/api/integrity.dart' show UpdateBadge, UpdateGateDto;

/// Quyết định "không biết" - không khoá, không huy hiệu (`APP_INTEGRITY.md` mục 2.2: không biết thì không khoá).
const unknownUpdateGate = UpdateGateDto(locked: false, updateUrl: '', behind: 0, badge: UpdateBadge.none, fresh: false);

/// Nguồn quyết định cổng phiên bản; test thay bằng bản giả.
abstract interface class UpdateChecker {
  /// Chỉ từ bản đệm - không mạng, gọi ngay khi mở app.
  UpdateGateDto cached();

  /// Một lượt kiểm qua mạng (E1). Lỗi mạng ⇒ lõi trả quyết định theo bản đệm còn hạn, không ném.
  Future<UpdateGateDto> check();
}

/// Bản thật trên lõi Rust (`api/integrity.rs`).
final class RustUpdateChecker implements UpdateChecker {
  const RustUpdateChecker({
    required this.cacheDir,
    required this.current,
    required this.channel,
    required this.platform,
  });

  final String cacheDir;
  final String current;
  final String channel;
  final String platform;

  @override
  UpdateGateDto cached() =>
      updateGateCached(cacheDir: cacheDir, current: current, channel: channel, platform: platform);

  @override
  Future<UpdateGateDto> check() =>
      updateGateCheck(cacheDir: cacheDir, current: current, channel: channel, platform: platform);
}

/// Lịch kiểm bản kê (`APP_INTEGRITY.md` mục 2.2): khi mở app, khi quay lại sau ≥ 30 phút ở nền, mỗi 6 giờ khi đang
/// chạy. Không thêm lượt mạng nào khác (huy hiệu mục 2.6 dùng chung lượt này).
class UpdateGateController extends ChangeNotifier with WidgetsBindingObserver {
  UpdateGateController(this._checker, {required this.now});

  static const backgroundThreshold = Duration(minutes: 30);
  static const period = Duration(hours: 6);

  final UpdateChecker _checker;

  /// Đồng hồ (test dùng đồng hồ giả để đo ngưỡng 30 phút ở nền).
  final DateTime Function() now;
  UpdateGateDto _status = unknownUpdateGate;
  Timer? _timer;
  DateTime? _backgroundSince;
  Future<void>? _running;
  bool _attached = false;
  bool _disposed = false;

  UpdateGateDto get status => _status;
  bool get locked => _status.locked;
  UpdateBadge get badge => _status.badge;

  /// Áp bản đệm ngay (không chờ mạng), rồi kiểm qua mạng.
  void attach() {
    if (_attached) return;
    _attached = true;
    WidgetsBinding.instance.addObserver(this);
    _apply(_safeCached());
    _timer = Timer.periodic(period, (_) => unawaited(check()));
    unawaited(check());
  }

  UpdateGateDto _safeCached() {
    try {
      return _checker.cached();
    } on Object {
      return unknownUpdateGate;
    }
  }

  /// Một lượt kiểm; lượt đang chạy thì dùng chung.
  Future<void> check() => _running ??= _run().whenComplete(() => _running = null);

  Future<void> _run() async {
    UpdateGateDto next;
    try {
      next = await _checker.check();
    } on Object {
      next = _safeCached();
    }
    _apply(next);
  }

  void _apply(UpdateGateDto next) {
    if (_disposed || next == _status) return;
    _status = next;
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
    super.dispose();
  }
}
