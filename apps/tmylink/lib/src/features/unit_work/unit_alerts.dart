import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart' show setEquals;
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
/// - **Lịch cục bộ dự phòng**: tính sẵn mốc nhắc 14 ngày tới từ bản đệm theo đúng luật của máy chủ (`server/src/nhac.ts`) rồi giao hệ
///   điều hành giữ lịch (Windows toast hẹn giờ, Android AlarmManager không chính xác) - máy mất mạng hoặc app đóng vẫn được nhắc.
/// - **Trực tiếp**: nhắc máy chủ của hôm nay và đôn đốc gửi cho mình trong 24 giờ chưa xem, lần đầu bản đệm có.
/// - **Khử trùng lặp theo mã nhắc** `(văn bản, mốc, ngày)` - đúng khoá duy nhất của máy chủ. Mỗi NGÀY có MỘT mã thông báo cố định
///   ([unitSlotId]) dùng chung cho ô cục bộ và nhắc máy chủ của ngày đó: nhắc máy chủ về thì THAY ô cục bộ (đã hiện hay còn chờ), nội dung
///   là số đếm gộp của cả hai; khoá máy chủ đã nằm trong ô cục bộ đã qua giờ ⇒ không kêu lại. Máy chủ đã gửi nhắc của hôm nay ⇒ không
///   lập ô cục bộ hôm nay nữa. Ô đã qua giờ không bị huỷ khi lập lại lịch (Android có thể hiện trễ vài phút); mã theo chu kỳ 16 ngày nên
///   lịch 14 ngày tới không đụng thông báo hôm qua/hôm kia.

/// Dải mã các ô theo ngày (7200..7215). Khác dải P5 (7100+) của chế độ Trên máy.
const unitSlotIdBase = 7200;
const unitSlotDays = 14;

/// Chu kỳ mã theo ngày dài hơn cửa sổ lập lịch 2 ngày: ô ngày +13 không trùng mã thông báo của hôm qua/hôm kia còn đang hiện.
const unitSlotCycle = unitSlotDays + 2;
Iterable<int> get unitSlotIds => Iterable.generate(unitSlotCycle, (k) => unitSlotIdBase + k);

/// Mã thông báo của ngày `day`: cố định theo ngày (không theo "hôm nay + k") để ô cục bộ và nhắc máy chủ cùng ngày thay nhau.
int unitSlotId(String day) =>
    unitSlotIdBase +
    DateTime.parse('${day}T00:00:00Z').millisecondsSinceEpoch ~/ Duration.millisecondsPerDay % unitSlotCycle;

/// Thông báo đôn đốc (thay thông báo cũ cùng mã, số đếm gộp).
const unitNudgeNoticeId = 7301;

/// Payload khi bấm ⇒ mở màn chính chế độ Đơn vị.
const unitPayloadHome = 'unit';

/// Báo một lần "app vẫn chạy ở khay" (Windows, TT5 B3b).
const unitTrayNoticeId = 7302;

/// Đôn đốc cũ hơn chừng này không thông báo nữa (máy để lâu không mở - người dùng sẽ thấy trong thẻ "Nhắc việc").
const unitNudgeNotifyWindow = Duration(hours: 24);

/// Giữ khoá đã thông báo chừng này ngày (như máy chủ giữ nhắc 60 ngày).
const unitLedgerKeepDays = 60;

