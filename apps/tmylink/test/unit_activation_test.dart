// TT4 mốc B: kích hoạt chế độ Đơn vị - dọn sạch khi lỗi, màn kích hoạt, khoá app bắt buộc, App Link khớp vân tay ghim.
// Dữ liệu giả (họ tên, đơn vị giả) - không dùng dữ liệu thật.
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/l10n/app_localizations_vi.dart';
import 'package:tmylink/src/app_scope.dart';
import 'package:tmylink/src/bridge/generated/api/error.dart';
import 'package:tmylink/src/bridge/generated/api/unit_sync.dart';
import 'package:tmylink/src/features/shell/home_shell.dart';
import 'package:tmylink/src/features/unit/unit_activation_page.dart';
import 'package:tmylink/src/services/device_key.dart';
import 'package:tmylink/src/services/key_storage.dart';
import 'package:tmylink/src/services/unit_mode.dart';

import 'support.dart';

final class FakeDeviceKeys implements DeviceKeyStore {
  bool exists = false;
  int deleted = 0;
  Object? createError;

  @override
  String get platform => 'android';

  @override
  Future<DeviceKeyInfo> create() async {
    if (createError case final e?) throw e;
    exists = true;
    return DeviceKeyInfo(publicKeySpki: Uint8List.fromList([1, 2, 3]), hardware: true, deviceName: 'Máy giả');
  }

  @override
  Future<Uint8List> sign(Uint8List data) async => Uint8List(64);

  @override
  Future<void> delete() async {
    deleted++;
    exists = false;
  }

  @override
  Future<bool> authenticate({required String title, required String reason}) async => true;
}

const _activation = UnitActivation(
  device: 'tb-gia',
  account: 'tk-gia',
  fullName: 'Nguyễn Văn Giả',
  unit: 'dv-gia',
  unitName: 'UBND xã Giả Lập',
);

/// Bộ kích hoạt với lõi giả: ghi lại lời gọi, [error] ⇒ máy chủ từ chối.
/// Kho bí mật ghi hồ sơ hỏng [failProfileWrites] lần.
final class FlakyStorage implements KeyStorage {
  final Map<String, String> values = {};
  int failProfileWrites = 0;

  /// Chạy một lần, ngay sau khi xoá hồ sơ.
  void Function()? afterProfileDelete;

  @override
  Future<String?> read(String key) async => values[key];

  @override
  Future<void> write(String key, String value) async {
    if (key == UnitSecretKeys.profile && failProfileWrites > 0) {
      failProfileWrites--;
      throw StateError('ghi hỏng');
    }
    values[key] = value;
  }

  @override
  Future<void> delete(String key) async {
    values.remove(key);
    if (key != UnitSecretKeys.profile) return;
    final f = afterProfileDelete;
    afterProfileDelete = null;
    f?.call();
  }
}

({RustUnitActivator unit, FakeDeviceKeys keys, FlakyStorage storage, List<String> calls}) _activator({
  Object? error,
  bool lock = true,
}) {
  final keys = FakeDeviceKeys();
  final storage = FlakyStorage();
  final calls = <String>[];
  final unit = RustUnitActivator(
    env: UnitEnv.staging,
    keys: keys,
    storage: storage,
    cachePath: '/gia/don-vi/ban-dem.db',
    lockEnabled: () async => lock,
    newDbKey: () async => Uint8List(32),
    wipe: (p) async => calls.add('wipe:$p'),
    activateFn:
        ({
          required env,
          required cachePath,
          required dbKey,
          required code,
          required publicKeySpki,
          required deviceName,
          required platform,
          required hardwareKey,
        }) async {
          calls.add('activate:$code:$deviceName:$platform:${publicKeySpki.length}');
          if (error != null) throw error;
          return _activation;
        },
  );
  return (unit: unit, keys: keys, storage: storage, calls: calls);
}

/// Bộ kích hoạt giả cho test giao diện.
final class FakeUnit implements UnitActivator {
  UnitProfile? profile;
  Object? error;
  String? lastCode;
  int leaves = 0;

  @override
  String? parseCode(String input) => _parse(input);

  @override
  Future<UnitProfile?> current() async => profile;

  @override
  Future<bool> hasLocalData() async => profile != null;

  @override
  Future<void> finishInterruptedWipe() async {}

  @override
  Future<UnitProfile> confirm() async => profile = profile!.copyWith(confirmed: true);

