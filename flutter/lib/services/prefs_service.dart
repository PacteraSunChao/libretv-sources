import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../models/live_models.dart';
import 'local_cache_crypto.dart';

class PrefsService {
  PrefsService({LocalCacheCrypto? crypto})
    : _crypto = crypto ?? LocalCacheCrypto();

  static const _keyLastChannel = 'last_channel_enc';
  static const _keyLastGroup = 'last_group_enc';
  static const _keyFavorites = 'favorites_enc';
  static const _keyHistory = 'history_enc';
  static const _keyChannelCatalog = 'channel_catalog_enc';
  static const _keyGestureTipShown = 'player_gesture_tip_shown_enc';
  static const _keyOnboardingDone = 'onboarding_done_enc';

  /// 旧版明文键，发现后迁移或删除，避免继续可读。
  static const _legacyLastChannel = 'last_channel_json';
  static const _legacyLastGroup = 'last_group';
  static const _legacyFavorites = 'favorites_json';
  static const _legacyHistory = 'history_json';
  static const _legacyChannelCatalog = 'channel_catalog_json';
  static const _legacyGestureTipShown = 'player_gesture_tip_shown';
  static const _legacyOnboardingDone = 'onboarding_done';
  static const historyCap = 100;

  /// 距上次成功拉取超过此时长才允许自动重新拉订阅。
  static const subscriptionFetchTtl = Duration(hours: 24);

  final LocalCacheCrypto _crypto;

  /// 同一轮启动里频道表只解密、解析一次，避免启动后再整表解一遍时间戳。
  PlaylistLoadResult? _catalogCache;
  DateTime? _catalogFetchAtCache;
  bool _catalogCacheReady = false;
  Future<void>? _catalogLoadFuture;
  Future<LiveChannel?>? _lastChannelFuture;
  int _catalogWriteGen = 0;
  int _lastChannelWriteGen = 0;

  Future<bool> loadOnboardingDone() {
    return _loadSealedBool(
      key: _keyOnboardingDone,
      legacyKey: _legacyOnboardingDone,
    );
  }

  Future<void> saveOnboardingDone() {
    return _saveSealedBool(
      _keyOnboardingDone,
      true,
      legacyKey: _legacyOnboardingDone,
    );
  }

  Future<bool> loadGestureTipShown() {
    return _loadSealedBool(
      key: _keyGestureTipShown,
      legacyKey: _legacyGestureTipShown,
    );
  }

  Future<void> saveGestureTipShown() {
    return _saveSealedBool(
      _keyGestureTipShown,
      true,
      legacyKey: _legacyGestureTipShown,
    );
  }

  Future<void> saveLastChannel(LiveChannel channel) async {
    final prefs = await SharedPreferences.getInstance();
    final sealed = await _crypto.seal(jsonEncode(channel.toJson()));
    await prefs.setString(_keyLastChannel, sealed);
    await prefs.remove(_legacyLastChannel);
    _lastChannelWriteGen++;
    _lastChannelFuture = Future<LiveChannel?>.value(channel);
    if (channel.group != null) {
      await _saveLastGroup(channel.group!);
    }
  }

  Future<LiveChannel?> loadLastChannel() {
    return _lastChannelFuture ??= _loadLastChannelOnce();
  }

  Future<LiveChannel?> _loadLastChannelOnce() async {
    final gen = _lastChannelWriteGen;
    final prefs = await SharedPreferences.getInstance();
    final raw = await _readSealedOrClear(
      prefs,
      key: _keyLastChannel,
      legacyKey: _legacyLastChannel,
    );
    if (gen != _lastChannelWriteGen) {
      return _lastChannelFuture ?? Future<LiveChannel?>.value();
    }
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
    final sealed = await _readSealedValue(prefs, key: _keyLastGroup);
    if (sealed != null) {
      await prefs.remove(_legacyLastGroup);
      return sealed.isEmpty ? null : sealed;
    }

    final legacy = prefs.getString(_legacyLastGroup);
    if (legacy == null || legacy.isEmpty) {
      await prefs.remove(_legacyLastGroup);
      return null;
    }
    await _saveLastGroup(legacy);
    return legacy;
  }

