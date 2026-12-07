import 'package:material_ui/material_ui.dart';

import '../../models/live_models.dart';
import '../../services/voice_search_service.dart';
import '../theme.dart';
import 'channel_filter.dart';

/// 适老选台：顶栏 Tabs（频道 / 收藏 / 历史）。
/// 频道 tab 保留两级 分组→频道 + 语音搜索；收藏/历史为扁平大列表。
///
/// 搜索只过滤视图，永不改写父级传入的 [channels] / favorites / history。
class ChannelBrowser extends StatefulWidget {
  const ChannelBrowser({
    super.key,
    required this.channels,
    required this.groups,
    required this.favorites,
    required this.history,
    required this.selectedUrl,
    required this.onSelect,
    this.initialMode = BrowseMode.channels,
    this.initialGroup,
    this.compact = false,
    this.onClearHistory,
    this.onGroupPicked,
    this.onModeChanged,
  });

  final List<LiveChannel> channels;
  final List<String> groups;
  final List<LiveChannel> favorites;
  final List<LiveChannel> history;
  final String? selectedUrl;
  final void Function(LiveChannel channel, BrowseMode mode) onSelect;
  final BrowseMode initialMode;
  final String? initialGroup;
  final bool compact;

  /// 历史 tab「清空历史」确认后回调；由父级写 prefs 并刷新列表。
  final VoidCallback? onClearHistory;
  final ValueChanged<String>? onGroupPicked;
  final ValueChanged<BrowseMode>? onModeChanged;

  @override
  State<ChannelBrowser> createState() => _ChannelBrowserState();
}

class _ChannelBrowserState extends State<ChannelBrowser> {
  static const _all = '全部';

  late BrowseMode _mode;

  /// false = 一级分组；true = 二级频道（仅频道 tab）
  bool _inGroup = false;
  late String _group;
  String _query = '';
  final _searchController = TextEditingController();
  final _searchFocus = FocusNode();
  final _listKey = GlobalKey();
  final _voice = VoiceSearchService();

  /// 语音会话开始前的查询；错误/取消时还原，避免把空结果写死。
  String _voiceBaselineQuery = '';
  bool _voiceSessionActive = false;
  bool _voiceGotFinal = false;

  /// 主列表只读引用；过滤一律走 [_channelFiltered] 副本。
  List<LiveChannel> get _masterChannels => widget.channels;

