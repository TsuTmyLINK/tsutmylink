// TỆP SINH TỰ ĐỘNG bởi tool/gen_tokens.dart - KHÔNG SỬA TAY.
// Nguồn: .standards/tokens/design-tokens.json v4.1.0 + products/tmylink.json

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
    required this.primaryFrom,
    required this.primaryTo,
    required this.primaryShadow,
    required this.highlight,
    required this.success,
    required this.warning,
    required this.danger,
    required this.info,
    required this.onStatus,
    required this.overlay,
    required this.buttonEdge,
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
  final Color primaryFrom;
  final Color primaryTo;
  final Color primaryShadow;
  final Color highlight;
  final Color success;
  final Color warning;
  final Color danger;
  final Color info;
  final Color onStatus;
  final Color overlay;
  final Color buttonEdge;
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
    textLink: Color(0xFF0148CB),
    primary: Color(0xFF0148CB),
    primaryHover: Color(0xFF003FB4),
    primaryActive: Color(0xFF01369C),
    onPrimary: Color(0xFFFFFFFF),
    focusRing: Color(0xFF0148CB),
    accent: Color(0xFF01369C),
    glow: Color(0x1A0148CB),
    iconInfo: Color(0xFF0148CB),
    iconNav: Color(0xFF0148CB),
    primaryFrom: Color(0xFF1A61EB),
    primaryTo: Color(0xFF0143BF),
    primaryShadow: Color(0x420148CB),
    highlight: Color(0xFFF2B000),
    success: Color(0xFF15803D),
    warning: Color(0xFFB45309),
    danger: Color(0xFFDC2626),
    info: Color(0xFF0369A1),
    onStatus: Color(0xFFFFFFFF),
    overlay: Color(0x730A0A0A),
    buttonEdge: Color(0x61FFFFFF),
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
    textLink: Color(0xFF7FAAFF),
    primary: Color(0xFF4785FF),
    primaryHover: Color(0xFF6398FD),
    primaryActive: Color(0xFF3075FE),
    onPrimary: Color(0xFF0A0A0A),
    focusRing: Color(0xFF4785FF),
    accent: Color(0xFFAAC8FF),
    glow: Color(0x244785FF),
    iconInfo: Color(0xFF4785FF),
    iconNav: Color(0xFF7FAAFF),
    primaryFrom: Color(0xFF7FAAFF),
    primaryTo: Color(0xFF4785FF),
    primaryShadow: Color(0x424785FF),
    highlight: Color(0xFFFFD84D),
    success: Color(0xFF4ADE80),
    warning: Color(0xFFFBBF24),
    danger: Color(0xFFF87171),
    info: Color(0xFF38BDF8),
    onStatus: Color(0xFF0A0A0A),
    overlay: Color(0x99000000),
    buttonEdge: Color(0x61FFFFFF),
  );
}

/// Bo góc của app (px).
abstract final class TsRadius {
  static const double sm = 6.0;
  static const double md = 10.0;
  static const double lg = 14.0;
  static const double control = 10.0;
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
