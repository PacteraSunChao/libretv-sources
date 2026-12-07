import 'package:introduction_screen/introduction_screen.dart';
import 'package:material_ui/material_ui.dart';

import '../models/live_models.dart';
import '../services/prefs_service.dart';
import '../services/subscription_service.dart';
import 'theme.dart';

/// 首次启动适老操作引导：图标 + 大字说明，最后一页「看电视」拉取订阅。
///
/// 布局随 Phone/Pad、竖屏/横屏自适应；文字可滚动不裁切。
class OnboardingPage extends StatefulWidget {
  const OnboardingPage({
    super.key,
    required this.prefs,
    required this.onCompleted,
  });

  /// 与启动页共用同一份本地缓存。
  final PrefsService prefs;

  /// 订阅拉取成功并已写入 prefs 后回调，携带首批频道结果以便开屏即播。
  final void Function(PlaylistLoadResult result) onCompleted;

  @override
  State<OnboardingPage> createState() => _OnboardingPageState();
}

class _OnboardingPageState extends State<OnboardingPage> {
  final _introKey = GlobalKey<IntroductionScreenState>();
  final _service = SubscriptionService();
  PrefsService get _prefs => widget.prefs;

  bool _loading = false;
  String? _status;
  String? _error;

  @override
  void dispose() {
    _service.dispose();
    super.dispose();
  }