final _dayPattern = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$');
final _timePattern = RegExp(r'^([01]\d|2[0-3]):([0-5]\d)$');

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
              if (n is num && (n == 1 || n == 3)) n.toInt(),
          }
        : md.before;
    var hour = md.hour, minute = md.minute;
    final g = o['gio'];
    final m = g is String ? _timePattern.firstMatch(g) : null;
    if (m != null) {
      hour = int.parse(m[1]!);
      minute = int.parse(m[2]!);
    }
    final n = o['ngay_nghi'];
    final weekend = n is List
        ? {
            for (final d in n)
              if (d is num && d == d.toInt() && d >= 1 && d <= 7) d.toInt(),
          }
        : md.weekend;
    final l = o['ngay_le'];
    // Lọc rồi mới cắt 400 (như máy chủ).
    final holidays = l is List ? l.whereType<String>().where(isUnitDay).take(400).toSet() : md.holidays;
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

  /// Ngày làm việc gần nhất KHÔNG SAU `day` (lùi tối đa 31 ngày). [memo] nhớ kết quả trong một lượt lập lịch.
  String? workdayOnOrBefore(String day, [Map<String, String?>? memo]) {
    if (memo != null && memo.containsKey(day)) return memo[day];
    String? found;
    for (var i = 0; i <= 31; i++) {
      final d = addDays(day, -i);
      if (workday(d)) {
        found = d;
        break;
      }
    }
    memo?[day] = found;
    return found;
  }

  /// Mốc của văn bản hạn `due` gửi vào ngày `day` (như `mocHomNay`).
  UnitReminderMark? markOn(String due, String day, [Map<String, String?>? memo]) {
    if (!isUnitDay(due) || !workday(day)) return null;
    if (day.compareTo(due) > 0) return overdue ? UnitReminderMark.overdue : null;
    final candidates = [
      (UnitReminderMark.dueToday, due),
      if (before.contains(1)) (UnitReminderMark.oneDay, addDays(due, -1)),
      if (before.contains(3)) (UnitReminderMark.threeDays, addDays(due, -3)),
    ];
    for (final (mark, target) in candidates) {
      if (workdayOnOrBefore(target, memo) == day) return mark;
    }
    return null;
  }

  /// Thời điểm tuyệt đối của giờ nhắc vào ngày `day` (giờ Việt Nam UTC+7, không giờ mùa hè).
  DateTime at(String day) {
    final d = DateTime.parse(day);
    return DateTime.utc(d.year, d.month, d.day, hour, minute).subtract(const Duration(hours: 7));
  }
}

/// `YYYY-MM-DD` có thật, năm 1900-2200 (như `laNgay` của máy chủ: không nhận ngày tràn kiểu 2026-02-30).
bool isUnitDay(String s) {
  final m = _dayPattern.firstMatch(s);
  if (m == null) return false;
  final (y, mo, d) = (int.parse(m[1]!), int.parse(m[2]!), int.parse(m[3]!));
  if (y < 1900 || y > 2200) return false;
  final x = DateTime.utc(y, mo, d);
  return x.year == y && x.month == mo && x.day == d;
}

int _weekday(String day) => DateTime.parse('${day}T00:00:00Z').weekday;

String addDays(String day, int n) => _utcDay(DateTime.parse('${day}T00:00:00Z').add(Duration(days: n)));

/// Ngày `YYYY-MM-DD` theo giờ Việt Nam của thời điểm `now`.
String vietnamDay(DateTime now) => _utcDay(now.toUtc().add(const Duration(hours: 7)));

String _utcDay(DateTime u) =>
    '${u.year.toString().padLeft(4, '0')}-${u.month.toString().padLeft(2, '0')}-${u.day.toString().padLeft(2, '0')}';

/// Khoá khử trùng lặp của một lượt nhắc - đúng khoá duy nhất `(van_ban, moc, ngay)` của máy chủ (người nhận luôn là mình; sổ gắn
/// theo tài khoản).
String unitReminderKey(String doc, UnitReminderMark mark, String day) => 'n|$doc|${mark.code}|$day';

String unitNudgeKey(String id) => 'd|$id';

UnitReminderMark? _markOfKey(String key) {
  final p = key.split('|');
  return p.length == 4 && p[0] == 'n' ? UnitReminderMark.parse(p[2]) : null;
}

/// Số đếm theo mốc của tập khoá nhắc.
Map<UnitReminderMark, int> unitCountsOf(Iterable<String> keys) {
  final out = <UnitReminderMark, int>{};
  for (final k in keys) {
    final m = _markOfKey(k);
    if (m == null || m == UnitReminderMark.other) continue;
    out[m] = (out[m] ?? 0) + 1;
  }
  return out;
}

// ------------------------------------------------------------------ lập kế hoạch (thuần)

/// Một ô lịch cục bộ: các mốc của MÌNH rơi vào ngày `day`, giao hệ điều hành hiện lúc `at`.
@immutable
final class UnitSlot {
  const UnitSlot({required this.id, required this.day, required this.at, required this.keys});

