import 'dart:async';
import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tmylink/src/app.dart';
import 'package:tmylink/src/bootstrap/platform.dart';
import 'package:tmylink/src/data/directory_repository.dart';
import 'package:tmylink/src/data/document_repository.dart';
import 'package:tmylink/src/data/memory_directory.dart';
import 'package:tmylink/src/data/memory_documents.dart';
import 'package:tmylink/src/services/app_lock.dart';
import 'package:tmylink/src/services/app_updater.dart';
import 'package:tmylink/src/services/app_window.dart';
import 'package:tmylink/src/services/attachment_files.dart';
import 'package:tmylink/src/services/data_backup.dart';
import 'package:tmylink/src/services/device_guard.dart';
import 'package:tmylink/src/services/key_storage.dart';
import 'package:tmylink/src/services/monitor_service.dart';
import 'package:tmylink/src/services/pack_picker.dart';
import 'package:tmylink/src/services/reminders.dart';
import 'package:tmylink/src/services/settings_store.dart';
import 'package:tmylink/src/services/system_badge.dart';
import 'package:tmylink/src/services/system_directory.dart';
import 'package:tmylink/src/services/table_files.dart';
import 'package:tmylink/src/services/tray_icon.dart';
import 'package:tmylink/src/services/unit_background.dart';
import 'package:tmylink/src/services/unit_mode.dart';
import 'package:tmylink/src/services/unit_repository.dart';
import 'package:tmylink/src/services/update_gate.dart';
import 'package:tmylink/src/services/url_opener.dart';

/// PIN giả: bộ kiểm = `fake$<pin>` (mật mã thật - Argon2id - được test trong crate Rust).
final class FakePin implements PinCrypto {
  @override
  Future<String> createVerifier(String pin) async => 'fake\$$pin';
  @override
  Future<bool> verify(String pin, String verifier) async => verifier == 'fake\$$pin';
  @override
  int lockoutSeconds(int failures) => failures < 5 ? 0 : 30;
}

final class FakeBiometric implements BiometricAuth {
  FakeBiometric({this.ok = false});
  bool ok;
  int calls = 0;
  @override
  Future<bool> available() async => ok;
  @override
  Future<bool> authenticate(BiometricText text) async {
    calls++;
    return ok;
  }
}

final class FakeUrlOpener implements UrlOpener {
  final opened = <String>[];
  final kinds = <LaunchKind>[];
  bool ok = true;
  @override
  Future<bool> launch(Uri uri, LaunchKind kind) async {
    opened.add(uri.toString());
    kinds.add(kind);
    return ok;
  }
}

final class FakePicker implements PackFilePicker {
  List<int>? next;
  Object? error;
  @override
  Future<List<int>?> pick({required String typeLabel}) async {
    if (error != null) throw error!;
    return next;
  }
}

/// Chọn/lưu tệp bảng giả: trả [next] khi chọn, ghi lại tệp đã lưu.
final class FakeAttachmentFiles implements AttachmentFiles {
  List<PickedAttachment> next = const [];
  Object? error;
  final opened = <(String, String, Uint8List)>[];
  int purges = 0;

  @override
  Future<List<PickedAttachment>> pick({required String typeLabel}) async {
    if (error case final e?) {
      error = null;
      throw e;
    }
    final r = next;
    next = const [];
    return r;
  }

  @override
  Future<void> open(String name, String mime, Uint8List data) async => opened.add((name, mime, data));

  @override
  Future<void> purge({Duration? olderThan}) async => purges++;
}

final class FakeTableFiles implements TableFiles {
  Uint8List? next;
  Object? error;
  bool cancelSave = false;
  final saved = <(String, String, Uint8List)>[];

  @override
  Future<Uint8List?> pick({required String typeLabel}) async {
    if (error != null) throw error!;
    return next;
  }

  /// Tệp `.tsubak` trả về ở lần chọn kế.
  Uint8List? nextBackup;

  @override
  Future<Uint8List?> pickBackup({required String typeLabel}) async {
    if (error != null) throw error!;
    return nextBackup;
  }

  @override
  Future<bool> save({required String suggestedName, required String mimeType, required Uint8List bytes}) async {
    if (error != null) throw error!;
    if (cancelSave) return false;
    saved.add((suggestedName, mimeType, bytes));
    return true;
  }
}

