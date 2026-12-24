import 'dart:async';

import 'package:flutter/foundation.dart' show listEquals;
import 'package:flutter/widgets.dart';

import '../../l10n/app_localizations.dart';
import '../data/document_repository.dart';
import 'monitor_service.dart' show monitorPayloadDashboard;
import 'settings_store.dart';

/// Số ngày tới (gồm hôm nay) được lập sẵn thông báo. Mỗi lần mở app/đổi dữ liệu lập lại toàn bộ cửa sổ này.
const reminderHorizonDays = 14;

/// Mã thông báo của ô ngày thứ `k` là `reminderIdBase + k` - cố định để huỷ đúng lịch cũ mà không cần đọc danh sách
/// chờ của hệ điều hành (Windows/Android trả về khác nhau).
const reminderIdBase = 7100;

/// Mọi mã thông báo nhắc việc có thể đã lập.
Iterable<int> get reminderSlotIds => Iterable.generate(reminderHorizonDays, (k) => reminderIdBase + k);

/// Payload khi bấm thông báo ⇒ mở Sổ văn bản.
const reminderPayloadDocuments = 'documents';

/// Một thông báo nhắc gộp theo ngày. CHỈ chứa số đếm - không trích yếu, số ký hiệu hay người xử lý: thông báo hiện cả
/// trên màn khoá máy và trong trung tâm thông báo, ngoài vòng khoá app (THREAT_MODEL T20).
@immutable
final class PlannedReminder {
  const PlannedReminder({
    required this.id,
    required this.at,
    required this.overdue,
    required this.dueToday,
    this.ahead = const [],
    this.noDue = 0,
  });

  final int id;

  /// Giờ địa phương sẽ hiện.
  final DateTime at;
  final int overdue;

  /// Tới hạn đúng ngày này (chỉ đếm khi mốc `0` - đúng hạn - được chọn).
  final int dueToday;

  /// `(số ngày tới hạn, số văn bản)` theo từng mốc > 0, mốc gần trước; chỉ mốc có văn bản.
  final List<(int, int)> ahead;

  /// Văn bản còn mở chưa có hạn (chỉ ngày nhắc hằng tuần).
  final int noDue;

  @override
  bool operator ==(Object other) =>
      other is PlannedReminder &&
      other.id == id &&
      other.at == at &&
      other.overdue == overdue &&
      other.dueToday == dueToday &&
      listEquals(other.ahead, ahead) &&
      other.noDue == noDue;

  @override
  int get hashCode => Object.hash(id, at, overdue, dueToday, Object.hashAll(ahead), noDue);

  @override
  String toString() =>
      'PlannedReminder($id, $at, quá hạn $overdue, hôm nay $dueToday, trước hạn $ahead, chưa có hạn $noDue)';
}

/// Ngày trong tuần nhắc văn bản chưa có hạn - đầu tuần làm việc.
const reminderNoDueWeekday = DateTime.monday;

/// Lập lịch thuần (không I/O) cho [reminderHorizonDays] ngày tới.
///
/// - [overdueBeforeToday]: số văn bản còn mở đã quá hạn tính tới hôm nay.
/// - [openDueDates]: hạn (`YYYY-MM-DD`) của các văn bản còn mở có hạn từ hôm nay trở đi (ít nhất tới hết cửa sổ + mốc
///   xa nhất).
/// - [milestones]: mốc nhắc (ngày trước hạn; `0` = đúng hạn). Ngày `D` nhắc văn bản hạn đúng `D + m` với mỗi mốc `m`
///   - nhắc đúng các mốc, không nhắc dồn mỗi ngày.
/// - Văn bản quá hạn: nhắc mỗi ngày (không phụ thuộc mốc).
/// - [noDueCount]: văn bản còn mở chưa có hạn - nhắc vào [reminderNoDueWeekday]; `0` ⇒ không nhắc.
/// - Giờ nhắc hôm nay đã qua ⇒ bỏ ô hôm nay (người dùng đang ở trong app, thấy ngay trên bảng).
List<PlannedReminder> planReminders({
  required DateTime now,
  required int overdueBeforeToday,
  required Iterable<String> openDueDates,
  required Set<int> milestones,
  required int hour,
  int noDueCount = 0,
}) {
  final today = DateTime(now.year, now.month, now.day);
  // Đếm theo độ lệch ngày so với hôm nay; hạn sai định dạng hoặc trước hôm nay bị bỏ (đã tính trong quá hạn).
  final byOffset = <int, int>{};
  for (final s in openDueDates) {
    final d = parseCivilDate(s);
    if (d == null) continue;
    final k = _daysBetween(today, d);
    if (k < 0) continue;
    byOffset[k] = (byOffset[k] ?? 0) + 1;
  }
  int countIn(int from, int to) {
    var n = 0;
    for (var k = from; k <= to; k++) {
      n += byOffset[k] ?? 0;
    }
    return n;
  }

  final ahead = [
    for (final m in milestones)
      if (m > 0) m,
  ]..sort();
  final out = <PlannedReminder>[];
  for (var k = 0; k < reminderHorizonDays; k++) {
    // Dựng theo lịch (không cộng Duration) để không lệch giờ khi có giờ mùa hè.
    final at = DateTime(today.year, today.month, today.day + k, hour);
    if (!at.isAfter(now)) continue;
    final overdue = overdueBeforeToday + countIn(0, k - 1);
    final dueToday = milestones.contains(0) ? byOffset[k] ?? 0 : 0;
    final soon = [
      for (final m in ahead)
        if ((byOffset[k + m] ?? 0) > 0) (m, byOffset[k + m]!),
    ];
    final noDue = at.weekday == reminderNoDueWeekday ? noDueCount : 0;
    if (overdue == 0 && dueToday == 0 && soon.isEmpty && noDue == 0) continue;
    out.add(
      PlannedReminder(id: reminderIdBase + k, at: at, overdue: overdue, dueToday: dueToday, ahead: soon, noDue: noDue),
    );
  }
  return out;
}