  final int id;
  final String day;
  final DateTime at;
  final Set<String> keys;

  Map<UnitReminderMark, int> get counts => unitCountsOf(keys);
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

/// Khoá nhắc cục bộ của MÌNH vào ngày `day` (không xét giờ).
Set<String> unitLocalKeysOn(
  UnitSnapshot snapshot,
  UnitReminderConfig config,
  String day, [
  Map<String, String?>? memo,
]) {
  final me = snapshot.me.id;
  final keys = <String>{};
  for (final d in snapshot.docs) {
    if (!d.state.open || d.trashed || d.due == null) continue;
    final mark = config.markOn(d.due!, day, memo);
    if (mark == null || !unitReminderFor(d, mark, me, snapshot.people)) continue;
    keys.add(unitReminderKey(d.id, mark, day));
  }
  return keys;
}

/// Ô lịch cục bộ cho [unitSlotDays] ngày tới (gồm hôm nay nếu chưa qua giờ nhắc VÀ máy chủ chưa gửi nhắc của hôm nay).
List<UnitSlot> planUnitSlots({
  required UnitSnapshot snapshot,
  required UnitReminderConfig config,
  required DateTime now,
}) {
  final today = vietnamDay(now);
  final serverToday = snapshot.reminders.any((r) => r.recipient == snapshot.me.id && r.day == today);
  final memo = <String, String?>{};
  final out = <UnitSlot>[];
  for (var k = 0; k < unitSlotDays; k++) {
    final day = addDays(today, k);
    if (k == 0 && serverToday) continue;
    final at = config.at(day);
    if (!at.isAfter(now)) continue;
    final keys = unitLocalKeysOn(snapshot, config, day, memo);
    if (keys.isEmpty) continue;
    out.add(UnitSlot(id: unitSlotId(day), day: day, at: at, keys: keys));
  }
  return out;
}

/// Nhắc máy chủ của hôm nay gửi cho mình (văn bản còn đang làm, hoặc bản tổng hợp).
List<UnitReminder> unitServerToday(UnitSnapshot snapshot, DateTime now) {
  final me = snapshot.me.id;
  final today = vietnamDay(now);
  final open = {
    for (final d in snapshot.docs)
      if (d.state.open && !d.trashed) d.id,
  };
  return [
    for (final r in snapshot.reminders)
      if (r.recipient == me &&
          r.day == today &&
          r.mark != UnitReminderMark.other &&
          (r.mark == UnitReminderMark.summary || open.contains(r.doc)))
        r,
  ];
}

/// Đôn đốc tới mình trong 24 giờ, chưa xem, văn bản còn đang làm.
List<UnitNudge> unitNudgesToNotify(UnitSnapshot snapshot, DateTime now) {
  final me = snapshot.me.id;
  final open = {
    for (final d in snapshot.docs)
      if (d.state.open && !d.trashed) d.id,
  };
  return [
    for (final n in snapshot.nudges)
      if (n.recipient == me &&
          !n.seen &&
          open.contains(n.doc) &&
          n.sentAt != null &&
          now.difference(n.sentAt!) < unitNudgeNotifyWindow)
        n,
  ];
}

String _reminderKey(UnitReminder r) => unitReminderKey(r.doc, r.mark, r.day);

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

typedef UnitLedgerSlot = ({int id, String day, DateTime at, Set<String> keys});

/// Sổ của MỘT tài khoản: khoá đã thông báo trực tiếp (⇒ ngày `YYYY-MM-DD` để dọn) và các ô lịch cục bộ đã giao hệ điều hành.
final class UnitAlertLedger {
  UnitAlertLedger({required this.account, Map<String, String>? done, List<UnitLedgerSlot>? slots})
    : done = done ?? {},
      slots = slots ?? [];

  final String account;
  final Map<String, String> done;
  final List<UnitLedgerSlot> slots;

  /// Sổ ghi đúng tài khoản `account` (sổ hỏng ⇒ không).
  static bool ownedBy(String raw, String account) {
    try {
      final j = jsonDecode(raw);
      return j is Map && j['account'] == account;
    } on Object {
      return false;
    }
  }

