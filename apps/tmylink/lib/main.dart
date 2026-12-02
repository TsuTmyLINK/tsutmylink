import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'src/app.dart';
import 'src/bootstrap/platform_native.dart';
import 'src/services/settings_store.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final platform = await loadPlatform();
  final settings = SettingsStore(await SharedPreferences.getInstance());
  runApp(TmyApp(platform: platform, settings: settings));
}
