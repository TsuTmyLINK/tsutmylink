import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';
import 'package:path_provider/path_provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:workmanager/workmanager.dart';

import '../../l10n/app_localizations.dart';
import '../bridge/generated/api/directory.dart' show DirectoryHandle, storeExists;
import '../bridge/generated/frb_generated.dart';
import 'key_storage.dart';
import 'monitor_service.dart';
import 'reminder_notifier_native.dart';
import 'settings_store.dart';
import 'unit_background_native.dart';

/// Tên tệp kho (SQLCipher v4) trong thư mục hỗ trợ của app - dùng chung cho app và tác vụ nền.
const dbFileName = 'tmylink.db';

Future<String> dbPath() async {
  final support = await getApplicationSupportDirectory();
  return '${support.path}${Platform.pathSeparator}$dbFileName';
}

const _uniqueName = 'tmylink.monitor';
const _taskName = 'monitor.due';

/// Android: lịch nền của hệ điều hành (WorkManager). Ràng buộc: có mạng (mặc định chỉ mạng không tính phí - Wi-Fi),
/// pin không yếu; hệ điều hành tự hoãn khi Doze/tiết kiệm pin (ADR-0007 mục 2 "Tôn trọng thiết bị"). Không dùng dịch vụ
/// tiền cảnh, không báo thức chính xác.
final class WorkManagerMonitorBackground implements MonitorBackground {
  WorkManagerMonitorBackground();

  Future<void>? _init;
  Future<void> _ready() => _init ??= Workmanager().initialize(monitorCallbackDispatcher);

  @override
  bool get osScheduled => true;

  @override
  Future<void> schedule({required int intervalMin, required bool allowMetered}) async {
    await _ready();
    await Workmanager().registerPeriodicTask(
      _uniqueName,
      _taskName,
      frequency: Duration(minutes: intervalMin),
      // Rải trong nửa cuối chu kỳ: các máy cùng đơn vị không dồn vào cùng một phút.
      flexInterval: Duration(minutes: intervalMin ~/ 2),
      constraints: Constraints(
        networkType: allowMetered ? NetworkType.connected : NetworkType.unmetered,
        requiresBatteryNotLow: true,
      ),
      existingWorkPolicy: ExistingPeriodicWorkPolicy.update,
    );
  }

  @override
  Future<void> cancel() async {
    await _ready();
    await Workmanager().cancelByUniqueName(_uniqueName);
  }
}

/// Điểm vào của tác vụ nền (isolate riêng do WorkManager dựng). Chỉ chạy lượt đã tới hạn rồi thoát; mọi lỗi ⇒ trả
/// `true` (không để hệ điều hành thử lại dồn dập - lượt kế theo chu kỳ).
@pragma('vm:entry-point')
void monitorCallbackDispatcher() {
  Workmanager().executeTask(
    (task, input) async {
      if (task == unitTaskName) {
        try {
          WidgetsFlutterBinding.ensureInitialized();
          await runUnitTask();
        } on Object {
          // Không ghi log; lượt kế theo chu kỳ.
        }
        return true;
      }
      if (task != _taskName) return true;
      DirectoryHandle? h;
      try {
        WidgetsFlutterBinding.ensureInitialized();
        await RustLib.init();
        final path = await dbPath();
        if (!storeExists(path: path)) return true;
        final stored = await SecureKeyStorage().read(SecretKeys.dbKey);
        if (stored == null) return true;
        h = await DirectoryHandle.open(path: path, dbKey: base64Decode(stored), create: false);
        // Công tắc tổng ở kho: đã tắt ⇒ lõi trả 0 lượt, không gửi gì (lịch còn sót cũng vô hại).
        final prefs = await SharedPreferences.getInstance();
        final r = await h.runDueChecks(
          intervalMin: SettingsStore.readMonitorInterval(prefs),
          slowMs: SettingsStore.readMonitorSlow(prefs),
        );
        final l = lookupAppLocalizations(SettingsStore.appLocale);
        await notifyMonitorEvents(LocalReminderNotifier(), l, r.events);
      } on Object {
        // Không ghi log nội dung (URL, tên hệ thống) ra logcat.
      } finally {
        h?.dispose();
      }
      return true;
    },
    onTaskStopped: (task, _) async {
      if (task == unitTaskName) await stopUnitTask();
    },
  );
}