  /// Sổ hỏng hoặc của tài khoản khác ⇒ sổ mới.
  static UnitAlertLedger parse(String? raw, String account) {
    try {
      final j = raw == null ? null : jsonDecode(raw);
      if (j is! Map || j['v'] != 1 || j['account'] != account) return UnitAlertLedger(account: account);
      final done = <String, String>{
        for (final e in (j['done'] as Map? ?? const {}).entries)
          if (e.key is String && e.value is String) e.key as String: e.value as String,
      };
      final slots = <UnitLedgerSlot>[
        for (final s in (j['slots'] as List? ?? const []))
          if (s is Map && s['id'] is int && s['day'] is String && s['at'] is int && s['keys'] is List)
            (
              id: s['id'] as int,
              day: s['day'] as String,
              at: DateTime.fromMillisecondsSinceEpoch(s['at'] as int, isUtc: true),
              keys: (s['keys'] as List).whereType<String>().toSet(),
            ),
      ];
      return UnitAlertLedger(account: account, done: done, slots: slots);
    } on Object {
      return UnitAlertLedger(account: account);
    }
  }

  String encode() => jsonEncode({
    'v': 1,
    'account': account,
    'done': done,
    'slots': [
      for (final s in slots)
        {'id': s.id, 'day': s.day, 'at': s.at.millisecondsSinceEpoch, 'keys': s.keys.toList()..sort()},
    ],
  });

