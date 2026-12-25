// Mô hình giao diện chế độ Đơn vị (TT4 mốc D): đọc bản ghi đồng bộ (`docs/api/dong-bo.md` mục 1) thành kiểu có tên, tính
// số liệu theo vai trò và gợi ý nút. Thuần Dart, không phụ thuộc widget.
//
// Quyền THẬT tính ở máy chủ (ADR-0022 mục 2.4 luật 1); [UnitPermissions] chỉ ẩn nút cho dễ dùng, bám `docs/api/quyen.json`.

import 'dart:math';

import 'package:flutter/foundation.dart';

import '../../data/document_repository.dart' show civilDate;
import '../../services/unit_repository.dart';

/// Vai trò chính của tài khoản (`tai_khoan.vai_tro`).
enum UnitRole {
  leader('lanh_dao'),
  deptHead('truong_bo_phan'),
  clerk('van_thu'),
  officer('cong_chuc'),
  admin('quan_tri'),

  /// Vai trò máy này chưa biết (bản ghi tài khoản chưa về, hoặc máy chủ mới thêm vai trò): chỉ xem.
  unknown('');

  const UnitRole(this.code);

  final String code;

  static UnitRole parse(Object? code) =>
      UnitRole.values.firstWhere((r) => r.code.isNotEmpty && r.code == code, orElse: () => UnitRole.unknown);
}

/// Trạng thái xử lý văn bản.
enum UnitDocState {
  fresh('moi'),
  inProgress('dang_xu_ly'),
  done('hoan_thanh'),
  cancelled('huy');

  const UnitDocState(this.code);

  final String code;

  /// "Đang làm" (`dong-bo.md` mục 3a).
  bool get open => this == fresh || this == inProgress;

  static UnitDocState parse(Object? code) =>
      UnitDocState.values.firstWhere((s) => s.code == code, orElse: () => UnitDocState.fresh);
}

@immutable
final class UnitDept {
  const UnitDept({required this.id, required this.name, required this.order});

  factory UnitDept.from(UnitItem i) =>
      UnitDept(id: i.id, name: _str(i.data['ten']) ?? '', order: _int(i.data['thu_tu']) ?? 0);

  final String id;
  final String name;
  final int order;
}

@immutable
final class UnitPerson {
  const UnitPerson({
    required this.id,
    required this.name,
    this.title,
    this.dept,
    this.role = UnitRole.unknown,
    this.oversees = const [],
    this.active = true,
  });

  factory UnitPerson.from(UnitItem i) => UnitPerson(
    id: i.id,
    name: _str(i.data['ho_ten']) ?? '',
    title: _str(i.data['chuc_vu']),
    dept: _str(i.data['bo_phan']),
    role: UnitRole.parse(i.data['vai_tro']),
    oversees: _strings(i.data['phu_trach']),
    active: i.data['trang_thai'] != 'khoa',
  );

  final String id;
  final String name;
  final String? title;
  final String? dept;
  final UnitRole role;

  /// Bộ phận lãnh đạo được phân công phụ trách; rỗng ⇒ (lãnh đạo) cả đơn vị.
  final List<String> oversees;
  final bool active;
}

/// Đề nghị gia hạn nhúng trong `van_ban.gia_han[]`.
@immutable
final class UnitExtension {
  const UnitExtension({
    required this.id,
    required this.version,
    required this.requester,
    required this.until,
    this.reason,
    required this.state,
    this.approver,
  });

  static UnitExtension? from(Object? v) {
    if (v is! Map) return null;
    final id = _str(v['id']);
    final until = _str(v['han_de_nghi']);
    if (id == null || until == null) return null;
    return UnitExtension(
      id: id,
      version: _int(v['version']) ?? 1,
      requester: _str(v['nguoi_de_nghi']) ?? '',
      until: until,
      reason: _str(v['ly_do']),
      state: _str(v['trang_thai']) ?? 'cho',
      approver: _str(v['nguoi_duyet']),
    );
  }

  final String id;
  final int version;
  final String requester;

  /// `YYYY-MM-DD`.
  final String until;
  final String? reason;

  /// `cho` | `dong_y` | `tu_choi`.
  final String state;
  final String? approver;

  bool get waiting => state == 'cho';
}

/// Một văn bản của đơn vị (bản ghi `van_ban` đã phủ "Chưa gửi").
@immutable
final class UnitDoc {
  const UnitDoc(this.item);

  final UnitItem item;

  Map<String, Object?> get _d => item.data;
  String get id => item.id;
  int get version => item.version;

  /// `den` | `di`.
  String get direction => _str(_d['chieu']) ?? 'den';
  bool get incoming => direction != 'di';
  String get number => _str(_d['so_ky_hieu']) ?? '';
  String? get issuedOn => _str(_d['ngay_ban_hanh']);
  String? get receivedOn => _str(_d['ngay_den']);
  String get issuer => _str(_d['co_quan_ban_hanh']) ?? '';
  String get summary => _str(_d['trich_yeu']) ?? '';

  /// 0 thường, 1 khẩn, 2 hoả tốc.
  int get urgency => (_int(_d['do_khan']) ?? 0).clamp(0, 2);
  String? get registryNote => _str(_d['ghi_chu_so']);