/// Thông báo giả: ghi lại lịch đã lập.
final class FakeNotifier implements ReminderNotifier {
  @override
  bool supported = true;
  bool allowed = true;

  /// Trả lời của hộp thoại quyền hệ thống giả.
  bool grantOnRequest = true;
  int requests = 0;
  int replaces = 0;
  Object? failWith;
  final scheduled = <int, ReminderNotice>{};

  /// Mọi mã đã bị huỷ qua [replace] (theo thứ tự).
  final cancelled = <int>[];
  final tapController = StreamController<String>();

  @override
  Future<bool> permitted() async => allowed;
  @override
  Future<bool> requestPermission() async {
    requests++;
    allowed = grantOnRequest;
    return allowed;
  }

  @override
  Future<void> replace(Iterable<int> slots, List<ReminderNotice> notices) async {
    if (failWith != null) throw failWith!;
    replaces++;
    // Như plugin thật: `cancel(id)` gỡ cả lịch đang chờ LẪN thông báo đang hiện cùng mã.
    cancelled.addAll(slots);
    slots.forEach(scheduled.remove);
    slots.forEach(shown.remove);
    for (final n in notices) {
      scheduled[n.id] = n;
    }
  }

  @override
  Stream<String> get taps => tapController.stream;

  /// Thông báo tức thì đã hiện (giám sát).
  final shown = <int, (String, String, String)>{};

  /// Kênh của từng thông báo tức thì.
  final channels = <int, NoticeChannel>{};

  @override
  Future<void> show(
    int id,
    String title,
    String body, {
    required String payload,
    NoticeChannel channel = NoticeChannel.monitor,
  }) async {
    if (failWith != null) throw failWith!;
    shown[id] = (title, body, payload);
    channels[id] = channel;
  }
}

final class FakePlatform implements PlatformBindings {
  FakePlatform({MemoryDirectoryRepository? repo, MemoryDocumentRepository? docs, DateTime? now})
    : repo = repo ?? sampleRepository(),
      docs = docs ?? sampleDocuments(),
      clock = now ?? fakeNow;
  final MemoryDirectoryRepository repo;
  final MemoryDocumentRepository docs;
  DateTime clock;
  @override
  final FakeMonitorBackground monitorBackground = FakeMonitorBackground();
  @override
  DateTime now() => clock;
  @override
  final MemoryKeyStorage storage = MemoryKeyStorage();
  @override
  UnitActivator? unit;
  @override
  UnitRepository? unitData;
  @override
  UnitLinkSource unitLinks = const NoUnitLinks();
  @override
  final PinCrypto pin = FakePin();
  @override
  final FakeBiometric biometric = FakeBiometric();
  @override
  final FakeUrlOpener urls = FakeUrlOpener();
  @override
  final FakeNotifier notifier = FakeNotifier();
  @override
  final FakePicker packPicker = FakePicker();
  @override
  final FakeTableFiles tableFiles = FakeTableFiles();
  @override
  final FakeAttachmentFiles attachmentFiles = FakeAttachmentFiles();
  @override
  final FakeUpdateChecker updates = FakeUpdateChecker();
  @override
  final FakeAppUpdater updater = FakeAppUpdater();
  @override
  final FakeSystemDirectory systemDirectory = FakeSystemDirectory();
  @override
  final FakeSystemBadge systemBadge = FakeSystemBadge();
  @override
  final FakeDeviceGuard guard = FakeDeviceGuard();
  @override
  final FakeAppWindow window = FakeAppWindow();
  @override
  UnitBackground unitBackground = const NoUnitBackground();
  @override
  TrayIcon tray = const NoTrayIcon();
  @override
  String get coreVersion => '0.1.0';
  DirectoryOpenResult? result;

  /// Giữ việc mở kho lại tới khi xong (test khởi động ẩn).
  Future<void>? openGate;
  int resets = 0;

  /// Sao lưu giả (P7); `null` ⇒ ẩn mục sao lưu như trên web.
  DataBackup? backup;

  @override
  Future<DirectoryOpenResult> openDirectory() async {
    if (openGate case final g?) await g;
    return result ?? DirectoryReady(repo, docs, backup: backup);
  }

  @override
  Future<DirectoryOpenResult> resetDirectory() async {
    resets++;
    result = null;
    return DirectoryReady(repo, docs, backup: backup);
  }
}

