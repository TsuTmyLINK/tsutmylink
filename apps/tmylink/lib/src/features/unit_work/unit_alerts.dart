import 'dart:async';
import 'dart:convert';

import 'package:flutter/widgets.dart';

import '../../../l10n/app_localizations.dart';
import '../../services/reminders.dart';
import '../../services/settings_store.dart';
import 'unit_work_controller.dart' show UnitWorkController;
import 'unit_work_model.dart';

/// Thông báo cục bộ của chế độ Đơn vị (TT5 mốc B3, ADR-0022 mục 2.6, `dong-bo.md` mục 5).
///
/// - **Nội dung CHỈ là số đếm** (như T20): không trích yếu, số ký hiệu, lời nhắn hay tên người - thông báo hiện ngoài vòng khoá app,
///   trên màn khoá máy (Android ẩn bằng `private`, T58) và trong trung tâm thông báo Windows.
/// - **Trực tiếp**: nhắc (`nhac`) của hôm nay và đôn đốc (`don_doc`) gửi cho mình trong 24 giờ chưa xem, lần đầu bản đệm có ⇒ một
///   thông báo gộp mỗi loại.
/// - **Lịch cục bộ dự phòng**: tính sẵn mốc nhắc 14 ngày tới từ bản đệm theo đúng luật của máy chủ (`server/src/nhac.ts`) rồi giao hệ
///   điều hành giữ lịch (Windows toast hẹn giờ, Android AlarmManager không chính xác) - máy mất mạng hoặc app đóng vẫn được nhắc.
/// - **Khử trùng lặp theo mã nhắc** `(văn bản, mốc, ngày)` - đúng khoá duy nhất của máy chủ: ô lịch cục bộ đã tới giờ ⇒ nhắc máy
///   chủ cùng khoá không hiện lại; nhắc máy chủ tới trước ⇒ ô cục bộ bỏ khoá đó.

/// Mã thông báo các ô lịch cục bộ: `unitSlotIdBase + k` (k = ngày thứ k kể từ hôm nay). Khác dải P5 (7100+) của chế độ Trên máy.
const unitSlotIdBase = 7200;
const unitSlotDays = 14;
Iterable<int> get unitSlotIds => Iterable.generate(unitSlotDays, (k) => unitSlotIdBase + k);

/// Thông báo trực tiếp (thay thông báo cũ cùng mã).
const unitReminderNoticeId = 7300;
const unitNudgeNoticeId = 7301;

/// Payload khi bấm ⇒ mở màn chính chế độ Đơn vị.
const unitPayloadHome = 'unit';

/// Đôn đốc cũ hơn chừng này không thông báo nữa (máy để lâu không mở - người dùng sẽ thấy trong thẻ "Nhắc việc").
const unitNudgeNotifyWindow = Duration(hours: 24);

/// Giữ khoá đã thông báo chừng này ngày (như máy chủ giữ nhắc 60 ngày).
const unitLedgerKeepDays = 60;

// ------------------------------------------------------------------ luật mốc (bản Dart của server/src/nhac.ts)

/// Cấu hình nhắc của đơn vị (`don_vi.cau_hinh_nhac`).
@immutable
final class UnitReminderConfig {
  const UnitReminderConfig({
    this.before = const {3, 1},
    this.hour = 7,
    this.minute = 30,
    this.overdue = true,
    this.weekend = const {6, 7},
    this.holidays = const {},
  });