  @override
  void initState() {
    super.initState();
    _mode = widget.initialMode;
    final initial = widget.initialGroup;
    if (initial != null &&
        initial.isNotEmpty &&
        widget.groups.contains(initial)) {
      _group = initial;
    } else {
      _group = _all;
    }
    _inGroup = false;
    WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToSelected());
  }

  @override
  void didUpdateWidget(covariant ChannelBrowser oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (_group != _all && !widget.groups.contains(_group)) {
      _group = _all;
      _inGroup = false;
    }
    if (widget.selectedUrl != oldWidget.selectedUrl) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToSelected());
    }
  }

  @override
  void dispose() {
    _unfocusSearch();
    _voice.dispose();
    _searchController.dispose();
    _searchFocus.dispose();
    super.dispose();
  }

  void _unfocusSearch() {
    _searchFocus.unfocus();
    FocusManager.instance.primaryFocus?.unfocus();
  }

  Future<void> _confirmClearHistory() async {
    if (widget.onClearHistory == null || widget.history.isEmpty) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        return AlertDialog(
          backgroundColor: TvTheme.surface,
          title: const Text(
            '清空历史？',
            style: TextStyle(
              color: TvTheme.text,
              fontSize: TvTheme.fontTitle,
              fontWeight: FontWeight.w800,
            ),
          ),
          content: const Text(
            '将删除全部观看记录，此操作不可恢复。',
            style: TextStyle(
              color: TvTheme.textMuted,
              fontSize: TvTheme.fontBody,
              height: 1.4,
            ),
          ),
          actionsAlignment: MainAxisAlignment.spaceBetween,
          actionsPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              style: TextButton.styleFrom(
                minimumSize: const Size(120, TvTheme.touchMin),
                foregroundColor: TvTheme.text,
                textStyle: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                ),
              ),
              child: const Text('取消'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              style: FilledButton.styleFrom(
                minimumSize: const Size(140, TvTheme.touchMin),
                backgroundColor: TvTheme.danger,
                foregroundColor: TvTheme.text,
                textStyle: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                ),
              ),
              child: const Text('确认清空'),
            ),
          ],
        );
      },
    );
    if (ok == true && mounted) {
      widget.onClearHistory!();
    }
  }

  bool get _searching =>
      _mode == BrowseMode.channels && _query.trim().isNotEmpty;

  List<LiveChannel> get _channelFiltered {
    return filterChannels(
      _masterChannels,
      query: _query,
      group: _group,
      restrictToGroup: !_searching && _inGroup,
    );
  }

  List<LiveChannel> get _activeList {
    switch (_mode) {
      case BrowseMode.channels:
        return _channelFiltered;
      case BrowseMode.favorites:
        // 收藏/历史不参与语音与文本过滤，避免被搜空。
        return widget.favorites;
      case BrowseMode.history:
        return widget.history;
    }
  }

  int _countFor(String group) {
    if (group == _all) return _masterChannels.length;
    return _masterChannels.where((c) => c.group == group).length;
  }

  void _setMode(BrowseMode mode) {
    if (_mode == mode) return;
    // 切走频道 tab 时丢弃未完成的语音会话，不把临时识别带到收藏/历史。
    _voiceSessionActive = false;
    _voiceGotFinal = false;
    _voice.cancel();
    setState(() {
      _mode = mode;
      _query = '';
      _searchController.clear();
      _voice.clearError();
      if (mode != BrowseMode.channels) {
        _inGroup = false;
      }
    });
    widget.onModeChanged?.call(mode);
    WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToSelected());
  }

  void _openGroup(String group) {
    setState(() {
      _group = group;
      _inGroup = true;
      _query = '';
      _searchController.clear();
      _voice.clearError();
    });
    widget.onGroupPicked?.call(group == _all ? '' : group);
    WidgetsBinding.instance.addPostFrameCallback((_) => _scrollToSelected());
  }

  void _backToGroups() {
    setState(() {
      _inGroup = false;
      _query = '';
      _searchController.clear();
      _voice.clearError();
    });
  }

  void _clearSearch() {
    _searchController.clear();
    _applyQuery('');
  }

  void _applyQuery(String v, {bool fromVoice = false}) {
    // 语音过滤仅作用于「频道」tab；收藏/历史保持原列表。
    if (fromVoice && _mode != BrowseMode.channels) return;
    setState(() {
      _query = v;
      if (fromVoice && v.trim().isNotEmpty) {
        _inGroup = true;
        _group = _all;
      }
    });
  }

  void _setSearchField(String text) {
    _searchController.text = text;
    _searchController.selection = TextSelection.collapsed(offset: text.length);
  }

  void _restoreVoiceBaseline() {
    _setSearchField(_voiceBaselineQuery);
    _applyQuery(_voiceBaselineQuery);
  }

  void _toast(String message) {
    if (!mounted) return;
    final messenger = ScaffoldMessenger.maybeOf(context);
    messenger?.hideCurrentSnackBar();
    messenger?.showSnackBar(
      SnackBar(content: Text(message), duration: const Duration(seconds: 2)),
    );
  }

  Future<void> _toggleVoice() async {
    if (_mode != BrowseMode.channels) return;

    if (_voice.isListening) {
      // 用户点停：若已有识别内容则保留，不再整段撤销（Android 上尤其常见）。
      await _voice.stop();
      _voiceSessionActive = false;
      final heard = _voice.lastHeard.trim();
      if (!_voiceGotFinal && heard.isNotEmpty) {
        _voiceGotFinal = true;
        _setSearchField(heard);
        _applyQuery(heard, fromVoice: true);
      } else if (!_voiceGotFinal) {
        _restoreVoiceBaseline();
      }
      if (mounted) setState(() {});
      return;
    }

    _voiceBaselineQuery = _query;
    _voiceGotFinal = false;
    _voiceSessionActive = true;
    _voice.clearError();

    await _voice.start(
      onPartial: (text) {
        if (!_voiceSessionActive || !mounted) return;
        _setSearchField(text);
        _applyQuery(text, fromVoice: true);
      },
      onFinal: (text) {
        if (!mounted) return;
        // done/超时提升 final 时 session 可能已标 false，仍要写入结果。
        _voiceGotFinal = true;
        _voiceSessionActive = false;
        _setSearchField(text);
        _applyQuery(text, fromVoice: true);
      },
      onError: (message) {
        final heard = _voice.lastHeard.trim();
        _voiceSessionActive = false;
        if (heard.isNotEmpty) {
          // 硬错误前若已听出内容，保留，避免 Android 误清。
          _voiceGotFinal = true;
          _setSearchField(heard);
          _applyQuery(heard, fromVoice: true);
        } else {
          _voiceGotFinal = false;
          _restoreVoiceBaseline();
        }
        _toast(message);
        _voice.clearError();
        if (mounted) setState(() {});
      },
      onStateChanged: () {
        if (mounted) setState(() {});
      },
    );

    if (mounted) setState(() {});
  }

  void _scrollToSelected() {
    if (_mode == BrowseMode.channels && !_inGroup && !_searching) return;
    final url = widget.selectedUrl;
    if (url == null) return;
    final filtered = _activeList;
    final idx = filtered.indexWhere((c) => c.url == url);
    if (idx < 0) return;
    final ctx = _listKey.currentContext;
    if (ctx == null) return;
    Scrollable.ensureVisible(
      ctx,
      alignment: 0.35,
      duration: const Duration(milliseconds: 220),
      curve: Curves.easeOut,
    );
  }

  String get _title {
    switch (_mode) {
      case BrowseMode.channels:
        if (_searching) return '搜索结果';
        if (_inGroup) return _group == _all ? '全部频道' : _group;
        return '选择分组';
      case BrowseMode.favorites:
        return '收藏';
      case BrowseMode.history:
        return '历史';
    }
  }

  String get _emptyHint {
    switch (_mode) {
      case BrowseMode.channels:
        if (_searching) return '未找到频道';
        if (_masterChannels.isEmpty) return '频道列表未加载\n请点右上角刷新订阅';
        return '没有匹配的频道';
      case BrowseMode.favorites:
        return '暂无收藏\n长按画面或点右上角星标收藏';
      case BrowseMode.history:
        return '暂无观看历史';
    }
  }

  @override
  Widget build(BuildContext context) {
    final groups = [_all, ...widget.groups];
    final filtered = _activeList;
    // 紧凑（手机底栏）少留左右边距，尽量吃满可用宽度。
    final pad = widget.compact ? 6.0 : 12.0;
    final showChannelLevels = _mode == BrowseMode.channels;
    final showChannels = !showChannelLevels || _searching || _inGroup;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: EdgeInsets.fromLTRB(pad, widget.compact ? 10 : 14, pad, 4),
          child: _TabBar(mode: _mode, onChanged: _setMode),
        ),
        Padding(
          padding: EdgeInsets.fromLTRB(pad, 4, pad, 4),
          child: Row(
            children: [
              if (showChannelLevels && showChannels)
                IconButton(
                  tooltip: '返回分组',
                  onPressed: _backToGroups,
                  iconSize: TvTheme.iconLg,
                  style: IconButton.styleFrom(
                    minimumSize: const Size(TvTheme.touchMin, TvTheme.touchMin),
                  ),
                  icon: const Icon(
                    Icons.arrow_back_rounded,
                    color: TvTheme.text,
                  ),
                ),
              Expanded(
                child: Text(
                  _title,
                  style: const TextStyle(
                    color: TvTheme.text,
                    fontSize: TvTheme.fontTitle,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.3,
                  ),
                ),
              ),
              Text(
                showChannels ? '${filtered.length}' : '${groups.length}',
                style: const TextStyle(
                  color: TvTheme.textMuted,
                  fontSize: 18,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
        if (_mode == BrowseMode.history &&
            widget.onClearHistory != null &&
            widget.history.isNotEmpty)
          Padding(
            padding: EdgeInsets.fromLTRB(pad, 4, pad, 8),
            child: SizedBox(
              width: double.infinity,
              height: TvTheme.touchMin,
              child: OutlinedButton.icon(
                onPressed: _confirmClearHistory,
                icon: const Icon(Icons.delete_outline_rounded, size: 26),
                label: const Text(
                  '清空历史',
                  style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800),
                ),
                style: OutlinedButton.styleFrom(
                  foregroundColor: TvTheme.danger,
                  side: const BorderSide(color: TvTheme.danger, width: 1.5),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
              ),
            ),
          ),
        if (showChannelLevels) ...[
          Padding(
            padding: EdgeInsets.fromLTRB(pad, 4, pad, 8),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Expanded(
                  child: TextField(
                    controller: _searchController,
                    focusNode: _searchFocus,
                    style: const TextStyle(
                      color: TvTheme.text,
                      fontSize: TvTheme.fontSearch,
                      fontWeight: FontWeight.w500,
                    ),
                    decoration: InputDecoration(
                      hintText: '搜索频道（可跨分组）',
                      prefixIcon: const Icon(
                        Icons.search_rounded,
                        color: TvTheme.textMuted,
                        size: 26,
                      ),
                      suffixIcon: _query.isEmpty
                          ? null
                          : IconButton(
                              tooltip: '清除',
                              onPressed: _clearSearch,
                              icon: const Icon(
                                Icons.clear_rounded,
                                color: TvTheme.textMuted,
                              ),
                            ),
                    ),
                    onChanged: (v) => _applyQuery(v),
                  ),
                ),
                const SizedBox(width: 10),
                _MicButton(state: _voice.state, onPressed: _toggleVoice),
              ],
            ),
          ),
          if (_voice.isListening)
            Padding(
              padding: EdgeInsets.fromLTRB(pad, 0, pad, 8),
              child: const Text(
                '正在听，请说频道名…',
                style: TextStyle(
                  color: TvTheme.accent,
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
        ],
        Expanded(
          child: showChannels
              ? (filtered.isEmpty
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                _emptyHint,
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  color: TvTheme.textMuted,
                                  fontSize: TvTheme.fontBody,
                                  height: 1.4,
                                ),
                              ),
                              if (_searching) ...[
                                const SizedBox(height: 16),
                                FilledButton.tonalIcon(
                                  onPressed: _clearSearch,
                                  icon: const Icon(Icons.clear_rounded),
                                  label: const Text('清除搜索'),
                                ),
                              ],
                            ],
                          ),
                        ),
                      )
                    : ListView.builder(
                        padding: EdgeInsets.fromLTRB(pad, 0, pad, 28),
                        itemCount: filtered.length,
                        itemBuilder: (context, i) {
                          final c = filtered[i];
                          final active = c.url == widget.selectedUrl;
                          return KeyedSubtree(
                            key: active
                                ? _listKey
                                : ValueKey('${_mode.name}_${c.url}'),
                            child: _ChannelTile(
                              channel: c,
                              active: active,
                              index: i + 1,
                              compact: widget.compact,
                              showGroup:
                                  _mode != BrowseMode.channels ||
                                  _searching ||
                                  _group == _all,
                              onTap: () {
                                _unfocusSearch();
                                widget.onSelect(c, _mode);
                              },
                            ),
                          );
                        },
                      ))
              : ListView.separated(
                  padding: EdgeInsets.fromLTRB(pad, 4, pad, 28),
                  itemCount: groups.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 10),
                  itemBuilder: (context, i) {
                    final g = groups[i];
                    final count = _countFor(g);
                    String? currentGroup;
                    for (final c in _masterChannels) {
                      if (c.url == widget.selectedUrl) {
                        currentGroup = c.group;
                        break;
                      }
                    }
                    final highlight =
                        (g != _all &&
                        currentGroup != null &&
                        g == currentGroup);
                    return _GroupTile(
                      name: g,
                      count: count,
                      highlight: highlight,
                      compact: widget.compact,
                      onTap: () => _openGroup(g),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _TabBar extends StatelessWidget {
  const _TabBar({required this.mode, required this.onChanged});

  final BrowseMode mode;
  final ValueChanged<BrowseMode> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (final entry in const [
          (BrowseMode.channels, '频道'),
          (BrowseMode.favorites, '收藏'),
          (BrowseMode.history, '历史'),
        ]) ...[
          if (entry.$1 != BrowseMode.channels) const SizedBox(width: 8),
          Expanded(
            child: _TabChip(
              label: entry.$2,
              selected: mode == entry.$1,
              onTap: () => onChanged(entry.$1),
            ),
          ),
        ],
      ],
    );
  }
}

