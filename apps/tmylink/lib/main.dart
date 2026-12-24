import 'dart:io';

// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'src/app.dart';
import 'src/bootstrap/platform_native.dart';
import 'src/services/settings_store.dart';
import 'src/services/tray_icon.dart';

/// Tham số bộ cài truyền khi mở lại app (khớp `AFTER_UPDATE_ARG` của lõi).
const afterUpdateArg = '--after-update';

Future<void> main(List<String> args) async {
  WidgetsFlutterBinding.ensureInitialized();
  final platform = await loadPlatform(startedHidden: args.contains(trayStartArg));
  final settings = SettingsStore(await SharedPreferences.getInstance());
  // Bộ cài mở lại app sau khi cập nhật (ADR-0011 mục 2.1, APP_INTEGRITY 2.7.2): dọn gói đã cài; màn hình đã lưu do HomeShell
  // đọc lại. Android mở lại qua `Relaunch` (Kotlin) không truyền tham số ⇒ dọn ở mọi lần mở - lúc này chưa có lượt tải nào chạy.
  if (args.contains(afterUpdateArg) || Platform.isAndroid) platform.updater.clean();
  runApp(TmyApp(platform: platform, settings: settings));
}