/// Cửa sổ giả: đếm số lần đưa app xuống nền (Quay lại trên modal cập nhật/không chính thức).
final class FakeAppWindow implements AppWindow {
  int backgrounded = 0;
  @override
  Future<void> moveToBackground() async => backgrounded++;
}

/// Khay Windows giả: ghi mọi lời gọi; [visible] đổi như runner báo "hidden"/"shown".
final class FakeTray implements TrayIcon {
  FakeTray({bool startedHidden = false}) : visible = ValueNotifier(!startedHidden);

  final ValueNotifier<bool> visible;
  final autostartState = ValueNotifier(AutostartState.off);

  /// Người dùng đã tắt mục khởi động trong Cài đặt Windows.
  bool blocked = false;
  final calls = <String>[];

  @override
  bool get supported => true;
  @override
  ValueNotifier<bool> get windowVisible => visible;
  @override
  ValueNotifier<AutostartState> get autostart => autostartState;
  @override
  Future<void> setEnabled(bool on) async => calls.add('enabled=$on');
  @override
  Future<void> refreshAutostart() async {}
  @override
  Future<void> setAutostart(bool on) async {
    calls.add('autostart=$on');
    autostartState.value = !on ? AutostartState.off : (blocked ? AutostartState.blocked : AutostartState.on);
  }

  String status = '';
  @override
  Future<void> setStatus(String text) async => status = text;

  @override
  Future<void> show() async {
    calls.add('show');
    visible.value = true;
  }

  @override
  Future<void> quitIfNeverShown() async => calls.add('quit');
  @override
  Future<void> remove() async => calls.add('remove');
}

/// Huy hiệu hệ điều hành giả: ghi lại mọi lần đặt (mức, nhãn).
final class FakeSystemBadge implements SystemBadge {
  final calls = <(UpdateBadge, String)>[];
  (UpdateBadge, String)? get last => calls.isEmpty ? null : calls.last;

  @override
  Future<void> show(UpdateBadge badge, String label) async => calls.add((badge, label));
}

/// Danh bạ hệ thống giả: mặc định không có nguồn (như bản dựng chưa có khoá production).
final class FakeSystemDirectory implements SystemDirectorySource {
  SystemDirectoryDto? held;
  SystemDirectoryCheckDto checkResult = const SystemDirectoryCheckDto(outcome: SystemDirectoryOutcome.noSource);
  Object? checkError;
  int checks = 0;

  @override
  Future<SystemDirectoryDto?> current() async => held;

  @override
  Future<SystemDirectoryCheckDto> check() async {
    checks++;
    final e = checkError;
    if (e != null) throw e;
    return checkResult;
  }
}

/// Cổng phiên bản giả: mặc định "không biết" (không khoá) ⇒ các test khác không bị modal che.
final class FakeUpdateChecker implements UpdateChecker {
  UpdateGateDto cachedResult = unknownUpdateGate;
  UpdateGateDto? checkResult;
  int checks = 0;

  @override
  UpdateGateDto cached() => cachedResult;

  @override
  Future<UpdateGateDto> check() async {
    checks++;
    return checkResult ?? cachedResult;
  }
}

/// Quyết định cổng giả (bản kê đã kiểm chữ ký - phần kiểm chữ ký test ở `crates/tmylink-core/tests/integrity.rs`).
UpdateGateDto fakeGate({
  required int behind,
  String latest = '26.12.1501',
  String updateUrl = 'https://tmylink.tsumind.com/tai-ve/',
}) => UpdateGateDto(
  locked: behind > 0,
  latest: behind > 0 ? latest : null,
  updateUrl: updateUrl,
  behind: behind,
  badge: switch (behind) {
    0 => UpdateBadge.none,
    1 => UpdateBadge.warning,
    _ => UpdateBadge.critical,
  },
  fresh: true,
);

Future<SettingsStore> freshSettings([Map<String, Object> values = const {}]) async {
  SharedPreferences.setMockInitialValues(values);
  return SettingsStore(await SharedPreferences.getInstance());
}

// ---- Dữ liệu GIẢ (PLAN mục 8): tên miền `.example`, không phải hệ thống thật. ----

const fakeFingerprint = 'A1B2-C3D4-E5F6-0718-293A-4B5C-6D7E-8F90';

