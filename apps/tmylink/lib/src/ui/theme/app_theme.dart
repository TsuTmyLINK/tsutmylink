// ignore: deprecated_member_use
import 'package:flutter/material.dart';
import 'package:tsumind_ui/tsumind_ui.dart';

import 'tokens.g.dart';

export 'tokens.g.dart';

/// Lựa chọn giao diện: chỉ Sáng/Tối/Hệ thống, mặc định Hệ thống (v3.8.0); giá trị cũ `warm` đọc thành `light`
/// (DESIGN_SYSTEM.md mục 1).
enum ThemeChoice {
  light,
  dark,
  system;

  static ThemeChoice parse(String? raw) => switch (raw) {
    'light' || 'warm' => ThemeChoice.light,
    'dark' => ThemeChoice.dark,
    _ => ThemeChoice.system,
  };

  ThemeMode get mode => switch (this) {
    ThemeChoice.light => ThemeMode.light,
    ThemeChoice.dark => ThemeMode.dark,
    ThemeChoice.system => ThemeMode.system,
  };
}

final class TsTheme extends ThemeExtension<TsTheme> {
  const TsTheme(this.palette);
  final TsPalette palette;

  @override
  TsTheme copyWith({TsPalette? palette}) => TsTheme(palette ?? this.palette);

  @override
  TsTheme lerp(TsTheme? other, double t) => t < 0.5 ? this : (other ?? this);
}

extension TsThemeContext on BuildContext {
  TsPalette get palette => Theme.of(this).extension<TsTheme>()!.palette;
}

