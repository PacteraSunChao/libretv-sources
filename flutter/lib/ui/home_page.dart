import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../config.dart';
import '../models/live_models.dart';
import '../services/prefs_service.dart';
import '../services/subscription_service.dart';
import 'theme.dart';
import 'widgets/channel_browser.dart';
import 'widgets/player_pane.dart';

/// 启动频道失败后，优先换同一分组的下一台，否则换列表里的下一台。
LiveChannel? startupFallbackChannel({
  required LiveChannel failed,
  required List<LiveChannel> channels,
}) {
  if (channels.isEmpty) return null;
  final group = failed.group?.trim();
  final scoped = (group != null && group.isNotEmpty)
      ? channels.where((c) => c.group == group).toList(growable: false)
      : channels;
  final pool = scoped.any((c) => c.url != failed.url) ? scoped : channels;
  if (pool.isEmpty) return null;

  final idx = pool.indexWhere((c) => c.url == failed.url);
  if (idx < 0) {
    for (final channel in pool) {
      if (channel.url != failed.url) return channel;
    }
    return null;
  }
  if (pool.length == 1) return null;
  return pool[(idx + 1) % pool.length];
}

/// 打开即播的全屏播放页：侧栏或底部抽屉选台。
class HomePage extends StatefulWidget {
  const HomePage({super.key, required this.prefs, this.initialResult});

  /// 与启动页共用，复用已经开始的本地读取。
  final PrefsService prefs;

