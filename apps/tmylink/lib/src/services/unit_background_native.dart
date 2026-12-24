import 'dart:async';
import 'dart:io';

import 'package:shared_preferences/shared_preferences.dart';
import 'package:workmanager/workmanager.dart';

import '../../l10n/app_localizations.dart';
import '../bridge/generated/frb_generated.dart';
import '../features/unit_work/unit_background_run.dart';
import 'app_lock.dart';
import 'attachment_files.dart';
import 'device_key.dart';
import 'key_storage.dart';
import 'monitor_background_native.dart' show dbPath, monitorCallbackDispatcher;
import 'reminder_notifier_native.dart';
import 'settings_store.dart';
import 'unit_background.dart';
import 'unit_mode.dart';
import 'unit_repository.dart';

const _uniqueName = 'tmylink.unit';

/// Tên tác vụ trong [monitorCallbackDispatcher] (WorkManager chỉ nhận MỘT điểm vào cho cả app).
const unitTaskName = 'unit.sync';

/// Android: 15 phút một lượt (mức nhỏ nhất của WorkManager; hệ điều hành tự hoãn khi Doze), cần mạng, pin không yếu. Không dịch vụ tiền
/// cảnh, không báo thức chính xác. FCM (mốc C) sẽ lo việc báo tức thì.
final class WorkManagerUnitBackground implements UnitBackground {
  WorkManagerUnitBackground();

  Future<void>? _init;
  Future<void> _ready() async {
    try {
      await (_init ??= Workmanager().initialize(monitorCallbackDispatcher));
    } on Object {
      _init = null; // lần sau thử lại
      rethrow;
    }
  }

  @override
  Future<void> setEnabled(bool on) async {
    await _ready();
    if (!on) return Workmanager().cancelByUniqueName(_uniqueName);
    await Workmanager().registerPeriodicTask(
      _uniqueName,
      unitTaskName,
      frequency: const Duration(minutes: 15),
      initialDelay: const Duration(minutes: 15),
      constraints: Constraints(networkType: NetworkType.connected, requiresBatteryNotLow: true),
      existingWorkPolicy: ExistingPeriodicWorkPolicy.update,
    );
  }
}

UnitRepository? _current;
Future<void>? _running;
bool _stopRequested = false;

/// Hệ điều hành dừng lượt nền (mất mạng, pin yếu, huỷ lịch): đóng bộ máy và chờ việc đang dở (dọn thu hồi) xong trước khi isolate mất.
Future<void> stopUnitTask() async {
  _stopRequested = true;
  final run = _running;
  if (run == null) return;
  if (_current case final repo?) unawaited(repo.stop());
  await run.timeout(const Duration(seconds: 8), onTimeout: () {});
}

/// Lượt nền (isolate riêng do WorkManager dựng, cùng tiến trình với giao diện nếu app đang mở).
Future<void> runUnitTask() {
  _stopRequested = false;
  return _running = _runUnitTask();
}

Future<void> _runUnitTask() async {
  final env = unitBuildEnv();
  final keys = platformDeviceKeyStore();
  if (env == null || keys == null) return;
  await RustLib.init();
  final storage = SecureKeyStorage();
  final cachePath = unitCachePath(await dbPath());
  final repo = _current = UnitRepository(
    env: env,
    activator: RustUnitActivator(
      env: env,
      keys: keys,
      storage: storage,
      cachePath: cachePath,
      lockEnabled: () => AppLockController.readEnabled(storage),
    ),
    keys: keys,
    storage: storage,
    cachePath: cachePath,
    open: RustUnitEngine.openBackground,
  );
  final result = await runUnitBackground(
    repo: repo,
    notifier: LocalReminderNotifier(),
    settings: SettingsStore(await SharedPreferences.getInstance()),
    localizations: lookupAppLocalizations(SettingsStore.appLocale),
    now: DateTime.now,
    stopRequested: () => _stopRequested,
  );
  switch (result) {
    case UnitBackgroundResult.inactive || UnitBackgroundResult.revoked:
      // Bản tạm đã giải mã của tệp đơn vị không ở lại máy tới lần mở app sau.
      await const SystemAttachmentFiles().purge();
      await Workmanager().cancelByUniqueName(_uniqueName);
    case UnitBackgroundResult.busy:
      // Lõi vừa thúc giao diện nối lại; giữ tiến trình thức một lúc để nó kịp kéo + thông báo (Android đóng băng tiến trình nền ngay
      // khi tác vụ xong).
      await Future<void>.delayed(const Duration(seconds: 20));
    case UnitBackgroundResult.synced || UnitBackgroundResult.offline:
      break;
  }
}

UnitBackground platformUnitBackground() =>
    Platform.isAndroid && unitBuildEnv() != null ? WorkManagerUnitBackground() : const NoUnitBackground();
