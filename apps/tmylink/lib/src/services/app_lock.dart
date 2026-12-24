import 'package:flutter/widgets.dart';

import 'key_storage.dart';
import 'settings_store.dart';

/// Hàm mật mã PIN (bản thật gọi lõi Rust - Argon2id; test truyền bản giả).
abstract interface class PinCrypto {
  Future<String> createVerifier(String pin);
  Future<bool> verify(String pin, String verifier);
  int lockoutSeconds(int failures);
}

/// Chữ của hộp xác thực sinh trắc: `reason` cho mọi nền tảng; `title`/`hint`/`cancel` cho hộp Android (không truyền thì plugin hiện
/// chữ tiếng Anh, trái ADR-0021 - phiếu KN-0057).
final class BiometricText {
  const BiometricText({required this.reason, required this.title, required this.hint, required this.cancel});

  final String reason;
  final String title;
  final String hint;
  final String cancel;
}

/// Sinh trắc học / Windows Hello của hệ điều hành.
abstract interface class BiometricAuth {
  Future<bool> available();
  Future<bool> authenticate(BiometricText text);
}

/// Kết quả một lần nhập PIN.
sealed class PinAttempt {
  const PinAttempt();
}

final class PinAccepted extends PinAttempt {
  const PinAccepted();
}

final class PinRejected extends PinAttempt {
  const PinRejected(this.failures, this.waitSeconds);
  final int failures;
  final int waitSeconds;
}

final class PinLockedOut extends PinAttempt {
  const PinLockedOut(this.waitSeconds);
  final int waitSeconds;
}

/// Khoá app bằng PIN (+ sinh trắc tuỳ chọn). Khoá khi mở app và khi quay lại sau [backgroundGrace] ở nền.
///
/// Bật/tắt suy từ bộ kiểm PIN trong kho bí mật ([enabled] nạp lúc khởi động) - thiếu tệp cài đặt vẫn khoá.
class AppLockController extends ChangeNotifier with WidgetsBindingObserver {
  AppLockController({
    required this.settings,
    required this.storage,
    required this.crypto,
    required this.biometric,
    required bool enabled,
    DateTime Function()? clock,
    Duration Function()? elapsed,
    this.backgroundGrace = const Duration(minutes: 1),
  }) : _clock = clock ?? DateTime.now,
       _elapsed = elapsed ?? _monotonic,
       _enabled = enabled,
       _locked = enabled;

  /// Đọc trạng thái bật khoá từ kho bí mật.
  static Future<bool> readEnabled(KeyStorage storage) async => await storage.read(SecretKeys.pinVerifier) != null;

  final SettingsStore settings;
  final KeyStorage storage;
  final PinCrypto crypto;
  final BiometricAuth biometric;
  final Duration backgroundGrace;
  final DateTime Function() _clock;

  /// Đồng hồ chỉ tăng: chỉnh giờ hệ thống không kéo dài được thời gian app ở nền mà chưa khoá.
  final Duration Function() _elapsed;
  static final _watch = Stopwatch()..start();
  static Duration _monotonic() => _watch.elapsed;
  bool _enabled;
  bool _locked;
  ({DateTime clock, Duration elapsed})? _pausedAt;
  bool _windowVisible = true;

  bool get enabled => _enabled;
  bool get locked => _locked && _enabled;

  /// Cửa sổ đang hiện; `false` khi app thu ở khay Windows ([setWindowVisible]).
  bool get windowVisible => _windowVisible;

  /// Ẩn xuống khay = đóng app dưới mắt người dùng ⇒ khoá NGAY (không chờ [backgroundGrace]), như khi mở lại app đã đóng.
  void setWindowVisible(bool visible) {
    if (visible == _windowVisible) return;
    _windowVisible = visible;
    if (!visible && _enabled) _locked = true;
    notifyListeners();
  }

  void attach() => WidgetsBinding.instance.addObserver(this);

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) => onLifecycle(state);

  @visibleForTesting
  void onLifecycle(AppLifecycleState state) {
    if (!_enabled) return;
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      _pausedAt ??= (clock: _clock(), elapsed: _elapsed());
    } else if (state == AppLifecycleState.resumed) {
      final at = _pausedAt;
      _pausedAt = null;
      if (at == null) return;
      // Xét cả hai đồng hồ: đồng hồ chỉ tăng đứng khi máy ngủ sâu, giờ hệ thống thì chỉnh lùi được (lùi ⇒ khoá luôn).
      final wall = _clock().difference(at.clock);
      if (wall.isNegative || wall >= backgroundGrace || _elapsed() - at.elapsed >= backgroundGrace) lock();
    }
  }

  void lock() {
    if (!_enabled || _locked) return;
    _locked = true;
    notifyListeners();
  }

  Future<int> _failures() async => int.tryParse(await storage.read(SecretKeys.pinFailures) ?? '') ?? 0;

  /// Số giây còn phải chờ trước khi được thử PIN tiếp.
  Future<int> remainingLockout() async {
    final until = int.tryParse(await storage.read(SecretKeys.pinLockedUntil) ?? '') ?? 0;
    final left = until - _clock().millisecondsSinceEpoch;
    return left <= 0 ? 0 : (left / 1000).ceil();
  }

  Future<PinAttempt> unlockWithPin(String pin) async {
    final r = await checkPin(pin);
    if (r is PinAccepted) _unlock();
    return r;
  }

  /// Xác nhận PIN hiện tại (trước khi tắt khoá / đổi PIN) - dùng CHUNG bộ đếm lần sai và hạn chờ với màn khoá, nên
  /// không dò PIN được qua hộp thoại này.
  Future<PinAttempt> checkPin(String pin) async {
    final wait = await remainingLockout();
    if (wait > 0) return PinLockedOut(wait);
    final verifier = await storage.read(SecretKeys.pinVerifier);
    if (verifier != null && await crypto.verify(pin, verifier)) {
      await _resetFailures();
      return const PinAccepted();
    }
    final failures = await _failures() + 1;
    final waitNext = crypto.lockoutSeconds(failures);
    await storage.write(SecretKeys.pinFailures, '$failures');
    if (waitNext > 0) {
      final until = _clock().millisecondsSinceEpoch + waitNext * 1000;
      await storage.write(SecretKeys.pinLockedUntil, '$until');
    }
    return PinRejected(failures, waitNext);
  }

  Future<bool> unlockWithBiometric(BiometricText text) async {
    if (!settings.biometricEnabled) return false;
    if (!await biometric.authenticate(text)) return false;
    await _resetFailures();
    _unlock();
    return !locked;
  }

  /// Bật khoá với PIN mới (hoặc đổi PIN).
  Future<void> setPin(String pin) async {
    await storage.write(SecretKeys.pinVerifier, await crypto.createVerifier(pin));
    await _resetFailures();
    _enabled = true;
    notifyListeners();
  }

  /// Tắt khoá. Giao diện chỉ gọi sau khi [checkPin] chấp nhận PIN hiện tại.
  Future<void> disable() async {
    await storage.delete(SecretKeys.pinVerifier);
    await _resetFailures();
    await settings.setBiometricEnabled(false);
    _enabled = false;
    _locked = false;
    notifyListeners();
  }

  Future<void> _resetFailures() async {
    await storage.delete(SecretKeys.pinFailures);
    await storage.delete(SecretKeys.pinLockedUntil);
  }

  void _unlock() {
    // Xác thực xong sau khi cửa sổ đã ẩn xuống khay ⇒ vẫn khoá.
    if (!_locked || !_windowVisible) return;
    _locked = false;
    notifyListeners();
  }
}
