import 'dart:async';
import 'dart:ui' show PlatformDispatcher;

import 'package:flutter/widgets.dart';

import '../../l10n/app_localizations.dart';
import '../data/directory_repository.dart';
import 'reminders.dart';
import 'settings_store.dart';

/// Payload khi bấm thông báo giám sát ⇒ mở trang Tổng quan (luồng bấm thông báo do [ReminderScheduler] nghe - luồng
/// của plugin chỉ cho một người nghe).
const monitorPayloadDashboard = 'dashboard';

/// Mã thông báo giám sát: một ô cho tình trạng + một ô cho chứng thư mỗi hệ thống (thông báo mới thay thông báo cũ
/// của cùng hệ thống, không chất đống). Dải riêng, không đụng dải nhắc việc (7100-7113).
const monitorStateIdBase = 7300;
const monitorCertIdBase = 7900;
const _monitorIdSlots = 500;

/// Hẹn giờ trong app (máy tính): mỗi nhịp hỏi lõi hệ thống nào tới lượt - lõi tự giữ chu kỳ + độ rải.
const monitorTick = Duration(minutes: 5);

/// FNV-1a 32 bit - ổn định giữa các lần chạy và giữa isolate (khác `String.hashCode`).
int _stableHash(String s) {
  var h = 0x811c9dc5;
  for (final c in s.codeUnits) {
    h = ((h ^ c) * 0x01000193) & 0xffffffff;
  }
  return h;
}

int monitorNoticeId(String systemId, MonitorEventKind kind) =>
    (kind == MonitorEventKind.certExpiring ? monitorCertIdBase : monitorStateIdBase) +
    _stableHash(systemId) % _monitorIdSlots;

/// Nội dung đã dịch của một sự kiện. Chỉ tên hệ thống + số đo - không URL, không dữ liệu văn bản (THREAT_MODEL T20).
@immutable
final class MonitorNotice {
  const MonitorNotice({required this.id, required this.title, required this.body});
  final int id;
  final String title;
  final String body;

  @override
  bool operator ==(Object other) =>
      other is MonitorNotice && other.id == id && other.title == title && other.body == body;

  @override
  int get hashCode => Object.hash(id, title, body);

  @override
  String toString() => 'MonitorNotice($id, $title, $body)';
}

/// Ngày `dd/MM/yyyy` (vi) hoặc `yyyy-MM-dd` (en) - không cần dữ liệu ngôn ngữ của intl (chạy được ở tác vụ nền).
String _day(AppLocalizations l, int ms) {
  final d = DateTime.fromMillisecondsSinceEpoch(ms);
  String two(int n) => n.toString().padLeft(2, '0');
  return l.localeName.startsWith('vi')
      ? '${two(d.day)}/${two(d.month)}/${d.year}'
      : '${d.year}-${two(d.month)}-${two(d.day)}';
}

MonitorNotice describeMonitorEvent(AppLocalizations l, MonitorEvent e) {
  final id = monitorNoticeId(e.systemId, e.kind);
  final name = e.name.isEmpty ? '?' : e.name;
  final latency = l.monitorBodyLatency(e.probe.latencyMs);
  return switch (e.kind) {
    MonitorEventKind.down => MonitorNotice(id: id, title: l.monitorDownTitle(name), body: l.monitorBodyDown),
    MonitorEventKind.recovered => MonitorNotice(id: id, title: l.monitorRecoveredTitle(name), body: latency),
    MonitorEventKind.slow => MonitorNotice(id: id, title: l.monitorSlowTitle(name), body: latency),
    MonitorEventKind.certExpiring => MonitorNotice(
      id: id,
      title: l.monitorCertTitle(name),
      body: l.monitorBodyCert(_day(l, e.probe.certExpiresMs ?? e.probe.checkedMs)),
    ),
  };
}

/// Hiện thông báo cho các sự kiện (dùng chung cho hẹn giờ trong app và tác vụ nền Android).
Future<void> notifyMonitorEvents(ReminderNotifier notifier, AppLocalizations l, List<MonitorEvent> events) async {
  if (events.isEmpty || !notifier.supported || !await notifier.permitted()) return;
  for (final e in events) {
    final n = describeMonitorEvent(l, e);
    await notifier.show(n.id, n.title, n.body, payload: monitorPayloadDashboard);
  }
}

/// Lịch nền của hệ điều hành (Android: WorkManager). Máy tính: [osScheduled] = false, app tự hẹn giờ khi đang mở.
abstract interface class MonitorBackground {
  bool get osScheduled;