  String? get leadDept => _str(_d['bo_phan_chu_tri']);
  String? get leadPerson => _str(_d['nguoi_chu_tri']);
  List<String> get supportDepts => _strings(_d['bo_phan_phoi_hop']);
  List<String> get supportPeople => _strings(_d['nguoi_phoi_hop']);
  String? get directingLeader => _str(_d['lanh_dao_chi_dao']);
  String? get instruction => _str(_d['y_kien_chi_dao']);
  String? get due => _str(_d['han_xu_ly']);
  String? get expectedResult => _str(_d['ket_qua_du_kien']);
  List<String> get sharedWith => _strings(_d['chia_se']);

  UnitDocState get state => UnitDocState.parse(_d['trang_thai']);
  int get progress => (_int(_d['tien_do_phan_tram']) ?? 0).clamp(0, 100);
  String? get progressNote => _str(_d['ghi_chu_tien_do']);
  String? get doneOn => _str(_d['ngay_hoan_thanh']);
  String? get result => _str(_d['ket_qua']);

  /// Đã vào thùng rác, kể cả khi lệnh xoá của máy này còn chờ gửi. Lệnh xoá/hoàn tác xếp SAU quyết định.
  bool get trashed {
    var t = _d['xoa_luc'] != null;
    for (final a in item.pendingActions) {
      if (a == 'xoa_van_ban' || a == 'xoa_han_van_ban') t = true;
      if (a == 'khoi_phuc_van_ban') t = false;
    }
    return t;
  }

  /// Số tệp đính kèm (máy chủ đã nhận + ở máy này chưa gửi).
  int get fileCount => (_d['tep'] is List ? (_d['tep']! as List).length : 0) + item.outgoing.length;

  List<UnitExtension> get extensions {
    final raw = _d['gia_han'];
    if (raw is! List) return const [];
    return [for (final e in raw) ?UnitExtension.from(e)];
  }

  UnitExtension? get waitingExtension => extensions.where((e) => e.waiting).firstOrNull;

  /// Có lệnh `action` đang chờ gửi trên văn bản này (vd. đề nghị gia hạn khi ngoại tuyến ⇒ không cho bấm lần hai).
  bool _pending(String action) => item.pendingActions.contains(action);

  /// Chưa có bộ phận chủ trì (lãnh đạo chưa giao, văn thư chưa phân phối).
  bool get unassigned => state.open && leadDept == null;

  /// Quá hạn vào ngày `today` (`YYYY-MM-DD`): đang làm và hạn trước hôm nay.
  bool overdueOn(String today) => state.open && due != null && due!.compareTo(today) < 0;

  /// Đến hạn trong `days` ngày tới (kể cả hôm nay), chưa quá hạn.
  bool dueWithin(String today, String until) =>
      state.open && due != null && due!.compareTo(today) >= 0 && due!.compareTo(until) <= 0;

  /// Số ngày quá hạn tính tới `today` (0 khi không quá hạn).
  int daysOverdue(DateTime today) {
    final d = due == null ? null : DateTime.tryParse(due!);
    if (d == null || !state.open) return 0;
    final t = DateTime(today.year, today.month, today.day);
    final n = t.difference(DateTime(d.year, d.month, d.day)).inDays;
    return n > 0 ? n : 0;
  }

  /// Người hỏi là chủ trì hoặc phối hợp (điều kiện `xu_ly`).
  bool handledBy(String person) => leadPerson == person || supportPeople.contains(person);

  /// Người hỏi liên quan (`lien_quan`): xử lý hoặc được chia sẻ.
  bool involves(String person) => handledBy(person) || sharedWith.contains(person);

  /// Thuộc bộ phận (`bo_phan`): chủ trì hoặc phối hợp.
  bool touchesDept(String dept) => leadDept == dept || supportDepts.contains(dept);
}

/// Sau bao lâu kể từ lúc gửi mà thiết bị người nhận chưa báo "đã tới" thì đôn đốc hiện "Chưa nhận" (`dong-bo.md` mục 5).
const unitNotArrivedAfter = Duration(hours: 2);

/// Máy chủ chặn đôn đốc lại cùng văn bản + người nhận trong khoảng này (`qua_nhieu`).
const unitNudgeCooldown = Duration(minutes: 60);

/// Lời nhắn đôn đốc / phản hồi tối đa (ký tự).
const unitNudgeTextMax = 500;

/// Người nhận tối đa của một lệnh `don_doc`.
const unitNudgeMaxRecipients = 20;

DateTime? _ms(Object? v) => v is num ? DateTime.fromMillisecondsSinceEpoch(v.toInt(), isUtc: true) : null;

/// Một lần đôn đốc (bản ghi `don_doc`): một người gửi ⇒ một người nhận, kèm biên nhận tới/xem/phản hồi.
@immutable
final class UnitNudge {
  const UnitNudge(this.item);

  final UnitItem item;

  Map<String, Object?> get _d => item.data;
  String get id => item.id;
  String get doc => _str(_d['van_ban']) ?? '';
  String get sender => _str(_d['nguoi_gui']) ?? '';
  String get recipient => _str(_d['nguoi_nhan']) ?? '';
  String? get message => _str(_d['loi_nhan']);
  DateTime? get sentAt => _ms(_d['gui_luc']);
  DateTime? get arrivedAt => _ms(_d['toi_luc']);
  DateTime? get seenAt => _ms(_d['xem_luc']);
  String? get reply => _str(_d['phan_hoi']);
  DateTime? get repliedAt => _ms(_d['phan_hoi_luc']);

