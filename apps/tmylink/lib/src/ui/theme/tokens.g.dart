// TỆP SINH TỰ ĐỘNG bởi tool/gen_tokens.dart - KHÔNG SỬA TAY.
// Nguồn: .standards/tokens/design-tokens.json v4.0.0 + products/tmylink.json

import 'dart:ui' show Color;

/// Bảng màu một chế độ (Sáng/Tối). Chế độ Ấm đã ngừng dùng (DESIGN_SYSTEM.md mục 1).
final class TsPalette {
  const TsPalette({
    required this.bgBase,
    required this.bgSurface,
    required this.bgSubtle,
    required this.bgHover,
    required this.border,
    required this.borderStrong,
    required this.borderControl,
    required this.textPrimary,
    required this.textSecondary,
    required this.textMuted,
    required this.textLink,
    required this.primary,
    required this.primaryHover,
    required this.primaryActive,
    required this.onPrimary,
    required this.focusRing,
    required this.accent,
    required this.glow,
    required this.iconInfo,
    required this.iconNav,
    required this.success,
    required this.warning,
    required this.danger,
    required this.info,
    required this.onStatus,
    required this.overlay,
  });
  final Color bgBase;
  final Color bgSurface;
  final Color bgSubtle;
  final Color bgHover;
  final Color border;
  final Color borderStrong;
  final Color borderControl;
  final Color textPrimary;
  final Color textSecondary;
  final Color textMuted;
  final Color textLink;
  final Color primary;
  final Color primaryHover;
  final Color primaryActive;
  final Color onPrimary;
  final Color focusRing;
  final Color accent;
  final Color glow;
  final Color iconInfo;
  final Color iconNav;
  final Color success;
  final Color warning;
  final Color danger;
  final Color info;
  final Color onStatus;
  final Color overlay;
  static const light = TsPalette(
    bgBase: Color(0xFFEEF1F5),
    bgSurface: Color(0xFFF8FAFC),
    bgSubtle: Color(0xFFE9EDF2),
    bgHover: Color(0xFFE6EAF0),
    border: Color(0xFFD5DBE3),
    borderStrong: Color(0xFFC3CBD6),
    borderControl: Color(0xFF64748B),
    textPrimary: Color(0xFF0A0A0A),
    textSecondary: Color(0xFF334155),
    textMuted: Color(0xFF475569),
    textLink: Color(0xFF784C55),
    primary: Color(0xFF8A5D66),
    primaryHover: Color(0xFF784C55),
    primaryActive: Color(0xFF663C45),
    onPrimary: Color(0xFFFFFFFF),
    focusRing: Color(0xFF8A5D66),
    accent: Color(0xFF6B4049),
    glow: Color(0x1A8A5D66),
    iconInfo: Color(0xFF8A5D66),
    iconNav: Color(0xFF784C55),
    success: Color(0xFF15803D),
    warning: Color(0xFFB45309),
    danger: Color(0xFFDC2626),
    info: Color(0xFF0369A1),
    onStatus: Color(0xFFFFFFFF),
    overlay: Color(0x730A0A0A),
  );
  static const dark = TsPalette(
    bgBase: Color(0xFF0A0A0A),
    bgSurface: Color(0xFF0F1114),
    bgSubtle: Color(0xFF15181D),
    bgHover: Color(0xFF1C2027),
    border: Color(0xFF22272F),
    borderStrong: Color(0xFF2C323C),
    borderControl: Color(0xFF6E6E6E),
    textPrimary: Color(0xFFEDEDED),
    textSecondary: Color(0xFFB4B4B4),
    textMuted: Color(0xFF8F8F8F),
    textLink: Color(0xFFD5AAB2),
    primary: Color(0xFFCA98A1),
    primaryHover: Color(0xFFD9AEB5),
    primaryActive: Color(0xFFB3838C),
    onPrimary: Color(0xFF0A0A0A),
    focusRing: Color(0xFFCA98A1),
    accent: Color(0xFFE7C3C9),
    glow: Color(0x24CA98A1),
    iconInfo: Color(0xFFCA98A1),
    iconNav: Color(0xFFD5AAB2),
    success: Color(0xFF4ADE80),
    warning: Color(0xFFFBBF24),
    danger: Color(0xFFF87171),
    info: Color(0xFF38BDF8),
    onStatus: Color(0xFF0A0A0A),
    overlay: Color(0x99000000),
  );
}

/// Bo góc (px).
abstract final class TsRadius {
  static const double none = 0.0;
  static const double sm = 4.0;
  static const double md = 6.0;
  static const double lg = 8.0;
  static const double control = 6.0;
}

/// Khoảng cách bội số 4px.
abstract final class TsSpace {
  static const double s1 = 4.0;
  static const double s2 = 8.0;
  static const double s3 = 12.0;
  static const double s4 = 16.0;
  static const double s5 = 20.0;
  static const double s6 = 24.0;
  static const double s8 = 32.0;
  static const double s10 = 40.0;
  static const double s12 = 48.0;
}

/// Cỡ chữ (px).
abstract final class TsFontSize {
  static const double xs = 12.0;
  static const double sm = 13.0;
  static const double bodyDesktop = 14.0;
  static const double bodyDesktopLg = 15.0;
  static const double bodyWeb = 15.0;
  static const double bodyWebLg = 16.0;
  static const double h4 = 18.0;
  static const double h3 = 20.0;
  static const double h2 = 24.0;
  static const double h1 = 30.0;
}

/// Thời lượng chuyển động (ms).
abstract final class TsMotion {
  static const double fast = 120.0;
  static const double base = 180.0;
  static const double slow = 260.0;
}

/// Chiều cao dòng (hệ số).
abstract final class TsLineHeight {
  static const double heading = 1.3;
  static const double body = 1.55;
  static const double long = 1.6;
}

/// Phông tiêu đề của bản sắc sản phẩm.
const tsFontDisplay = 'Inter';
