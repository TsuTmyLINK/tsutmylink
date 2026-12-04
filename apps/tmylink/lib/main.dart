import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'src/app.dart';
import 'src/bootstrap/platform_native.dart';
import 'src/services/settings_store.dart';

/// Tham số bộ cài truyền khi mở lại app (khớp `AFTER_UPDATE_ARG` của lõi).
const afterUpdateArg = '--after-update';

Future<void> main(List<String> args) async {
  WidgetsFlutterBinding.ensureInitialized();
  final platform = await loadPlatform();
  final settings = SettingsStore(await SharedPreferences.getInstance());
  // Bộ cài mở lại app sau khi cập nhật (ADR-0011 mục 2.1): dọn gói đã cài; màn hình đã lưu do HomeShell đọc lại.
  if (args.contains(afterUpdateArg)) platform.updater.clean();
  runApp(TmyApp(platform: platform, settings: settings));
}