  /// Đã xem (máy chủ ghi nhận, hoặc lệnh xem/phản hồi đang chờ gửi từ máy này).
  bool get seen =>
      seenAt != null ||
      item.pendingActions.contains('xac_nhan_da_xem') ||
      item.pendingActions.contains('phan_hoi_don_doc');

  /// Có phản hồi đang chờ gửi.
  bool get replyPending => item.pendingActions.contains('phan_hoi_don_doc');

  /// Mốc hiện "Chưa nhận" (null khi đã tới hoặc thiếu giờ gửi).
  DateTime? get notArrivedFrom => arrivedAt != null ? null : sentAt?.add(unitNotArrivedAfter);

  /// Quá 2 giờ mà thiết bị người nhận chưa báo đã tới, tính tại thời điểm tuyệt đối `now`.
  bool notArrivedAt(DateTime now) {
    final f = notArrivedFrom;
    return f != null && !now.isBefore(f);
  }
}

/// Mốc nhắc của máy chủ (`nhac.moc`).
enum UnitReminderMark {
  threeDays('truoc_3'),
  oneDay('truoc_1'),
  dueToday('dung_han'),
  overdue('qua_han'),
  summary('tong_hop'),
  other('');

  const UnitReminderMark(this.code);

  final String code;

  static UnitReminderMark parse(Object? code) =>
      values.firstWhere((m) => m.code.isNotEmpty && m.code == code, orElse: () => other);
}

/// Một lượt nhắc việc máy chủ gửi cho tài khoản này (bản ghi `nhac`).
@immutable
final class UnitReminder {
  const UnitReminder(this.item);

  final UnitItem item;

  String get id => item.id;

  /// Mã văn bản; rỗng ở bản tổng hợp quá hạn của lãnh đạo.
  String get doc => _str(item.data['van_ban']) ?? '';
  String get recipient => _str(item.data['nguoi_nhan']) ?? '';
  UnitReminderMark get mark => doc.isEmpty ? UnitReminderMark.summary : UnitReminderMark.parse(item.data['moc']);

  /// `YYYY-MM-DD` (giờ Việt Nam).
  String get day => _str(item.data['ngay']) ?? '';
}

/// Thẻ "Nhắc việc": đôn đốc mình gửi "Chưa nhận", đôn đốc gửi cho mình chưa phản hồi (văn bản còn đang làm), nhắc hôm nay.
typedef UnitInbox = ({List<UnitNudge> stale, List<UnitNudge> toMe, List<UnitReminder> reminders});

bool unitInboxEmpty(UnitInbox i) => i.stale.isEmpty && i.toMe.isEmpty && i.reminders.isEmpty;

/// Một dòng bảng biên nhận (phương án A, chủ dự án chốt 23/12/2026): mỗi người nhận một dòng, lần đôn đốc mới nhất.
typedef UnitReceiptRow = ({UnitPerson person, UnitNudge latest, int count, bool notArrived});

/// Giờ treo tường Việt Nam (UTC+7, không giờ mùa hè) của thời điểm `now`, bất kể múi giờ của máy: máy chủ tính hạn, trễ hạn và kiểm
/// `ngay_hoan_thanh` ≤ hôm nay theo giờ Việt Nam (rà độc lập TT4 mốc D).
DateTime vietnamWallClock(DateTime now) {
  final v = now.toUtc().add(const Duration(hours: 7));
  return DateTime(v.year, v.month, v.day, v.hour, v.minute, v.second);
}

/// Ngày "hôm nay" và mốc "sắp đến hạn" (≤ 3 ngày, như bảng đôn đốc Trên máy).
@immutable
final class UnitDay {
  UnitDay(DateTime now, {int soonDays = 3})
    : date = DateTime(now.year, now.month, now.day),
      today = civilDate(now),
      soonUntil = civilDate(DateTime(now.year, now.month, now.day + soonDays - 1));

  final DateTime date;
  final String today;
  final String soonUntil;
}

/// Bộ lọc danh sách văn bản đơn vị (bấm ô số liệu / dòng bộ phận ở màn chính).
enum UnitDocFilter { all, overdue, dueSoon, waitingExtension, unassigned, mine, incoming, outgoing, done }

/// Số liệu một nhóm văn bản.
@immutable
final class UnitStats {
  const UnitStats({this.overdue = 0, this.dueSoon = 0, this.waitingExtension = 0, this.unassigned = 0, this.open = 0});

  factory UnitStats.of(Iterable<UnitDoc> docs, UnitDay day) {
    var overdue = 0, soon = 0, ext = 0, unassigned = 0, open = 0;
    for (final d in docs) {
      if (d.trashed) continue;
      if (d.state.open) open++;
      if (d.overdueOn(day.today)) overdue++;
      if (d.dueWithin(day.today, day.soonUntil)) soon++;
      if (d.state.open && d.waitingExtension != null) ext++;
      if (d.unassigned) unassigned++;
    }
    return UnitStats(overdue: overdue, dueSoon: soon, waitingExtension: ext, unassigned: unassigned, open: open);
  }

  final int overdue;
  final int dueSoon;
  final int waitingExtension;
  final int unassigned;

  /// Đang làm.
  final int open;
}

/// Một dòng bảng theo bộ phận.
typedef UnitDeptRow = ({UnitDept dept, UnitStats stats});