GroupDto fakeGroup(String id, String name, String icon, int order, {String? unit}) =>
    GroupDto(id: id, name: name, icon: icon, sortOrder: order, unitId: unit);

SystemDto fakeSystem(
  String id,
  String name, {
  String? group,
  String description = '',
  bool sso = false,
  bool pinned = false,
  bool monitor = false,
  int order = 0,
  String? pack = 'goi-mau',
  String? movedFrom,
}) => SystemDto(
  id: id,
  groupId: group,
  name: name,
  url: 'https://$id.example/',
  description: description,
  sso: sso,
  packId: pack,
  sortOrder: order,
  pinned: pinned,
  monitor: monitor,
  movedFrom: movedFrom,
);

List<GroupDto> sampleGroups() => [
  fakeGroup('g1', 'Bộ Mẫu Một', 'local_hospital', 0, unit: 'goi-mau'),
  fakeGroup('g2', 'Sở Thử Nghiệm', 'gavel', 1, unit: 'goi-mau'),
  fakeGroup('g3', 'Hệ thống SSO tỉnh Mẫu', 'key', 2, unit: 'goi-mau'),
];

List<SystemDto> sampleSystems() => [
  fakeSystem('motcua', 'Hệ thống Một cửa điện tử (mẫu)', group: 'g1', description: 'Tiếp nhận hồ sơ - dữ liệu giả'),
  fakeSystem('dvc', 'Cổng Dịch vụ công thử nghiệm', group: 'g1', description: 'Dịch vụ công trực tuyến mẫu', order: 1),
  fakeSystem('hotich', 'Hộ tịch điện tử (mẫu)', group: 'g2', description: 'Đăng ký khai sinh, kết hôn', order: 2),
  fakeSystem('vanban', 'Quản lý văn bản và điều hành', group: 'g3', sso: true, description: 'Đăng nhập SSO tỉnh'),
  fakeSystem('thudientu', 'Thư điện tử công vụ (mẫu)', group: 'g3', sso: true, order: 1),
  fakeSystem('riengtu', 'Trang tự thêm của tôi', pack: null, description: 'Mục người dùng tự thêm'),
];

PackPreview fakePreview({
  PackStatus status = PackStatus.first,
  int serial = 3,
  int? installed,
  List<String> privateTargets = const [],
}) => PackPreview(
  packId: 'goi-moi',
  publisher: 'UBND xã Mẫu Thử',
  unitName: 'UBND xã Mẫu Thử',
  province: 'Tỉnh Mẫu',
  serial: serial,
  issuedMs: DateTime.utc(2026, 12, 1).millisecondsSinceEpoch,
  expiresMs: DateTime.utc(2027, 12, 1).millisecondsSinceEpoch,
  groupCount: 1,
  systems: const [
    PackSystemPreview(key: 'moi', name: 'Hệ thống mới (mẫu)', url: 'https://moi.example/', monitorSuggested: true),
    PackSystemPreview(key: 'phu', name: 'Hệ thống phụ (mẫu)', url: 'https://phu.example/', monitorSuggested: false),
  ],
  fingerprint: fakeFingerprint,
  status: status,
  installedSerial: installed,
  privateTargets: privateTargets,
);

MemoryDirectoryRepository sampleRepository({bool empty = false}) => MemoryDirectoryRepository(
  groups: empty ? const [] : sampleGroups(),
  systems: empty ? const [] : sampleSystems(),
  health: empty ? const [] : sampleHealth(),
  packs: {
    'goi-moi': (
      fakePreview(),
      [fakeGroup('gm', 'Nhóm gói mới', 'apartment', 5, unit: 'goi-moi')],
      [fakeSystem('moi', 'Hệ thống mới (mẫu)', group: 'gm', pack: 'goi-moi')],
    ),
    'goi-cap-nhat': (fakePreview(status: PackStatus.update, serial: 4, installed: 3), const [], const []),
    'goi-noi-bo': (
      fakePreview(status: PackStatus.update, serial: 5, installed: 3, privateTargets: ['10.1.2.0/24', 'noibo.example']),
      const [],
      const [],
    ),
    'goi-y-het': (fakePreview(status: PackStatus.unchanged), const [], const []),
  },
);

HealthBucketDto fakeBucket(int up, [int slow = 0, int down = 0, int? ms]) =>
    HealthBucketDto(up: up, slow: slow, down: down, avgLatencyMs: up + slow > 0 ? (ms ?? 240) : null);

