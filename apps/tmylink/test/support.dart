import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tmylink/src/app.dart';
import 'package:tmylink/src/bootstrap/platform.dart';
import 'package:tmylink/src/data/directory_repository.dart';
import 'package:tmylink/src/data/memory_directory.dart';
import 'package:tmylink/src/services/app_lock.dart';
import 'package:tmylink/src/services/key_storage.dart';
import 'package:tmylink/src/services/pack_picker.dart';
import 'package:tmylink/src/services/settings_store.dart';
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
  Future<bool> authenticate(String reason) async {
    calls++;
    return ok;
  }
}

final class FakeUrlOpener implements UrlOpener {
  final opened = <String>[];
  bool ok = true;
  @override
  Future<bool> open(String url) async {
    if (safeHttpsUri(url) == null) return false;
    opened.add(url);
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

final class FakePlatform implements PlatformBindings {
  FakePlatform({MemoryDirectoryRepository? repo}) : repo = repo ?? sampleRepository();
  final MemoryDirectoryRepository repo;
  @override
  final MemoryKeyStorage storage = MemoryKeyStorage();
  @override
  final PinCrypto pin = FakePin();
  @override
  final FakeBiometric biometric = FakeBiometric();
  @override
  final FakeUrlOpener urls = FakeUrlOpener();
  @override
  final FakePicker packPicker = FakePicker();
  @override
  String get coreVersion => '0.1.0';
  DirectoryOpenResult? result;
  int resets = 0;

  @override
  Future<DirectoryOpenResult> openDirectory() async => result ?? DirectoryReady(repo);

  @override
  Future<DirectoryOpenResult> resetDirectory() async {
    resets++;
    result = null;
    return DirectoryReady(repo);
  }
}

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
  int order = 0,
  String? pack = 'goi-mau',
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

PackPreview fakePreview({PackStatus status = PackStatus.first, int serial = 3, int? installed}) => PackPreview(
  packId: 'goi-moi',
  publisher: 'UBND xã Mẫu Thử',
  unitName: 'UBND xã Mẫu Thử',
  province: 'Tỉnh Mẫu',
  serial: serial,
  issuedMs: DateTime.utc(2026, 12, 1).millisecondsSinceEpoch,
  expiresMs: DateTime.utc(2027, 12, 1).millisecondsSinceEpoch,
  groupCount: 1,
  systems: const [PackSystemPreview(name: 'Hệ thống mới (mẫu)', url: 'https://moi.example/')],
  fingerprint: fakeFingerprint,
  status: status,
  installedSerial: installed,
);

MemoryDirectoryRepository sampleRepository({bool empty = false}) => MemoryDirectoryRepository(
  groups: empty ? const [] : sampleGroups(),
  systems: empty ? const [] : sampleSystems(),
  packs: {
    'goi-moi': (
      fakePreview(),
      [fakeGroup('gm', 'Nhóm gói mới', 'apartment', 5, unit: 'goi-moi')],
      [fakeSystem('moi', 'Hệ thống mới (mẫu)', group: 'gm', pack: 'goi-moi')],
    ),
    'goi-cap-nhat': (fakePreview(status: PackStatus.update, serial: 4, installed: 3), const [], const []),
    'goi-y-het': (fakePreview(status: PackStatus.unchanged), const [], const []),
  },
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
  await tester.pumpAndSettle();
  return (p, s);
}