/// Ảnh chụp dữ liệu đơn vị cho giao diện: tài khoản của máy này + cơ cấu + văn bản đã thấy.
@immutable
final class UnitSnapshot {
  const UnitSnapshot({
    required this.me,
    required this.unitName,
    required this.depts,
    required this.people,
    required this.docs,
    this.nudges = const [],
    this.reminders = const [],
    this.unsent = 0,
    this.rejections = const [],
    this.reminderConfig,
    this.closedDepts = const {},
  });

  /// Đọc từ [UnitRepository] (bộ máy phải đang chạy).
  static Future<UnitSnapshot> load(UnitRepository repo, {required String account, required String unitName}) async {
    final units = await repo.items('don_vi');
    final allDepts = await repo.items('bo_phan');
    final depts = [
      for (final i in allDepts)
        if (i.data['da_xoa'] != true) UnitDept.from(i),
    ]..sort((a, b) => a.order != b.order ? a.order.compareTo(b.order) : a.name.compareTo(b.name));
    final people = {for (final i in await repo.items('tai_khoan')) i.id: UnitPerson.from(i)};
    final docs = [for (final i in await repo.items('van_ban')) UnitDoc(i)];
    final serverName = units.isEmpty ? null : _str(units.first.data['ten']);
    final known = {
      for (final d in docs)
        if (!d.trashed) d.id,
    };
    // Nhắc/đôn đốc của văn bản không còn trên máy (thu hồi, xoá) không hiện (`dong-bo.md` mục 5). Giao diện chỉ hiện nhắc của hôm nay
    // ([remindersOn]); nhắc cũ hơn 60 ngày lõi Rust dọn khỏi bản đệm mỗi lượt nối (B3).
    final nudges = [
      for (final i in await repo.items('don_doc'))
        if (known.contains(UnitNudge(i).doc)) UnitNudge(i),
    ];
    final reminders = [
      for (final i in await repo.items('nhac'))
        if (UnitReminder(i).doc.isEmpty || known.contains(UnitReminder(i).doc)) UnitReminder(i),
    ];
    return UnitSnapshot(
      me: people[account] ?? UnitPerson(id: account, name: ''),
      unitName: serverName ?? unitName,
      depts: depts,
      people: people,
      docs: docs,
      nudges: nudges,
      reminders: reminders,
      unsent:
          await repo.unsentCount() + docs.fold(0, (n, d) => n + d.item.outgoing.where((f) => f.code == null).length),
      rejections: await repo.rejections(),
      reminderConfig: units.isEmpty ? null : _str(units.first.data['cau_hinh_nhac']),
      closedDepts: {
        for (final i in allDepts)
          if (i.data['da_xoa'] == true) i.id: UnitDept.from(i).name,
      },
    );
  }

  final UnitPerson me;
  final String unitName;
  final List<UnitDept> depts;
  final Map<String, UnitPerson> people;
  final List<UnitDoc> docs;

  /// Đôn đốc thấy được: gửi cho mình, hoặc (lãnh đạo/trưởng bộ phận) trong phạm vi văn bản.
  final List<UnitNudge> nudges;

  /// Nhắc việc gửi cho mình.
  final List<UnitReminder> reminders;
  final int unsent;
  final List<UnitRejection> rejections;

  /// Tệp bị máy chủ từ chối, kèm văn bản chứa nó.
  Iterable<(UnitDoc, UnitOutgoingFile)> get rejectedFiles sync* {
    for (final d in docs) {
      for (final f in d.item.outgoing) {
        if (f.code != null) yield (d, f);
      }
    }
  }

  /// `don_vi.cau_hinh_nhac` (JSON) - lịch nhắc cục bộ dự phòng tính theo đúng cấu hình của đơn vị.
  final String? reminderConfig;

  /// Bộ phận đã xoá: mã ⇒ tên, chỉ để ghi sổ của văn bản cũ.
  final Map<String, String> closedDepts;

  UnitRole get role => me.role;

  /// Văn bản chưa vào thùng rác.
  Iterable<UnitDoc> get live => docs.where((d) => !d.trashed);

  String deptName(String? id) => id == null ? '' : depts.where((d) => d.id == id).firstOrNull?.name ?? '';

  /// Như [deptName], kể cả bộ phận đã xoá (sổ đăng ký).
  String deptNameEver(String? id) => switch (deptName(id)) {
    '' => closedDepts[id] ?? '',
    final n => n,
  };
  String personName(String? id) => id == null ? '' : people[id]?.name ?? '';

  /// Bộ phận trong bảng của màn chính: lãnh đạo có phân công ⇒ các bộ phận phụ trách; trưởng bộ phận ⇒ bộ phận mình;
  /// còn lại ⇒ cả đơn vị.
  List<UnitDept> get scopeDepts {
    switch (role) {
      case UnitRole.leader when me.oversees.isNotEmpty:
        return [
          for (final d in depts)
            if (me.oversees.contains(d.id)) d,
        ];
      case UnitRole.deptHead:
        return [
          for (final d in depts)
            if (d.id == me.dept) d,
        ];
      default:
        return depts;
    }
  }

  /// Tập văn bản của ô số liệu màn chính: trưởng bộ phận ⇒ văn bản bộ phận mình chủ trì/phối hợp; vai trò khác ⇒ mọi văn bản thấy được.
  /// Bộ lọc số liệu ([filter]) dùng CÙNG tập này để số trên ô khớp số dòng khi bấm (rà độc lập TT4 mốc D).
  Iterable<UnitDoc> get homeScope =>
      role == UnitRole.deptHead ? live.where((d) => me.dept != null && d.touchesDept(me.dept!)) : live;