int _daysBetween(DateTime a, DateTime b) =>
    DateTime.utc(b.year, b.month, b.day).difference(DateTime.utc(a.year, a.month, a.day)).inDays;

/// Nội dung đã dịch, sẵn sàng giao cho hệ điều hành.
@immutable
final class ReminderNotice {
  const ReminderNotice({
    required this.id,
    required this.at,
    required this.title,
    required this.body,
    this.payload = reminderPayloadDocuments,
  });
  final int id;
  final DateTime at;
  final String title;
  final String body;

  /// Bấm thông báo ⇒ phát payload này qua [ReminderNotifier.taps].
  final String payload;
}

/// Kênh thông báo (Android: mỗi kênh người dùng bật/tắt riêng trong Cài đặt hệ thống).
enum NoticeChannel {
  /// Giám sát truy cập (P6).
  monitor,

  /// Nhắc việc theo hạn (P5 Trên máy + nhắc của chế độ Đơn vị).
  reminders,

  /// Đôn đốc của lãnh đạo / trưởng bộ phận (chế độ Đơn vị, TT5).
  nudges,
}

ReminderNotice describeReminder(AppLocalizations l, PlannedReminder r) {
  final parts = [
    if (r.overdue > 0) l.reminderOverdue(r.overdue),
    if (r.dueToday > 0) l.reminderDueToday(r.dueToday),
    for (final (days, n) in r.ahead) l.reminderDueIn(n, days),
    if (r.noDue > 0) l.reminderNoDue(r.noDue),
  ];
  return ReminderNotice(id: r.id, at: r.at, title: l.reminderTitle, body: parts.join(' · '));
}

/// Cầu tới thông báo của hệ điều hành; test thay bằng bản giả.
abstract interface class ReminderNotifier {
  /// Nền tảng có thông báo hẹn giờ không (Linux GĐ2: chưa).
  bool get supported;

  /// Đã được phép hiện thông báo chưa - KHÔNG hỏi người dùng.
  Future<bool> permitted();

  /// Hỏi quyền (Android 13+ hiện hộp thoại hệ thống; Windows luôn được). Chỉ gọi SAU khi app đã giải thích.
  Future<bool> requestPermission();

  /// Hiện ngay một thông báo (giám sát truy cập). Cùng [id] ⇒ thay thông báo cũ.
  Future<void> show(
    int id,
    String title,
    String body, {
    required String payload,
    NoticeChannel channel = NoticeChannel.monitor,
  });

  /// Huỷ mọi mã trong [slots] rồi lập [notices].
  Future<void> replace(Iterable<int> slots, List<ReminderNotice> notices);

  /// Bấm vào thông báo (kể cả thông báo đã mở app từ trạng thái đóng) ⇒ phát payload.
  Stream<String> get taps;
}

/// Tình trạng nhắc việc cho màn Cài đặt.
enum ReminderState {
  /// Chưa bật.
  off,

  /// Nền tảng chưa hỗ trợ.
  unsupported,

  /// Đã bật nhưng hệ điều hành chặn thông báo.
  blocked,

  /// Đang chạy.
  active,

  /// Lập lịch lỗi (xem [ReminderScheduler.lastError]).
  failed,
}

/// Giữ lịch thông báo khớp sổ văn bản: lập lại khi mở app, khi sổ đổi, khi đổi cài đặt, khi app quay lại tiền cảnh
/// (qua ngày mới). Sau khi máy khởi động lại: Windows giữ lịch toast; Android do `ScheduledNotificationBootReceiver`
/// của plugin khôi phục.
class ReminderScheduler extends ChangeNotifier with WidgetsBindingObserver {
  ReminderScheduler({
    required this.documents,
    required this.settings,
    required this.notifier,
    required this.changes,
    required this.now,
    this.onTap,
  });

  final DocumentRepository documents;
  final SettingsStore settings;
  final ReminderNotifier notifier;
  final Listenable changes;

  /// Giờ địa phương hiện tại (test cố định).
  final DateTime Function() now;

  /// Bấm bất kỳ thông báo nào của app (Windows: cửa sổ có thể đang ẩn ở khay ⇒ hiện lại).
  final VoidCallback? onTap;