/// Tình trạng giám sát GIẢ 7 ngày tới [fakeNow]: tốt, chậm + chứng thư sắp hết hạn, sập, chưa kiểm, đã tắt.
List<SystemHealthDto> sampleHealth() {
  final at = fakeNow.subtract(const Duration(minutes: 12)).millisecondsSinceEpoch;
  ProbeDto probe(HealthState s, int ms, {int certDays = 90, String? error}) => ProbeDto(
    checkedMs: at,
    state: s,
    httpStatus: s == HealthState.down ? null : 200,
    latencyMs: ms,
    certExpiresMs: fakeNow.add(Duration(days: certDays)).millisecondsSinceEpoch,
    error: error,
  );
  return [
    SystemHealthDto(
      systemId: 'motcua',
      name: 'Hệ thống Một cửa điện tử (mẫu)',
      monitor: true,
      latest: probe(HealthState.up, 180),
      buckets: [for (var i = 0; i < 7; i++) fakeBucket(288, 0, 0, 170 + i * 5)],
    ),
    SystemHealthDto(
      systemId: 'dvc',
      name: 'Cổng Dịch vụ công thử nghiệm',
      monitor: true,
      latest: probe(HealthState.slow, 4200, certDays: 9),
      buckets: [
        fakeBucket(288),
        fakeBucket(280, 8),
        fakeBucket(288),
        fakeBucket(270, 12, 6),
        fakeBucket(288),
        fakeBucket(260, 28),
        fakeBucket(80, 30),
      ],
    ),
    SystemHealthDto(
      systemId: 'hotich',
      name: 'Hộ tịch điện tử (mẫu)',
      monitor: true,
      latest: probe(HealthState.down, 15000, error: 'monitor.connect'),
      buckets: [
        fakeBucket(288),
        fakeBucket(288),
        fakeBucket(288),
        fakeBucket(288),
        fakeBucket(200, 0, 88),
        fakeBucket(0, 0, 288),
        fakeBucket(0, 0, 110),
      ],
    ),
    const SystemHealthDto(systemId: 'vanban', name: 'Quản lý văn bản và điều hành', monitor: true, buckets: []),
    SystemHealthDto(
      systemId: 'riengtu',
      name: 'Trang tự thêm của tôi',
      monitor: false,
      buckets: [fakeBucket(100), fakeBucket(60), for (var i = 0; i < 5; i++) fakeBucket(0)],
    ),
  ];
}

/// "Hôm nay" cố định của test/golden: 02/12/2026 09:00 giờ máy.
final fakeNow = DateTime(2026, 12, 2, 9);

DocumentDto fakeDoc(
  String id, {
  DocDirection direction = DocDirection.incoming,
  String number = '',
  String summary = 'Văn bản giả',
  String issuer = 'UBND tỉnh Mẫu',
  String assignee = '',
  String leader = '',
  String? issued,
  String? due,
  DocStatus status = DocStatus.new_,
  int priority = 0,
  int updated = 0,
}) => DocumentDto(
  id: id,
  direction: direction,
  number: number,
  issuedOn: issued,
  issuer: issuer,
  summary: summary,
  assignee: assignee,
  department: 'Văn phòng (giả)',
  dueOn: due,
  status: status,
  priority: priority,
  doneOn: status == DocStatus.done ? '2026-11-30' : null,
  updatedMs: 1_780_000_000_000 + updated,
  leader: leader,
  coDepartments: '',
  expectedOutput: '',
  remark: '',
);