  static const _kpiFilters = {
    UnitDocFilter.overdue,
    UnitDocFilter.dueSoon,
    UnitDocFilter.waitingExtension,
    UnitDocFilter.unassigned,
  };

  /// Bảng theo bộ phận: mỗi bộ phận tính văn bản nó CHỦ TRÌ (không cộng hai lần văn bản phối hợp).
  List<UnitDeptRow> deptRows(UnitDay day) => [
    for (final d in scopeDepts) (dept: d, stats: UnitStats.of(live.where((x) => x.leadDept == d.id), day)),
  ];

  /// Văn bản theo bộ lọc, xếp: quá hạn lâu nhất ⇒ hạn gần ⇒ không hạn ⇒ mới nhận.
  List<UnitDoc> filter(UnitDocFilter f, UnitDay day, {String? dept, String query = ''}) {
    final q = query.trim().toLowerCase();
    final out = [
      for (final d in _kpiFilters.contains(f) ? homeScope : live)
        if (_matches(d, f, day) &&
            (dept == null || d.leadDept == dept) &&
            (q.isEmpty || d.number.toLowerCase().contains(q) || d.summary.toLowerCase().contains(q)))
          d,
    ];
    out.sort((a, b) => _order(a, day).compareTo(_order(b, day)));
    return out;
  }

  bool _matches(UnitDoc d, UnitDocFilter f, UnitDay day) => switch (f) {
    UnitDocFilter.all => true,
    UnitDocFilter.overdue => d.overdueOn(day.today),
    UnitDocFilter.dueSoon => d.dueWithin(day.today, day.soonUntil),
    UnitDocFilter.waitingExtension => d.state.open && d.waitingExtension != null,
    UnitDocFilter.unassigned => d.unassigned,
    UnitDocFilter.mine => d.involves(me.id),
    UnitDocFilter.incoming => d.incoming,
    UnitDocFilter.outgoing => !d.incoming,
    UnitDocFilter.done => !d.state.open,
  };

  static String _order(UnitDoc d, UnitDay day) {
    // Chuỗi so sánh được: nhóm (0 đang làm có hạn, 1 đang làm không hạn, 2 đã xong) + hạn + ngày đến (mới trước).
    final group = !d.state.open ? '2' : (d.due == null ? '1' : '0');
    final received = d.receivedOn ?? d.issuedOn ?? '';
    return '$group|${d.due ?? '9999-99-99'}|${_invert(received)}|${d.id}';
  }

  /// Đảo chuỗi ngày để xếp giảm dần trong khoá tăng dần.
  static String _invert(String date) =>
      String.fromCharCodes(date.codeUnits.map((c) => c >= 0x30 && c <= 0x39 ? 0x69 - c : c));

  /// "Việc của tôi" (công chức): văn bản mình xử lý hoặc được chia sẻ, nhóm theo hạn.
  ({List<UnitDoc> overdue, List<UnitDoc> soon, List<UnitDoc> doing, List<UnitDoc> done}) myWork(UnitDay day) {
    final mine = filter(UnitDocFilter.mine, day);
    return (
      overdue: [
        for (final d in mine)
          if (d.overdueOn(day.today)) d,
      ],
      soon: [
        for (final d in mine)
          if (d.dueWithin(day.today, day.soonUntil)) d,
      ],
      doing: [
        for (final d in mine)
          if (d.state.open && !d.overdueOn(day.today) && !d.dueWithin(day.today, day.soonUntil)) d,
      ],
      done: [
        for (final d in mine)
          if (!d.state.open) d,
      ],
    );
  }

  UnitDoc? doc(String id) => docs.where((d) => d.id == id).firstOrNull;

  /// Người nhận có thể đôn đốc trên văn bản `d`: người chủ trì + phối hợp đang hoạt động, không phải mình; trưởng bộ phận chỉ người
  /// bộ phận mình (máy chủ `donDoc` kiểm lại ⇒ `nguoi_khong_hop_le`).
  List<UnitPerson> nudgeTargets(UnitDoc d) => [
    for (final id in {?d.leadPerson, ...d.supportPeople})
      if (people[id] case final p? when p.active && id != me.id && (role != UnitRole.deptHead || p.dept == me.dept)) p,
  ];

  /// Số người của [bulkNudgeTargets] bị bỏ vì vừa được đôn đốc văn bản `d` trong 60 phút.
  int bulkNudgeResting(UnitDoc d, DateTime now, {required bool support}) =>
      nudgeTargets(d).where((p) => (support || p.id == d.leadPerson) && recentNudge(d.id, p.id, now) != null).length;

  /// Người nhận khi đôn đốc nhiều văn bản một lượt: người chủ trì, thêm người phối hợp nếu `support`. Bỏ người vừa được đôn đốc văn bản này
  /// trong 60 phút, vì máy chủ từ chối cả lệnh khi có một người như vậy.
  List<String> bulkNudgeTargets(UnitDoc d, DateTime now, {required bool support}) => [
    if (UnitPermissions.canNudge(me, d))
      for (final p in nudgeTargets(d))
        if ((support || p.id == d.leadPerson) && recentNudge(d.id, p.id, now) == null) p.id,
  ];

