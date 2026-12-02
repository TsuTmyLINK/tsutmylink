import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../data/paging.dart';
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
  // Tiền tố khoá theo DATA_TABLE.md mục 5 (hệ đã đổi tên tsudev → tsumind, D-18).
  static const _kPageSize = 'tsumind.pagesize.';
  static const _kHiddenColumns = 'tsumind.columns.hidden.';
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

  /// Cỡ trang đã nhớ của bảng `tableId` (`DATA_TABLE.md` mục 5: khoá theo TỪNG bảng, giá trị lạ ⇒ `10`).
  int pageSize(String tableId) {
    final v = _prefs.getInt('$_kPageSize$tableId');
    return pageSizes.contains(v) ? v! : pageSizes.first;
  }

  Future<void> setPageSize(String tableId, int size) async {
    if (!pageSizes.contains(size)) return;
    await _prefs.setInt('$_kPageSize$tableId', size);
  }

  /// Cột đang ẩn của bảng `tableId` (tiện nghi hiển thị cục bộ, không đồng bộ).
  bool hasHiddenColumns(String tableId) => _prefs.containsKey('$_kHiddenColumns$tableId');

  Set<String> hiddenColumns(String tableId) => {...?_prefs.getStringList('$_kHiddenColumns$tableId')};

  Future<void> setHiddenColumns(String tableId, Set<String> columns) async {
    await _prefs.setStringList('$_kHiddenColumns$tableId', columns.toList()..sort());
  }

  Future<void> setBiometricEnabled(bool v) async {
    _biometricEnabled = v;
    notifyListeners();
    await _prefs.setBool(_kBiometric, v);
  }
}