  @override
  Future<UnitProfile> activate(String code) async {
    lastCode = code;
    if (error case final e?) throw e;
    return profile = const UnitProfile(
      device: 'tb-gia',
      account: 'tk-gia',
      unit: 'dv-gia',
      fullName: 'Nguyễn Văn Giả',
      unitName: 'UBND xã Giả Lập',
      hardwareKey: true,
    );
  }

  @override
  Future<void> leave() async {
    leaves++;
    profile = null;
  }
}

/// Chuẩn hoá mã giả (bản Rust có test riêng trong `unit_sync.rs`).
String? _parse(String s) {
  final t = s.replaceAll(RegExp(r'[\s-]'), '').toUpperCase();
  return t.length == 12 ? t : null;
}

ApiError _serverError(String detail) => ApiError(code: 'unit.may_chu', detail: detail);

void main() {
  group('RustUnitActivator', () {
    test('kích hoạt thành công: lưu hồ sơ + khoá bản đệm, gửi khoá công khai và tên máy', () async {
      final a = _activator();
      final p = await a.unit.activate('ABCDEFGHJKMN');
      expect(p.fullName, 'Nguyễn Văn Giả');
      expect(p.hardwareKey, isTrue);
      expect(a.calls, ['wipe:/gia/don-vi/ban-dem.db', 'activate:ABCDEFGHJKMN:Máy giả:android:3']);
      expect(a.storage.values[UnitSecretKeys.dbKey], base64Encode(Uint8List(32)));
      expect((await a.unit.current())?.unitName, 'UBND xã Giả Lập');
      expect(a.keys.exists, isTrue);
      // Đã kích hoạt ⇒ không kích hoạt chồng.
      await expectLater(a.unit.activate('ABCDEFGHJKMN'), throwsStateError);
    });

    test('máy chủ từ chối ⇒ dọn khoá thiết bị, khoá bản đệm, tệp bản đệm; không có hồ sơ', () async {
      final a = _activator(error: _serverError('máy chủ 401 ma_khong_hop_le'));
      await expectLater(a.unit.activate('ABCDEFGHJKMN'), throwsA(isA<ApiError>()));
      expect(a.keys.exists, isFalse);
      expect(a.keys.deleted, 1);
      expect(a.storage.values, isEmpty);
      expect(a.calls.where((c) => c.startsWith('wipe')).length, 2);
      expect(await a.unit.current(), isNull);
    });

    test('kho khoá lỗi (chưa đặt màn khoá) ⇒ không gọi máy chủ, vẫn dọn', () async {
      final a = _activator();
      a.keys.createError = const DeviceKeyException('device_key.no_lock_screen');
      await expectLater(
        a.unit.activate('ABCDEFGHJKMN'),
        throwsA(isA<DeviceKeyException>().having((e) => e.code, 'code', 'device_key.no_lock_screen')),
      );
      expect(a.calls.any((c) => c.startsWith('activate')), isFalse);
      expect(a.storage.values, isEmpty);
    });

    test('chưa bật khoá app ⇒ từ chối trước khi tạo khoá (không chỉ chặn ở giao diện)', () async {
      final a = _activator(lock: false);
      await expectLater(a.unit.activate('ABCDEFGHJKMN'), throwsA(isA<UnitLockRequired>()));
      expect(a.keys.exists, isFalse);
      expect(a.calls.any((c) => c.startsWith('activate')), isFalse);
    });

    test('máy chủ đã nhận nhưng ghi hồ sơ hỏng: thử lại một lần', () async {
      final a = _activator();
      a.storage.failProfileWrites = 1;
      expect((await a.unit.activate('ABCDEFGHJKMN')).fullName, 'Nguyễn Văn Giả');
      final b = _activator();
      b.storage.failProfileWrites = 2;
      await expectLater(b.unit.activate('ABCDEFGHJKMN'), throwsA(isA<UnitSavedOnServerOnly>()));
      expect(b.keys.exists, isFalse);
      expect(b.storage.values, isEmpty);
    });

    test('xác nhận lưu bền; hồ sơ mới kích hoạt là CHƯA xác nhận', () async {
      final a = _activator();
      expect((await a.unit.activate('ABCDEFGHJKMN')).confirmed, isFalse);
      expect((await a.unit.current())?.confirmed, isFalse);
      await a.unit.confirm();
      expect((await a.unit.current())?.confirmed, isTrue);
    });

    test('hồ sơ hỏng nhưng còn khoá bản đệm ⇒ vẫn coi là có dữ liệu (chặn tắt PIN, chặn kích hoạt chồng)', () async {
      final a = _activator();
      await a.unit.activate('ABCDEFGHJKMN');
      a.storage.values[UnitSecretKeys.profile] = '{hong';
      expect(await a.unit.current(), isNull);
      expect(await a.unit.hasLocalData(), isTrue);
      await expectLater(a.unit.activate('ABCDEFGHJKMN'), throwsStateError);
    });

    test('rời đơn vị xoá hồ sơ, bản đệm, khoá bản đệm, khoá thiết bị', () async {
      final a = _activator();
      await a.unit.activate('ABCDEFGHJKMN');
      await a.unit.leave();
      expect(await a.unit.current(), isNull);
      expect(a.storage.values, isEmpty);
      expect(a.keys.exists, isFalse);
    });

    test('app bị giết giữa lúc dọn ⇒ dọn nốt theo dấu, kích hoạt lại được', () async {
      final a = _activator();
      await a.unit.activate('ABCDEFGHJKMN');
      a.storage.values
        ..remove(UnitSecretKeys.profile)
        ..[UnitSecretKeys.wiping] = '1';
      await a.unit.finishInterruptedWipe();
      expect(a.storage.values, isEmpty);
      expect(a.keys.exists, isFalse);
      await a.unit.activate('ABCDEFGHJKMN');
      expect(await a.unit.current(), isNotNull);
    });

    test('hồ sơ đọc ra rỗng mà không có dấu đang dọn ⇒ KHÔNG xoá gì', () async {
      final a = _activator();
      await a.unit.activate('ABCDEFGHJKMN');
      a.storage.values.remove(UnitSecretKeys.profile);
      await a.unit.finishInterruptedWipe();
      expect(a.storage.values, contains(UnitSecretKeys.dbKey));
      expect(a.keys.exists, isTrue);
    });

    test('kích hoạt bấm trong lúc đang dọn nốt ⇒ chờ dọn xong, khoá mới còn nguyên', () async {
      final a = _activator();
      a.storage.values[UnitSecretKeys.wiping] = '1';
      final wipe = a.unit.finishInterruptedWipe();
      final p = a.unit.activate('ABCDEFGHJKMN');
      await wipe;
      await p;
      await a.unit.finishInterruptedWipe();
      expect(await a.unit.current(), isNotNull);
      expect(a.storage.values.keys, unorderedEquals([UnitSecretKeys.profile, UnitSecretKeys.dbKey]));
      expect(a.keys.exists, isTrue);
    });

    test('lượt nền (isolate khác) đang dọn nốt mà giao diện kích hoạt mới ⇒ dừng, không xoá khoá mới', () async {
      final a = _activator();
      a.storage.values[UnitSecretKeys.wiping] = '1';
      a.storage.afterProfileDelete = () {
        a.storage.values.remove(UnitSecretKeys.wiping);
        a.storage.values[UnitSecretKeys.dbKey] = 'moi';
        a.keys.exists = true;
      };
      await a.unit.finishInterruptedWipe();
      expect(a.calls, isEmpty);
      expect(a.storage.values, {UnitSecretKeys.dbKey: 'moi'});
      expect(a.keys.exists, isTrue);
    });

    test('hồ sơ hỏng/sai phiên bản ⇒ coi như chưa kích hoạt', () async {
      final a = _activator();
      a.storage.values[UnitSecretKeys.profile] = '{khong-phai-json';
      expect(await a.unit.current(), isNull);
      a.storage.values[UnitSecretKeys.profile] = jsonEncode({'v': 2});
      expect(await a.unit.current(), isNull);
    });
  });

  test('chế độ Đơn vị chỉ bật ở bản dựng TMY_UNIT=staging', () {
    expect(unitBuildEnv('staging'), UnitEnv.staging);
    expect(unitBuildEnv(''), isNull);
    expect(unitBuildEnv('production'), isNull);
    // Bản dựng test/phát hành không truyền cờ.
    expect(unitBuildEnv(), isNull);
  });

  // ADR-0044 mục 3 bộ quy ước (phiếu XD-0088.tsutmylink): bản dựng phát hành MUST NOT gọi máy chủ thử.
  // Máy chủ thử chỉ tới được qua `UnitEnv.staging`, chỉ sinh ở `unitBuildEnv` khi có `TMY_UNIT=staging`;
  // các kịch bản dựng phát hành không bao giờ truyền cờ này.
  test('bản dựng phát hành không bật chế độ Đơn vị, không tới máy chủ thử', () {
    final kichBan = [
      '../../.github/workflows/release.yml',
      '../../.github/workflows/flutter.yml',
      '../../packaging/windows/build.ps1',
    ];
    for (final p in kichBan) {
      final s = File(p).readAsStringSync();
      expect(s, isNot(contains('TMY_UNIT')), reason: p);
      expect(s, isNot(contains('dart-define-from-file')), reason: p);
    }
    final sinh = '${Platform.pathSeparator}generated${Platform.pathSeparator}';
    final lib = Directory('lib/src').listSync(recursive: true).whereType<File>();
    for (final f in lib) {
      if (!f.path.endsWith('.dart') || f.path.contains(sinh)) continue;
      final s = f.readAsStringSync();
      expect(s, isNot(contains('api-thu-tmylink')), reason: f.path);
      if (!f.path.endsWith('unit_mode.dart')) expect(s, isNot(contains('UnitEnv.staging')), reason: f.path);
    }
  });

  test('câu báo lỗi kích hoạt theo mã', () {
    final l = AppLocalizationsVi();
    expect(unitErrorText(l, _serverError('máy chủ 401 ma_khong_hop_le')), l.unitErrCode);
    // Mã thật: server/src/phien.ts (403 khong_du_quyen khi đủ 3 thiết bị), index.ts (429 qua_nhieu), 400 du_lieu_sai.
    expect(unitErrorText(l, _serverError('máy chủ 403 khong_du_quyen')), l.unitErrTooManyDevices);
    expect(unitErrorText(l, _serverError('máy chủ 429 qua_nhieu')), l.unitErrRateLimited);
    expect(unitErrorText(l, _serverError('máy chủ 400 du_lieu_sai')), l.unitErrBadKey);
    expect(unitErrorText(l, const UnitSavedOnServerOnly()), l.unitErrSavedServerOnly);
    expect(unitErrorText(l, const UnitLockRequired()), l.unitNeedLockBody);
    expect(unitErrorText(l, const ApiError(code: 'unit.mang', detail: 'mang')), l.unitErrNetwork);
    expect(unitErrorText(l, const DeviceKeyException('device_key.no_lock_screen')), l.unitErrNoLockScreen);
    expect(unitErrorText(l, const DeviceKeyException('device_key.os')), l.unitErrKeyStore);
    expect(unitErrorText(l, StateError('x')), l.unitErrGeneric('internal'));
  });

  test('assetlinks.json khớp vân tay khoá ký APK đã ghim', () {
    final pin = File('../../data/android/apk-signing-cert.sha256').readAsStringSync().trim().toUpperCase();
    final j = jsonDecode(File('../../site/public/.well-known/assetlinks.json').readAsStringSync()) as List<dynamic>;
    final target = (j.single as Map<String, dynamic>)['target'] as Map<String, dynamic>;
    expect(target['package_name'], 'com.tsumind.tmylink');
    final fps = (target['sha256_cert_fingerprints'] as List<dynamic>).cast<String>();
    expect(fps.map((f) => f.replaceAll(':', '')), [pin]);
  });

  group('màn kích hoạt', () {
    Future<FakeUnit> open(WidgetTester tester, {bool lock = true, Size size = const Size(1366, 768)}) async {
      final unit = FakeUnit();
      final p = FakePlatform()..unit = unit;
      final (_, _) = await pumpApp(tester, platform: p, size: size);
      if (lock) {
        await AppScope.of(tester.element(find.byType(HomeShell))).lock.setPin('1234');
        await tester.pump();
      }
      await tester.tap(find.byIcon(Icons.settings_outlined).first);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('unit-entry')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-entry')));
      await tester.pumpAndSettle();
      return unit;
    }

    testWidgets('chưa bật khoá app ⇒ đòi đặt PIN, nút Kích hoạt tắt', (tester) async {
      await open(tester, lock: false);
      expect(find.byKey(const ValueKey('unit-need-lock')), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('unit-code')), 'ABCD-EFGH-JKMN');
      await tester.pump();
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('unit-activate'))).onPressed, isNull);
    });

    testWidgets('mã đúng ⇒ kích hoạt ⇒ xác nhận họ tên + đơn vị', (tester) async {
      final unit = await open(tester);
      expect(find.byKey(const ValueKey('unit-need-lock')), findsNothing);
      await tester.enterText(find.byKey(const ValueKey('unit-code')), 'abc');
      await tester.pump();
      expect(find.text(AppLocalizationsVi().unitCodeInvalid), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('unit-code')), 'abcd-efgh-jkmn');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('unit-activate')));
      await tester.pumpAndSettle();
      expect(unit.lastCode, isNotNull);
      expect(find.text('Nguyễn Văn Giả'), findsOneWidget);
      expect(find.byKey(const ValueKey('unit-confirm')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('unit-confirm')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-leave')), findsOneWidget);
    });

    testWidgets('Quay lại ở bước xác nhận ⇒ xoá kích hoạt (không để máy kích hoạt mà chưa xác nhận)', (tester) async {
      final unit = await open(tester);
      await tester.enterText(find.byKey(const ValueKey('unit-code')), 'ABCDEFGHJKMN');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('unit-activate')));
      await tester.pumpAndSettle();
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(unit.leaves, 1);
      expect(find.byType(UnitActivationPage), findsNothing);
    });

    testWidgets('hồ sơ chưa xác nhận (app đóng giữa chừng) ⇒ mở lại đúng bước xác nhận', (tester) async {
      final unit = FakeUnit();
      unit.profile = await FakeUnit().activate('ABCDEFGHJKMN');
      final p = FakePlatform()..unit = unit;
      await pumpApp(tester, platform: p);
      await AppScope.of(tester.element(find.byType(HomeShell))).lock.setPin('1234');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.settings_outlined).first);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('unit-entry')));
      await tester.pumpAndSettle();
      // Chưa xác nhận ⇒ lối vào chưa hiện "Đã kích hoạt".
      expect(find.textContaining('Đã kích hoạt'), findsNothing);
      await tester.tap(find.byKey(const ValueKey('unit-entry')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-confirm')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('unit-confirm')));
      await tester.pumpAndSettle();
      expect(unit.profile?.confirmed, isTrue);
    });

    testWidgets('"Không phải tôi" ⇒ xoá kích hoạt trên máy, về biểu mẫu', (tester) async {
      final unit = await open(tester);
      await tester.enterText(find.byKey(const ValueKey('unit-code')), 'ABCDEFGHJKMN');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('unit-activate')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-not-me')));
      await tester.pumpAndSettle();
      expect(unit.leaves, 1);
      expect(unit.profile, isNull);
      expect(find.byKey(const ValueKey('unit-code')), findsOneWidget);
    });

    testWidgets('máy chủ từ chối mã ⇒ báo lỗi dễ hiểu', (tester) async {
      final unit = await open(tester);
      unit.error = _serverError('máy chủ 401 ma_khong_hop_le');
      await tester.enterText(find.byKey(const ValueKey('unit-code')), 'ABCDEFGHJKMN');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('unit-activate')));
      await tester.pumpAndSettle();
      expect(find.text(AppLocalizationsVi().unitErrCode), findsOneWidget);
    });

    testWidgets('đã kích hoạt ⇒ không tắt được khoá app', (tester) async {
      final unit = await open(tester);
      unit.profile = await FakeUnit().activate('ABCDEFGHJKMN');
      Navigator.of(tester.element(find.byType(UnitActivationPage))).pop();
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('lock-switch')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('lock-switch')));
      await tester.pumpAndSettle();
      expect(find.text(AppLocalizationsVi().unitLockRequired), findsOneWidget);
    });

    testWidgets('mặc định (bản phát hành) không có lối vào chế độ Đơn vị', (tester) async {
      await pumpApp(tester);
      await tester.tap(find.byIcon(Icons.settings_outlined).first);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unit-entry')), findsNothing);
    });
  });

  for (final (name, size, theme) in const [
    ('dien-thoai-360', Size(360, 800), 'light'),
    ('may-tinh-bang-768', Size(768, 1024), 'light'),
    ('laptop-1366', Size(1366, 768), 'dark'),
    ('man-hinh-1920', Size(1920, 1080), 'light'),
  ]) {
    testWidgets('golden kích hoạt đơn vị $name ($theme)', (tester) async {
      final p = FakePlatform()..unit = FakeUnit();
      await pumpApp(tester, platform: p, prefs: {'theme': theme}, size: size);
      await AppScope.of(tester.element(find.byType(HomeShell))).lock.setPin('1234');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.settings_outlined).first);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('unit-entry')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('unit-entry')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('unit-code')), 'ABCD-EFGH-JKMN');
      await tester.pumpAndSettle();
      final suffix = theme == 'light' ? 'sang' : 'toi';
      await expectLater(find.byType(MaterialApp), matchesGoldenFile('goldens/kich-hoat-don-vi-$name-$suffix.png'));
    });
  }
}