  void prune(DateTime now) {
    final keep = addDays(vietnamDay(now), -unitLedgerKeepDays);
    done.removeWhere((_, day) => day.compareTo(keep) < 0);
    // Ô đã qua chỉ cần cho hôm nay (gộp số đếm khi nhắc máy chủ về).
    final today = vietnamDay(now);
    slots.removeWhere((s) => s.day.compareTo(today) < 0);
  }
}

bool _sameSlots(Iterable<UnitLedgerSlot> a, List<UnitSlot> b) {
  final x = a.toList();
  if (x.length != b.length) return false;
  for (var i = 0; i < x.length; i++) {
    if (x[i].id != b[i].id || x[i].at != b[i].at || !setEquals(x[i].keys, b[i].keys)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ bộ điều phối

/// Giữ thông báo khớp bản đệm chế độ Đơn vị ([UnitWorkController]) của tài khoản [account]: chạy lại khi ảnh chụp đổi và khi app quay
/// lại tiền cảnh (qua ngày mới).
class UnitAlerts with WidgetsBindingObserver {
  UnitAlerts({
    required this.account,
    required this.source,
    required this.read,
    required this.notifier,
    required this.store,
    required this.localizations,
    required this.now,
  });

  final String account;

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
  bool _again = false;
  Future<void>? _run;

  void attach() {
    if (_attached || _disposed) return;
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
  Future<void> sync() {
    if (_disposed) return Future.value();
    if (_run case final r?) {
      _again = true;
      return r;
    }
    return _run = _loop().whenComplete(() => _run = null);
  }

  Future<void> _loop() async {
    do {
      _again = false;
      await _once();
    } while (_again && !_disposed);
  }

  Future<void> _once() async {
    final snapshot = read();
    if (_disposed || snapshot == null || snapshot.me.id != account || !notifier.supported) return;
    try {
      if (!await notifier.permitted() || _disposed) return;
      final now = this.now().toUtc();
      final raw = await store.read();
      final ledger = UnitAlertLedger.parse(raw, account);
      if (raw != null && !UnitAlertLedger.ownedBy(raw, account)) {
        // Sổ của tài khoản khác (đổi tài khoản lúc app đóng): huỷ lịch + gỡ thông báo cũ trước khi lập cho tài khoản này.
        if (_disposed) return;
        await notifier.replace([...unitSlotIds, unitNudgeNoticeId], const []);
      }
      final l = localizations;
      final today = vietnamDay(now);
      final config = UnitReminderConfig.parse(snapshot.reminderConfig);

      // 1. Lịch cục bộ: chỉ huỷ ô CÒN CHỜ (chưa tới giờ) - ô đã qua giờ có thể đang hiện hoặc Android sắp hiện trễ, không gỡ.
      final slots = planUnitSlots(snapshot: snapshot, config: config, now: now);
      final pending = ledger.slots.where((s) => s.at.isAfter(now));
      if (!_sameSlots(pending, slots)) {
        if (_disposed) return;
        await notifier.replace(
          {for (final s in pending) s.id, for (final s in slots) s.id},
          [
            for (final s in slots)
              ReminderNotice(
                id: s.id,
                at: s.at,
                title: l.reminderTitle,
                body: describeUnitCounts(l, s.counts),
                payload: unitPayloadHome,
              ),
          ],
        );
      }
      ledger.slots
        ..removeWhere((s) => s.at.isAfter(now))
        ..addAll([for (final s in slots) (id: s.id, day: s.day, at: s.at, keys: s.keys)]);

      // 2. Nhắc máy chủ hôm nay mới về. Khoá đã nằm trong ô cục bộ hôm nay đã qua giờ (đã hiện, hoặc Android sắp hiện trễ) ⇒ chỉ ghi
      //    sổ, không kêu lại. Có khoá mới ⇒ huỷ lịch còn chờ của mã ngày (AlarmManager trễ không được đè bản gộp) rồi hiện bản gộp.
      final serverToday = unitServerToday(snapshot, now);
      final fresh = {
        for (final r in serverToday)
          if (!ledger.done.containsKey(_reminderKey(r))) _reminderKey(r),
      };
      if (fresh.isNotEmpty) {
        final fired = {
          for (final s in ledger.slots)
            if (s.day == today && !s.at.isAfter(now)) ...s.keys,
        };
        final keys = {for (final r in serverToday) _reminderKey(r), ...fired};
        if (!fired.containsAll(fresh)) {
          if (_disposed) return;
          await notifier.replace([unitSlotId(today)], const []);
          if (_disposed) return;
          await notifier.show(
            unitSlotId(today),
            l.reminderTitle,
            describeUnitCounts(l, unitCountsOf(keys)),
            payload: unitPayloadHome,
            channel: NoticeChannel.reminders,
          );
        }
        for (final k in keys) {
          ledger.done[k] = today;
        }
      }

      // 3. Đôn đốc mới ⇒ một thông báo, số đếm gộp mọi đôn đốc chưa xem trong 24 giờ.
      final nudges = unitNudgesToNotify(snapshot, now);
      if (nudges.any((n) => !ledger.done.containsKey(unitNudgeKey(n.id)))) {
        if (_disposed) return;
        await notifier.show(
          unitNudgeNoticeId,
          l.unitNotifyNudgeTitle,
          l.unitNotifyNudgeBody(nudges.length),
          payload: unitPayloadHome,
          channel: NoticeChannel.nudges,
        );
        for (final n in nudges) {
          ledger.done[unitNudgeKey(n.id)] = today;
        }
      }

      ledger.prune(now);
      final next = ledger.encode();
      if (!_disposed && next != raw) await store.write(next);
    } on Object {
      // Thông báo là phụ: lỗi hệ điều hành/kho không được làm hỏng chế độ Đơn vị. Lượt kế (đổi dữ liệu, quay lại app) thử lại.
    }
  }

  /// Ngừng nghe và CHỜ lượt đang chạy dở xong - gọi trước [clearUnitAlerts] để lượt cũ không lập lại lịch sau khi đã dọn.
  Future<void> close() async {
    dispose();
    if (_run case final r?) await r;
  }

  void dispose() {
    if (_disposed) return;
    _disposed = true;
    if (_attached) {
      source.removeListener(_onChange);
      WidgetsBinding.instance.removeObserver(this);
    }
  }
}

/// Rời đơn vị / thu hồi / đổi tài khoản: huỷ lịch nhắc cục bộ, gỡ thông báo đơn vị đang hiện, xoá sổ.
Future<void> clearUnitAlerts(ReminderNotifier notifier, UnitAlertStore store) async {
  try {
    if (notifier.supported) await notifier.replace([...unitSlotIds, unitNudgeNoticeId], const []);
    await store.write(null);
  } on Object {
    // Thông báo là phụ - không chặn rời đơn vị.
  }
}
