import 'dart:async';

import 'package:flutter/foundation.dart' show defaultTargetPlatform;
// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:shared_preferences_platform_interface/shared_preferences_platform_interface.dart';
import 'package:shared_preferences_platform_interface/types.dart';

import '../data/paging.dart';
import '../ui/theme/app_theme.dart';

/// Cài đặt không bí mật (giao diện, sinh trắc). Lưu bằng SharedPreferences.
///
/// Việc BẬT khoá app KHÔNG nằm ở đây: nguồn sự thật là bộ kiểm PIN trong kho bí mật (xoá tệp cài đặt thường không
/// tắt được khoá - ADR-0006 mục 4).
class SettingsStore extends ChangeNotifier {
  SettingsStore(this._prefs)
    : _theme = ThemeChoice.parse(_prefs.getString(_kTheme)),
      _biometricEnabled = _prefs.getBool(_kBiometric) ?? false,
      _remindersEnabled = _prefs.getBool(_kReminders) ?? false,
      _reminderMilestones = _readMilestones(_prefs),
      _reminderNoDue = _prefs.getBool(_kReminderNoDue) ?? true,
      _reminderHour = _pick(_prefs.getInt(_kReminderHour), reminderHourChoices, 8),
      _monitorIntervalMin = _pick(_prefs.getInt(_kMonitorInterval), monitorIntervalChoices, 30),
      _monitorSlowMs = _pick(_prefs.getInt(_kMonitorSlow), monitorSlowChoices, 3000),
      _monitorAllowMetered = _prefs.getBool(_kMonitorMetered) ?? false;

  static const _kTheme = 'theme';
  static const _kBiometric = 'app_lock_biometric';
  static const _kReminders = 'reminders.enabled';
  // Khoá cũ (trước GV2): một số "nhắc trước N ngày" - chỉ đọc để chuyển sang mốc nhắc, không ghi nữa.
  static const _kReminderLead = 'reminders.lead_days';
  static const _kReminderMilestones = 'reminders.milestones';
  static const _kReminderNoDue = 'reminders.no_due';
  static const _kReminderHour = 'reminders.hour';
  // Khoá đọc cả từ tác vụ nền Android (isolate riêng) - đổi tên phải đổi cả `monitor_background.dart`.
  static const _kMonitorInterval = 'monitor.interval_min';
  static const _kMonitorSlow = 'monitor.slow_ms';
  static const _kMonitorMetered = 'monitor.allow_metered';
  static const _kLinkNetwork = 'link.network_explained';
  static const _kLinkCamera = 'link.camera_explained';
  static const _kResumeTab = 'update.resume_tab';
  static const _kUnitMode = 'unit.mode_on';
  static const _kUnitAlerts = 'unit.alerts.v1';
  static const _kUnitAutostart = 'unit.autostart';
  static const _kUnitRevokedUnread = 'unit.revoked_unread';
  static const _kUnitRevokedUnsent = 'unit.revoked_unsent';
  static const _kDirectoryVerified = 'directory.last_verified_ms';
  static const _kUnitTrayExplained = 'unit.tray_explained';

  /// Chu kỳ giám sát (phút) - khớp `INTERVAL_CHOICES_MIN` của lõi; WorkManager không chạy dưới 15 phút.
  static const monitorIntervalChoices = [15, 30, 60, 180];

  /// Ngưỡng "chậm" (ms).
  static const monitorSlowChoices = [1000, 2000, 3000, 5000, 10000];

  static int readMonitorInterval(SharedPreferences p) => _pick(p.getInt(_kMonitorInterval), monitorIntervalChoices, 30);
  static int readMonitorSlow(SharedPreferences p) => _pick(p.getInt(_kMonitorSlow), monitorSlowChoices, 3000);

  /// Mốc nhắc chọn được: số ngày trước hạn (`0` = đúng ngày hạn). Thứ tự hiển thị: xa ⇒ gần.
  static const reminderMilestoneChoices = [7, 5, 3, 2, 1, 0];

  /// Mốc mặc định (PLAN GV2): 3 ngày, 1 ngày, đúng hạn.
  static const reminderMilestoneDefault = {3, 1, 0};

  /// Mốc đã lưu; chưa lưu mà còn khoá cũ `lead_days` (1/2/3/5/7) ⇒ giữ mốc xa nhất người dùng đã chọn + 1 ngày + đúng
  /// hạn. Giá trị lạ bị bỏ; danh sách rỗng hợp lệ (chỉ nhắc quá hạn).
  static Set<int> _readMilestones(SharedPreferences p) {
    final saved = p.getStringList(_kReminderMilestones);
    if (saved != null) {
      return {for (final x in saved) ?int.tryParse(x)}.where(reminderMilestoneChoices.contains).toSet();
    }
    final lead = p.getInt(_kReminderLead);
    if (lead != null && const [1, 2, 3, 5, 7].contains(lead)) return {lead, 1, 0};
    return {...reminderMilestoneDefault};
  }