  /// Lần đôn đốc gần nhất cùng văn bản + người nhận còn trong 60 phút (máy chủ sẽ trả `qua_nhieu`), tại thời điểm tuyệt đối `now`.
  UnitNudge? recentNudge(String doc, String person, DateTime now) => nudges
      .where(
        (n) =>
            n.doc == doc && n.recipient == person && n.sentAt != null && now.difference(n.sentAt!) < unitNudgeCooldown,
      )
      .firstOrNull;

  /// Bảng biên nhận của văn bản `doc` (đôn đốc gửi cho người khác): người "Chưa nhận" đầu, rồi lần gửi mới trước.
  List<UnitReceiptRow> receipts(String doc, DateTime now) {
    final byPerson = <String, List<UnitNudge>>{};
    for (final n in nudges) {
      if (n.doc == doc && n.recipient != me.id) (byPerson[n.recipient] ??= []).add(n);
    }
    final rows = [
      for (final MapEntry(key: id, value: list) in byPerson.entries)
        () {
          list.sort(_newestFirst);
          final latest = list.first;
          return (
            person: people[id] ?? UnitPerson(id: id, name: ''),
            latest: latest,
            count: list.length,
            notArrived: latest.notArrivedAt(now),
          );
        }(),
    ];
    rows.sort((a, b) {
      if (a.notArrived != b.notArrived) return a.notArrived ? -1 : 1;
      return _newestFirst(a.latest, b.latest);
    });
    return rows;
  }

  /// Đôn đốc gửi cho mình trên văn bản `doc` (hoặc mọi văn bản khi null), mới trước.
  List<UnitNudge> nudgesToMe({String? doc}) => [
    for (final n in nudges)
      if (n.recipient == me.id && (doc == null || n.doc == doc)) n,
  ]..sort(_newestFirst);

  bool _openDoc(String id) => doc(id)?.state.open ?? false;

  /// Đôn đốc mình gửi mà quá 2 giờ thiết bị người nhận chưa báo đã tới (mỗi văn bản + người nhận lấy lần mới nhất), chỉ văn bản còn
  /// đang làm (bản ghi `don_doc` không bị dọn - văn bản xong/huỷ thì thôi cảnh báo), mới trước.
  List<UnitNudge> notArrived(DateTime now) {
    final latest = <String, UnitNudge>{};
    for (final n in nudges) {
      if (n.sender != me.id || !_openDoc(n.doc)) continue;
      final k = '${n.doc}|${n.recipient}';
      final cur = latest[k];
      if (cur == null || _newestFirst(n, cur) < 0) latest[k] = n;
    }
    return [
      for (final n in latest.values)
        if (n.notArrivedAt(now)) n,
    ]..sort(_newestFirst);
  }

  /// Mốc gần nhất (tuyệt đối) mà một đôn đốc sẽ chuyển sang "Chưa nhận" - giao diện hẹn vẽ lại lúc đó. Có `doc` ⇒ mọi đôn đốc của văn
  /// bản đó (bảng biên nhận hiện cả đôn đốc người khác gửi); không ⇒ đôn đốc mình gửi (thẻ Nhắc việc).
  DateTime? nextNotArrived(DateTime now, {String? doc}) {
    DateTime? best;
    for (final n in nudges) {
      final f = n.notArrivedFrom;
      final mine = doc == null ? n.sender == me.id && _openDoc(n.doc) : n.doc == doc && n.recipient != me.id;
      if (mine && f != null && f.isAfter(now) && (best == null || f.isBefore(best))) best = f;
    }
    return best;
  }

  /// Nhắc việc của ngày `today` (`YYYY-MM-DD`): bản tổng hợp trước, rồi theo độ gấp của mốc (mốc lạ cuối).
  List<UnitReminder> remindersOn(String today) => [
    for (final r in reminders)
      if (r.day == today && r.recipient == me.id) r,
  ]..sort((a, b) => a.mark != b.mark ? _urgency(a.mark).compareTo(_urgency(b.mark)) : a.doc.compareTo(b.doc));

  static int _urgency(UnitReminderMark m) => switch (m) {
    UnitReminderMark.summary => 0,
    UnitReminderMark.overdue => 1,
    UnitReminderMark.dueToday => 2,
    UnitReminderMark.oneDay => 3,
    UnitReminderMark.threeDays => 4,
    UnitReminderMark.other => 5,
  };

  /// Nội dung thẻ "Nhắc việc" tại thời điểm tuyệt đối `now` - MỘT nguồn cho thẻ và cho điều kiện "trống" của các màn chứa nó.
  UnitInbox inbox(DateTime now) => (
    stale: notArrived(now),
    toMe: [
      for (final n in nudgesToMe())
        if (n.reply == null && !n.replyPending && _openDoc(n.doc)) n,
    ].take(10).toList(),
    reminders: remindersOn(civilDate(vietnamWallClock(now))),
  );

  static int _newestFirst(UnitNudge a, UnitNudge b) {
    final x = a.sentAt?.millisecondsSinceEpoch ?? 0;
    final y = b.sentAt?.millisecondsSinceEpoch ?? 0;
    return x != y ? y.compareTo(x) : b.id.compareTo(a.id);
  }

  /// Người có thể chọn làm chủ trì/phối hợp trong bộ phận `dept` (đang hoạt động, không quản trị).
  List<UnitPerson> peopleIn(String? dept) => [
    for (final p in people.values)
      if (p.active && p.role != UnitRole.admin && (dept == null || p.dept == dept)) p,
  ]..sort((a, b) => a.name.compareTo(b.name));

