import 'package:material_ui/material_ui.dart';

/// 最短边达到该值视为平板。横屏手机宽度会超过 768，不能只看宽度。
const double kPadShortestSide = 600;

bool isPadLayout(Size size) => size.shortestSide >= kPadShortestSide;

/// 片源尺寸未知时使用的直播标准比例。
const double kDefaultVideoAspect = 16 / 9;

/// 播放页底部订阅信息，距安全区底边的间距。手机和平板共用。
const double kPlayerFooterBottom = 8;

/// 左下台号和右下横屏按钮，距安全区底边的间距。
/// 让开底部订阅信息，手机横屏也不再额外抬高。
const double kPlayerControlBottom = 36;

/// 在安全区内按比例放下播放器。
/// 竖屏用安全区宽度定高度；横屏用安全区高度定宽度。超出另一边时整体缩小。
Size playerFrameSize({required Size safeSize, required double aspectRatio}) {
  final aspect = aspectRatio > 0 ? aspectRatio : kDefaultVideoAspect;
  final maxW = safeSize.width;
  final maxH = safeSize.height;
  if (maxW <= 0 || maxH <= 0) return Size.zero;

  late double width;
  late double height;
  if (maxH >= maxW) {
    width = maxW;
    height = width / aspect;
    if (height > maxH) {
      height = maxH;
      width = height * aspect;
    }
  } else {
    height = maxH;
    width = height * aspect;
    if (width > maxW) {
      width = maxW;
      height = width / aspect;
    }
  }
  return Size(width, height);
}

/// 影院深色主题：炭黑底 + 暖琥珀强调；尺寸按适老化加大。
class TvTheme {
  static const bg = Color(0xFF0B0C0F);

  /// 与应用图标底色一致，启动页用这个，避免纯黑和图标方块对不上。
  static const splashBg = Color(0xFF0F0F0F);
  static const surface = Color(0xFF14161C);
  static const surfaceHigh = Color(0xFF1C1F28);
  static const border = Color(0xFF2A2E3A);
  static const text = Color(0xFFE8E6E1);
  static const textMuted = Color(0xFF9A9AA3);
  static const accent = Color(0xFFE2A84A);
  static const accentDim = Color(0xFF8B6430);
  static const danger = Color(0xFFD96B6B);

  /// 适老触控 / 字号基准
  static const double touchMin = 60;
  static const double fontTitle = 24;
  static const double fontBody = 22;
  static const double fontGroup = 26;
  static const double fontOsd = 30;
  static const double fontOsdSub = 16;
  static const double fontSearch = 20;
  static const double iconLg = 32;

  static ThemeData dark() {
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      scaffoldBackgroundColor: bg,
      colorScheme: const ColorScheme.dark(
        surface: surface,
        primary: accent,
        onPrimary: Color(0xFF1A1205),
        secondary: accentDim,
        error: danger,
        onSurface: text,
      ),
    );
    return base.copyWith(
      appBarTheme: const AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
        titleTextStyle: TextStyle(
          color: text,
          fontSize: fontTitle,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.3,
        ),
        iconTheme: IconThemeData(color: text, size: iconLg),
      ),
      dividerTheme: const DividerThemeData(color: border, thickness: 1),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: surfaceHigh,
        hintStyle: const TextStyle(color: textMuted, fontSize: fontSearch),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: surfaceHigh,
        contentTextStyle: const TextStyle(color: text, fontSize: 16),
        behavior: SnackBarBehavior.floating,
        // 浮在底部控件上方，手机和平板用同一条底边。
        insetPadding: const EdgeInsets.fromLTRB(16, 8, 16, 108),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    );
  }
}
