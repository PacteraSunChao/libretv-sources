import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';
import 'package:screen_brightness/screen_brightness.dart';
import 'package:volume_controller/volume_controller.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import '../../models/live_models.dart';
import '../theme.dart';

/// 全屏播放器。刷新订阅只走右上角按钮。
class PlayerPane extends StatefulWidget {
  const PlayerPane({
    super.key,
    required this.channel,
    this.onPrev,
    this.onNext,
    this.onToggleChannels,
    this.onOpenChannels,
    this.onToggleFavorite,
    this.onRefresh,
    this.onPlaybackFailed,
    this.isFavorite = false,
    this.channelsOpen = false,
    this.busyHint,
    this.browseLabel,
    this.subscriptionFooter,
    this.channelIndex = 0,
    this.switchDirection = 0,
  });

  final LiveChannel? channel;
  final VoidCallback? onPrev;
  final VoidCallback? onNext;
  final VoidCallback? onToggleChannels;

  /// 手势打开列表。已打开时由调用方忽略。
  final VoidCallback? onOpenChannels;
  final VoidCallback? onToggleFavorite;
  final VoidCallback? onRefresh;

  /// 当前频道确认无法播放时回调，参数是失败的地址。
  final ValueChanged<String>? onPlaybackFailed;
  final bool isFavorite;
  final bool channelsOpen;
  final String? busyHint;

  /// 左下角显示的浏览范围：分组、收藏或历史。
  final String? browseLabel;

  /// 底部订阅信息，跟随控件一起隐藏。
  final String? subscriptionFooter;

  /// 当前滑动列表中的台号，从 1 开始。
  final int channelIndex;

  /// `1` 下一台，`-1` 上一台，`0` 无方向切换。
  final int switchDirection;

  @override
  State<PlayerPane> createState() => _PlayerPaneState();
}

enum _DragZone { brightness, channel, volume }

enum _AdjustKind { brightness, volume }