  /// Lãnh đạo của đơn vị (chọn "lãnh đạo chỉ đạo").
  List<UnitPerson> get leaders => [
    for (final p in people.values)
      if (p.active && p.role == UnitRole.leader) p,
  ]..sort((a, b) => a.name.compareTo(b.name));
}

/// Hành động trên một văn bản (tên lệnh ở `quyen.json`).
enum UnitAction {
  register('sua_thong_tin_so'),
  assign('giao_viec'),
  distribute('phan_phoi'),
  delegate('phan_cong_trong_bo_phan'),
  progress('cap_nhat_tien_do'),
  complete('hoan_thanh'),
  reopen('mo_lai'),
  cancel('huy_viec'),
  changeDue('doi_han'),
  requestExtension('de_nghi_gia_han'),
  reviewExtension('duyet_gia_han'),
  nudge('don_doc'),
  trash('xoa_van_ban');

  const UnitAction(this.command);

  final String command;
}

/// Gợi ý nút theo vai trò, bám `quyen.json` + ràng buộc mục 3a. Máy chủ vẫn quyết định; sai lệch ⇒ lệnh bị từ chối và
/// hiện ở mục "bị từ chối".
abstract final class UnitPermissions {
  static bool _leaderScope(UnitPerson me, UnitDoc d) =>
      me.oversees.isEmpty ||
      (d.leadDept != null && me.oversees.contains(d.leadDept)) ||
      d.supportDepts.any(me.oversees.contains) ||
      d.directingLeader == me.id;

  /// Việc của CẢ văn bản: lãnh đạo có phân công chỉ khi bộ phận chủ trì trong danh sách; trưởng bộ phận chỉ khi bộ phận
  /// mình chủ trì (mục 3a).
  static bool _wholeDoc(UnitPerson me, UnitDoc d) => switch (me.role) {
    UnitRole.leader => me.oversees.isEmpty || (d.leadDept != null && me.oversees.contains(d.leadDept)),
    UnitRole.deptHead => me.dept != null && d.leadDept == me.dept,
    _ => false,
  };

  /// Giao việc: lãnh đạo có danh sách phụ trách chỉ khi bộ phận chủ trì hiện tại trống hoặc trong phạm vi (máy chủ `suaVanBan`
  /// TRUONG_GIAO_PHAM_VI - không gỡ được việc của bộ phận khác).
  static bool _canAssign(UnitPerson me, UnitDoc d) =>
      me.oversees.isEmpty || d.leadDept == null || me.oversees.contains(d.leadDept);

  static Set<UnitAction> of(UnitPerson me, UnitDoc d) {
    final out = <UnitAction>{};
    final open = d.state.open;
    final inDept = me.dept != null && d.touchesDept(me.dept!);
    switch (me.role) {
      case UnitRole.leader:
        if (!_leaderScope(me, d)) return out;
        out.add(UnitAction.register);
        if (open) out.add(UnitAction.progress);
        if (open && _canAssign(me, d)) out.add(UnitAction.assign);
        if (_wholeDoc(me, d)) {
          out.add(UnitAction.trash);
          if (open) out.addAll([UnitAction.complete, UnitAction.cancel, UnitAction.changeDue]);
          if (!open) out.add(UnitAction.reopen);
          if (open && d.waitingExtension != null && !d._pending('duyet_gia_han')) out.add(UnitAction.reviewExtension);
        }
      case UnitRole.deptHead:
        if (!inDept || !open) {
          if (_wholeDoc(me, d) && d.state == UnitDocState.done) out.add(UnitAction.reopen);
          return out;
        }
        out.addAll([UnitAction.delegate, UnitAction.progress]);
        if (_wholeDoc(me, d)) {
          out.add(UnitAction.complete);
          if (d.due != null && d.waitingExtension == null && !d._pending('de_nghi_gia_han')) {
            out.add(UnitAction.requestExtension);
          }
        }
      case UnitRole.clerk:
        out.addAll([UnitAction.register, UnitAction.trash]);
        if (open) out.add(UnitAction.distribute);
      case UnitRole.officer:
        if (!open) return out;
        if (d.handledBy(me.id)) out.add(UnitAction.progress);
        if (d.leadPerson == me.id) {
          out.add(UnitAction.complete);
          if (d.due != null && d.waitingExtension == null && !d._pending('de_nghi_gia_han')) {
            out.add(UnitAction.requestExtension);
          }
        }
      case UnitRole.admin || UnitRole.unknown:
        break;
    }
    return out;
  }

  /// Đính kèm tệp (`quyen.json` `them_tep`); văn bản phải đã có trên máy chủ.
  static bool canAddFile(UnitPerson me, UnitDoc d) =>
      !d.trashed &&
      !d.item.localOnly &&
      switch (me.role) {
        UnitRole.leader => _leaderScope(me, d),
        UnitRole.deptHead => me.dept != null && d.touchesDept(me.dept!),
        UnitRole.clerk => true,
        UnitRole.officer => d.handledBy(me.id),
        _ => false,
      };