  /// Lập (hoặc cập nhật) lịch định kỳ. [allowMetered] = false ⇒ chỉ chạy trên mạng không tính phí (Wi-Fi).
  Future<void> schedule({required int intervalMin, required bool allowMetered});

  /// Huỷ lịch (tắt công tắc tổng ⇒ huỷ ngay - ADR-0007 mục 2 điều 3).
  Future<void> cancel();
}

/// Máy tính: không có lịch nền của hệ điều hành (không dịch vụ, không tự khởi động cùng máy).
final class InAppMonitorBackground implements MonitorBackground {
  const InAppMonitorBackground();
  @override
  bool get osScheduled => false;
  @override
  Future<void> schedule({required int intervalMin, required bool allowMetered}) async {}
  @override
  Future<void> cancel() async {}
}

/// Giữ lịch giám sát khớp công tắc tổng + cài đặt. Nguồn sự thật của công tắc tổng là kho (lõi): tắt ở đây thì lõi
/// cũng không gửi gì dù lịch nền còn sót một lượt.
class MonitorScheduler extends ChangeNotifier {
  MonitorScheduler({
    required this.repository,
    required this.settings,
    required this.notifier,
    required this.background,
    required this.changes,
    this.tick = monitorTick,
  });

  final DirectoryRepository repository;
  final SettingsStore settings;
  final ReminderNotifier notifier;
  final MonitorBackground background;

  /// Báo trang Tổng quan/Danh bạ tải lại sau lượt kiểm có kết quả.
  final DirectoryChangesLike changes;
  final Duration tick;

  bool _enabled = false;
  bool _attached = false;
  bool _running = false;
  Timer? _timer;
  Object? _lastError;
  DateTime? _lastRun;

  bool get enabled => _enabled;
  Object? get lastError => _lastError;
  DateTime? get lastRun => _lastRun;

  Future<void> attach() async {
    if (_attached) return;
    _attached = true;
    settings.addListener(_onSettings);
    try {
      _enabled = await repository.monitorEnabled();
    } on Object catch (e) {
      _lastError = e;
    }
    notifyListeners();
    await _apply(runNow: true);
  }

  int _interval = 0;
  int _slow = 0;
  bool _metered = false;

  void _onSettings() {
    final changed =
        settings.monitorIntervalMin != _interval ||
        settings.monitorSlowMs != _slow ||
        settings.monitorAllowMetered != _metered;
    if (changed) unawaited(_apply(runNow: false));
  }

  /// Bật/tắt công tắc tổng (giao diện đã giải thích + xin quyền thông báo trước khi bật).
  Future<void> setEnabled(bool on) async {
    await repository.setMonitorEnabled(on);
    _enabled = on;
    notifyListeners();
    await _apply(runNow: on);
  }

  Future<void> _apply({required bool runNow}) async {
    _interval = settings.monitorIntervalMin;
    _slow = settings.monitorSlowMs;
    _metered = settings.monitorAllowMetered;
    _timer?.cancel();
    _timer = null;
    try {
      if (!_enabled) {
        await background.cancel();
        return;
      }
      if (background.osScheduled) {
        await background.schedule(intervalMin: _interval, allowMetered: _metered);
        return;
      }
      _timer = Timer.periodic(tick, (_) => unawaited(runDue()));
      if (runNow) await runDue();
    } on Object catch (e) {
      _lastError = e;
      notifyListeners();
    }
  }

  /// Một lượt: lõi chọn hệ thống tới hạn, kiểm, ghi, trả sự kiện ⇒ thông báo.
  Future<void> runDue() async {
    if (_running || !_enabled) return;
    _running = true;
    try {
      final r = await repository.runDueChecks(intervalMin: _interval, slowMs: _slow);
      _lastRun = DateTime.now();
      _lastError = null;
      await notifyMonitorEvents(notifier, _localizations(), r.events);
      if (r.checked > 0) changes.bump();
      notifyListeners();
    } on Object catch (e) {
      _lastError = e;
      notifyListeners();
    } finally {
      _running = false;
    }
  }

  AppLocalizations _localizations() => lookupAppLocalizations(settings.locale ?? systemLocale());

  @override
  void dispose() {
    _timer?.cancel();
    if (_attached) settings.removeListener(_onSettings);
    super.dispose();
  }
}

/// Bộ đếm thay đổi (giao diện `DirectoryChanges` của `app_scope.dart` - tách để dịch vụ không phụ thuộc cây widget).
abstract interface class DirectoryChangesLike {
  void bump();
}

Locale systemLocale() =>
    PlatformDispatcher.instance.locale.languageCode == 'vi' ? const Locale('vi') : const Locale('en');