class _PlayerPaneState extends State<PlayerPane>
    with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  /// 左右各留这一比例给亮度/音量，中间区域上下滑换台。
  static const double _edgeFraction = 0.2;
  static const double _channelVelocityThreshold = 280;
  static const double _channelDistanceThreshold = 72;
  static const double _openChannelsVelocityThreshold = 280;
  static const double _openChannelsDistanceThreshold = 72;

  /// 竖滑这么多逻辑像素，亮度或音量大约变化 100%。
  static const double _fullSwipeHeight = 280;

  late final Player _player;
  late final VideoController _controller;
  final List<StreamSubscription<dynamic>> _playerSubs = [];

  bool _chromeVisible = true;

  /// 开流后直到真正出画或硬错误之前为 true。
  bool _awaitingPlayback = false;

  /// `open` 返回前不采信播放状态，避免沿用上一台残留。
  bool _openSettled = false;
  int? _baselineWidth;
  int? _baselineHeight;

  /// 本次 open 后出现过 buffering，用来确认新媒体已经开始加载。
  bool _sawBufferingAfterOpen = false;
  String? _error;
  Timer? _hideTimer;

  Timer? _readyDebounce;
  String? _playingUrl;
  int _loadGeneration = 0;

  /// 换台后上一台迟到的错误先挂起，当前台出画就丢掉。
  String? _pendingHardError;
  Timer? _pendingHardErrorTimer;
  DateTime? _openStartedAt;

  _DragZone? _activeZone;
  _AdjustKind? _adjustKind;
  double _adjustValue = 0;
  bool _adjustVisible = false;
  int _lastHapticBucket = -1;

  double _horizontalDragDx = 0;
  double _channelDragDy = 0;

  /// 系统音量不可用时关闭竖滑调音量，避免连续报错。
  bool _volumeControlAvailable = true;
  bool _volumeUnavailableLogged = false;
  bool _landscapeForced = false;

  late final AnimationController _favoriteFx;
  bool? _favoriteBurstAdded;

  static const List<DeviceOrientation> _allOrientations = [
    DeviceOrientation.portraitUp,
    DeviceOrientation.portraitDown,
    DeviceOrientation.landscapeLeft,
    DeviceOrientation.landscapeRight,
  ];

  static const List<DeviceOrientation> _landscapeOnly = [
    DeviceOrientation.landscapeLeft,
    DeviceOrientation.landscapeRight,
  ];

  @override
  void initState() {
    super.initState();
    _favoriteFx =
        AnimationController(
          vsync: this,
          duration: const Duration(milliseconds: 1400),
        )..addStatusListener((status) {
          if (status == AnimationStatus.completed && mounted) {
            setState(() => _favoriteBurstAdded = null);
          }
        });
    WidgetsBinding.instance.addObserver(this);
    unawaited(WakelockPlus.enable());
    _player = Player(
      configuration: const PlayerConfiguration(
        title: 'SunTV',
        bufferSize: 32 * 1024 * 1024,
      ),
    );
    _controller = VideoController(_player);
    try {
      VolumeController.instance.showSystemUI = false;
    } catch (_) {
      _volumeControlAvailable = false;
    }
    _playerSubs.add(
      _player.stream.error.listen((e) {
        if (!mounted || e.isEmpty) return;
        final generation = _loadGeneration;
        if (_isSoftAudioError(e) || _isNonFatalSeekHint(e)) {
          debugPrint('[player] soft stream error (ignored): $e');
          _maybeDismissErrorOverlay();
          if (_error != null && _isNonFatalSeekHint(_error!)) {
            setState(() => _error = null);
          }
          return;
        }
        // 已出画后的超时和断流可以忽略；开流阶段仍按失败处理，避免坏链一直转圈。
        if (_isTransientStreamError(e) && _isCurrentMediaOnScreen) {
          debugPrint('[player] transient stream error (ignored): $e');
          _maybeDismissErrorOverlay();
          return;
        }
        // 当前台已经出画时，迟到错误和播放中的网络毛刺都不盖住画面。
        if (_isCurrentMediaOnScreen) {
          debugPrint(
            '[player] hard error while current video on screen (ignored): $e',
          );
          _maybeDismissErrorOverlay();
          return;
        }
        if (_hasVisibleVideo && _looksLikeNetworkBlip(e)) {
          debugPrint('[player] network blip while playing (ignored): $e');
          if (_error != null) setState(() => _error = null);
          return;
        }
        _queueOrShowHardError(e, generation);
      }),
    );
    _playerSubs.add(
      _player.stream.playing.listen((_) {
        if (!mounted) return;
        if (_player.state.playing) {
          unawaited(WakelockPlus.enable());
        }
        _maybeClearAwaitingPlayback();
        _maybeDismissErrorOverlay();
      }),
    );
    _playerSubs.add(
      _player.stream.buffering.listen((buffering) {
        if (!mounted) return;
        if (_awaitingPlayback && buffering) {
          _sawBufferingAfterOpen = true;
        }
        _maybeClearAwaitingPlayback();
        _maybeDismissErrorOverlay();
      }),
    );
    _playerSubs.add(
      _player.stream.width.listen((_) {
        if (!mounted) return;
        setState(() {});
        _maybeClearAwaitingPlayback();
        _maybeDismissErrorOverlay();
      }),
    );
    _playerSubs.add(
      _player.stream.height.listen((_) {
        if (!mounted) return;
        setState(() {});
        _maybeClearAwaitingPlayback();
        _maybeDismissErrorOverlay();
      }),
    );
    _playCurrent();
    _scheduleHide();
  }

  /// 出画条件：正在播放、宽高有效、不在缓冲，并且画面尺寸已变化或本次开流出现过缓冲。
  void _maybeClearAwaitingPlayback() {
    if (!_awaitingPlayback || !_openSettled) {
      _readyDebounce?.cancel();
      _readyDebounce = null;
      return;
    }
    final state = _player.state;
    final w = state.width ?? 0;
    final h = state.height ?? 0;
    final hasVideo = w > 0 && h > 0;
    final dimsFresh =
        w != (_baselineWidth ?? -1) || h != (_baselineHeight ?? -1);
    // 同分辨率换台时尺寸可能不变，要用 buffering 证明新媒体已加载。
    final mediaProgressed = dimsFresh || _sawBufferingAfterOpen;
    final ready =
        state.playing && !state.buffering && hasVideo && mediaProgressed;

    if (!ready) {
      _readyDebounce?.cancel();
      _readyDebounce = null;
      return;
    }

    // 短暂稳住，避免出画前闪一下 playing 就收起等待层。
    _readyDebounce ??= Timer(const Duration(milliseconds: 180), () {
      _readyDebounce = null;
      if (!mounted || !_awaitingPlayback || !_openSettled) return;
      final s = _player.state;
      final rw = s.width ?? 0;
      final rh = s.height ?? 0;
      final fresh =
          rw != (_baselineWidth ?? -1) || rh != (_baselineHeight ?? -1);
      if (!(s.playing &&
          !s.buffering &&
          rw > 0 &&
          rh > 0 &&
          (fresh || _sawBufferingAfterOpen))) {
        return;
      }
      debugPrint(
        '[player] overlay HIDE reason=playback_ready '
        'playing=${s.playing} buffering=${s.buffering} size=${rw}x$rh '
        'dimsFresh=$fresh sawBuffering=$_sawBufferingAfterOpen',
      );
      setState(() {
        _awaitingPlayback = false;
        _error = null;
      });
      _clearPendingHardError();
    });
  }

  /// 当前这次开流已经出画，且不是上一台留下的尺寸。
  bool get _isCurrentMediaOnScreen {
    if (!_openSettled) return false;
    final state = _player.state;
    final w = state.width ?? 0;
    final h = state.height ?? 0;
    if (!(state.playing && w > 0 && h > 0)) return false;
    final dimsFresh =
        w != (_baselineWidth ?? -1) || h != (_baselineHeight ?? -1);
    return dimsFresh || _sawBufferingAfterOpen;
  }

  void _maybeDismissErrorOverlay() {
    if (_error == null || !_isCurrentMediaOnScreen) return;
    debugPrint('[player] overlay HIDE reason=current_video_on_screen');
    setState(() => _error = null);
    _clearPendingHardError();
  }

  void _clearPendingHardError() {
    _pendingHardErrorTimer?.cancel();
    _pendingHardErrorTimer = null;
    _pendingHardError = null;
  }

  /// 硬错误先挂起。换台时上一台的失败经常晚到，当前台出画就丢掉。
  void _queueOrShowHardError(String e, int generation) {
    if (generation != _loadGeneration) {
      debugPrint('[player] stale generation error (ignored): $e');
      return;
    }
    _pendingHardError = e;
    debugPrint('[player] hard error queued generation=$generation error=$e');
    _schedulePendingHardError(generation, const Duration(milliseconds: 500));
  }

  void _schedulePendingHardError(int generation, Duration delay) {
    _pendingHardErrorTimer?.cancel();
    _pendingHardErrorTimer = Timer(delay, () {
      _pendingHardErrorTimer = null;
      if (!mounted || generation != _loadGeneration) return;
      final pending = _pendingHardError;
      if (pending == null || pending.isEmpty) return;
      // open 未完成时，这条错误仍可能属于上一台。
      final openWait = _openStartedAt == null
          ? Duration.zero
          : DateTime.now().difference(_openStartedAt!);
      if (!_openSettled && openWait < const Duration(seconds: 3)) {
        _schedulePendingHardError(
          generation,
          const Duration(milliseconds: 200),
        );
        return;
      }
      _pendingHardError = null;
      if (_isCurrentMediaOnScreen) {
        debugPrint(
          '[player] queued hard error dropped, current video on screen',
        );
        _maybeDismissErrorOverlay();
        return;
      }
      _readyDebounce?.cancel();
      _readyDebounce = null;
      debugPrint('[player] overlay SHOW reason=hard_error error=$pending');
      setState(() {
        _error = pending;
        _awaitingPlayback = false;
      });
      final failedUrl = widget.channel?.url;
      if (failedUrl != null && failedUrl.isNotEmpty) {
        widget.onPlaybackFailed?.call(failedUrl);
      }
    });
  }

  @override
  void didUpdateWidget(covariant PlayerPane oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.channel?.url != oldWidget.channel?.url) {
      _playCurrent();
      if (_favoriteBurstAdded != null) {
        _favoriteFx.stop();
        _favoriteBurstAdded = null;
      }
    }
    if (widget.channelsOpen && !oldWidget.channelsOpen) {
      setState(() => _chromeVisible = true);
      _hideTimer?.cancel();
    } else if (!widget.channelsOpen && oldWidget.channelsOpen) {
      _scheduleHide();
    }
  }

  bool get _hasVisibleVideo {
    final w = _player.state.width ?? 0;
    final h = _player.state.height ?? 0;
    return w > 0 && h > 0;
  }

  /// 无音频设备时的初始化失败，不视为播放失败。
  static bool _isSoftAudioError(String e) {
    final lower = e.toLowerCase();
    return (lower.contains('could not open') && lower.contains('audio')) ||
        (lower.contains('could not initialize') && lower.contains('audio')) ||
        lower.contains('initialize audio device') ||
        lower.contains('open audio device') ||
        lower.contains('no sound') ||
        lower.contains('nosound') ||
        lower.contains('audio device');
  }

  /// 直播流的 seek 提示不是播放失败。
  static bool _isNonFatalSeekHint(String e) {
    final lower = e.toLowerCase();
    return lower.contains('force-seekable') ||
        lower.contains('cannot seek in this stream') ||
        lower.contains("can't seek in this stream") ||
        lower.contains('not seekable');
  }

  /// 瞬时读失败和超时，播放器通常能自行恢复。
  static bool _isTransientStreamError(String e) {
    final lower = e.toLowerCase();
    if (lower.contains('ffurl_read')) return true;
    if (lower.contains('av_read_frame')) return true;
    if (RegExp(r'0xffffff[0-9a-f]{2}').hasMatch(lower)) return true;
    if (lower.contains('timed out') || lower.contains('timeout')) return true;
    if (lower.contains('connection reset')) return true;
    if (lower.contains('connection timed out')) return true;
    if (lower.contains('broken pipe')) return true;
    if (lower.contains('network is unreachable')) return true;
    if (lower.contains('temporarily unavailable')) return true;
    if (lower.contains('end of file') || lower.contains('eof')) return true;
    if (lower.contains('input/output error') || lower.contains('i/o error')) {
      return true;
    }
    // 5xx 视为抖动；4xx 仍可能是坏链。
    if (lower.contains('http error 5') || lower.contains('server returned 5')) {
      return true;
    }
    return false;
  }

  static bool _looksLikeNetworkBlip(String e) {
    final lower = e.toLowerCase();
    return lower.contains('tcp:') ||
        lower.contains('http') ||
        lower.contains('network') ||
        lower.contains('socket') ||
        lower.contains('stream');
  }

  Future<void> _playCurrent() async {
    final channel = widget.channel;
    if (channel == null) return;
    if (_playingUrl == channel.url) return;
    _playingUrl = channel.url;
    final generation = ++_loadGeneration;
    _readyDebounce?.cancel();
    _readyDebounce = null;
    _clearPendingHardError();
    _openStartedAt = DateTime.now();
    final baseline = _player.state;
    debugPrint(
      '[player] overlay SHOW reason=open_or_switch '
      'channel=${channel.name} url=${channel.url} '
      'baseline=${baseline.width}x${baseline.height}',
    );
    setState(() {
      _awaitingPlayback = true;
      _openSettled = false;
      _baselineWidth = baseline.width;
      _baselineHeight = baseline.height;
      _sawBufferingAfterOpen = false;
      _error = null;
      _chromeVisible = true;
    });
    _scheduleHide();
    try {
      await _player.open(Media(channel.url), play: true);
      if (!mounted || generation != _loadGeneration) return;
      // open 返回只表示开始打开，出画前不能收起等待层。
      _openSettled = true;
      if (_player.state.buffering) {
        _sawBufferingAfterOpen = true;
      }
      _maybeClearAwaitingPlayback();
    } catch (e) {
      if (mounted && generation == _loadGeneration) {
        _clearPendingHardError();
        debugPrint('[player] overlay HIDE reason=open_exception error=$e');
        setState(() {
          _error = e.toString();
          _awaitingPlayback = false;
          _openSettled = false;
        });
        final failedUrl = channel.url;
        if (failedUrl.isNotEmpty) {
          widget.onPlaybackFailed?.call(failedUrl);
        }
      }
    }
  }

  void _scheduleHide() {
    _hideTimer?.cancel();
    if (widget.channelsOpen) return;
    _hideTimer = Timer(const Duration(seconds: 3), () {
      if (mounted && !widget.channelsOpen) {
        setState(() => _chromeVisible = false);
      }
    });
  }

  void _revealChrome() {
    setState(() => _chromeVisible = true);
    _scheduleHide();
  }

  void _onTapSurface() {
    if (widget.channelsOpen) {
      widget.onToggleChannels?.call();
      return;
    }
    setState(() => _chromeVisible = !_chromeVisible);
    if (_chromeVisible) _scheduleHide();
  }

  _DragZone _zoneForDx(double dx, double width) {
    if (width <= 0) return _DragZone.channel;
    final edge = width * _edgeFraction;
    if (dx <= edge) return _DragZone.brightness;
    if (dx >= width - edge) return _DragZone.volume;
    return _DragZone.channel;
  }

  Future<void> _onVerticalDragStart(DragStartDetails details) async {
    final box = context.findRenderObject() as RenderBox?;
    final width = box?.size.width ?? MediaQuery.sizeOf(context).width;
    final zone = _zoneForDx(details.localPosition.dx, width);
    _activeZone = zone;
    _lastHapticBucket = -1;

    if (zone == _DragZone.channel) {
      _channelDragDy = 0;
      setState(() {
        _adjustVisible = false;
        _adjustKind = null;
      });
      return;
    }

    double value = 0.5;
    try {
      if (zone == _DragZone.brightness) {
        value = await ScreenBrightness.instance.application;
      } else if (_volumeControlAvailable) {
        value = await VolumeController.instance.getVolume();
      }
    } catch (e) {
      if (zone == _DragZone.volume) {
        _markVolumeUnavailable(e);
      } else {
        debugPrint('[player] read ${zone.name} failed: $e');
      }
    }
    value = value.clamp(0.0, 1.0);
    if (!mounted) return;
    setState(() {
      _adjustKind = zone == _DragZone.brightness
          ? _AdjustKind.brightness
          : _AdjustKind.volume;
      _adjustValue = value;
      _adjustVisible = true;
    });
    _lastHapticBucket = (value * 20).round();
  }

  void _markVolumeUnavailable(Object e) {
    _volumeControlAvailable = false;
    if (_volumeUnavailableLogged) return;
    _volumeUnavailableLogged = true;
    debugPrint('[player] volume control unavailable (OSD only): $e');
  }

  Future<void> _onVerticalDragUpdate(DragUpdateDetails details) async {
    final zone = _activeZone;
    if (zone == _DragZone.channel) {
      _channelDragDy += details.primaryDelta ?? 0;
      return;
    }
    if (zone == null || !_adjustVisible) return;

    final delta = details.primaryDelta ?? 0;
    final next = (_adjustValue - delta / _fullSwipeHeight).clamp(0.0, 1.0);
    if ((next - _adjustValue).abs() < 0.001) return;

    setState(() => _adjustValue = next);

    final bucket = (next * 20).round();
    if (bucket != _lastHapticBucket) {
      _lastHapticBucket = bucket;
      HapticFeedback.selectionClick();
    }

    try {
      if (zone == _DragZone.brightness) {
        await ScreenBrightness.instance.setApplicationScreenBrightness(next);
      } else if (_volumeControlAvailable) {
        await VolumeController.instance.setVolume(next);
      }
    } catch (e) {
      if (zone == _DragZone.volume) {
        _markVolumeUnavailable(e);
      } else {
        debugPrint('[player] set ${zone.name} failed: $e');
      }
    }
  }

  void _onVerticalDragEnd(DragEndDetails details) {
    final zone = _activeZone;
    _activeZone = null;

    if (zone == _DragZone.brightness || zone == _DragZone.volume) {
      setState(() => _adjustVisible = false);
      return;
    }

    final dy = _channelDragDy;
    _channelDragDy = 0;
    final v = details.primaryVelocity ?? 0;
    final byDistance = dy.abs() >= _channelDistanceThreshold;
    final byVelocity = v.abs() >= _channelVelocityThreshold;
    if (!byDistance && !byVelocity) return;
    final goNext = byDistance ? dy < 0 : v < 0;
    if (goNext) {
      widget.onNext?.call();
    } else {
      widget.onPrev?.call();
    }
    _revealChrome();
  }

  void _onVerticalDragCancel() {
    _activeZone = null;
    _channelDragDy = 0;
    if (_adjustVisible) {
      setState(() => _adjustVisible = false);
    }
  }

  void _onHorizontalDragStart(DragStartDetails details) {
    _horizontalDragDx = 0;
  }

  void _onHorizontalDragUpdate(DragUpdateDetails details) {
    _horizontalDragDx += details.primaryDelta ?? 0;
  }

  void _onHorizontalDragEnd(DragEndDetails details) {
    final dx = _horizontalDragDx;
    final v = details.primaryVelocity ?? 0;
    _horizontalDragDx = 0;
    if (widget.channelsOpen) return;
    final openByDistance = dx >= _openChannelsDistanceThreshold;
    final openByVelocity = v >= _openChannelsVelocityThreshold;
    if (!openByDistance && !openByVelocity) return;
    (widget.onOpenChannels ?? widget.onToggleChannels)?.call();
    _revealChrome();
  }

  void _onHorizontalDragCancel() {
    _horizontalDragDx = 0;
  }

  /// 先清空再设置方向，并在下一帧再写一次，否则部分 iOS 设备不会真正旋转。
  Future<void> _applyOrientations(List<DeviceOrientation> orientations) async {
    await SystemChrome.setPreferredOrientations(const <DeviceOrientation>[]);
    await SystemChrome.setPreferredOrientations(orientations);
    final binding = WidgetsBinding.instance;
    await binding.endOfFrame;
    await SystemChrome.setPreferredOrientations(orientations);
    binding.scheduleFrame();
  }

  Future<void> _forceLandscape() async {
    await _applyOrientations(_landscapeOnly);
    if (!mounted) return;
    setState(() => _landscapeForced = true);
    _revealChrome();
  }

  Future<void> _followSystemOrientation() async {
    await _applyOrientations(_allOrientations);
    if (!mounted) return;
    setState(() => _landscapeForced = false);
    _revealChrome();
  }

  /// 未锁定时强制横屏，已锁定时恢复跟随设备方向。
  void _onLandscapeButtonTap() {
    if (_landscapeForced) {
      unawaited(_followSystemOrientation());
    } else {
      unawaited(_forceLandscape());
    }
  }

  @override
  void didChangeMetrics() {
    // 方向变化后立刻重排，并在下一帧再排一次，避免画面沿用旧比例。
    if (!mounted) return;
    setState(() {});
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) setState(() {});
    });
  }

  void _toggleFavorite() {
    final channel = widget.channel;
    if (channel == null || channel.url.isEmpty) return;
    setState(() => _favoriteBurstAdded = !widget.isFavorite);
    _favoriteFx.forward(from: 0);
    widget.onToggleFavorite?.call();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _favoriteFx.dispose();
    _hideTimer?.cancel();
    _readyDebounce?.cancel();
    _pendingHardErrorTimer?.cancel();
    for (final sub in _playerSubs) {
      unawaited(sub.cancel());
    }
    _playerSubs.clear();
    unawaited(WakelockPlus.disable());
    unawaited(SystemChrome.setPreferredOrientations(_allOrientations));
    _player.dispose();
    super.dispose();
  }

  /// 在安全区内按比例放置播放器。
  Widget _fittedVideo() {
    final vw = _player.state.width ?? 0;
    final vh = _player.state.height ?? 0;
    final aspect = (vw > 0 && vh > 0) ? vw / vh : kDefaultVideoAspect;
    return SafeArea(
      child: LayoutBuilder(
        builder: (context, constraints) {
          final frame = playerFrameSize(
            safeSize: Size(constraints.maxWidth, constraints.maxHeight),
            aspectRatio: aspect,
          );
          return Center(
            child: SizedBox(
              width: frame.width,
              height: frame.height,
              child: Video(
                key: ValueKey(
                  'video-${frame.width.toStringAsFixed(1)}x${frame.height.toStringAsFixed(1)}-$aspect',
                ),
                controller: _controller,
                controls: NoVideoControls,
                fill: Colors.black,
                fit: BoxFit.contain,
              ),
            ),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final channel = widget.channel;
    return Focus(
      autofocus: true,
      onKeyEvent: (node, event) {
        if (event is! KeyDownEvent) return KeyEventResult.ignored;
        final key = event.logicalKey;
        if (key == LogicalKeyboardKey.arrowUp ||
            key == LogicalKeyboardKey.channelUp ||
            key == LogicalKeyboardKey.mediaTrackPrevious) {
          widget.onPrev?.call();
          _revealChrome();
          return KeyEventResult.handled;
        }
        if (key == LogicalKeyboardKey.arrowDown ||
            key == LogicalKeyboardKey.channelDown ||
            key == LogicalKeyboardKey.mediaTrackNext) {
          widget.onNext?.call();
          _revealChrome();
          return KeyEventResult.handled;
        }
        if (key == LogicalKeyboardKey.arrowLeft ||
            key == LogicalKeyboardKey.contextMenu) {
          widget.onToggleChannels?.call();
          return KeyEventResult.handled;
        }
        if (key == LogicalKeyboardKey.select ||
            key == LogicalKeyboardKey.enter ||
            key == LogicalKeyboardKey.space) {
          _onTapSurface();
          return KeyEventResult.handled;
        }
        if (key == LogicalKeyboardKey.escape ||
            key == LogicalKeyboardKey.goBack) {
          if (widget.channelsOpen) {
            widget.onToggleChannels?.call();
            return KeyEventResult.handled;
          }
          if (_chromeVisible) {
            setState(() => _chromeVisible = false);
            return KeyEventResult.handled;
          }
        }
        return KeyEventResult.ignored;
      },
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: _onTapSurface,
        onLongPress: _toggleFavorite,
        onVerticalDragStart: _onVerticalDragStart,
        onVerticalDragUpdate: _onVerticalDragUpdate,
        onVerticalDragEnd: _onVerticalDragEnd,
        onVerticalDragCancel: _onVerticalDragCancel,
        onHorizontalDragStart: _onHorizontalDragStart,
        onHorizontalDragUpdate: _onHorizontalDragUpdate,
        onHorizontalDragEnd: _onHorizontalDragEnd,
        onHorizontalDragCancel: _onHorizontalDragCancel,
        child: Container(
          color: Colors.black,
          child: Stack(
            fit: StackFit.expand,
            children: [
              if (channel != null)
                _fittedVideo()
              else
                Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(
                        Icons.live_tv_rounded,
                        color: TvTheme.textMuted,
                        size: 48,
                      ),
                      const SizedBox(height: 14),
                      Text(
                        widget.busyHint ?? '正在准备直播…',
                        style: const TextStyle(
                          color: TvTheme.textMuted,
                          fontSize: 15,
                        ),
                      ),
                    ],
                  ),
                ),
              if (_awaitingPlayback)
                _ChannelSwitchMotion(
                  switchKey: channel?.url ?? channel?.name ?? 'loading',
                  direction: widget.switchDirection,
                  child: _ChannelSwitchLoading(channelName: channel?.name),
                ),
              if (_error != null)
                Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.error_outline,
                          color: TvTheme.danger,
                          size: 36,
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          '播放失败',
                          style: TextStyle(
                            color: TvTheme.text,
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          '当前频道暂时无法播放，请切换到其他频道观看',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: TvTheme.textMuted,
                            fontSize: 12,
                          ),
                        ),
                        const SizedBox(height: 16),
                        TextButton.icon(
                          onPressed: () {
                            _playingUrl = null;
                            _playCurrent();
                          },
                          icon: const Icon(Icons.refresh),
                          label: const Text('重试'),
                          style: TextButton.styleFrom(
                            foregroundColor: TvTheme.bg,
                            backgroundColor: TvTheme.accent,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              if (_adjustVisible && _adjustKind != null)
                _GestureAdjustOverlay(kind: _adjustKind!, value: _adjustValue),
              if (_favoriteBurstAdded != null)
                _FavoriteBurst(
                  added: _favoriteBurstAdded!,
                  animation: _favoriteFx,
                ),
              AnimatedOpacity(
                opacity: _chromeVisible || widget.channelsOpen ? 1 : 0,
                duration: const Duration(milliseconds: 220),
                child: IgnorePointer(
                  ignoring: !_chromeVisible && !widget.channelsOpen,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      _ChromeBar(
                        channel: channel,
                        busyHint: widget.busyHint,
                        isFavorite: widget.isFavorite,
                        onChannels: widget.onToggleChannels,
                        onFavorite: _toggleFavorite,
                        onRefresh: widget.onRefresh,
                        switchDirection: widget.switchDirection,
                      ),
                      _ChannelSwitchMotion(
                        switchKey:
                            '${widget.channelIndex}-${channel?.url ?? ''}',
                        direction: widget.switchDirection,
                        alignment: Alignment.bottomLeft,
                        child: _ChannelNumberOsd(
                          channelIndex: widget.channelIndex,
                          browseLabel: widget.browseLabel,
                        ),
                      ),
                      _LandscapeForceButton(
                        forced: _landscapeForced,
                        onTap: _onLandscapeButtonTap,
                      ),
                      if (widget.subscriptionFooter != null &&
                          !widget.channelsOpen)
                        _SubscriptionFooter(text: widget.subscriptionFooter!),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 换台过渡：下一台从下往上，上一台从上往下，点选则淡入。
class _ChannelSwitchMotion extends StatelessWidget {
  const _ChannelSwitchMotion({
    required this.switchKey,
    required this.direction,
    required this.child,
    this.alignment = Alignment.center,
  });

  final String switchKey;
  final int direction;
  final Widget child;
  final Alignment alignment;

  @override
  Widget build(BuildContext context) {
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 280),
      switchInCurve: Curves.easeOutCubic,
      switchOutCurve: Curves.easeInCubic,
      layoutBuilder: (currentChild, previousChildren) {
        return Stack(
          alignment: alignment,
          children: [...previousChildren, ?currentChild],
        );
      },
      transitionBuilder: (child, animation) {
        final fade = FadeTransition(opacity: animation, child: child);
        if (direction == 0) return fade;
        final begin = Offset(0, direction > 0 ? 0.16 : -0.16);
        return FadeTransition(
          opacity: animation,
          child: SlideTransition(
            position: Tween<Offset>(
              begin: begin,
              end: Offset.zero,
            ).animate(animation),
            child: child,
          ),
        );
      },
      child: KeyedSubtree(key: ValueKey(switchKey), child: child),
    );
  }
}

/// 左下角台号。频道名已在顶栏显示。
class _ChannelNumberOsd extends StatelessWidget {
  const _ChannelNumberOsd({this.channelIndex = 0, this.browseLabel});

  final int channelIndex;
  final String? browseLabel;

  @override
  Widget build(BuildContext context) {
    if (channelIndex <= 0) return const SizedBox.shrink();
    final label = browseLabel?.trim();

    return Align(
      alignment: Alignment.bottomLeft,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 120, kPlayerControlBottom),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                '$channelIndex',
                style: TextStyle(
                  color: Colors.white,
                  fontSize: 72,
                  fontWeight: FontWeight.w900,
                  height: 0.95,
                  fontFeatures: const [FontFeature.tabularFigures()],
                  shadows: [
                    Shadow(
                      color: Colors.black.withValues(alpha: 0.85),
                      blurRadius: 12,
                      offset: const Offset(0, 2),
                    ),
                  ],
                ),
              ),
              if (label != null && label.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: const Color(0xE6FFFFFF),
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    height: 1.15,
                    shadows: [
                      Shadow(
                        color: Colors.black.withValues(alpha: 0.8),
                        blurRadius: 8,
                        offset: const Offset(0, 1),
                      ),
                    ],
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class _ChannelSwitchLoading extends StatelessWidget {
  const _ChannelSwitchLoading({this.channelName});

  final String? channelName;

  @override
  Widget build(BuildContext context) {
    final trimmed = channelName?.trim();
    final title = (trimmed != null && trimmed.isNotEmpty) ? trimmed : '等待播放…';
    final showSubtitle = title != '等待播放…';

    return IgnorePointer(
      child: ColoredBox(
        color: Colors.black.withValues(alpha: 0.45),
        child: Center(
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: TvTheme.surface.withValues(alpha: 0.92),
              borderRadius: BorderRadius.circular(22),
              border: Border.all(
                color: TvTheme.accent.withValues(alpha: 0.35),
                width: 1.5,
              ),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.55),
                  blurRadius: 28,
                  offset: const Offset(0, 10),
                ),
              ],
            ),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 40, vertical: 32),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  SizedBox(
                    width: 52,
                    height: 52,
                    child: CircularProgressIndicator(
                      color: TvTheme.accent,
                      strokeWidth: 3.5,
                      backgroundColor: TvTheme.accent.withValues(alpha: 0.18),
                    ),
                  ),
                  const SizedBox(height: 20),
                  Text(
                    title,
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: TvTheme.text,
                      fontSize: TvTheme.fontBody,
                      fontWeight: FontWeight.w700,
                      height: 1.25,
                    ),
                  ),
                  if (showSubtitle) ...[
                    const SizedBox(height: 8),
                    Text(
                      '等待播放…',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: TvTheme.accent.withValues(alpha: 0.95),
                        fontSize: 18,
                        fontWeight: FontWeight.w600,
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

/// 空心星标上叠一层从下往上的金色填充。[fill] 为 0 时空心，为 1 时填满。
class _FillingStar extends StatelessWidget {
  const _FillingStar({required this.fill});

  final double fill;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 92,
      height: 92,
      child: Stack(
        alignment: Alignment.center,
        children: [
          const Icon(
            Icons.star_outline_rounded,
            color: Colors.white,
            size: 92,
            shadows: [Shadow(color: Colors.black54, blurRadius: 16)],
          ),
          ClipRect(
            clipper: _StarFillClipper(fill),
            child: const Icon(
              Icons.star_rounded,
              color: TvTheme.accent,
              size: 92,
            ),
          ),
        ],
      ),
    );
  }
}

class _StarFillClipper extends CustomClipper<Rect> {
  const _StarFillClipper(this.fill);

  final double fill;

  @override
  Rect getClip(Size size) {
    final height = size.height * fill.clamp(0.0, 1.0);
    return Rect.fromLTWH(0, size.height - height, size.width, height);
  }

  @override
  bool shouldReclip(covariant _StarFillClipper oldClipper) {
    return oldClipper.fill != fill;
  }
}

/// 收藏或取消收藏时，在画面中央弹出星标后淡出。
class _FavoriteBurst extends StatelessWidget {
  const _FavoriteBurst({required this.added, required this.animation});

  final bool added;
  final Animation<double> animation;

  @override
  Widget build(BuildContext context) {
    return IgnorePointer(
      child: AnimatedBuilder(
        animation: animation,
        builder: (context, _) {
          final t = animation.value;
          final pop = Curves.easeOutBack.transform((t / 0.2).clamp(0.0, 1.0));
          final fillT = Curves.easeInOut.transform(
            ((t - 0.18) / 0.42).clamp(0.0, 1.0),
          );
          final fill = added ? fillT : 1 - fillT;
          final fade = t < 0.78 ? 1.0 : (1 - (t - 0.78) / 0.22).clamp(0.0, 1.0);
          return Opacity(
            opacity: fade,
            child: Center(
              child: Transform.scale(
                scale: 0.55 + 0.45 * pop,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    _FillingStar(fill: fill),
                    const SizedBox(height: 8),
                    Text(
                      added ? '已收藏' : '已取消收藏',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 22,
                        fontWeight: FontWeight.w700,
                        shadows: [Shadow(color: Colors.black54, blurRadius: 8)],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _GestureAdjustOverlay extends StatelessWidget {
  const _GestureAdjustOverlay({required this.kind, required this.value});

  final _AdjustKind kind;
  final double value;

  @override
  Widget build(BuildContext context) {
    final percent = (value * 100).round().clamp(0, 100);
    final isBrightness = kind == _AdjustKind.brightness;
    final icon = isBrightness
        ? (percent < 20
              ? Icons.brightness_low_rounded
              : percent < 60
              ? Icons.brightness_medium_rounded
              : Icons.wb_sunny_rounded)
        : (percent == 0
              ? Icons.volume_off_rounded
              : percent < 40
              ? Icons.volume_down_rounded
              : Icons.volume_up_rounded);

    return IgnorePointer(
      child: Center(
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: Colors.black.withValues(alpha: 0.78),
            borderRadius: BorderRadius.circular(20),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 36, vertical: 28),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(icon, color: Colors.white, size: 56),
                const SizedBox(height: 14),
                Text(
                  isBrightness ? '亮度' : '音量',
                  style: const TextStyle(
                    color: Color(0xCCFFFFFF),
                    fontSize: 20,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  '$percent%',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 42,
                    fontWeight: FontWeight.w800,
                    height: 1.1,
                    fontFeatures: [FontFeature.tabularFigures()],
                  ),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  width: 160,
                  height: 8,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: LinearProgressIndicator(
                      value: math.max(0.02, value),
                      backgroundColor: Colors.white24,
                      color: TvTheme.accent,
                      minHeight: 8,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _LandscapeForceButton extends StatelessWidget {
  const _LandscapeForceButton({required this.forced, required this.onTap});

  final bool forced;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.bottomRight,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 16, kPlayerControlBottom),
          child: Tooltip(
            message: forced ? '点击恢复跟随设备方向' : '点击锁定横屏观看',
            child: Material(
              color: Colors.transparent,
              child: InkWell(
                onTap: onTap,
                borderRadius: BorderRadius.circular(16),
                child: Ink(
                  decoration: BoxDecoration(
                    color: forced
                        ? TvTheme.accent.withValues(alpha: 0.92)
                        : Colors.black.withValues(alpha: 0.72),
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(
                      color: forced
                          ? TvTheme.accent
                          : Colors.white.withValues(alpha: 0.28),
                      width: 1.5,
                    ),
                  ),
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(
                      minWidth: TvTheme.touchMin + 28,
                      minHeight: TvTheme.touchMin,
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 10,
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            forced
                                ? Icons.screen_rotation_rounded
                                : Icons.stay_current_landscape_rounded,
                            color: forced ? TvTheme.bg : Colors.white,
                            size: TvTheme.iconLg,
                          ),
                          const SizedBox(width: 8),
                          Text(
                            forced ? '跟随设备' : '横屏观看',
                            style: TextStyle(
                              color: forced ? TvTheme.bg : Colors.white,
                              fontSize: 20,
                              fontWeight: FontWeight.w800,
                              height: 1.1,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ChromeBar extends StatelessWidget {
  const _ChromeBar({
    required this.channel,
    this.busyHint,
    this.isFavorite = false,
    this.onChannels,
    this.onFavorite,
    this.onRefresh,
    this.switchDirection = 0,
  });

  final LiveChannel? channel;
  final String? busyHint;
  final bool isFavorite;
  final VoidCallback? onChannels;
  final VoidCallback? onFavorite;
  final VoidCallback? onRefresh;
  final int switchDirection;

  @override
  Widget build(BuildContext context) {
    final subtitle = busyHint ?? channel?.group;
    return Align(
      alignment: Alignment.topCenter,
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [
              Colors.black.withValues(alpha: 0.88),
              Colors.black.withValues(alpha: 0.45),
              Colors.transparent,
            ],
            stops: const [0, 0.55, 1],
          ),
        ),
        child: SafeArea(
          bottom: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(10, 14, 10, 56),
            child: Row(
              children: [
                IconButton(
                  tooltip: '频道列表',
                  onPressed: onChannels,
                  iconSize: 38,
                  style: IconButton.styleFrom(
                    minimumSize: const Size(
                      TvTheme.touchMin + 4,
                      TvTheme.touchMin + 4,
                    ),
                    backgroundColor: Colors.white.withValues(alpha: 0.12),
                  ),
                  icon: const Icon(Icons.list_rounded, color: Colors.white),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: _ChannelSwitchMotion(
                    switchKey: channel?.url ?? channel?.name ?? 'title',
                    direction: switchDirection,
                    alignment: Alignment.centerLeft,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          channel?.name ?? '电视直播',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 28,
                            fontWeight: FontWeight.w800,
                            height: 1.15,
                          ),
                        ),
                        if (subtitle != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            subtitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              color: busyHint != null
                                  ? TvTheme.accent
                                  : const Color(0xD9FFFFFF),
                              fontSize: 18,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 12,
                  children: [
                    IconButton(
                      tooltip: isFavorite ? '取消收藏' : '收藏',
                      onPressed: onFavorite,
                      iconSize: 38,
                      style: IconButton.styleFrom(
                        minimumSize: const Size(
                          TvTheme.touchMin + 4,
                          TvTheme.touchMin + 4,
                        ),
                        backgroundColor: Colors.white.withValues(alpha: 0.12),
                      ),
                      icon: Icon(
                        isFavorite
                            ? Icons.star_rounded
                            : Icons.star_outline_rounded,
                        color: isFavorite ? TvTheme.accent : Colors.white,
                      ),
                    ),
                    IconButton(
                      tooltip: '刷新订阅',
                      onPressed: onRefresh,
                      iconSize: 38,
                      style: IconButton.styleFrom(
                        minimumSize: const Size(
                          TvTheme.touchMin + 4,
                          TvTheme.touchMin + 4,
                        ),
                        backgroundColor: Colors.white.withValues(alpha: 0.12),
                      ),
                      icon: const Icon(
                        Icons.refresh_rounded,
                        color: Colors.white,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _SubscriptionFooter extends StatelessWidget {
  const _SubscriptionFooter({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.bottomLeft,
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, kPlayerFooterBottom),
          child: IgnorePointer(
            child: Text(
              text,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(color: Color(0x44FFFFFF), fontSize: 10),
            ),
          ),
        ),
      ),
    );
  }
}
