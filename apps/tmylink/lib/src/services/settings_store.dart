import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../ui/theme/app_theme.dart';

/// Cài đặt không bí mật (giao diện, ngôn ngữ, sinh trắc). Lưu bằng SharedPreferences.
///
/// Việc BẬT khoá app KHÔNG nằm ở đây: nguồn sự thật là bộ kiểm PIN trong kho bí mật (xoá tệp cài đặt thường không
/// tắt được khoá - ADR-0006 mục 4).
class SettingsStore extends ChangeNotifier {
  SettingsStore(this._prefs)
    : _theme = ThemeChoice.parse(_prefs.getString(_kTheme)),
      _localeCode = _prefs.getString(_kLocale),
      _biometricEnabled = _prefs.getBool(_kBiometric) ?? false;

  static const _kTheme = 'theme';
  static const _kLocale = 'locale';
  static const _kBiometric = 'app_lock_biometric';
  static const supportedLocales = [Locale('vi'), Locale('en')];

  final SharedPreferences _prefs;
  ThemeChoice _theme;
  String? _localeCode;
  bool _biometricEnabled;

  ThemeChoice get theme => _theme;

  /// `null` = theo hệ thống.
  Locale? get locale => _localeCode == null ? null : Locale(_localeCode!);
  bool get biometricEnabled => _biometricEnabled;

  Future<void> setTheme(ThemeChoice v) async {
    _theme = v;
    notifyListeners();
    await _prefs.setString(_kTheme, v.name);
  }

  Future<void> setLocale(Locale? v) async {
    _localeCode = v?.languageCode;
    notifyListeners();
    if (v == null) {
      await _prefs.remove(_kLocale);
    } else {
      await _prefs.setString(_kLocale, v.languageCode);
    }
  }

  Future<void> setBiometricEnabled(bool v) async {
    _biometricEnabled = v;
    notifyListeners();
    await _prefs.setBool(_kBiometric, v);
  }
}