ThemeData buildTheme(Brightness brightness) {
  final p = brightness == Brightness.dark ? TsPalette.dark : TsPalette.light;
  final nav = TsuNavColors(
    background: p.bgSurface,
    indicator: p.primary.withValues(alpha: 0.14),
    selected: p.primary,
    unselected: p.iconNav,
    selectedLabel: p.textPrimary,
    unselectedLabel: p.textSecondary,
  );
  final scheme = tsuCompleteContainers(
    ColorScheme(
      brightness: brightness,
      primary: p.primary,
      onPrimary: p.onPrimary,
      secondary: p.textLink,
      onSecondary: p.onPrimary,
      error: p.danger,
      onError: p.onStatus,
      surface: p.bgSurface,
      onSurface: p.textPrimary,
      onSurfaceVariant: p.textSecondary,
      outline: p.borderControl,
      outlineVariant: p.border,
      surfaceContainerLowest: p.bgBase,
      surfaceContainerLow: p.bgSurface,
      surfaceContainer: p.bgSubtle,
      surfaceContainerHigh: p.bgHover,
      surfaceContainerHighest: p.bgHover,
      scrim: p.overlay,
    ),
    accent: p.primary,
    surface: p.bgSurface,
    onSurface: p.textPrimary,
  );
  final base = ThemeData(
    useMaterial3: true,
    brightness: brightness,
    fontFamily: 'Inter',
    fontFamilyFallback: const ['SF Pro Text', 'Segoe UI', 'Roboto'],
  );
  final text = base.textTheme
      .apply(bodyColor: p.textPrimary, displayColor: p.textPrimary, fontFamily: 'Inter')
      .copyWith(
        headlineMedium: base.textTheme.headlineMedium?.copyWith(
          fontFamily: tsFontDisplay,
          fontVariations: const [FontVariation('wght', 650)],
          fontSize: TsFontSize.h1,
          fontWeight: FontWeight.w700,
          height: TsLineHeight.heading,
          color: p.textPrimary,
        ),
        headlineSmall: base.textTheme.headlineSmall?.copyWith(
          fontFamily: tsFontDisplay,
          fontVariations: const [FontVariation('wght', 650)],
          fontSize: TsFontSize.h2,
          fontWeight: FontWeight.w600,
          height: TsLineHeight.heading,
          color: p.textPrimary,
        ),
        titleLarge: base.textTheme.titleLarge?.copyWith(
          fontFamily: tsFontDisplay,
          fontVariations: const [FontVariation('wght', 650)],
          fontSize: TsFontSize.h3,
          fontWeight: FontWeight.w600,
          height: TsLineHeight.heading,
          color: p.textPrimary,
        ),
        titleMedium: base.textTheme.titleMedium?.copyWith(
          fontSize: TsFontSize.h4,
          fontWeight: FontWeight.w600,
          color: p.textPrimary,
        ),
        bodyLarge: base.textTheme.bodyLarge?.copyWith(
          fontSize: TsFontSize.bodyWebLg,
          height: TsLineHeight.body,
          color: p.textPrimary,
        ),
        bodyMedium: base.textTheme.bodyMedium?.copyWith(
          fontSize: TsFontSize.bodyWeb,
          height: TsLineHeight.body,
          color: p.textPrimary,
        ),
        bodySmall: base.textTheme.bodySmall?.copyWith(fontSize: TsFontSize.sm, color: p.textSecondary),
        labelSmall: base.textTheme.labelSmall?.copyWith(fontSize: TsFontSize.xs, color: p.textSecondary),
      );
  final border = OutlineInputBorder(
    borderRadius: BorderRadius.circular(TsRadius.control),
    borderSide: BorderSide(color: p.borderControl),
  );
  final buttonShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(TsRadius.control));
  const minButton = Size(64, 48);
  return base.copyWith(
    colorScheme: scheme,
    textTheme: text,
    scaffoldBackgroundColor: p.bgBase,
    canvasColor: p.bgBase,
    dividerColor: p.border,
    dividerTheme: DividerThemeData(color: p.border, thickness: 1, space: 1),
    focusColor: p.focusRing.withValues(alpha: 0.16),
    hoverColor: p.bgHover,
    extensions: [TsTheme(p)],
    appBarTheme: AppBarTheme(
      backgroundColor: p.bgBase,
      foregroundColor: p.textPrimary,
      elevation: 0,
      scrolledUnderElevation: 0,
      surfaceTintColor: Colors.transparent,
      titleTextStyle: text.titleLarge,
    ),
    cardTheme: CardThemeData(
      color: p.bgSurface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(TsRadius.lg),
        side: BorderSide(color: p.border),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: p.bgSurface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(TsRadius.lg)),
    ),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: p.bgSurface, surfaceTintColor: Colors.transparent),
    inputDecorationTheme: InputDecorationTheme(
      border: border,
      enabledBorder: border,
      focusedBorder: border.copyWith(borderSide: BorderSide(color: p.focusRing, width: 2)),
      errorBorder: border.copyWith(borderSide: BorderSide(color: p.danger)),
      focusedErrorBorder: border.copyWith(borderSide: BorderSide(color: p.danger, width: 2)),
      labelStyle: TextStyle(color: p.textSecondary),
      floatingLabelStyle: TextStyle(color: p.textPrimary),
      helperStyle: TextStyle(color: p.textSecondary),
      hintStyle: TextStyle(color: p.textMuted),
      errorStyle: TextStyle(color: p.danger),
      filled: true,
      fillColor: p.bgSurface,
    ),
    filledButtonTheme: FilledButtonThemeData(style: _primaryButtonStyle(p, minButton, buttonShape)),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: p.textPrimary,
        side: BorderSide(color: p.borderControl),
        minimumSize: minButton,
        shape: buttonShape,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(foregroundColor: p.textLink, minimumSize: minButton, shape: buttonShape),
    ),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      backgroundColor: p.primary,
      foregroundColor: p.onPrimary,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(TsRadius.lg)),
    ),
    navigationBarTheme: _withNavFont(tsuNavigationBarTheme(nav)),
    navigationRailTheme: _withRailFont(tsuNavigationRailTheme(nav)),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: SegmentedButton.styleFrom(
        selectedBackgroundColor: p.primary,
        selectedForegroundColor: p.onPrimary,
        foregroundColor: p.textPrimary,
        side: BorderSide(color: p.borderControl),
        minimumSize: const Size(48, 48),
      ),
    ),
    listTileTheme: ListTileThemeData(iconColor: p.textSecondary, textColor: p.textPrimary, minVerticalPadding: 8),
    switchTheme: SwitchThemeData(trackOutlineColor: WidgetStatePropertyAll(p.borderControl)),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(TsRadius.md)),
    ),
  );
}