/// Sổ văn bản GIẢ: đủ các tình trạng hạn so với [fakeNow] (quá hạn, hôm nay, sắp tới, còn xa, đã xong, không hạn).
MemoryDocumentRepository sampleDocuments({bool empty = false}) => MemoryDocumentRepository(
  empty
      ? const []
      : [
          fakeDoc(
            'd1',
            number: '101/UBND-VP',
            summary: 'Kế hoạch chuyển đổi số năm 2027 (giả)',
            assignee: 'Nguyễn Văn Mẫu',
            issued: '2026-11-20',
            due: '2026-11-28',
            status: DocStatus.inProgress,
            priority: 1,
            updated: 1,
          ),
          fakeDoc(
            'd2',
            number: '45/SNV-TCBC',
            summary: 'Báo cáo số lượng cán bộ, công chức (giả)',
            issuer: 'Sở Thử Nghiệm',
            assignee: 'Trần Thị Thử',
            issued: '2026-11-25',
            due: '2026-12-02',
            updated: 2,
          ),
          fakeDoc(
            'd3',
            number: '12/TB-UBND',
            summary: 'Thông báo lịch tiếp công dân tháng 12 (giả)',
            issued: '2026-11-30',
            due: '2026-12-04',
            priority: 2,
            updated: 3,
          ),
          fakeDoc(
            'd4',
            number: '230/QĐ-UBND',
            summary: 'Quyết định kiện toàn tổ công tác (giả)',
            issued: '2026-11-01',
            due: '2026-12-31',
            status: DocStatus.new_,
            updated: 4,
          ),
          fakeDoc(
            'd5',
            number: '07/CV-VP',
            summary: 'Công văn đề nghị cung cấp số liệu (giả)',
            issued: '2026-11-10',
            due: '2026-11-20',
            status: DocStatus.done,
            updated: 5,
          ),
          fakeDoc('d6', summary: 'Giấy mời họp giao ban (giả, chưa có số)', issued: '2026-12-01', updated: 6),
          fakeDoc(
            'd7',
            direction: DocDirection.outgoing,
            number: '88/UBND-VP',
            summary: 'Báo cáo kết quả cải cách hành chính (giả)',
            issuer: 'Sở Thử Nghiệm',
            issued: '2026-11-29',
            due: '2026-12-05',
            updated: 7,
          ),
        ],
);

/// Dựng app với nền tảng giả, đợi mở kho xong.
Future<(FakePlatform, SettingsStore)> pumpApp(
  WidgetTester tester, {
  FakePlatform? platform,
  Map<String, Object> prefs = const {},
  Size size = const Size(1366, 768),
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final p = platform ?? FakePlatform();
  final s = await freshSettings({'locale': 'vi', ...prefs});
  await tester.pumpWidget(TmyApp(platform: p, settings: s));
  await precacheLogo(tester);
  await tester.pumpAndSettle();
  return (p, s);
}

/// Nút "Nhập gói cấu hình" nằm ở Cài đặt > Nâng cao (QT4 mục 4): mở Cài đặt rồi bấm nút.
Future<void> tapPackImport(WidgetTester tester) async {
  final nutNhap = find.widgetWithText(OutlinedButton, 'Nhập gói cấu hình');
  if (nutNhap.evaluate().isEmpty) {
    await tester.tap(find.text('Cài đặt').first);
    await tester.pumpAndSettle();
  }
  await tester.ensureVisible(nutNhap);
  await tester.pumpAndSettle();
  await tester.tap(nutNhap);
}

/// Logo sản phẩm ở thanh bên là ảnh asset: giải mã ảnh chạy bất đồng bộ thật ⇒ nạp trước để golden và ảnh website
/// có logo. Hai bản: mặc định (nền Tối) và -light (nền Sáng).
Future<void> precacheLogo(WidgetTester tester) async {
  await tester.runAsync(() async {
    for (final ten in const ['tmylink-mark.png', 'tmylink-mark-light.png']) {
      await precacheImage(AssetImage('assets/brand/$ten'), tester.element(find.byType(TmyApp)));
    }
  });
}

/// Mở màn Sổ văn bản qua thanh điều hướng.
Future<void> openDocuments(WidgetTester tester) async {
  await tester.tap(find.byIcon(Icons.description_outlined).first);
  await tester.pumpAndSettle();
}

/// Mở trang Tổng quan qua thanh điều hướng.
Future<void> openDashboard(WidgetTester tester) async {
  await tester.tap(find.byIcon(Icons.space_dashboard_outlined).first);
  await tester.pumpAndSettle();
}

/// Tệp nhập GIẢ (3 dòng, 1 dòng thiếu trích yếu) cho test + golden màn nhập.
DocumentInput importInput(String summary, String number) => DocumentInput(
  direction: DocDirection.incoming,
  number: number,
  issuer: 'UBND xã Mẫu',
  summary: summary,
  assignee: '',
  department: '',
  status: DocStatus.new_,
  priority: 0,
  leader: '',
  coDepartments: '',
  expectedOutput: '',
  remark: '',
);

MemoryImport sampleImport() => MemoryImport(
  preview: ImportPreview(
    kind: TableKind.xlsx,
    headers: ['STT', 'Số, ký hiệu', 'Trích yếu', 'Hạn xử lý'],
    mapping: [null, DocField.number, DocField.summary, DocField.dueOn],
    sample: [
      ['1', '15/GIA', 'Kế hoạch giả nhập từ tệp', '10/12/2026'],
      ['2', '16/GIA', 'Báo cáo giả nhập từ tệp', ''],
      ['3', '17/GIA', '', ''],
    ],
    sampleLines: Uint32List.fromList([2, 3, 4]),
    rowCount: 3,
    sheets: const ['Cán bộ Giả A'],
    sheetRows: Uint32List.fromList([3]),
  ),
  result: const ImportCheck(
    valid: 2,
    issues: [ImportIssue(line: 4, kind: ImportIssueKind.empty, field: 'summary', sheet: '')],
  ),
  toInsert: [importInput('Kế hoạch giả nhập từ tệp', '15/GIA'), importInput('Báo cáo giả nhập từ tệp', '16/GIA')],
);

Future<void> openMenu(WidgetTester tester, String key) async {
  await tester.tap(find.byKey(const ValueKey('doc-transfer')));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(ValueKey(key)));
  await tester.pumpAndSettle();
}

