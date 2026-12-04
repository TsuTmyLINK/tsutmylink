import 'dart:async';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/paging.dart';
import '../ui/theme/app_theme.dart';

/// Cài đặt không bí mật (giao diện, ngôn ngữ, sinh trắc). Lưu bằng SharedPreferences.
///
/// Việc BẬT khoá app KHÔNG nằm ở đây: nguồn sự thật là bộ kiểm PIN trong kho bí mật (xoá tệp cài đặt thường không
/// tắt được khoá - ADR-0006 mục 4).
class SettingsStore extends ChangeNotifier {
  SettingsStore(this._prefs)
    : _theme = ThemeChoice.parse(_prefs.getString(_kTheme)),
      _localeCode = _prefs.getString(_kLocale),
      _biometricEnabled = _prefs.getBool(_kBiometric) ?? false,
      _remindersEnabled = _prefs.getBool(_kReminders) ?? false,
      _reminderLeadDays = _pick(_prefs.getInt(_kReminderLead), reminderLeadChoices, 3),
      _reminderHour = _pick(_prefs.getInt(_kReminderHour), reminderHourChoices, 8),
      _monitorIntervalMin = _pick(_prefs.getInt(_kMonitorInterval), monitorIntervalChoices, 30),
      _monitorSlowMs = _pick(_prefs.getInt(_kMonitorSlow), monitorSlowChoices, 3000),
      _monitorAllowMetered = _prefs.getBool(_kMonitorMetered) ?? false;

  static const _kTheme = 'theme';
  static const _kLocale = 'locale';
  static const _kBiometric = 'app_lock_biometric';
  static const _kReminders = 'reminders.enabled';
  static const _kReminderLead = 'reminders.lead_days';
  static const _kReminderHour = 'reminders.hour';
  // Khoá đọc cả từ tác vụ nền Android (isolate riêng) - đổi tên phải đổi cả `monitor_background.dart`.
  static const _kMonitorInterval = 'monitor.interval_min';
  static const _kMonitorSlow = 'monitor.slow_ms';
  static const _kMonitorMetered = 'monitor.allow_metered';
  static const _kLinkNetwork = 'link.network_explained';
  static const _kLinkCamera = 'link.camera_explained';
  static const _kResumeTab = 'update.resume_tab';

  /// Chu kỳ giám sát (phút) - khớp `INTERVAL_CHOICES_MIN` của lõi; WorkManager không chạy dưới 15 phút.
  static const monitorIntervalChoices = [15, 30, 60, 180];

  /// Ngưỡng "chậm" (ms).
  static const monitorSlowChoices = [1000, 2000, 3000, 5000, 10000];

  static int readMonitorInterval(SharedPreferences p) => _pick(p.getInt(_kMonitorInterval), monitorIntervalChoices, 30);
  static int readMonitorSlow(SharedPreferences p) => _pick(p.getInt(_kMonitorSlow), monitorSlowChoices, 3000);

  /// Nhắc trước hạn bao nhiêu ngày.
  static const reminderLeadChoices = [1, 2, 3, 5, 7];

  /// Giờ nhắc trong ngày (giờ địa phương).
  static const reminderHourChoices = [7, 8, 9, 13, 14, 16];

  static int _pick(int? v, List<int> allowed, int fallback) => allowed.contains(v) ? v! : fallback;
  // Tiền tố khoá theo DATA_TABLE.md mục 5 (hệ đã đổi tên tsudev → tsumind, D-18).
  static const _kPageSize = 'tsumind.pagesize.';
  static const _kHiddenColumns = 'tsumind.columns.hidden.';
  static const supportedLocales = [Locale('vi'), Locale('en')];

  final SharedPreferences _prefs;
  ThemeChoice _theme;
  String? _localeCode;
  bool _biometricEnabled;
  bool _remindersEnabled;
  int _reminderLeadDays;
  int _reminderHour;
  int _monitorIntervalMin;
  int _monitorSlowMs;
  bool _monitorAllowMetered;

  /// Thẻ đang mở của khung chính (không lưu thường xuyên - chỉ ghi khi sắp cập nhật, [saveResumeTab]).
  int shellTab = 0;

  /// Lưu màn hình đang mở trước khi chạy bộ cài (`APP_INTEGRITY.md` mục 2.7 bước 4).
  Future<void> saveResumeTab() => _prefs.setInt(_kResumeTab, shellTab);

  /// Màn hình đã lưu trước khi cập nhật - đọc một lần rồi xoá.
  int? takeResumeTab() {
    final v = _prefs.getInt(_kResumeTab);
    if (v != null) unawaited(_prefs.remove(_kResumeTab));
    return v;
  }