  /// Xoá tệp (`xoa_tep`): văn thư, lãnh đạo trong phạm vi; người khác chỉ tệp mình tải lên trong 24 giờ.
  static bool canDeleteFile(
    UnitPerson me,
    UnitDoc d, {
    required String uploader,
    required int uploadedAtMs,
    required DateTime now,
  }) =>
      !d.trashed &&
      switch (me.role) {
        UnitRole.leader => _leaderScope(me, d),
        UnitRole.clerk => true,
        UnitRole.deptHead || UnitRole.officer =>
          uploader == me.id && now.millisecondsSinceEpoch - uploadedAtMs < const Duration(hours: 24).inMilliseconds,
        _ => false,
      };

  /// Đôn đốc (`quyen.json` `don_doc`: lãnh đạo trong phạm vi, trưởng bộ phận khi bộ phận mình chủ trì/phối hợp) văn bản đang làm, đã
  /// có trên máy chủ, không có lệnh đôn đốc đang chờ gửi. Người nhận chọn được tính riêng ([UnitSnapshot.nudgeTargets]).
  static bool canNudge(UnitPerson me, UnitDoc d) {
    if (!d.state.open || d.trashed || d.item.localOnly || d._pending('don_doc')) return false;
    return switch (me.role) {
      UnitRole.leader => _leaderScope(me, d),
      UnitRole.deptHead => me.dept != null && d.touchesDept(me.dept!),
      _ => false,
    };
  }

  /// Thao tác làm được trên nhiều văn bản một lúc, theo thứ tự nút.
  static const bulkActions = [
    UnitAction.assign,
    UnitAction.distribute,
    UnitAction.complete,
    UnitAction.reopen,
    UnitAction.cancel,
    UnitAction.trash,
  ];

  /// Văn bản `d` nhận được thao tác nhiều `a` không. Phân phối: văn bản đã có người chủ trì thì văn thư không đổi được bộ phận.
  static bool canBulk(UnitPerson me, UnitDoc d, UnitAction a) =>
      !d.trashed && !d.item.localOnly && of(me, d).contains(a) && !(a == UnitAction.distribute && d.leadPerson != null);

  /// Có thao tác nhiều nào cho vai trò này không (hiện nút "Chọn nhiều").
  static bool hasBulk(UnitRole role) => role != UnitRole.admin && role != UnitRole.unknown;

  /// Được xuất sổ đăng ký (ADR-0025): vai trò thấy đủ sổ. Công chức, trưởng bộ phận chỉ thấy một phần, xuất ra dễ bị hiểu nhầm là sổ của đơn vị.
  static bool canExportRegistry(UnitPerson me) =>
      me.role == UnitRole.clerk || (me.role == UnitRole.leader && me.oversees.isEmpty);

  /// Được xem lịch sử sửa (`quyen.json` `xem.lich_su`): như văn bản, trừ người chỉ được chia sẻ để xem.
  static bool canSeeHistory(UnitPerson me, UnitDoc d) {
    if (d.item.localOnly) return false;
    final handles = d.leadPerson == me.id || d.supportPeople.contains(me.id);
    return switch (me.role) {
      UnitRole.clerk => true,
      UnitRole.leader => _leaderScope(me, d),
      UnitRole.deptHead => handles || (me.dept != null && d.touchesDept(me.dept!)),
      UnitRole.officer => handles,
      _ => false,
    };
  }

  /// Được xem thùng rác (`quyen.json` `khoi_phuc_van_ban`).
  static bool canSeeTrash(UnitRole role) => role == UnitRole.clerk || role == UnitRole.leader;

  /// Được tạo văn bản mới (văn thư, lãnh đạo).
  static bool canCreate(UnitRole role) => role == UnitRole.clerk || role == UnitRole.leader;

  /// Trường thêm vào `tao_van_ban`: lãnh đạo có danh sách phụ trách phải THẤY văn bản mình tạo (máy chủ `taoVanBan` kiểm `duocXem`), mà
  /// văn bản mới chưa có bộ phận chủ trì ⇒ tự làm lãnh đạo chỉ đạo (rà độc lập TT4 mốc D).
  static Map<String, Object?> createExtras(UnitPerson me) =>
      me.role == UnitRole.leader && me.oversees.isNotEmpty ? {'lanh_dao_chi_dao': me.id} : const {};
}

String? _str(Object? v) => v is String && v.trim().isNotEmpty ? v : null;
int? _int(Object? v) => v is int ? v : (v is num ? v.toInt() : null);
List<String> _strings(Object? v) => v is List
    ? [
        for (final x in v)
          if (x is String && x.isNotEmpty) x,
      ]
    : const [];

/// UUIDv7 (RFC 9562) cho mã bản ghi mới tạo ở máy (lệnh `tao_van_ban`, `de_nghi_gia_han`): 48 bit mili-giây + 74 bit ngẫu
/// nhiên mật mã. Máy chủ và `tmylink-sync` kiểm đúng dạng v7.
String newUnitId({DateTime? now, Random? random}) {
  final r = random ?? Random.secure();
  final ms = (now ?? DateTime.now()).millisecondsSinceEpoch;
  final b = List<int>.generate(16, (_) => r.nextInt(256));
  for (var i = 0; i < 6; i++) {
    b[i] = (ms ~/ pow(2, 8 * (5 - i))) & 0xff;
  }
  b[6] = 0x70 | (b[6] & 0x0f);
  b[8] = 0x80 | (b[8] & 0x3f);
  final h = [for (final x in b) x.toRadixString(16).padLeft(2, '0')].join();
  return '${h.substring(0, 8)}-${h.substring(8, 12)}-${h.substring(12, 16)}-${h.substring(16, 20)}-${h.substring(20)}';
}