  /// Đọc JSON đã lưu; trường hỏng/thiếu ⇒ mặc định của TRƯỜNG đó (như `docCauHinhNhac`).
  factory UnitReminderConfig.parse(String? raw) {
    const md = UnitReminderConfig();
    Map<String, Object?> o = const {};
    try {
      final x = raw == null ? null : jsonDecode(raw);
      if (x is Map<String, Object?>) o = x;
    } on FormatException {
      // giữ mặc định
    }
    final t = o['truoc_ngay'];
    final before = t is List
        ? {
            for (final n in t)
              if (n == 1 || n == 3) n as int,
          }
        : md.before;
    var hour = md.hour, minute = md.minute;
    final g = o['gio'];
    final m = g is String ? RegExp(r'^([01]\d|2[0-3]):([0-5]\d)$').firstMatch(g) : null;
    if (m != null) {
      hour = int.parse(m[1]!);
      minute = int.parse(m[2]!);
    }
    final n = o['ngay_nghi'];
    final weekend = n is List
        ? {
            for (final d in n)
              if (d is int && d >= 1 && d <= 7) d,
          }
        : md.weekend;
    final l = o['ngay_le'];
    final holidays = l is List
        ? {
            for (final d in l.take(400))
              if (d is String && _isDay(d)) d,
          }
        : md.holidays;
    return UnitReminderConfig(
      before: before,
      hour: hour,
      minute: minute,
      overdue: o['qua_han'] != 'khong',
      weekend: weekend.length >= 7 ? md.weekend : weekend,
      holidays: holidays,
    );
  }

  final Set<int> before;
  final int hour;
  final int minute;
  final bool overdue;

  /// Thứ nghỉ theo ISO (thứ hai = 1 ... chủ nhật = 7).
  final Set<int> weekend;
  final Set<String> holidays;

  bool workday(String day) => !weekend.contains(_weekday(day)) && !holidays.contains(day);

  /// Ngày làm việc gần nhất KHÔNG SAU `day` (lùi tối đa 31 ngày).
  String? workdayOnOrBefore(String day) {
    for (var i = 0; i <= 31; i++) {
      final d = addDays(day, -i);
      if (workday(d)) return d;
    }
    return null;
  }

  /// Mốc của văn bản hạn `due` gửi vào ngày `day` (như `mocHomNay`).
  UnitReminderMark? markOn(String due, String day) {
    if (!_isDay(due) || !workday(day)) return null;
    if (day.compareTo(due) > 0) return overdue ? UnitReminderMark.overdue : null;
    final candidates = [
      (UnitReminderMark.dueToday, due),
      if (before.contains(1)) (UnitReminderMark.oneDay, addDays(due, -1)),
      if (before.contains(3)) (UnitReminderMark.threeDays, addDays(due, -3)),
    ];
    for (final (mark, target) in candidates) {
      if (workdayOnOrBefore(target) == day) return mark;
    }
    return null;
  }

  /// Thời điểm tuyệt đối của giờ nhắc vào ngày `day` (giờ Việt Nam UTC+7, không giờ mùa hè).
  DateTime at(String day) {
    final d = DateTime.parse(day);
    return DateTime.utc(d.year, d.month, d.day, hour, minute).subtract(const Duration(hours: 7));
  }
}

bool _isDay(String s) => RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(s) && DateTime.tryParse(s) != null;

int _weekday(String day) => DateTime.parse('${day}T00:00:00Z').weekday;