  ReminderState _state = ReminderState.off;
  int _scheduled = 0;
  Object? _lastError;
  bool _running = false;
  bool _again = false;
  bool _attached = false;
  StreamSubscription<String>? _taps;

  ReminderState get state => _state;

  /// Số thông báo đang chờ trong [reminderHorizonDays] ngày tới.
  int get scheduledCount => _scheduled;
  Object? get lastError => _lastError;

  /// Bấm thông báo ⇒ màn chính chuyển sang Sổ văn bản.
  final openDocuments = ValueNotifier<int>(0);

  /// Bấm thông báo giám sát truy cập ⇒ màn chính chuyển sang Tổng quan.
  final openDashboard = ValueNotifier<int>(0);

  void attach() {
    if (_attached) return;
    _attached = true;
    changes.addListener(_onChange);
    settings.addListener(_onChange);
    WidgetsBinding.instance.addObserver(this);
    _taps = notifier.taps.listen((p) {
      onTap?.call();
      if (p == reminderPayloadDocuments) openDocuments.value++;
      if (p == monitorPayloadDashboard) openDashboard.value++;
    });
    unawaited(reschedule());
  }

  // Cài đặt đổi vì lý do khác (giao diện, cỡ trang) cũng lập lại - rẻ, và gộp lại nếu đang chạy.
  void _onChange() => unawaited(reschedule());

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) unawaited(reschedule());
  }

  /// Lập lại toàn bộ lịch. Gọi chồng ⇒ chạy thêm đúng một lần sau lượt hiện tại.
  Future<void> reschedule() async {
    if (_running) {
      _again = true;
      return;
    }
    _running = true;
    try {
      do {
        _again = false;
        await _once();
      } while (_again);
    } finally {
      _running = false;
    }
  }

  Future<void> _once() async {
    try {
      if (!notifier.supported) return _set(ReminderState.unsupported, 0);
      if (!settings.remindersEnabled) {
        // Tắt ⇒ huỷ lịch cũ (kể cả lịch còn lại từ lần chạy trước khi tắt lúc app đóng).
        await notifier.replace(reminderSlotIds, const []);
        return _set(ReminderState.off, 0);
      }
      if (!await notifier.permitted()) {
        await notifier.replace(reminderSlotIds, const []);
        return _set(ReminderState.blocked, 0);
      }
      final now = this.now();
      final milestones = settings.reminderMilestones;
      final lead = milestones.fold(0, (a, b) => a > b ? a : b);
      final plan = planReminders(
        now: now,
        overdueBeforeToday: await _overdueCount(now),
        openDueDates: await _openDueDates(now, lead),
        milestones: milestones,
        hour: settings.reminderHour,
        noDueCount: settings.reminderNoDue ? await _noDueCount() : 0,
      );
      final l = lookupAppLocalizations(SettingsStore.appLocale);
      await notifier.replace(reminderSlotIds, [for (final r in plan) describeReminder(l, r)]);
      _lastError = null;
      _set(ReminderState.active, plan.length);
    } on Object catch (e) {
      _lastError = e;
      _set(ReminderState.failed, 0);
    }
  }

  void _set(ReminderState s, int n) {
    if (s == _state && n == _scheduled) return;
    _state = s;
    _scheduled = n;
    notifyListeners();
  }

  static const _open = [DocStatus.new_, DocStatus.inProgress];

  DocumentQuery _query({
    String? overdueOn,
    String? from,
    String? to,
    bool noDue = false,
    int page = 1,
    int size = 10,
  }) => DocumentQuery(
    statuses: _open,
    noDue: noDue,
    overdueOn: overdueOn,
    dueFrom: from,
    dueTo: to,
    sort: DocSort.dueOn,
    descending: false,
    page: page,
    pageSize: size,
  );

  Future<int> _overdueCount(DateTime now) async => (await documents.query(_query(overdueOn: civilDate(now)))).total;

  Future<int> _noDueCount() async => (await documents.query(_query(noDue: true))).total;

  /// Hạn của văn bản còn mở trong [hôm nay, hết cửa sổ + lead]. Phân trang theo trần 200 của lõi.
  Future<List<String>> _openDueDates(DateTime now, int lead) async {
    final from = civilDate(now);
    final to = civilDate(DateTime(now.year, now.month, now.day + reminderHorizonDays - 1 + lead));
    final out = <String>[];
    for (var page = 1; ; page++) {
      final p = await documents.query(_query(from: from, to: to, page: page, size: pageSizes.last));
      out.addAll([for (final d in p.items) ?d.dueOn]);
      if (page >= p.totalPages || p.items.isEmpty) break;
    }
    return out;
  }

  @override
  void dispose() {
    if (_attached) {
      changes.removeListener(_onChange);
      settings.removeListener(_onChange);
      WidgetsBinding.instance.removeObserver(this);
    }
    unawaited(_taps?.cancel());
    openDocuments.dispose();
    openDashboard.dispose();
    super.dispose();
  }
}