/// Mở màn nhập tệp với [sampleImport] (qua hộp cảnh báo văn bản mật).
Future<MemoryImport> openSampleImport(WidgetTester tester, FakePlatform p) async {
  final draft = sampleImport();
  p.docs.nextImport = draft;
  p.tableFiles.next = Uint8List.fromList([1, 2, 3]);
  await openMenu(tester, 'doc-import');
  await tester.tap(find.byKey(const ValueKey('import-pick')));
  await tester.pumpAndSettle();
  return draft;
}

/// Lịch nền giả: ghi lại lần lập/huỷ.
final class FakeMonitorBackground implements MonitorBackground {
  @override
  bool osScheduled = false;
  final calls = <String>[];
  @override
  Future<void> schedule({required int intervalMin, required bool allowMetered}) async =>
      calls.add('schedule $intervalMin ${allowMetered ? 'metered' : 'wifi'}');
  @override
  Future<void> cancel() async => calls.add('cancel');
}

/// Cập nhật một chạm giả: test điều khiển luồng tải bằng [events] và ghi lại lời gọi.
final class FakeAppUpdater implements AppUpdater {
  @override
  UpdateRoute route = UpdateRoute.nsis;
  StreamController<UpdateProgressEvent>? events;
  final downloads = <String>[];
  final installed = <UpdatePackage?>[];
  int cancels = 0;
  int cleans = 0;
  int quits = 0;

  /// Lỗi ném ra ở [install] (vd. `update.hash_mismatch` khi kiểm lại).
  UpdateFailure? installError;

  @override
  Stream<UpdateProgressEvent> download(String latest) {
    downloads.add(latest);
    return (events = StreamController<UpdateProgressEvent>()).stream;
  }

  @override
  void cancel() {
    cancels++;
    events?.addError(const UpdateFailure('update.cancelled'));
  }

  @override
  Future<void> install(UpdatePackage? package) async {
    installed.add(package);
    final e = installError;
    if (e != null) throw e;
  }

  @override
  void clean() => cleans++;

  @override
  Future<void> quit() async => quits++;
}

/// Bảo vệ thiết bị giả (P11): mặc định như máy tính (không công tắc chụp màn hình - golden 1366 là Windows), kiểm chữ ký đạt.
/// Test Android đặt [captureControl] = true.
final class FakeDeviceGuard implements DeviceGuard {
  @override
  bool captureControl = false;
  bool allow = false;
  bool? officialResult = true;
  @override
  Future<bool?> captureAllowed() async => readFails ? null : allow;
  bool readFails = false;
  @override
  Future<void> setCaptureAllowed(bool v) async => allow = v;
  @override
  Future<bool?> official() async => officialResult;
}

/// Lịch đồng bộ nền chế độ Đơn vị giả: ghi mọi lần bật/tắt.
final class FakeUnitBackground implements UnitBackground {
  final calls = <bool>[];

  @override
  Future<void> setEnabled(bool on) async => calls.add(on);
}