/// Nút chính theo DESIGN_SYSTEM.md mục 5.1: gradient dọc `primary-from` → `primary-to`, viền sáng trong 1px, bóng
/// `primary-shadow`; hover chỉ nâng bóng, nhấn bỏ bóng, vô hiệu mờ 0.5.
/// Chuyển sang widget của `tsumind_ui` khi gói có (phiếu HD-0138 bộ quy ước).
ButtonStyle _primaryButtonStyle(TsPalette p, Size minimumSize, OutlinedBorder shape) => ButtonStyle(
  minimumSize: WidgetStatePropertyAll(minimumSize),
  shape: WidgetStatePropertyAll(shape),
  // Nền Material nằm DƯỚI lớp gradient: khi vô hiệu phải trong suốt, nếu không độ mờ 0.5 không thấy được.
  backgroundColor: WidgetStateProperty.resolveWith(
    (states) => states.contains(WidgetState.disabled) ? Colors.transparent : p.primaryTo,
  ),
  foregroundColor: WidgetStatePropertyAll(p.onPrimary),
  iconColor: WidgetStatePropertyAll(p.onPrimary),
  overlayColor: const WidgetStatePropertyAll(Colors.transparent),
  shadowColor: WidgetStatePropertyAll(p.primaryShadow.withValues(alpha: 1)),
  elevation: WidgetStateProperty.resolveWith((states) {
    if (states.contains(WidgetState.disabled) || states.contains(WidgetState.pressed)) return 0;
    return states.contains(WidgetState.hovered) ? 6 : 3;
  }),
  backgroundBuilder: (context, states, child) {
    // Nút phá huỷ đặt `backgroundBuilder` riêng (`dangerButtonStyle`) nên không đi qua đây. `FilledButton.tonal` dùng
    // chung theme này: app không dùng tonal, nút phụ dùng `OutlinedButton`.
    final button = DecoratedBox(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [p.primaryFrom, p.primaryTo],
        ),
        borderRadius: BorderRadius.circular(TsRadius.control),
        // Vòng focus vẽ phía trong: nút cắt mọi thứ vẽ ra ngoài viền.
        border: states.contains(WidgetState.focused)
            ? Border.all(color: p.onPrimary, width: 2)
            : Border.all(color: p.buttonEdge),
      ),
      child: child,
    );
    return states.contains(WidgetState.disabled) ? Opacity(opacity: 0.5, child: button) : button;
  },
);

/// Nút phá huỷ: màu `danger` đặc, không gradient.
ButtonStyle dangerButtonStyle(TsPalette p) => FilledButton.styleFrom(
  backgroundColor: p.danger,
  foregroundColor: p.onStatus,
  disabledBackgroundColor: p.bgSubtle,
  disabledForegroundColor: p.textMuted,
  shadowColor: p.danger,
).copyWith(backgroundBuilder: (context, states, child) => child!);

// tsumind_ui v0.12.0 dựng TextStyle nhãn không kèm fontFamily ⇒ nhãn rơi về Roboto (không có trên Windows, ra phông
// hệ thống thay Inter). Gắn lại Inter ở đây; đã báo bộ quy ước qua phiếu bàn giao P4.
TextStyle? _inter(TextStyle? s) => s?.copyWith(fontFamily: 'Inter', fontFamilyFallback: const ['Segoe UI', 'Roboto']);

NavigationBarThemeData _withNavFont(NavigationBarThemeData t) =>
    t.copyWith(labelTextStyle: WidgetStateProperty.resolveWith((states) => _inter(t.labelTextStyle?.resolve(states))));

NavigationRailThemeData _withRailFont(NavigationRailThemeData t) => t.copyWith(
  selectedLabelTextStyle: _inter(t.selectedLabelTextStyle),
  unselectedLabelTextStyle: _inter(t.unselectedLabelTextStyle),
);