  /// 引导页已拉好的订阅结果，避免进主页再等一轮。
  final PlaylistLoadResult? initialResult;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> with WidgetsBindingObserver {
  final _service = SubscriptionService();
  PrefsService get _prefs => widget.prefs;
  final _sheetEpoch = ValueNotifier<int>(0);

  bool _bootstrapped = false;
  bool _catalogReady = false;
  bool _localListsReady = false;
  bool _userChoseChannel = false;
  bool _startupPlaybackFailed = false;
  bool _startupRecovered = false;
  String? _startupChannelUrl;
  bool _refreshing = false;
  bool _channelsOpen = false;
  bool _phoneSheetOpen = false;
  bool? _portrait;
  String? _status;
  String? _error;
  String? _subscriptionName;
  int _liveSourceCount = 0;
  List<LiveChannel> _channels = const [];
  List<String> _groups = const [];
  List<String> _failedSources = const [];
  List<LiveChannel> _favorites = const [];
  List<LiveChannel> _history = const [];
  LiveChannel? _current;
  String? _lastGroup;
  BrowseMode _browseMode = BrowseMode.channels;

  /// 换台动画方向：`1` 下一台，`-1` 上一台，`0` 列表点选。
  int _switchDirection = 0;

  bool get _isFavorite {
    final url = _current?.url;
    if (url == null || url.isEmpty) return false;
    return _favorites.any((c) => c.url == url);
  }

  /// 当前上下滑换台所依据的列表（与侧栏 BrowseMode 一致）。
  List<LiveChannel> get _swipeList {
    switch (_browseMode) {
      case BrowseMode.favorites:
        return _favorites;
      case BrowseMode.history:
        return _history;
      case BrowseMode.channels:
        final group = _lastGroup?.trim();
        if (group != null && group.isNotEmpty) {
          final inGroup = _channels
              .where((c) => c.group == group)
              .toList(growable: false);
          if (inGroup.isNotEmpty) return inGroup;
        }
        return _channels;
    }
  }

  String get _browseLabel {
    switch (_browseMode) {
      case BrowseMode.favorites:
        return '收藏';
      case BrowseMode.history:
        return '历史';
      case BrowseMode.channels:
        final group = _lastGroup?.trim();
        if (group != null && group.isNotEmpty) return group;
        return '全部频道';
    }
  }

  /// 当前滑动列表中的 1-based 台号（电视家风格 OSD 用）。
  int get _swipeChannelIndex {
    final list = _swipeList;
    if (list.isEmpty || _current == null) return 0;
    final idx = list.indexWhere((c) => c.url == _current!.url);
    return idx < 0 ? 0 : idx + 1;
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
    _bootstrap();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _portrait ??= MediaQuery.orientationOf(context) == Orientation.portrait;
  }

  @override
  void didChangeMetrics() {
    // 等新方向落到 MediaQuery 后再收起，避免竖屏抽屉在横屏里铺满或反过来看不见。
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final portrait =
          MediaQuery.orientationOf(context) == Orientation.portrait;
      if (_portrait == portrait) return;
      _portrait = portrait;
      _closeChannelsForOrientationChange();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
    _sheetEpoch.dispose();
    _service.dispose();
    super.dispose();
  }

  void _bumpSheet() {
    _sheetEpoch.value++;
  }

  void _applyCatalog(PlaylistLoadResult catalog) {
    if (catalog.channels.isEmpty) return;
    setState(() {
      _channels = catalog.channels;
      _groups = catalog.groups;
      _subscriptionName = catalog.subscriptionName;
      _liveSourceCount = catalog.liveSourceCount;
      _catalogReady = true;
    });
    _bumpSheet();
    _recoverStartupPlaybackIfNeeded();
  }

  Future<void> _bootstrap() async {
    final seed = widget.initialResult;
    // 频道表解密较慢，先并行读；上次频道一出来就开播，不等整表。
    final lastFuture = _prefs.loadLastChannel();
    final catalogFuture = _prefs.loadChannelCatalog();
    final fetchAtFuture = _prefs.loadLastSubscriptionFetchAt();
    final groupFuture = _prefs.loadLastGroup();
    final favoritesFuture = _prefs.loadFavorites();
    final historyFuture = _prefs.loadHistory();

    final last = await lastFuture;
    if (!mounted) return;
    final early =
        last ??
        (seed != null && seed.channels.isNotEmpty ? seed.channels.first : null);
    if (early != null && early.url.isNotEmpty) {
      _startupChannelUrl = early.url;
      setState(() {
        _current = early;
        _lastGroup = early.group;
        if (seed != null && seed.channels.isNotEmpty) {
          _channels = seed.channels;
          _groups = seed.groups;
          _subscriptionName = seed.subscriptionName;
          _liveSourceCount = seed.liveSourceCount;
          _catalogReady = true;
        }
        _bootstrapped = true;
      });
    }

    final cachedCatalog = await catalogFuture;
    if (!mounted) return;
    final catalog = seed ?? cachedCatalog;
    if (catalog != null && catalog.channels.isNotEmpty) {
      _applyCatalog(catalog);
    } else {
      setState(() => _catalogReady = true);
      _bumpSheet();
    }

    if (_current == null && catalog != null && catalog.channels.isNotEmpty) {
      final first = catalog.channels.first;
      _startupChannelUrl = first.url;
      setState(() {
        _current = first;
        _lastGroup = first.group;
        _bootstrapped = true;
      });
    }

    final lastGroup = await groupFuture;
    final favorites = await favoritesFuture;
    var history = await historyFuture;
    final lastFetchAt = await fetchAtFuture;
    if (!mounted) return;
    // 启动恢复可能已改写历史；这里按当前正在播的频道再对齐一次。
    if (_current != null && _current!.url.isNotEmpty) {
      history = await _prefs.upsertHistory(_current!);
      if (!mounted) return;
    }

    // 引导页「看电视」已算一次成功拉取（onboarding 已写入密文目录 + 时间戳）。
    // 旧缓存无时间戳：只补写 now，本轮不自动联网。
    if (seed == null &&
        cachedCatalog != null &&
        cachedCatalog.channels.isNotEmpty &&
        lastFetchAt == null) {
      await _prefs.saveChannelCatalog(
        channels: cachedCatalog.channels,
        groups: cachedCatalog.groups,
        subscriptionName: cachedCatalog.subscriptionName,
        liveSourceCount: cachedCatalog.liveSourceCount,
      );
    }

    final shouldAutoFetch =
        seed == null &&
        PrefsService.needsSubscriptionAutoFetch(
          catalog: cachedCatalog,
          lastFetchAt: lastFetchAt,
        );

    setState(() {
      _favorites = favorites;
      _history = history;
      _localListsReady = true;
      _lastGroup = lastGroup ?? _current?.group;
      if (_current != null && _current!.url.isNotEmpty) {
        _status = shouldAutoFetch ? '正在更新频道列表…' : null;
      } else {
        _status = shouldAutoFetch ? '正在拉取订阅…' : null;
      }
      _bootstrapped = true;
    });
    _bumpSheet();

    if (shouldAutoFetch) {
      await _load(initial: true);
    } else if (_current != null) {
      await _prefs.upsertHistory(_current!);
      if (mounted) {
        final updated = await _prefs.loadHistory();
        if (mounted) {
          setState(() => _history = updated);
          _bumpSheet();
        }
      }
    }
  }

  void _onPlaybackFailed(String url) {
    if (_userChoseChannel || _startupRecovered) return;
    if (_startupChannelUrl == null || url != _startupChannelUrl) return;
    _startupPlaybackFailed = true;
    _recoverStartupPlaybackIfNeeded();
  }

  void _recoverStartupPlaybackIfNeeded() {
    if (!_startupPlaybackFailed || _startupRecovered || _userChoseChannel) {
      return;
    }
    if (!_catalogReady) return;
    final failed = _current;
    if (failed == null || failed.url != _startupChannelUrl) return;
    final next = startupFallbackChannel(failed: failed, channels: _channels);
    _startupRecovered = true;
    if (next == null) return;
    _select(next, BrowseMode.channels);
  }

  void _applyPartial(PlaylistLoadResult result) {
    if (!mounted) return;

    LiveChannel? next = _current;
    if (next != null) {
      final match = result.channels.where((c) => c.url == next!.url);
      if (match.isNotEmpty) {
        next = match.first;
      } else if (_current?.url.isNotEmpty != true &&
          result.channels.isNotEmpty) {
        next = result.channels.first;
      }
    } else if (result.channels.isNotEmpty) {
      next = result.channels.first;
    }

    setState(() {
      _channels = result.channels;
      _groups = result.groups;
      _failedSources = result.failedSources;
      _subscriptionName = result.subscriptionName;
      _liveSourceCount = result.liveSourceCount;
      _current = next;
      _error = null;
      if (result.channels.isNotEmpty) {
        _status = null;
      }
    });

    _catalogReady = true;
    _bumpSheet();
    if (result.channels.isNotEmpty) {
      _prefs.saveChannelCatalog(
        channels: result.channels,
        groups: result.groups,
        subscriptionName: result.subscriptionName,
        liveSourceCount: result.liveSourceCount,
      );
    }
    if (next != null) {
      _prefs.saveLastChannel(next);
    }
    _recoverStartupPlaybackIfNeeded();
  }

  /// 手动刷新与超过 24h 的自动拉取都走这里。
  Future<void> _load({bool initial = false}) async {
    setState(() {
      _refreshing = true;
      if (_current == null) {
        _error = null;
      }
      _status = initial ? '正在拉取订阅…' : '正在刷新订阅…';
    });

    try {
      final result = await _service.loadAllChannels(
        onProgress: (msg) {
          if (mounted && _current == null) setState(() => _status = msg);
        },
        onPartial: (partial) {
          // 首批频道到达即播；已有上次频道时只更新列表。
          if (_current == null || _channels.isEmpty) {
            _applyPartial(partial);
          } else if (mounted) {
            setState(() {
              _channels = partial.channels;
              _groups = partial.groups;
              _subscriptionName = partial.subscriptionName;
              _liveSourceCount = partial.liveSourceCount;
              _failedSources = partial.failedSources;
              _catalogReady = true;
            });
            _bumpSheet();
          }
        },
      );
      if (!mounted) return;

      _applyPartial(result);
      setState(() {
        _refreshing = false;
        _status = null;
        if (result.channels.isEmpty && _current == null) {
          final failHint = result.failedSources.isEmpty
              ? ''
              : '（${result.failedSources.length} 个源加载失败：${result.failedSources.join('、')}）';
          _error = '订阅中没有可用的直播频道$failHint';
        }
      });

      if (_failedSources.isNotEmpty && mounted && initial == false) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('${_failedSources.length} 个直播源加载失败')),
        );
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _refreshing = false;
        _status = null;
        if (_current == null) {
          _error = e.toString();
        } else {
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text('刷新失败：$e')));
        }
      });
    }
  }

  Future<void> _select(
    LiveChannel channel,
    BrowseMode mode, {
    int direction = 0,
  }) async {
    _unfocusChannelsSearch();
    _userChoseChannel = true;
    setState(() {
      _switchDirection = direction;
      _current = channel;
      _browseMode = mode;
      if (mode == BrowseMode.channels) {
        _lastGroup = channel.group;
      }
      _channelsOpen = false;
    });
    await _prefs.saveLastChannel(channel);
    final history = await _prefs.upsertHistory(channel);
    if (mounted) {
      setState(() => _history = history);
      _bumpSheet();
    }
  }

  Future<void> _toggleFavorite() async {
    final channel = _current;
    if (channel == null || channel.url.isEmpty) return;
    final list = List<LiveChannel>.of(_favorites);
    final idx = list.indexWhere((c) => c.url == channel.url);
    if (idx >= 0) {
      list.removeAt(idx);
    } else {
      list.insert(0, channel);
    }
    setState(() => _favorites = list);
    _bumpSheet();
    await _prefs.saveFavorites(list);
  }

  Future<void> _clearHistory() async {
    await _prefs.clearHistory();
    if (!mounted) return;
    setState(() => _history = const []);
    _bumpSheet();
  }

  void _step(int delta) {
    final list = _swipeList;
    if (list.isEmpty || _current == null) return;
    final idx = list.indexWhere((c) => c.url == _current!.url);
    if (idx < 0) {
      _select(list.first, _browseMode, direction: delta);
      return;
    }
    final next = list[(idx + delta) % list.length];
    _select(next, _browseMode, direction: delta);
  }

  void _unfocusChannelsSearch() {
    FocusManager.instance.primaryFocus?.unfocus();
  }

  void _toggleChannels() {
    if (_channelsOpen) {
      _unfocusChannelsSearch();
    }
    setState(() => _channelsOpen = !_channelsOpen);
  }

  void _closeChannelsForOrientationChange() {
    if (!_channelsOpen && !_phoneSheetOpen) return;
    _unfocusChannelsSearch();
    if (_phoneSheetOpen) {
      final navigator = Navigator.of(context);
      if (navigator.canPop()) navigator.pop();
      _phoneSheetOpen = false;
    }
    if (_channelsOpen) setState(() => _channelsOpen = false);
  }

  bool get _canOpenChannels =>
      !_catalogReady ||
      _channels.isNotEmpty ||
      _favorites.isNotEmpty ||
      _history.isNotEmpty;

  void _openPhoneSheet() {
    _phoneSheetOpen = true;
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: TvTheme.surface.withValues(alpha: 0.96),
      barrierColor: Colors.black45,
      // 竖屏接近全宽，少留两侧空隙，避免台名被挤成省略号。
      constraints: const BoxConstraints(maxWidth: double.infinity),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (context) {
        final mq = MediaQuery.of(context);
        final height = mq.size.height * 0.78;
        return ValueListenableBuilder<int>(
          valueListenable: _sheetEpoch,
          builder: (context, _, _) {
            return SizedBox(
              width: mq.size.width,
              height: height,
              child: ChannelBrowser(
                channels: _channels,
                groups: _groups,
                favorites: _favorites,
                history: _history,
                selectedUrl: _current?.url,
                initialGroup: _lastGroup,
                compact: true,
                channelsLoading: !_catalogReady,
                localListsLoading: !_localListsReady,
                onClearHistory: _clearHistory,
                onSelect: (c, mode) {
                  Navigator.pop(context);
                  _select(c, mode);
                },
              ),
            );
          },
        );
      },
    ).whenComplete(() {
      _phoneSheetOpen = false;
      _unfocusChannelsSearch();
      if (mounted) setState(() => _channelsOpen = false);
    });
  }

  void _onToggleChannels(bool isPad) {
    if (!isPad) {
      if (_channelsOpen) return;
      if (!_canOpenChannels) return;
      setState(() => _channelsOpen = true);
      _openPhoneSheet();
      return;
    }
    _toggleChannels();
  }

  /// 手势专用：仅打开频道列表（已打开则不动）。
  void _onOpenChannels(bool isPad) {
    if (_channelsOpen) return;
    if (!_canOpenChannels) return;
    if (!isPad) {
      setState(() => _channelsOpen = true);
      _openPhoneSheet();
      return;
    }
    setState(() => _channelsOpen = true);
  }

  /// 右上角手动刷新：始终强制拉远程订阅（不受 24h 缓存策略限制）。
  Future<void> _onRefresh() async {
    if (_refreshing) return;
    final messenger = ScaffoldMessenger.of(context);
    messenger.showSnackBar(
      const SnackBar(content: Text('正在刷新订阅…'), duration: Duration(seconds: 1)),
    );
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final size = MediaQuery.sizeOf(context);
    final isPad = isPadLayout(size);
    final isPortrait = size.height > size.width;
    // 竖屏平板更宽（约 55% / 上限 640），横屏约 45% / 上限 560。
    final panelWidth = isPortrait
        ? (size.width * 0.55).clamp(340.0, 640.0)
        : (size.width * 0.45).clamp(360.0, 560.0);

    if (!_bootstrapped) {
      return const Scaffold(
        backgroundColor: TvTheme.splashBg,
        body: Center(
          child: FractionallySizedBox(
            widthFactor: 0.28,
            child: AspectRatio(
              aspectRatio: 1,
              child: Image(
                image: AssetImage('assets/branding/suntv-logo.png'),
                fit: BoxFit.contain,
              ),
            ),
          ),
        ),
      );
    }

    if (_error != null && _current == null && _channels.isEmpty) {
      return Scaffold(
        backgroundColor: TvTheme.bg,
        body: _ErrorView(
          message: _error!,
          detail: subscriptionUrl,
          onRetry: () => _load(initial: true),
        ),
      );
    }

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        fit: StackFit.expand,
        children: [
          PlayerPane(
            channel: _current,
            channelsOpen: _channelsOpen,
            busyHint:
                _status ??
                (_refreshing ? '刷新中…' : (_channels.isEmpty ? '正在加载频道…' : null)),
            isFavorite: _isFavorite,
            browseLabel: _browseLabel,
            channelIndex: _swipeChannelIndex,
            switchDirection: _switchDirection,
            onPrev: () => _step(-1),
            onNext: () => _step(1),
            onToggleChannels: () => _onToggleChannels(isPad),
            onOpenChannels: () => _onOpenChannels(isPad),
            onToggleFavorite: _toggleFavorite,
            onRefresh: _onRefresh,
            onPlaybackFailed: _onPlaybackFailed,
            subscriptionFooter: _subscriptionName == null
                ? null
                : '$_subscriptionName · ${_channels.length} 频道'
                      '${_liveSourceCount > 0 ? ' · $_liveSourceCount 源' : ''}',
          ),
          if (isPad)
            AnimatedPositioned(
              duration: const Duration(milliseconds: 260),
              curve: Curves.easeOutCubic,
              left: _channelsOpen ? 0 : -panelWidth - 24,
              top: 0,
              bottom: 0,
              width: panelWidth,
              child: _GlassSidePanel(
                child: ChannelBrowser(
                  channels: _channels,
                  groups: _groups,
                  favorites: _favorites,
                  history: _history,
                  selectedUrl: _current?.url,
                  initialGroup: _lastGroup,
                  channelsLoading: !_catalogReady,
                  localListsLoading: !_localListsReady,
                  onClearHistory: _clearHistory,
                  onSelect: _select,
                ),
              ),
            ),
          if (isPad && _channelsOpen)
            Positioned.fill(
              left: panelWidth,
              child: GestureDetector(
                behavior: HitTestBehavior.translucent,
                onTap: _toggleChannels,
                child: const ColoredBox(color: Color(0x33000000)),
              ),
            ),
          if (_refreshing && _current != null)
            const Positioned(
              right: 16,
              top: 16,
              child: SafeArea(
                child: SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: TvTheme.accent,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _GlassSidePanel extends StatelessWidget {
  const _GlassSidePanel({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      right: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(4, 8, 0, 8),
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: TvTheme.surface.withValues(alpha: 0.92),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: TvTheme.border.withValues(alpha: 0.85)),
            boxShadow: [
              BoxShadow(
                color: Colors.black.withValues(alpha: 0.45),
                blurRadius: 28,
                offset: const Offset(4, 8),
              ),
            ],
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: child,
          ),
        ),
      ),
    );
  }
}

class _ErrorView extends StatelessWidget {
  const _ErrorView({required this.message, required this.onRetry, this.detail});

  final String message;
  final String? detail;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.cloud_off_rounded,
              color: TvTheme.danger,
              size: 42,
            ),
            const SizedBox(height: 14),
            const Text(
              '无法加载直播',
              style: TextStyle(
                color: TvTheme.text,
                fontSize: 18,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(color: TvTheme.textMuted, fontSize: 13),
            ),
            if (detail != null) ...[
              const SizedBox(height: 6),
              Text(
                detail!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: TvTheme.textMuted, fontSize: 11),
              ),
            ],
            const SizedBox(height: 18),
            FilledButton.icon(
              onPressed: onRetry,
              icon: const Icon(Icons.refresh),
              label: const Text('重试'),
            ),
          ],
        ),
      ),
    );
  }
}