  /// Giờ nhắc trong ngày (giờ địa phương).
  static const reminderHourChoices = [7, 8, 9, 13, 14, 16];

  static int _pick(int? v, List<int> allowed, int fallback) => allowed.contains(v) ? v! : fallback;
  // Tiền tố khoá theo DATA_TABLE.md mục 5 (D-18).
  static const _kPageSize = 'tsumind.pagesize.';
  static const _kHiddenColumns = 'tsumind.columns.hidden.';

  /// Sản phẩm chỉ tiếng Việt (ADR-0021 bộ quy ước): không dò ngôn ngữ hệ thống, không mục chọn ngôn ngữ. Lựa chọn
  /// `locale` cũ (vd. `en`) còn trong SharedPreferences bị bỏ qua - không lỗi, không hỏi lại.
  static const appLocale = Locale('vi');
  static const supportedLocales = [appLocale];

  final SharedPreferences _prefs;
  ThemeChoice _theme;
  bool _biometricEnabled;
  bool _remindersEnabled;
  Set<int> _reminderMilestones;
  bool _reminderNoDue;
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

  /// Đang xem chế độ Đơn vị (công tắc ở đầu thanh điều hướng, TT4 mốc D). Chỉ có nghĩa khi máy đã kích hoạt + xác nhận;
  /// hai chế độ không hiện chung một màn.
  bool get unitModeOn => _prefs.getBool(_kUnitMode) ?? false;
  Future<void> setUnitModeOn(bool v) async {
    if (v == unitModeOn) return;
    await _prefs.setBool(_kUnitMode, v);
    notifyListeners();
  }

  /// Sổ khử trùng lặp thông báo chế độ Đơn vị (TT5 B3): chỉ mã ngẫu nhiên + ngày, không nội dung. Không báo người nghe (đổi liên tục).
  String? get unitAlertLedger => _prefs.getString(_kUnitAlerts);
  Future<void> setUnitAlertLedger(String? v) async {
    if (v == null) {
      await _prefs.remove(_kUnitAlerts);
    } else {
      await _prefs.setString(_kUnitAlerts, v);
    }
  }

  /// Windows, chế độ Đơn vị: mở ẩn ở khay khi đăng nhập (TT5 B3b). Mặc định bật (ADR-0022).
  bool get unitAutostart => _prefs.getBool(_kUnitAutostart) ?? true;
  Future<void> setUnitAutostart(bool v) async {
    await _prefs.setBool(_kUnitAutostart, v);
    notifyListeners();
  }

  /// Đọc thẳng một khoá từ kho: tác vụ nền Android (isolate khác) có thể vừa ghi, mà SharedPreferences giữ bản đệm riêng cho mỗi
  /// isolate. Không dùng `reload()`: nó thay cả bản đệm nên có thể đè giá trị giao diện vừa đặt trong lúc chờ đọc.
  Future<Object?> _readDisk(String key) async {
    const prefix = 'flutter.';
    final all = await SharedPreferencesStorePlatform.instance.getAllWithParameters(
      GetAllParameters(
        filter: PreferencesFilter(prefix: prefix, allowList: {'$prefix$key'}),
      ),
    );
    return all['$prefix$key'];
  }

  /// Android: [unitAlertLedger] mới nhất trong kho, để không kêu lặp hay ghi đè sổ tác vụ nền vừa ghi.
  Future<String?> readUnitAlertLedger() async {
    if (defaultTargetPlatform != TargetPlatform.android) return unitAlertLedger;
    return await _readDisk(_kUnitAlerts) as String?;
  }

  /// Nhận kết quả thu hồi mà tác vụ nền Android đã ghi (chỉ một chiều: cờ bật, chế độ tắt).
  Future<void> syncRevokedFromDisk() async {
    // Cờ được đặt lại (đã báo người dùng) trong lúc chờ đọc ⇒ giá trị vừa đọc đã cũ, bỏ - không báo hai lần.
    final version = _revokedVersion;
    if (await _readDisk(_kUnitRevokedUnread) != true) return;
    final unsent = await _readDisk(_kUnitRevokedUnsent);
    if (unitRevokedUnread || version != _revokedVersion) return;
    await _prefs.setInt(_kUnitRevokedUnsent, unsent is int ? unsent : 0);
    await _prefs.setBool(_kUnitRevokedUnread, true);
    await _prefs.setBool(_kUnitMode, false);
    notifyListeners();
  }

