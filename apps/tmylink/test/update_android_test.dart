import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:tmylink/src/services/app_updater.dart';
import 'package:tmylink/src/services/app_updater_android.dart';

/// Cập nhật một chạm Android (ADR-0012 mục 4): chọn đích theo ABI, kiểm lại tệp trước khi giao `PackageInstaller`, mã lỗi Kotlin
/// về mã `update.*`, kênh Play không tải gói. Kiểm gói (a)-(f) ở lõi Rust; giao diện dùng chung `update_install_test.dart`.

final class _Bridge implements AndroidUpdateChannel {
  String abi = 'arm64';
  final installs = <String>[];
  int plays = 0;
  PlatformException? error;

  @override
  Future<String> arch() async => abi;

  @override
  Future<void> install(String path) async {
    installs.add(path);
    if (error != null) throw error!;
  }

  @override
  Future<void> play() async {
    plays++;
    if (error != null) throw error!;
  }
}

final class _MissingBridge extends _Bridge {
  @override
  Future<void> install(String path) async => throw MissingPluginException();
}

final class _Core implements UpdateCore {
  final targets = <UpdateTarget>[];
  int cancels = 0;
  int cleans = 0;
  UpdateFailure? checkError;

  @override
  Stream<UpdateProgressEvent> download(String dir, String latest, String current, UpdateTarget target) {
    targets.add(target);
    return Stream.value(UpdateProgressEvent(1, 1, _pkg));
  }

  @override
  void cancel() => cancels++;

  @override
  String checkedPath(String dir, UpdateTarget target, UpdatePackage package) {
    if (checkError != null) throw checkError!;
    return '$dir/${package.asset}';
  }

  @override
  void clean(String dir) => cleans++;
}

final _pkg = UpdatePackage(
  version: '26.12.1501',
  asset: 'tsutmylink_26.12.1501_android-arm64.apk',
  size: BigInt.one,
  sha256: 'ab',
);

AndroidAppUpdater _updater(String channel, _Bridge b, _Core c) =>
    AndroidAppUpdater(current: '26.12.0401', channel: channel, tempDir: '/c/update', bridge: b, core: c);

void main() {
  test('kênh github ⇒ route apk, đích theo ABI, kiểm lại rồi mới giao PackageInstaller', () async {
    final b = _Bridge();
    final c = _Core();
    final u = _updater('github', b, c);
    expect(u.route, UpdateRoute.apk);
    final last = await u.download('26.12.1501').last;
    expect(c.targets, [UpdateTarget.androidArm64]);
    await u.install(last.package);
    expect(b.installs, ['/c/update/tsutmylink_26.12.1501_android-arm64.apk']);

    b.abi = 'universal';
    await u.download('26.12.1501').last;
    expect(c.targets.last, UpdateTarget.androidUniversal);
    expect(AndroidAppUpdater.tempDirFor('/data/x/cache'), '/data/x/cache/update');
  });

  test('kiểm lại sai ⇒ không giao PackageInstaller', () async {
    final b = _Bridge();
    final c = _Core()..checkError = const UpdateFailure('update.hash_mismatch');
    final u = _updater('github', b, c);
    await u.download('26.12.1501').last;
    await expectLater(
      u.install(_pkg),
      throwsA(isA<UpdateFailure>().having((e) => e.code, 'code', 'update.hash_mismatch')),
    );
    expect(b.installs, isEmpty);
  });

  test('mã lỗi Kotlin ⇒ mã update.*; mã lạ ⇒ update.io; chưa tải ⇒ không cài', () async {
    final b = _Bridge();
    final u = _updater('github', b, _Core());
    await expectLater(u.install(_pkg), throwsA(isA<UpdateFailure>().having((e) => e.code, 'code', 'update.io')));
    await u.download('26.12.1501').last;
    for (final (from, to) in [
      ('update.cancelled', 'update.cancelled'),
      ('update.permission', 'update.permission'),
      ('khac', 'update.io'),
      ('update.busy', 'update.busy'),
    ]) {
      b.error = PlatformException(code: from);
      await expectLater(u.install(_pkg), throwsA(isA<UpdateFailure>().having((e) => e.code, 'code', to)));
    }
  });

  test('flavor và TMY_CHANNEL lệch (cầu không có phương thức) ⇒ update.io', () async {
    final b = _MissingBridge();
    final u = AndroidAppUpdater(
      current: '26.12.0401',
      channel: 'github',
      tempDir: '/c/update',
      bridge: b,
      core: _Core(),
    );
    await u.download('26.12.1501').last;
    await expectLater(u.install(_pkg), throwsA(isA<UpdateFailure>().having((e) => e.code, 'code', 'update.io')));
  });

  test('kênh play ⇒ route play, không tải gói, gọi In-App Updates', () async {
    final b = _Bridge();
    final c = _Core();
    final u = _updater('play', b, c);
    expect(u.route, UpdateRoute.play);
    await u.install(null);
    expect(b.plays, 1);
    expect(b.installs, isEmpty);
    expect(c.targets, isEmpty);
    b.error = PlatformException(code: 'update.store_pending');
    await expectLater(
      u.install(null),
      throwsA(isA<UpdateFailure>().having((e) => e.code, 'code', 'update.store_pending')),
    );
  });

  test('huỷ/dọn đi qua lõi; quit không tự thoát app', () async {
    final c = _Core();
    final u = _updater('github', _Bridge(), c)
      ..cancel()
      ..clean();
    await u.quit();
    expect((c.cancels, c.cleans), (1, 1));
  });
}