String addDays(String day, int n) {
  final d = DateTime.parse('${day}T00:00:00Z').add(Duration(days: n));
  return '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

/// Ngày `YYYY-MM-DD` theo giờ Việt Nam của thời điểm `now`.
String vietnamDay(DateTime now) => _utcDay(now.toUtc().add(const Duration(hours: 7)));

String _utcDay(DateTime u) =>
    '${u.year.toString().padLeft(4, '0')}-${u.month.toString().padLeft(2, '0')}-${u.day.toString().padLeft(2, '0')}';

/// Khoá khử trùng lặp của một lượt nhắc - đúng khoá duy nhất `(van_ban, moc, ngay)` của máy chủ (người nhận luôn là mình).
String unitReminderKey(String doc, UnitReminderMark mark, String day) => 'n|$doc|${mark.code}|$day';

String unitNudgeKey(String id) => 'd|$id';

// ------------------------------------------------------------------ lập kế hoạch (thuần)

/// Một ô lịch cục bộ: các mốc của MÌNH rơi vào ngày `day`, giao hệ điều hành hiện lúc `at`.
@immutable
final class UnitSlot {
  const UnitSlot({required this.id, required this.day, required this.at, required this.counts, required this.keys});

  final int id;
  final String day;
  final DateTime at;
  final Map<UnitReminderMark, int> counts;
  final Set<String> keys;
}

/// Người nhận mốc `mark` của văn bản `d` theo luật máy chủ (`chayNhac`): chủ trì (mọi mốc; chưa có ⇒ trưởng bộ phận chủ trì nhận thay),
/// phối hợp (`dung_han`), trưởng bộ phận chủ trì (`qua_han`).
bool unitReminderFor(UnitDoc d, UnitReminderMark mark, String me, Map<String, UnitPerson> people) {
  final p = people[me];
  final head = d.leadDept != null && p != null && p.role == UnitRole.deptHead && p.dept == d.leadDept && p.active;
  if (d.leadPerson == me) return true;
  if (d.leadPerson == null && head) return true;
  if (mark == UnitReminderMark.dueToday && d.supportPeople.contains(me)) return true;
  return mark == UnitReminderMark.overdue && head;
}

/// Ô lịch cục bộ cho [unitSlotDays] ngày tới (gồm hôm nay nếu chưa qua giờ nhắc). Bỏ khoá đã thông báo ([done]).
List<UnitSlot> planUnitSlots({
  required UnitSnapshot snapshot,
  required UnitReminderConfig config,
  required DateTime now,
  Set<String> done = const {},
}) {
  final me = snapshot.me.id;
  final today = vietnamDay(now);
  final open = [
    for (final d in snapshot.docs)
      if (d.state.open && !d.trashed && d.due != null) d,
  ];
  final out = <UnitSlot>[];
  for (var k = 0; k < unitSlotDays; k++) {
    final day = addDays(today, k);
    final at = config.at(day);
    if (!at.isAfter(now)) continue;
    final counts = <UnitReminderMark, int>{};
    final keys = <String>{};
    for (final d in open) {
      final mark = config.markOn(d.due!, day);
      if (mark == null || !unitReminderFor(d, mark, me, snapshot.people)) continue;
      final key = unitReminderKey(d.id, mark, day);
      if (done.contains(key)) continue;
      keys.add(key);
      counts[mark] = (counts[mark] ?? 0) + 1;
    }
    if (keys.isEmpty) continue;
    out.add(UnitSlot(id: unitSlotIdBase + k, day: day, at: at, counts: counts, keys: keys));
  }
  return out;
}

/// Việc trực tiếp cần thông báo ngay: nhắc máy chủ hôm nay + đôn đốc tới mình trong 24 giờ chưa xem, chưa có trong [done].
({List<UnitReminder> reminders, List<UnitNudge> nudges}) freshUnitAlerts({
  required UnitSnapshot snapshot,
  required DateTime now,
  Set<String> done = const {},
}) {
  final me = snapshot.me.id;
  final today = vietnamDay(now);
  final open = {
    for (final d in snapshot.docs)
      if (d.state.open && !d.trashed) d.id,
  };
  final reminders = [
    for (final r in snapshot.reminders)
      if (r.recipient == me &&
          r.day == today &&
          r.mark != UnitReminderMark.other &&
          (r.mark == UnitReminderMark.summary || open.contains(r.doc)) &&
          !done.contains(unitReminderKey(r.doc, r.mark, r.day)))
        r,
  ];
  final nudges = [
    for (final n in snapshot.nudges)
      if (n.recipient == me &&
          !n.seen &&
          open.contains(n.doc) &&
          n.sentAt != null &&
          now.difference(n.sentAt!) < unitNudgeNotifyWindow &&
          !done.contains(unitNudgeKey(n.id)))
        n,
  ];
  return (reminders: reminders, nudges: nudges);
}

/// Nội dung số đếm theo mốc (gấp trước).
String describeUnitCounts(AppLocalizations l, Map<UnitReminderMark, int> counts) => [
  if ((counts[UnitReminderMark.overdue] ?? 0) > 0) l.reminderOverdue(counts[UnitReminderMark.overdue]!),
  if ((counts[UnitReminderMark.dueToday] ?? 0) > 0) l.reminderDueToday(counts[UnitReminderMark.dueToday]!),
  if ((counts[UnitReminderMark.oneDay] ?? 0) > 0) l.reminderDueIn(counts[UnitReminderMark.oneDay]!, 1),
  if ((counts[UnitReminderMark.threeDays] ?? 0) > 0) l.reminderDueIn(counts[UnitReminderMark.threeDays]!, 3),
  if ((counts[UnitReminderMark.summary] ?? 0) > 0) l.unitNotifySummary,
].join(' · ');

// ------------------------------------------------------------------ sổ khử trùng lặp

/// Nơi giữ sổ (SharedPreferences ở app; chỉ mã ngẫu nhiên + ngày, không nội dung).
abstract interface class UnitAlertStore {
  Future<String?> read();
  Future<void> write(String? value);
}

/// Sổ lưu trong [SettingsStore] (SharedPreferences).
final class SettingsUnitAlertStore implements UnitAlertStore {
  const SettingsUnitAlertStore(this.settings);
  final SettingsStore settings;

  @override
  Future<String?> read() async => settings.unitAlertLedger;

  @override
  Future<void> write(String? value) => settings.setUnitAlertLedger(value);
}

/// Sổ: khoá đã thông báo (⇒ ngày `YYYY-MM-DD` để dọn) và các ô lịch cục bộ đang giao hệ điều hành.
final class UnitAlertLedger {
  UnitAlertLedger({Map<String, String>? done, List<({String day, DateTime at, Set<String> keys})>? slots})
    : done = done ?? {},
      slots = slots ?? [];

  final Map<String, String> done;
  final List<({String day, DateTime at, Set<String> keys})> slots;

  static UnitAlertLedger parse(String? raw) {
    try {
      final j = raw == null ? null : jsonDecode(raw);
      if (j is! Map || j['v'] != 1) return UnitAlertLedger();
      final done = <String, String>{
        for (final e in (j['done'] as Map? ?? const {}).entries)
          if (e.key is String && e.value is String) e.key as String: e.value as String,
      };
      final slots = [
        for (final s in (j['slots'] as List? ?? const []))
          if (s is Map && s['day'] is String && s['at'] is int && s['keys'] is List)
            (
              day: s['day'] as String,
              at: DateTime.fromMillisecondsSinceEpoch(s['at'] as int, isUtc: true),
              keys: {
                for (final k in s['keys'] as List)
                  if (k is String) k,
              },
            ),
      ];
      return UnitAlertLedger(done: done, slots: slots);
    } on Object {
      return UnitAlertLedger();
    }
  }

  String encode() => jsonEncode({
    'v': 1,
    'done': done,
    'slots': [
      for (final s in slots) {'day': s.day, 'at': s.at.millisecondsSinceEpoch, 'keys': s.keys.toList()},
    ],
  });

  /// Ô đã tới giờ ⇒ hệ điều hành đã hiện: khoá của nó coi như đã thông báo.
  void absorbFired(DateTime now) {
    for (final s in slots.where((s) => !s.at.isAfter(now))) {
      for (final k in s.keys) {
        done[k] = s.day;
      }
    }
    slots.removeWhere((s) => !s.at.isAfter(now));
  }

  void prune(DateTime now) {
    final keep = addDays(vietnamDay(now), -unitLedgerKeepDays);
    done.removeWhere((_, day) => day.compareTo(keep) < 0);
  }
}

// ------------------------------------------------------------------ bộ điều phối

/// Giữ thông báo khớp bản đệm chế độ Đơn vị ([UnitWorkController]): chạy lại khi ảnh chụp đổi và khi app quay lại tiền cảnh (qua ngày mới).
class UnitAlerts with WidgetsBindingObserver {
  UnitAlerts({
    required this.source,
    required this.read,
    required this.notifier,
    required this.store,
    required this.localizations,
    required this.now,
  });

  /// Báo khi ảnh chụp đổi ([UnitWorkController]).
  final Listenable source;

  /// Ảnh chụp hiện tại (null khi chưa tải xong).
  final UnitSnapshot? Function() read;
  final ReminderNotifier notifier;
  final UnitAlertStore store;
  final AppLocalizations localizations;
  final DateTime Function() now;

  bool _attached = false;
  bool _disposed = false;
  bool _running = false;
  bool _again = false;

  void attach() {
    if (_attached) return;
    _attached = true;
    source.addListener(_onChange);
    WidgetsBinding.instance.addObserver(this);
    _onChange();
  }

  void _onChange() => unawaited(sync());

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _onChange();
  }

  /// Chạy một lượt; gọi chồng ⇒ thêm đúng một lượt sau lượt hiện tại.
  Future<void> sync() async {
    if (_running) {
      _again = true;
      return;
    }
    _running = true;
    try {
      do {
        _again = false;
        await _once();
      } while (_again && !_disposed);
    } finally {
      _running = false;
    }
  }

  Future<void> _once() async {
    final snapshot = read();
    if (_disposed || snapshot == null || !notifier.supported) return;
    try {
      if (!await notifier.permitted()) return;
      final now = this.now().toUtc();
      final ledger = UnitAlertLedger.parse(await store.read());
      ledger.absorbFired(now);
      final fresh = freshUnitAlerts(snapshot: snapshot, now: now, done: ledger.done.keys.toSet());
      final l = localizations;
      if (fresh.reminders.isNotEmpty) {
        final counts = <UnitReminderMark, int>{};
        for (final r in fresh.reminders) {
          counts[r.mark] = (counts[r.mark] ?? 0) + 1;
          ledger.done[unitReminderKey(r.doc, r.mark, r.day)] = r.day;
        }
        await notifier.show(
          unitReminderNoticeId,
          l.reminderTitle,
          describeUnitCounts(l, counts),
          payload: unitPayloadHome,
          channel: NoticeChannel.reminders,
        );
      }
      if (fresh.nudges.isNotEmpty) {
        final today = vietnamDay(now);
        for (final n in fresh.nudges) {
          ledger.done[unitNudgeKey(n.id)] = today;
        }
        await notifier.show(
          unitNudgeNoticeId,
          l.unitNotifyNudgeTitle,
          l.unitNotifyNudgeBody(fresh.nudges.length),
          payload: unitPayloadHome,
          channel: NoticeChannel.nudges,
        );
      }
      final config = UnitReminderConfig.parse(snapshot.reminderConfig);
      final slots = planUnitSlots(snapshot: snapshot, config: config, now: now, done: ledger.done.keys.toSet());
      await notifier.replace(unitSlotIds, [
        for (final s in slots)
          ReminderNotice(
            id: s.id,
            at: s.at,
            title: l.reminderTitle,
            body: describeUnitCounts(l, s.counts),
            payload: unitPayloadHome,
          ),
      ]);
      ledger.slots
        ..clear()
        ..addAll([for (final s in slots) (day: s.day, at: s.at, keys: s.keys)]);
      ledger.prune(now);
      if (!_disposed) await store.write(ledger.encode());
    } on Object {
      // Thông báo là phụ: lỗi hệ điều hành/kho không được làm hỏng chế độ Đơn vị. Lượt kế (đổi dữ liệu, quay lại app) thử lại.
    }
  }

  void dispose() {
    _disposed = true;
    if (_attached) {
      source.removeListener(_onChange);
      WidgetsBinding.instance.removeObserver(this);
    }
  }
}

/// Rời đơn vị / thu hồi: huỷ lịch nhắc cục bộ và xoá sổ.
Future<void> clearUnitAlerts(ReminderNotifier notifier, UnitAlertStore store) async {
  try {
    if (notifier.supported) await notifier.replace(unitSlotIds, const []);
    await store.write(null);
  } on Object {
    // Thông báo là phụ - không chặn rời đơn vị.
  }
}