  Future<void> _saveLastGroup(String group) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_keyLastGroup, await _crypto.seal(group));
    await prefs.remove(_legacyLastGroup);
  }

  Future<List<LiveChannel>> loadFavorites() async {
    return _loadChannelList(_keyFavorites, legacyKey: _legacyFavorites);
  }

  Future<void> saveFavorites(List<LiveChannel> channels) async {
    await _saveChannelList(
      _keyFavorites,
      channels,
      legacyKey: _legacyFavorites,
    );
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
    _catalogWriteGen++;
    _rememberCatalog(
      PlaylistLoadResult(
        channels: channels,
        groups: groups,
        failedSources: const [],
        subscriptionName: subscriptionName,
        liveSourceCount: liveSourceCount,
      ),
      fetchedAt,
    );
  }

  Future<PlaylistLoadResult?> loadChannelCatalog() async {
    await _ensureCatalogLoaded();
    return _catalogCache;
  }

  /// 与频道表一并持久化的上次成功拉取时间；解密失败或无记录则返回 null。
  Future<DateTime?> loadLastSubscriptionFetchAt() async {
    await _ensureCatalogLoaded();
    return _catalogFetchAtCache;
  }

  Future<void> _ensureCatalogLoaded() {
    return _catalogLoadFuture ??= _loadCatalogOnce();
  }

  Future<void> _loadCatalogOnce() async {
    if (_catalogCacheReady) return;
    final gen = _catalogWriteGen;
    final prefs = await SharedPreferences.getInstance();
    final legacy = prefs.getString(_legacyChannelCatalog);
    if (legacy != null && legacy.isNotEmpty) {
      await prefs.remove(_legacyChannelCatalog);
    }

    final blob = prefs.getString(_keyChannelCatalog);
    if (blob == null || blob.isEmpty) {
      if (gen == _catalogWriteGen) _rememberCatalog(null, null);
      return;
    }
    if (!_crypto.looksEncrypted(blob)) {
      await prefs.remove(_keyChannelCatalog);
      if (gen == _catalogWriteGen) _rememberCatalog(null, null);
      return;
    }

    try {
      // 密钥必须在主 isolate 读取；频道表解密和 JSON 解析放到后台。
      final keyBytes = await _crypto.keyBytes();
      final parsed = await compute(
        decryptAndParseChannelCatalog,
        ChannelCatalogDecryptJob(blob: blob, keyBytes: keyBytes),
      );
      if (gen != _catalogWriteGen) return;
      if (parsed.catalog == null && parsed.fetchedAt == null) {
        await prefs.remove(_keyChannelCatalog);
      }
      _rememberCatalog(parsed.catalog, parsed.fetchedAt);
    } catch (_) {
      if (gen != _catalogWriteGen) return;
      await prefs.remove(_keyChannelCatalog);
      _rememberCatalog(null, null);
    }
  }

  void _rememberCatalog(PlaylistLoadResult? catalog, DateTime? fetchedAt) {
    _catalogCache = catalog;
    _catalogFetchAtCache = fetchedAt;
    _catalogCacheReady = true;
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

  Future<void> _saveSealedBool(
    String key,
    bool value, {
    required String legacyKey,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(key, await _crypto.seal(value ? 'true' : 'false'));
    await prefs.remove(legacyKey);
  }

  /// 读加密布尔；只有旧明文时先迁到密文，再删明文键。
  Future<bool> _loadSealedBool({
    required String key,
    required String legacyKey,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    final sealed = await _readSealedValue(prefs, key: key);
    if (sealed != null) {
      await prefs.remove(legacyKey);
      return sealed == 'true';
    }

    final legacy = prefs.getBool(legacyKey);
    if (legacy == null) return false;
    await _saveSealedBool(key, legacy, legacyKey: legacyKey);
    return legacy;
  }

  /// 读已有密文；密文损坏则清空。旧明文键留给调用方迁移后再删。
  Future<String?> _readSealedValue(
    SharedPreferences prefs, {
    required String key,
  }) async {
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

class ChannelCatalogDecryptJob {
  const ChannelCatalogDecryptJob({required this.blob, required this.keyBytes});

  final String blob;
  final Uint8List keyBytes;
}

/// 后台解密并解析频道表，避免启动时卡住界面。
ChannelCatalogParseResult decryptAndParseChannelCatalog(
  ChannelCatalogDecryptJob job,
) {
  final plain = LocalCacheCrypto.decryptWithKey(job.blob, job.keyBytes);
  if (plain == null || plain.isEmpty) {
    return const ChannelCatalogParseResult();
  }
  return parseChannelCatalogJson(plain);
}

class ChannelCatalogParseResult {
  const ChannelCatalogParseResult({this.catalog, this.fetchedAt});

  final PlaylistLoadResult? catalog;
  final DateTime? fetchedAt;
}

/// 后台解析已解密的频道表 JSON。无有效频道时 [catalog] 为 null。
ChannelCatalogParseResult parseChannelCatalogJson(String raw) {
  final decoded = jsonDecode(raw);
  if (decoded is! Map) {
    return const ChannelCatalogParseResult();
  }
  final map = Map<String, dynamic>.from(decoded);
  final ms = (map['lastSubscriptionFetchAt'] as num?)?.toInt();
  final fetchedAt = (ms == null || ms <= 0)
      ? null
      : DateTime.fromMillisecondsSinceEpoch(ms);

  final rawChannels = map['channels'];
  if (rawChannels is! List) {
    return ChannelCatalogParseResult(fetchedAt: fetchedAt);
  }
  final channels = rawChannels
      .whereType<Map>()
      .map((e) => LiveChannel.fromJson(Map<String, dynamic>.from(e)))
      .where((c) => c.url.isNotEmpty)
      .toList();
  if (channels.isEmpty) {
    return ChannelCatalogParseResult(fetchedAt: fetchedAt);
  }
  final rawGroups = map['groups'];
  final groups = rawGroups is List
      ? rawGroups.whereType<String>().where((g) => g.isNotEmpty).toList()
      : <String>{
          for (final c in channels)
            if (c.group != null && c.group!.isNotEmpty) c.group!,
        }.toList();
  return ChannelCatalogParseResult(
    catalog: PlaylistLoadResult(
      channels: channels,
      groups: groups,
      failedSources: const [],
      subscriptionName: map['subscriptionName'] as String?,
      liveSourceCount: (map['liveSourceCount'] as num?)?.toInt() ?? 0,
    ),
    fetchedAt: fetchedAt,
  );
}
