import 'dart:convert';

import 'package:shared_preferences/shared_preferences.dart';

import '../models/live_models.dart';
import 'local_cache_crypto.dart';

class PrefsService {
  PrefsService({LocalCacheCrypto? crypto}) : _crypto = crypto ?? LocalCacheCrypto();

  static const _keyLastChannel = 'last_channel_enc';
  static const _keyLastGroup = 'last_group';
  static const _keyFavorites = 'favorites_enc';
  static const _keyHistory = 'history_enc';
  static const _keyChannelCatalog = 'channel_catalog_enc';
  // Legacy plaintext keys — cleared on detect so they are not left readable.
  static const _legacyLastChannel = 'last_channel_json';
  static const _legacyFavorites = 'favorites_json';
  static const _legacyHistory = 'history_json';
  static const _legacyChannelCatalog = 'channel_catalog_json';
  static const _keyGestureTipShown = 'player_gesture_tip_shown';
  static const _keyOnboardingDone = 'onboarding_done';
  static const historyCap = 100;

  /// 距上次成功拉取超过此时长才允许自动重新拉订阅。
  static const subscriptionFetchTtl = Duration(hours: 24);

  final LocalCacheCrypto _crypto;

  Future<bool> loadOnboardingDone() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_keyOnboardingDone) ?? false;
  }

  Future<void> saveOnboardingDone() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_keyOnboardingDone, true);
  }

  Future<bool> loadGestureTipShown() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getBool(_keyGestureTipShown) ?? false;
  }

  Future<void> saveGestureTipShown() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_keyGestureTipShown, true);
  }

  Future<void> saveLastChannel(LiveChannel channel) async {
    final prefs = await SharedPreferences.getInstance();
    final sealed = await _crypto.seal(jsonEncode(channel.toJson()));
    await prefs.setString(_keyLastChannel, sealed);
    await prefs.remove(_legacyLastChannel);
    if (channel.group != null) {
      await prefs.setString(_keyLastGroup, channel.group!);
    }
  }

  Future<LiveChannel?> loadLastChannel() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = await _readSealedOrClear(
      prefs,
      key: _keyLastChannel,
      legacyKey: _legacyLastChannel,
    );
    if (raw == null || raw.isEmpty) return null;
    try {
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final channel = LiveChannel.fromJson(map);
      if (channel.url.isEmpty) return null;
      return channel;
    } catch (_) {
      await prefs.remove(_keyLastChannel);
      return null;
    }
  }

  Future<String?> loadLastGroup() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString(_keyLastGroup);
  }

  Future<List<LiveChannel>> loadFavorites() async {
    return _loadChannelList(_keyFavorites, legacyKey: _legacyFavorites);
  }

  Future<void> saveFavorites(List<LiveChannel> channels) async {
    await _saveChannelList(_keyFavorites, channels, legacyKey: _legacyFavorites);
  }

  Future<List<LiveChannel>> loadHistory() async {
    return _loadChannelList(_keyHistory, legacyKey: _legacyHistory);
  }

  Future<void> saveHistory(List<LiveChannel> channels) async {
    await _saveChannelList(
      _keyHistory,
      channels.take(historyCap).toList(),
      legacyKey: _legacyHistory,
    );
  }

  Future<void> clearHistory() async {
    await saveHistory(const []);
  }

  /// 持久化上次成功拉取的完整频道表（密文），并写入 [lastSubscriptionFetchAt]。
  Future<void> saveChannelCatalog({
    required List<LiveChannel> channels,
    required List<String> groups,
    String? subscriptionName,
    int liveSourceCount = 0,
    DateTime? lastSubscriptionFetchAt,
  }) async {
    if (channels.isEmpty) return;
    final prefs = await SharedPreferences.getInstance();
    final fetchedAt = lastSubscriptionFetchAt ?? DateTime.now();
    final plaintext = jsonEncode({
      'channels': channels.map((c) => c.toJson()).toList(),
      'groups': groups,
      'subscriptionName': subscriptionName,
      'liveSourceCount': liveSourceCount,
      'lastSubscriptionFetchAt': fetchedAt.millisecondsSinceEpoch,
    });
    final sealed = await _crypto.seal(plaintext);
    await prefs.setString(_keyChannelCatalog, sealed);
    await prefs.remove(_legacyChannelCatalog);
  }

  Future<PlaylistLoadResult?> loadChannelCatalog() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = await _readSealedOrClear(
      prefs,
      key: _keyChannelCatalog,
      legacyKey: _legacyChannelCatalog,
    );
    if (raw == null || raw.isEmpty) return null;
    try {
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final rawChannels = map['channels'];
      if (rawChannels is! List) return null;
      final channels = rawChannels
          .whereType<Map>()
          .map((e) => LiveChannel.fromJson(Map<String, dynamic>.from(e)))
          .where((c) => c.url.isNotEmpty)
          .toList();
      if (channels.isEmpty) return null;
      final rawGroups = map['groups'];
      final groups = rawGroups is List
          ? rawGroups.whereType<String>().where((g) => g.isNotEmpty).toList()
          : <String>{
              for (final c in channels)
                if (c.group != null && c.group!.isNotEmpty) c.group!,
            }.toList();
      return PlaylistLoadResult(
        channels: channels,
        groups: groups,
        failedSources: const [],
        subscriptionName: map['subscriptionName'] as String?,
        liveSourceCount: (map['liveSourceCount'] as num?)?.toInt() ?? 0,
      );
    } catch (_) {
      await prefs.remove(_keyChannelCatalog);
      return null;
    }
  }

  /// 与频道表一并持久化的上次成功拉取时间；解密失败或无记录则返回 null。
  Future<DateTime?> loadLastSubscriptionFetchAt() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = await _readSealedOrClear(
      prefs,
      key: _keyChannelCatalog,
      legacyKey: _legacyChannelCatalog,
    );
    if (raw == null || raw.isEmpty) return null;
    try {
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final ms = (map['lastSubscriptionFetchAt'] as num?)?.toInt();
      if (ms == null || ms <= 0) return null;
      return DateTime.fromMillisecondsSinceEpoch(ms);
    } catch (_) {
      return null;
    }
  }

  /// 打开 App 时是否应自动拉远程订阅（非手动刷新）。
  ///
  /// - 无本地频道表 → 需要
  /// - 有表且距 [lastFetchAt] ≥ 24h → 需要
  /// - 有表但无时间戳（旧缓存迁移）→ 不需要（由调用方补写时间戳）
  static bool needsSubscriptionAutoFetch({
    required PlaylistLoadResult? catalog,
    required DateTime? lastFetchAt,
    DateTime? now,
  }) {
    if (catalog == null || catalog.channels.isEmpty) return true;
    if (lastFetchAt == null) return false;
    final n = now ?? DateTime.now();
    return n.difference(lastFetchAt) >= subscriptionFetchTtl;
  }

  /// 频道/收藏开播时：有则移到最前，无则插入最前；截断至 [historyCap]。
  Future<List<LiveChannel>> upsertHistory(LiveChannel channel) async {
    final list = await loadHistory();
    list.removeWhere((c) => c.url == channel.url);
    list.insert(0, channel);
    final capped = list.take(historyCap).toList();
    await saveHistory(capped);
    return capped;
  }

  Future<List<LiveChannel>> _loadChannelList(
    String key, {
    required String legacyKey,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    final raw = await _readSealedOrClear(prefs, key: key, legacyKey: legacyKey);
    if (raw == null || raw.isEmpty) return [];
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! List) return [];
      return decoded
          .whereType<Map>()
          .map((e) => LiveChannel.fromJson(Map<String, dynamic>.from(e)))
          .where((c) => c.url.isNotEmpty)
          .toList();
    } catch (_) {
      await prefs.remove(key);
      return [];
    }
  }

  Future<void> _saveChannelList(
    String key,
    List<LiveChannel> channels, {
    required String legacyKey,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    final sealed = await _crypto.seal(
      jsonEncode(channels.map((c) => c.toJson()).toList()),
    );
    await prefs.setString(key, sealed);
    await prefs.remove(legacyKey);
  }

  /// 读取密文；解密失败或仍是明文旧数据时清空并返回 null（触发重新拉取）。
  Future<String?> _readSealedOrClear(
    SharedPreferences prefs, {
    required String key,
    required String legacyKey,
  }) async {
    final legacy = prefs.getString(legacyKey);
    if (legacy != null && legacy.isNotEmpty) {
      await prefs.remove(legacyKey);
    }

    final raw = prefs.getString(key);
    if (raw == null || raw.isEmpty) return null;

    if (!_crypto.looksEncrypted(raw)) {
      await prefs.remove(key);
      return null;
    }

    final plain = await _crypto.open(raw);
    if (plain == null) {
      await prefs.remove(key);
      return null;
    }
    return plain;
  }
}