  Future<void> _startUsing() async {
    if (_loading) return;
    setState(() {
      _loading = true;
      _error = null;
      _status = '正在拉取订阅…';
    });

    try {
      final result = await _service.loadAllChannels(
        onProgress: (msg) {
          if (mounted) setState(() => _status = msg);
        },
      );
      if (!mounted) return;

      if (result.channels.isEmpty) {
        final failed = result.failedSources;
        setState(() {
          _loading = false;
          _status = null;
          _error = failed.isEmpty
              ? '订阅中没有可用的直播频道，请重试'
              : '没有可用的直播频道（${failed.length} 个源失败），请重试';
        });
        return;
      }

      final first = result.channels.first;
      await _prefs.saveLastChannel(first);
      await _prefs.saveChannelCatalog(
        channels: result.channels,
        groups: result.groups,
        subscriptionName: result.subscriptionName,
        liveSourceCount: result.liveSourceCount,
      );
      await _prefs.saveOnboardingDone();
      if (!mounted) return;
      widget.onCompleted(result);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _status = null;
        _error = '拉取失败：$e';
      });
    }
  }

  List<PageViewModel> _pages(_OnboardingMetrics m) {
    return [
      PageViewModel(
        titleWidget: _GuideTitle('上下滑动换台', metrics: m),
        bodyWidget: _GuideBody(
          metrics: m,
          lines: const ['在画面中间上下滑动，切换上一个或下一个频道。'],
        ),
        image: _IconBadge(Icons.swap_vert_rounded, metrics: m),
        decoration: m.decoration,
        useScrollView: true,
        useRowInLandscape: true,
      ),
      PageViewModel(
        titleWidget: _GuideTitle('亮度与音量', metrics: m),
        bodyWidget: _GuideBody(
          metrics: m,
          lines: const ['左侧上下滑调节亮度。', '右侧上下滑调节音量。'],
        ),
        image: _IconBadge(Icons.tune_rounded, metrics: m),
        decoration: m.decoration,
        useScrollView: true,
        useRowInLandscape: true,
      ),
      PageViewModel(
        titleWidget: _GuideTitle('打开频道列表', metrics: m),
        bodyWidget: _GuideBody(
          metrics: m,
          lines: const [
            '从左向右滑动，或点左上角列表按钮，打开频道列表。',
            '列表顶部可切换频道、收藏和历史。',
            '频道页可以按分组浏览，也可以搜索频道。',
          ],
        ),
        image: _IconBadge(Icons.swipe_right_alt_rounded, metrics: m),
        decoration: m.decoration,
        useScrollView: true,
        useRowInLandscape: true,
      ),
      PageViewModel(
        titleWidget: _GuideTitle('收藏与刷新', metrics: m),
        bodyWidget: _GuideBody(
          metrics: m,
          lines: const ['点右上角星标，或长按画面，收藏或取消收藏。', '点右上角刷新按钮，重新获取最新订阅。'],
        ),
        image: _IconBadge(Icons.star_rounded, metrics: m),
        decoration: m.decoration,
        useScrollView: true,
        useRowInLandscape: true,
      ),
      PageViewModel(
        titleWidget: _GuideTitle('横屏与按钮', metrics: m),
        bodyWidget: _GuideBody(
          metrics: m,
          lines: const ['点右下角按钮，锁定横屏，或恢复跟随设备方向。', '点一下画面，可以显示或隐藏这些按钮。'],
        ),
        image: _IconBadge(Icons.screen_rotation_rounded, metrics: m),
        decoration: m.decoration,
        useScrollView: true,
        useRowInLandscape: true,
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: TvTheme.bg,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            final media = MediaQuery.of(context);
            final metrics = _OnboardingMetrics.from(
              size: Size(constraints.maxWidth, constraints.maxHeight),
              orientation: media.orientation,
              textScaler: media.textScaler,
            );

            return Stack(
              fit: StackFit.expand,
              children: [
                IntroductionScreen(
                  key: _introKey,
                  globalBackgroundColor: TvTheme.bg,
                  pages: _pages(metrics),
                  showSkipButton: false,
                  showBackButton: true,
                  showNextButton: true,
                  showDoneButton: true,
                  freeze: _loading,
                  safeAreaList: const [true, true, true, true],
                  dotsDecorator: DotsDecorator(
                    size: Size(metrics.dotSize, metrics.dotSize),
                    activeSize: Size(metrics.dotActiveWidth, metrics.dotSize),
                    color: TvTheme.border,
                    activeColor: TvTheme.accent,
                    activeShape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(8),
                    ),
                  ),
                  controlsPadding: EdgeInsets.fromLTRB(
                    metrics.controlsHPad,
                    8,
                    metrics.controlsHPad,
                    metrics.controlsBottomPad,
                  ),
                  back: Text(
                    '上一页',
                    style: TextStyle(
                      color: TvTheme.textMuted,
                      fontSize: metrics.navFontSize,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  next: Text(
                    '下一页',
                    style: TextStyle(
                      color: TvTheme.accent,
                      fontSize: metrics.navFontSize,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  overrideBack: (context, onPressed) {
                    return _OnboardingNavButton(
                      height: metrics.ctaMinHeight,
                      onPressed: onPressed,
                      child: Text(
                        '上一页',
                        style: TextStyle(
                          color: TvTheme.textMuted,
                          fontSize: metrics.navFontSize,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    );
                  },
                  overrideNext: (context, onPressed) {
                    return _OnboardingNavButton(
                      height: metrics.ctaMinHeight,
                      onPressed: onPressed,
                      child: Text(
                        '下一页',
                        style: TextStyle(
                          color: TvTheme.accent,
                          fontSize: metrics.navFontSize,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    );
                  },
                  done: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 4),
                    child: Text(
                      '看电视',
                      style: TextStyle(
                        color: TvTheme.accent,
                        fontSize: metrics.navFontSize + 2,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  onDone: _startUsing,
                  overrideDone: (context, onPressed) {
                    return Center(
                      child: SizedBox(
                        height: metrics.ctaMinHeight,
                        child: FilledButton(
                          onPressed: _loading ? null : onPressed,
                          style: FilledButton.styleFrom(
                            backgroundColor: TvTheme.accent,
                            foregroundColor: const Color(0xFF1A1205),
                            minimumSize: Size(
                              metrics.ctaMinWidth,
                              metrics.ctaMinHeight,
                            ),
                            maximumSize: Size(
                              double.infinity,
                              metrics.ctaMinHeight,
                            ),
                            padding: EdgeInsets.symmetric(
                              horizontal: metrics.isPad ? 28 : 20,
                            ),
                            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                            textStyle: TextStyle(
                              fontSize: metrics.ctaFontSize,
                              fontWeight: FontWeight.w800,
                            ),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(16),
                            ),
                          ),
                          child: const Text('看电视'),
                        ),
                      ),
                    );
                  },
                ),
                if (_loading || _error != null)
                  _StatusOverlay(
                    loading: _loading,
                    status: _status,
                    error: _error,
                    metrics: metrics,
                    onRetry: _startUsing,
                    onDismiss: () => setState(() => _error = null),
                  ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// 手机 / 平板，以及竖屏 / 横屏下的字号与间距。
class _OnboardingMetrics {
  const _OnboardingMetrics({
    required this.isPad,
    required this.isLandscape,
    required this.titleFontSize,
    required this.bodyFontSize,
    required this.navFontSize,
    required this.ctaFontSize,
    required this.ctaMinWidth,
    required this.ctaMinHeight,
    required this.badgeSize,
    required this.iconSize,
    required this.maxContentWidth,
    required this.contentHPad,
    required this.titlePadTop,
    required this.titlePadBottom,
    required this.bodyGap,
    required this.imagePad,
    required this.controlsHPad,
    required this.controlsBottomPad,
    required this.dotSize,
    required this.dotActiveWidth,
    required this.imageFlex,
    required this.bodyFlex,
  });

  final bool isPad;
  final bool isLandscape;
  final double titleFontSize;
  final double bodyFontSize;
  final double navFontSize;
  final double ctaFontSize;
  final double ctaMinWidth;
  final double ctaMinHeight;
  final double badgeSize;
  final double iconSize;
  final double maxContentWidth;
  final double contentHPad;
  final double titlePadTop;
  final double titlePadBottom;
  final double bodyGap;
  final EdgeInsets imagePad;
  final double controlsHPad;
  final double controlsBottomPad;
  final double dotSize;
  final double dotActiveWidth;
  final int imageFlex;
  final int bodyFlex;

  PageDecoration get decoration => PageDecoration(
    pageColor: TvTheme.bg,
    titleTextStyle: TextStyle(
      color: TvTheme.text,
      fontSize: titleFontSize,
      fontWeight: FontWeight.w800,
      height: 1.25,
    ),
    bodyTextStyle: TextStyle(
      color: TvTheme.textMuted,
      fontSize: bodyFontSize,
      height: 1.45,
      fontWeight: FontWeight.w500,
    ),
    titlePadding: EdgeInsets.only(top: titlePadTop, bottom: titlePadBottom),
    bodyPadding: EdgeInsets.symmetric(horizontal: contentHPad),
    imagePadding: imagePad,
    contentMargin: EdgeInsets.symmetric(horizontal: isPad ? 24 : 8),
    bodyAlignment: Alignment.center,
    imageAlignment: Alignment.center,
    imageFlex: imageFlex,
    bodyFlex: bodyFlex,
  );

  /// 最短边 ≥ 600 视为平板；横屏手机改并排并略收字号，避免溢出。
  factory _OnboardingMetrics.from({
    required Size size,
    required Orientation orientation,
    required TextScaler textScaler,
  }) {
    final isPad = size.shortestSide >= 600;
    final isLandscape = orientation == Orientation.landscape;
    // 系统放大字体时略收上限，避免横屏挤爆
    final scale = textScaler.scale(1).clamp(1.0, 1.35);

    if (isPad) {
      return _OnboardingMetrics(
        isPad: true,
        isLandscape: isLandscape,
        titleFontSize: (isLandscape ? 36.0 : 40.0) * scale.clamp(1.0, 1.2),
        bodyFontSize: (isLandscape ? 24.0 : 26.0) * scale.clamp(1.0, 1.2),
        navFontSize: 22,
        ctaFontSize: 26,
        ctaMinWidth: 280,
        ctaMinHeight: 68,
        badgeSize: isLandscape ? 140 : 168,
        iconSize: isLandscape ? 72 : 88,
        maxContentWidth: isLandscape ? 900 : 720,
        contentHPad: isLandscape ? 36 : 40,
        titlePadTop: isLandscape ? 8 : 16,
        titlePadBottom: isLandscape ? 12 : 18,
        bodyGap: 14,
        imagePad: EdgeInsets.only(
          top: isLandscape ? 12 : 28,
          bottom: isLandscape ? 12 : 16,
          left: isLandscape ? 24 : 0,
          right: isLandscape ? 12 : 0,
        ),
        controlsHPad: 28,
        controlsBottomPad: 24,
        dotSize: 12,
        dotActiveWidth: 28,
        imageFlex: isLandscape ? 3 : 2,
        bodyFlex: isLandscape ? 5 : 3,
      );
    }

    if (isLandscape) {
      return _OnboardingMetrics(
        isPad: false,
        isLandscape: true,
        titleFontSize: 28 * scale.clamp(1.0, 1.15),
        bodyFontSize: 20 * scale.clamp(1.0, 1.15),
        navFontSize: 18,
        ctaFontSize: 22,
        ctaMinWidth: 180,
        ctaMinHeight: 52,
        badgeSize: 96,
        iconSize: 50,
        maxContentWidth: size.width,
        contentHPad: 20,
        titlePadTop: 4,
        titlePadBottom: 8,
        bodyGap: 8,
        imagePad: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
        controlsHPad: 12,
        controlsBottomPad: 12,
        dotSize: 9,
        dotActiveWidth: 20,
        imageFlex: 2,
        bodyFlex: 3,
      );
    }

    return _OnboardingMetrics(
      isPad: false,
      isLandscape: false,
      titleFontSize: 32 * scale.clamp(1.0, 1.2),
      bodyFontSize: 22 * scale.clamp(1.0, 1.2),
      navFontSize: 20,
      ctaFontSize: 24,
      ctaMinWidth: 220,
      ctaMinHeight: 60,
      badgeSize: 128,
      iconSize: 68,
      maxContentWidth: size.width,
      contentHPad: 28,
      titlePadTop: 12,
      titlePadBottom: 14,
      bodyGap: 12,
      imagePad: const EdgeInsets.only(top: 28, bottom: 12),
      controlsHPad: 16,
      controlsBottomPad: 18,
      dotSize: 10,
      dotActiveWidth: 22,
      imageFlex: 2,
      bodyFlex: 3,
    );
  }
}

/// 上一页 / 下一页与「看电视」使用同一高度，避免最后一页底部栏被抬高。
class _OnboardingNavButton extends StatelessWidget {
  const _OnboardingNavButton({
    required this.height,
    required this.onPressed,
    required this.child,
  });

  final double height;
  final VoidCallback? onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SizedBox(
        height: height,
        child: TextButton(
          onPressed: onPressed,
          style: TextButton.styleFrom(
            minimumSize: Size(0, height),
            padding: const EdgeInsets.symmetric(horizontal: 12),
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          ),
          child: child,
        ),
      ),
    );
  }
}

class _IconBadge extends StatelessWidget {
  const _IconBadge(this.icon, {required this.metrics});

  final IconData icon;
  final _OnboardingMetrics metrics;

  @override
  Widget build(BuildContext context) {
    final size = metrics.badgeSize;
    return Semantics(
      image: true,
      child: Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: TvTheme.surfaceHigh,
          shape: BoxShape.circle,
          border: Border.all(
            color: TvTheme.accent.withValues(alpha: 0.55),
            width: metrics.isPad ? 3 : 2,
          ),
        ),
        child: Icon(icon, size: metrics.iconSize, color: TvTheme.accent),
      ),
    );
  }
}

class _GuideTitle extends StatelessWidget {
  const _GuideTitle(this.text, {required this.metrics});

  final String text;
  final _OnboardingMetrics metrics;

  @override
  Widget build(BuildContext context) {
    return ConstrainedBox(
      constraints: BoxConstraints(maxWidth: metrics.maxContentWidth),
      child: Text(
        text,
        textAlign: TextAlign.center,
        style: TextStyle(
          color: TvTheme.text,
          fontSize: metrics.titleFontSize,
          fontWeight: FontWeight.w800,
          height: 1.25,
        ),
      ),
    );
  }
}

class _GuideBody extends StatelessWidget {
  const _GuideBody({required this.metrics, required this.lines});

  final _OnboardingMetrics metrics;
  final List<String> lines;

  @override
  Widget build(BuildContext context) {
    return ConstrainedBox(
      constraints: BoxConstraints(maxWidth: metrics.maxContentWidth),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < lines.length; i++) ...[
            if (i > 0) SizedBox(height: metrics.bodyGap),
            Text(
              lines[i],
              textAlign: TextAlign.center,
              softWrap: true,
              style: TextStyle(
                color: TvTheme.textMuted,
                fontSize: metrics.bodyFontSize,
                height: 1.45,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _StatusOverlay extends StatelessWidget {
  const _StatusOverlay({
    required this.loading,
    required this.status,
    required this.error,
    required this.metrics,
    required this.onRetry,
    required this.onDismiss,
  });

  final bool loading;
  final String? status;
  final String? error;
  final _OnboardingMetrics metrics;
  final VoidCallback onRetry;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: Colors.black.withValues(alpha: 0.72),
      child: SafeArea(
        child: Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: metrics.isPad ? 520 : 420),
            child: Padding(
              padding: EdgeInsets.all(metrics.isPad ? 36 : 28),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (loading) ...[
                    const CircularProgressIndicator(
                      color: TvTheme.accent,
                      strokeWidth: 3,
                    ),
                    SizedBox(height: metrics.isPad ? 28 : 22),
                    Text(
                      status ?? '正在拉取订阅…',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: TvTheme.text,
                        fontSize: metrics.bodyFontSize + 2,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      '请稍候，马上就能看电视',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: TvTheme.textMuted,
                        fontSize: metrics.bodyFontSize - 2,
                      ),
                    ),
                  ] else ...[
                    Icon(
                      Icons.cloud_off_rounded,
                      color: TvTheme.danger,
                      size: metrics.isPad ? 56 : 48,
                    ),
                    const SizedBox(height: 16),
                    Text(
                      '订阅加载失败',
                      style: TextStyle(
                        color: TvTheme.text,
                        fontSize: metrics.titleFontSize - 4,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      error ?? '',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: TvTheme.textMuted,
                        fontSize: metrics.bodyFontSize - 2,
                      ),
                    ),
                    SizedBox(height: metrics.isPad ? 28 : 22),
                    FilledButton.icon(
                      onPressed: onRetry,
                      icon: const Icon(Icons.refresh),
                      label: const Text('重试'),
                      style: FilledButton.styleFrom(
                        backgroundColor: TvTheme.accent,
                        foregroundColor: const Color(0xFF1A1205),
                        minimumSize: Size(
                          metrics.ctaMinWidth * 0.75,
                          metrics.ctaMinHeight - 4,
                        ),
                        textStyle: TextStyle(
                          fontSize: metrics.ctaFontSize - 2,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextButton(
                      onPressed: onDismiss,
                      child: Text(
                        '返回引导',
                        style: TextStyle(
                          color: TvTheme.textMuted,
                          fontSize: metrics.navFontSize,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