  /// Bị thu hồi khỏi đơn vị mà chưa báo được người dùng (cửa sổ ẩn, app khoá, app đóng).
  bool get unitRevokedUnread => _prefs.getBool(_kUnitRevokedUnread) ?? false;

  /// Số thao tác, tệp chưa gửi đã mất theo lần thu hồi đó (đi cùng [unitRevokedUnread]).
  int get unitRevokedUnsent => _prefs.getInt(_kUnitRevokedUnsent) ?? 0;
  int _revokedVersion = 0;

  /// Lượt nền và giao diện cùng gặp một lần thu hồi ⇒ bên không đọc được hàng đợi không đè số lớn hơn đang chờ báo.
  Future<void> setUnitRevokedUnread(bool v, {int unsent = 0}) async {
    _revokedVersion++;
    if (v) {
      final android = defaultTargetPlatform == TargetPlatform.android;
      Object? unread = unitRevokedUnread;
      Object? waiting = unitRevokedUnsent;
      // Đọc kho lỗi ⇒ dùng số trong bộ nhớ: không được bỏ lỡ việc ghi cờ, người dùng phải được báo.
      if (android) {
        try {
          (unread, waiting) = (await _readDisk(_kUnitRevokedUnread), await _readDisk(_kUnitRevokedUnsent));
        } on Exception {
          // Giữ hai giá trị trên.
        }
      }
      if (unread == true && waiting is int && waiting > unsent) unsent = waiting;
    }
    await Future.wait([_prefs.setInt(_kUnitRevokedUnsent, unsent), _prefs.setBool(_kUnitRevokedUnread, v)]);
  }

  /// Đã báo một lần rằng đóng cửa sổ chỉ thu app xuống khay.
  bool get unitTrayExplained => _prefs.getBool(_kUnitTrayExplained) ?? false;
  Future<void> setUnitTrayExplained() => _prefs.setBool(_kUnitTrayExplained, true);

  /// Lần cuối kiểm được bản phát Danh bạ hệ thống (để cảnh báo khi lâu không kiểm được).
  DateTime? get directoryLastVerified {
    final ms = _prefs.getInt(_kDirectoryVerified);
    return ms == null ? null : DateTime.fromMillisecondsSinceEpoch(ms);
  }

  Future<void> setDirectoryLastVerified(DateTime at) => _prefs.setInt(_kDirectoryVerified, at.millisecondsSinceEpoch);

  /// Đã giải thích quyền camera trước lần đầu quét mã QR ghép đôi (Android).
  bool get linkCameraExplained => _prefs.getBool(_kLinkCamera) ?? false;
  Future<void> setLinkCameraExplained() => _prefs.setBool(_kLinkCamera, true);

  Future<void> setMonitorAllowMetered(bool v) async {
    _monitorAllowMetered = v;
    notifyListeners();
    await _prefs.setBool(_kMonitorMetered, v);
  }

  ThemeChoice get theme => _theme;

  bool get biometricEnabled => _biometricEnabled;

  /// Nhắc việc bằng thông báo hệ điều hành. Mặc định TẮT: bật ⇒ giải thích rồi mới xin quyền thông báo.
  bool get remindersEnabled => _remindersEnabled;

  /// Mốc nhắc trước hạn (ngày; `0` = đúng hạn). Văn bản quá hạn luôn được nhắc hằng ngày.
  Set<int> get reminderMilestones => Set.unmodifiable(_reminderMilestones);

  /// Nhắc số văn bản còn mở chưa có hạn (thứ Hai hằng tuần).
  bool get reminderNoDue => _reminderNoDue;
  int get reminderHour => _reminderHour;

  Future<void> setRemindersEnabled(bool v) async {
    _remindersEnabled = v;
    notifyListeners();
    await _prefs.setBool(_kReminders, v);
  }

  Future<void> setReminderMilestone(int days, {required bool on}) async {
    if (!reminderMilestoneChoices.contains(days)) return;
    final next = {..._reminderMilestones};
    on ? next.add(days) : next.remove(days);
    if (next.length == _reminderMilestones.length) return;
    _reminderMilestones = next;
    notifyListeners();
    await _prefs.setStringList(_kReminderMilestones, [for (final d in next.toList()..sort()) '$d']);
  }

  Future<void> setReminderNoDue(bool v) async {
    _reminderNoDue = v;
    notifyListeners();
    await _prefs.setBool(_kReminderNoDue, v);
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