  int get monitorIntervalMin => _monitorIntervalMin;
  int get monitorSlowMs => _monitorSlowMs;

  /// Android: cho chạy trên dữ liệu di động (mặc định chỉ Wi-Fi - ADR-0007 mục 2).
  bool get monitorAllowMetered => _monitorAllowMetered;

  Future<void> setMonitorIntervalMin(int v) async {
    if (!monitorIntervalChoices.contains(v)) return;
    _monitorIntervalMin = v;
    notifyListeners();
    await _prefs.setInt(_kMonitorInterval, v);
  }

  Future<void> setMonitorSlowMs(int v) async {
    if (!monitorSlowChoices.contains(v)) return;
    _monitorSlowMs = v;
    notifyListeners();
    await _prefs.setInt(_kMonitorSlow, v);
  }

  /// Đã giải thích quyền mạng nội bộ/tường lửa (Windows) trước lần đầu mở cổng đồng bộ.
  bool get linkNetworkExplained => _prefs.getBool(_kLinkNetwork) ?? false;
  Future<void> setLinkNetworkExplained() => _prefs.setBool(_kLinkNetwork, true);

  /// Đã giải thích quyền camera trước lần đầu quét mã QR ghép đôi (Android).
  bool get linkCameraExplained => _prefs.getBool(_kLinkCamera) ?? false;
  Future<void> setLinkCameraExplained() => _prefs.setBool(_kLinkCamera, true);

  Future<void> setMonitorAllowMetered(bool v) async {
    _monitorAllowMetered = v;
    notifyListeners();
    await _prefs.setBool(_kMonitorMetered, v);
  }

  ThemeChoice get theme => _theme;

  /// `null` = theo hệ thống.
  Locale? get locale => _localeCode == null ? null : Locale(_localeCode!);
  bool get biometricEnabled => _biometricEnabled;

  /// Nhắc việc bằng thông báo hệ điều hành. Mặc định TẮT: bật ⇒ giải thích rồi mới xin quyền thông báo.
  bool get remindersEnabled => _remindersEnabled;
  int get reminderLeadDays => _reminderLeadDays;
  int get reminderHour => _reminderHour;

  Future<void> setRemindersEnabled(bool v) async {
    _remindersEnabled = v;
    notifyListeners();
    await _prefs.setBool(_kReminders, v);
  }

  Future<void> setReminderLeadDays(int v) async {
    if (!reminderLeadChoices.contains(v)) return;
    _reminderLeadDays = v;
    notifyListeners();
    await _prefs.setInt(_kReminderLead, v);
  }

  Future<void> setReminderHour(int v) async {
    if (!reminderHourChoices.contains(v)) return;
    _reminderHour = v;
    notifyListeners();
    await _prefs.setInt(_kReminderHour, v);
  }

  Future<void> setTheme(ThemeChoice v) async {
    _theme = v;
    notifyListeners();
    await _prefs.setString(_kTheme, v.name);
  }

  Future<void> setLocale(Locale? v) async {
    _localeCode = v?.languageCode;
    notifyListeners();
    if (v == null) {
      await _prefs.remove(_kLocale);
    } else {
      await _prefs.setString(_kLocale, v.languageCode);
    }
  }

  /// Cỡ trang đã nhớ của bảng `tableId` (`DATA_TABLE.md` mục 5: khoá theo TỪNG bảng, giá trị lạ ⇒ `10`).
  int pageSize(String tableId) {
    final v = _prefs.getInt('$_kPageSize$tableId');
    return pageSizes.contains(v) ? v! : pageSizes.first;
  }

  Future<void> setPageSize(String tableId, int size) async {
    if (!pageSizes.contains(size)) return;
    await _prefs.setInt('$_kPageSize$tableId', size);
  }

  /// Cột đang ẩn của bảng `tableId` (tiện nghi hiển thị cục bộ, không đồng bộ).
  bool hasHiddenColumns(String tableId) => _prefs.containsKey('$_kHiddenColumns$tableId');

  Set<String> hiddenColumns(String tableId) => {...?_prefs.getStringList('$_kHiddenColumns$tableId')};

  Future<void> setHiddenColumns(String tableId, Set<String> columns) async {
    await _prefs.setStringList('$_kHiddenColumns$tableId', columns.toList()..sort());
  }

  Future<void> setBiometricEnabled(bool v) async {
    _biometricEnabled = v;
    notifyListeners();
    await _prefs.setBool(_kBiometric, v);
  }
}