class _TabChip extends StatelessWidget {
  const _TabChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: TvTheme.touchMin - 4),
          child: Ink(
            decoration: BoxDecoration(
              color: selected
                  ? TvTheme.accent.withValues(alpha: 0.22)
                  : TvTheme.surfaceHigh.withValues(alpha: 0.9),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: selected ? TvTheme.accent : TvTheme.border,
                width: selected ? 2 : 1,
              ),
            ),
            child: Center(
              child: Text(
                label,
                style: TextStyle(
                  color: selected ? TvTheme.accent : TvTheme.text,
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _MicButton extends StatelessWidget {
  const _MicButton({required this.state, required this.onPressed});

  final VoiceSearchState state;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final listening = state == VoiceSearchState.listening;
    final errored = state == VoiceSearchState.error;
    return Material(
      color: listening
          ? TvTheme.accent
          : (errored
                ? TvTheme.danger.withValues(alpha: 0.25)
                : TvTheme.surfaceHigh),
      borderRadius: BorderRadius.circular(14),
      child: InkWell(
        onTap: onPressed,
        borderRadius: BorderRadius.circular(14),
        child: SizedBox(
          width: TvTheme.touchMin + 4,
          height: TvTheme.touchMin + 4,
          child: Icon(
            listening ? Icons.stop_rounded : Icons.mic_rounded,
            size: 30,
            color: listening
                ? TvTheme.bg
                : (errored ? TvTheme.danger : TvTheme.text),
          ),
        ),
      ),
    );
  }
}

class _GroupTile extends StatelessWidget {
  const _GroupTile({
    required this.name,
    required this.count,
    required this.highlight,
    required this.onTap,
    this.compact = false,
  });

  final String name;
  final int count;
  final bool highlight;
  final VoidCallback onTap;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final hPad = compact ? 12.0 : 14.0;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: TvTheme.touchMin + 8),
          child: Ink(
            decoration: BoxDecoration(
              color: highlight
                  ? TvTheme.accent.withValues(alpha: 0.18)
                  : TvTheme.surfaceHigh.withValues(alpha: 0.95),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: highlight
                    ? TvTheme.accent.withValues(alpha: 0.65)
                    : TvTheme.border,
                width: highlight ? 2 : 1,
              ),
            ),
            child: Padding(
              padding: EdgeInsets.symmetric(horizontal: hPad, vertical: 12),
              child: Row(
                children: [
                  Icon(
                    name == '全部' ? Icons.apps_rounded : Icons.folder_rounded,
                    color: highlight ? TvTheme.accent : TvTheme.textMuted,
                    size: 28,
                  ),
                  SizedBox(width: compact ? 10 : 12),
                  Expanded(
                    child: Text(
                      name,
                      maxLines: 2,
                      softWrap: true,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: highlight ? TvTheme.accent : TvTheme.text,
                        fontSize: TvTheme.fontGroup,
                        fontWeight: FontWeight.w800,
                        height: 1.2,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.28),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      '$count',
                      style: const TextStyle(
                        color: TvTheme.text,
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 4),
                  const Icon(
                    Icons.chevron_right_rounded,
                    color: TvTheme.textMuted,
                    size: 28,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// 频道序号按最宽四位数 `9999` 量宽，保证 1–9999 都不折行。
double _channelIndexWidth(BuildContext context, TextStyle style) {
  final painter = TextPainter(
    text: TextSpan(text: '9999', style: style),
    textDirection: TextDirection.ltr,
    textScaler: MediaQuery.textScalerOf(context),
    maxLines: 1,
  )..layout();
  return painter.width.ceilToDouble() + 1;
}

class _ChannelTile extends StatelessWidget {
  const _ChannelTile({
    required this.channel,
    required this.active,
    required this.index,
    required this.onTap,
    this.showGroup = false,
    this.compact = false,
  });

  final LiveChannel channel;
  final bool active;
  final int index;
  final VoidCallback onTap;
  final bool showGroup;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final hPad = compact ? 6.0 : 8.0;
    final gap = compact ? 8.0 : 10.0;
    final indexStyle = TextStyle(
      color: active ? TvTheme.accent : TvTheme.textMuted,
      fontSize: 16,
      fontWeight: FontWeight.w600,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          margin: const EdgeInsets.symmetric(vertical: 3),
          constraints: const BoxConstraints(minHeight: TvTheme.touchMin),
          padding: EdgeInsets.symmetric(horizontal: hPad, vertical: 10),
          decoration: BoxDecoration(
            color: active
                ? TvTheme.accent.withValues(alpha: 0.18)
                : Colors.transparent,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: active
                  ? TvTheme.accent.withValues(alpha: 0.55)
                  : Colors.transparent,
              width: 2,
            ),
          ),
          child: Row(
            children: [
              SizedBox(
                width: _channelIndexWidth(context, indexStyle),
                child: Text(
                  '$index',
                  textAlign: TextAlign.right,
                  maxLines: 1,
                  softWrap: false,
                  style: indexStyle,
                ),
              ),
              SizedBox(width: gap),
              _Logo(url: channel.logo, active: active),
              SizedBox(width: gap),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      channel.name,
                      maxLines: 2,
                      softWrap: true,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: active ? TvTheme.accent : TvTheme.text,
                        fontWeight: active ? FontWeight.w800 : FontWeight.w600,
                        fontSize: TvTheme.fontBody,
                        height: 1.2,
                      ),
                    ),
                    if (showGroup && channel.group != null)
                      Text(
                        channel.group!,
                        maxLines: 1,
                        softWrap: true,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: TvTheme.textMuted,
                          fontSize: 15,
                        ),
                      ),
                  ],
                ),
              ),
              if (active)
                const Icon(
                  Icons.play_arrow_rounded,
                  color: TvTheme.accent,
                  size: 28,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Logo extends StatelessWidget {
  const _Logo({this.url, required this.active});

  final String? url;
  final bool active;

  @override
  Widget build(BuildContext context) {
    final placeholder = Container(
      width: 44,
      height: 44,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: TvTheme.surfaceHigh,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: active
              ? TvTheme.accent.withValues(alpha: 0.45)
              : TvTheme.border,
        ),
      ),
      child: Icon(
        Icons.tv_rounded,
        size: 22,
        color: active ? TvTheme.accent : TvTheme.textMuted,
      ),
    );

    if (url == null || url!.isEmpty) return placeholder;

    return ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: Image.network(
        url!,
        width: 44,
        height: 44,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => placeholder,
      ),
    );
  }
}
