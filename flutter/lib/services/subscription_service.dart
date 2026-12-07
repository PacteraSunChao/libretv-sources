import 'dart:convert';
import 'dart:developer' as developer;

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import '../config.dart';
import '../models/live_models.dart';
import 'm3u_parser.dart';

const int _maxLiveSources = 50;

/// 常见 GitHub raw 加速前缀（`https://mirror/https://raw...`）。
/// 模拟器 / 海外网络常解析不了这些域名，需回退到内层直链。
const _githubProxyHosts = <String>{
  'ghfast.top',
  'gh-proxy.com',
  'ghproxy.com',
  'ghproxy.net',
  'mirror.ghproxy.com',
  'gitclone.com',
  'cdn.jsdmirror.com',
};

/// jsDelivr 的 GitHub 入口。`cdn` 偶发回源失败后会改拉整仓，大仓会 403。
const _jsdelivrGithubHosts = <String>[
  'cdn.jsdelivr.net',
  'fastly.jsdelivr.net',
  'gcore.jsdelivr.net',
];

void _log(String message) {
  debugPrint('[LibreTV] $message');
  developer.log(message, name: 'LibreTV');
}

String normalizeSubscriptionUrl(String raw) {
  return raw
      .trim()
      .replaceAll(RegExp(r'[?#]+$'), '')
      .replaceAll(RegExp(r'/+$'), '');
}

String? _normalizeUrl(dynamic raw, {required bool trimTrailingSlash}) {
  if (raw is! String) return null;
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return null;
  if (!RegExp(r'^https?://', caseSensitive: false).hasMatch(trimmed)) {
    return null;
  }
  final withoutEmptyTail = trimmed.replaceAll(RegExp(r'[?#]+$'), '');
  try {
    Uri.parse(withoutEmptyTail);
  } catch (_) {
    return null;
  }
  return trimTrailingSlash
      ? withoutEmptyTail.replaceAll(RegExp(r'/+$'), '')
      : withoutEmptyTail;
}

/// 从 `https://ghfast.top/https://raw.githubusercontent.com/...` 解出内层 URL。
String? unwrapGithubProxyUrl(String url) {
  final uri = Uri.tryParse(url.trim());
  if (uri == null || !uri.hasScheme) return null;
  final host = uri.host.toLowerCase();
  if (!_githubProxyHosts.contains(host)) return null;

  // path 形如 `/https://raw.githubusercontent.com/...` 或 `/https:/raw...`
  final path = uri.path;
  final match = RegExp(
    r'^/+(https?:/+/?.+)$',
    caseSensitive: false,
  ).firstMatch(path);
  if (match == null) return null;
  var inner = match.group(1)!;
  // 部分代理 / Uri 规范化后写成 `https:/raw...`（少一个斜杠）
  inner = inner.replaceFirstMapped(
    RegExp(r'^(https?):/+', caseSensitive: false),
    (m) => '${m.group(1)}://',
  );
  if (!RegExp(r'^https?://', caseSensitive: false).hasMatch(inner)) return null;
  return inner;
}

/// 拉取播放列表时的候选地址：原 URL → 解包直链 → jsDelivr（仅 raw.githubusercontent.com）。
List<String> playlistUrlCandidates(String url) {
  final seen = <String>{};
  final out = <String>[];

  void add(String? candidate) {
    final n = _normalizeUrl(candidate, trimTrailingSlash: false);
    if (n == null || seen.contains(n)) return;
    seen.add(n);
    out.add(n);
  }

  final unwrapped = unwrapGithubProxyUrl(url);
  // 模拟器 / 海外网络常解析不了 ghfast 等代理：优先直链与 jsDelivr，原代理垫底。
  add(unwrapped);
  final target = unwrapped ?? url;
  final targetUri = Uri.tryParse(target);
  if (targetUri != null &&
      targetUri.host.toLowerCase() == 'raw.githubusercontent.com' &&
      targetUri.pathSegments.length >= 3) {
    // /owner/repo/branch/path... → gh/owner/repo@branch/path...
    final segs = targetUri.pathSegments;
    final owner = segs[0];
    final repo = segs[1];
    final branch = segs[2];
    final rest = segs.skip(3).join('/');
    if (rest.isNotEmpty) {
      add('https://cdn.jsdelivr.net/gh/$owner/$repo@$branch/$rest');
    }
  }
  add(url);

  return out;
}

class _GithubFileRef {
  const _GithubFileRef({
    required this.owner,
    required this.repo,
    required this.ref,
    required this.path,
  });

  final String owner;
  final String repo;
  final String ref;
  final String path;

  String get rawUrl =>
      'https://raw.githubusercontent.com/$owner/$repo/$ref/$path';

  String jsdelivrUrl(String host) => 'https://$host/gh/$owner/$repo@$ref/$path';
}

_GithubFileRef? _parseGithubFileUrl(String url) {
  final uri = Uri.tryParse(url.trim());
  if (uri == null || !uri.hasScheme) return null;
  final host = uri.host.toLowerCase();
  final segs = uri.pathSegments.where((s) => s.isNotEmpty).toList();

  if (_jsdelivrGithubHosts.contains(host) || host.endsWith('.jsdelivr.net')) {
    // /gh/owner/repo@ref/path...
    if (segs.length < 3 || segs[0] != 'gh') return null;
    final owner = segs[1];
    final repoAtRef = segs[2];
    final at = repoAtRef.lastIndexOf('@');
    if (at <= 0 || at == repoAtRef.length - 1) return null;
    final path = segs.skip(3).join('/');
    if (owner.isEmpty || path.isEmpty) return null;
    return _GithubFileRef(
      owner: owner,
      repo: repoAtRef.substring(0, at),
      ref: repoAtRef.substring(at + 1),
      path: path,
    );
  }

  if (host == 'raw.githubusercontent.com' && segs.length >= 4) {
    return _GithubFileRef(
      owner: segs[0],
      repo: segs[1],
      ref: segs[2],
      path: segs.skip(3).join('/'),
    );
  }

  return null;
}

/// 订阅 JSON 候选地址：GitHub 直链优先，jsDelivr 只在直链失败时回退。
/// `@main` 在 jsDelivr 上会缓存最多 12 小时，先读直链才能拿到刚推送的订阅。
List<String> sourceListUrlCandidates(String url) {
  final seen = <String>{};
  final out = <String>[];

  void add(String? candidate) {
    final n = _normalizeUrl(candidate, trimTrailingSlash: false);
    if (n == null || seen.contains(n)) return;
    seen.add(n);
    out.add(n);
  }

  final parsed = _parseGithubFileUrl(url);
  if (parsed != null) {
    add(parsed.rawUrl);
  }
  add(url);
  if (parsed != null) {
    for (final host in _jsdelivrGithubHosts) {
      add(parsed.jsdelivrUrl(host));
    }
  }
  return out;
}

/// 解析 LibreTV-SourceList JSON（只取 liveSources；忽略点播 sources）。
SourceListPayload parseSourceListPayload(dynamic json) {
  final asArray = json is List ? json : null;
  final asObject = asArray != null
      ? null
      : (json is Map<String, dynamic> ? json : null);

  final rawLive = asObject != null && asObject['liveSources'] is List
      ? asObject['liveSources'] as List
      : const [];

  if (rawLive.isEmpty && asArray == null) {
    if (asObject != null && asObject['sources'] is List) {
      return SourceListPayload(
        name: asObject['name'] is String ? asObject['name'] as String : null,
        liveSources: const [],
        updated: asObject['updated'] is String
            ? asObject['updated'] as String
            : null,
      );
    }
    throw StateError('订阅内容格式不正确（缺少 liveSources）');
  }

  final seen = <String>{};
  final liveSources = <LiveSource>[];
  for (final item in rawLive) {
    if (liveSources.length >= _maxLiveSources) break;
    if (item is! Map) continue;
    final map = Map<String, dynamic>.from(item);
    final url = _normalizeUrl(map['url'], trimTrailingSlash: false);
    if (url == null || seen.contains(url)) continue;
    seen.add(url);
    final epg = _normalizeUrl(map['epg'], trimTrailingSlash: false);
    final name =
        map['name'] is String && (map['name'] as String).trim().isNotEmpty
        ? (map['name'] as String).trim()
        : Uri.tryParse(url)?.host ?? url;
    liveSources.add(LiveSource(name: name, url: url, epg: epg));
  }

  return SourceListPayload(
    name: asObject?['name'] is String ? asObject!['name'] as String : null,
    liveSources: liveSources,
    updated: asObject?['updated'] is String
        ? asObject!['updated'] as String
        : null,
  );
}

class SubscriptionService {
  SubscriptionService({http.Client? client})
    : _client = client ?? http.Client();

  final http.Client _client;

  Future<SourceListPayload> fetchSourceList([String? url]) async {
    final target = normalizeSubscriptionUrl(url ?? subscriptionUrl);
    final candidates = sourceListUrlCandidates(target);
    _log('fetchSourceList → $target candidates=${candidates.length}');

    Object? lastError;
    for (var i = 0; i < candidates.length; i++) {
      final candidate = candidates[i];
      try {
        _log('  try[$i] $candidate');
        final res = await _client
            .get(Uri.parse(candidate), headers: {'Accept': 'application/json'})
            .timeout(const Duration(seconds: 20));
        if (res.statusCode < 200 || res.statusCode >= 300) {
          lastError = StateError('订阅请求失败: HTTP ${res.statusCode}');
          _log('  fail[$i] HTTP ${res.statusCode}');
          continue;
        }
        final decoded = jsonDecode(utf8.decode(res.bodyBytes));
        final payload = parseSourceListPayload(decoded);
        _log(
          '订阅「${payload.name ?? kDefaultSubscriptionName}」'
          ' liveSources=${payload.liveSources.length} via[$i]',
        );
        for (final s in payload.liveSources) {
          _log('  · ${s.name}: ${s.url}');
        }
        return payload;
      } catch (e) {
        lastError = e;
        _log('  fail[$i] $e');
      }
    }

    throw lastError ?? StateError('订阅请求失败: 无可用地址');
  }

  Future<http.Response> _getPlaylist(String url) {
    return _client
        .get(
          Uri.parse(url),
          headers: {'Accept': '*/*', 'User-Agent': 'LibreTV-Live/1.0'},
        )
        .timeout(const Duration(seconds: 12));
  }

  Future<List<LiveChannel>> fetchPlaylist(LiveSource source) async {
    final candidates = playlistUrlCandidates(source.url);
    _log('fetchPlaylist「${source.name}」candidates=${candidates.length}');

    Object? lastError;
    for (var i = 0; i < candidates.length; i++) {
      final url = candidates[i];
      try {
        _log('  try[$i] $url');
        final res = await _getPlaylist(url);
        if (res.statusCode < 200 || res.statusCode >= 300) {
          lastError = StateError('HTTP ${res.statusCode}');
          _log('  fail[$i] HTTP ${res.statusCode}');
          continue;
        }
        final text = utf8.decode(res.bodyBytes, allowMalformed: true);
        final channels = parsePlaylist(text, url);
        _log('  ok[$i] channels=${channels.length}');
        if (channels.isEmpty) {
          lastError = StateError('播放列表为空');
          continue;
        }
        return channels
            .map(
              (c) => c.copyWith(
                sourceName: source.name,
                sourceUrl: source.url,
                epg: source.epg,
                group: c.group?.isNotEmpty == true ? c.group : source.name,
              ),
            )
            .toList();
      } catch (e) {
        lastError = e;
        _log('  fail[$i] $e');
      }
    }

    throw StateError('直播源请求失败 (${source.name}): ${lastError ?? '无可用地址'}');
  }

  PlaylistLoadResult _buildResult({
    required List<LiveChannel> channels,
    required List<String> failed,
    required String? subscriptionName,
    required int liveSourceCount,
  }) {
    final groups =
        channels
            .map((c) => c.group)
            .whereType<String>()
            .where((g) => g.isNotEmpty)
            .toSet()
            .toList()
          ..sort((a, b) => a.compareTo(b));

    return PlaylistLoadResult(
      channels: List.unmodifiable(List<LiveChannel>.of(channels)),
      groups: groups,
      failedSources: List.unmodifiable(List<String>.of(failed)),
      subscriptionName: subscriptionName ?? kDefaultSubscriptionName,
      liveSourceCount: liveSourceCount,
    );
  }

  /// 拉取固定订阅 → 并行解析 liveSources。
  /// [onPartial] 在任一源成功后立即回调，便于「打开即播」。
  Future<PlaylistLoadResult> loadAllChannels({
    String? url,
    void Function(String message)? onProgress,
    void Function(PlaylistLoadResult partial)? onPartial,
  }) async {
    onProgress?.call('正在拉取订阅…');
    final payload = await fetchSourceList(url);
    final name = payload.name ?? kDefaultSubscriptionName;
    if (payload.liveSources.isEmpty) {
      _log('liveSources 为空，无可解析频道');
      return _buildResult(
        channels: const [],
        failed: const [],
        subscriptionName: name,
        liveSourceCount: 0,
      );
    }

    onProgress?.call('正在解析 ${payload.liveSources.length} 个直播源…');

    final seen = <String>{};
    final channels = <LiveChannel>[];
    final failed = <String>[];
    var completed = 0;
    final total = payload.liveSources.length;

    await Future.wait(
      payload.liveSources.map((s) async {
        try {
          final list = await fetchPlaylist(s);
          var added = false;
          for (final c in list) {
            if (seen.contains(c.url)) continue;
            seen.add(c.url);
            channels.add(c);
            added = true;
          }
          if (added && onPartial != null) {
            onPartial(
              _buildResult(
                channels: channels,
                failed: failed,
                subscriptionName: name,
                liveSourceCount: total,
              ),
            );
          }
        } catch (e) {
          _log('源失败「${s.name}」: $e');
          failed.add(s.name);
        } finally {
          completed++;
          onProgress?.call('已加载 $completed/$total 个源 · ${channels.length} 频道');
        }
      }),
    );

    _log(
      'loadAllChannels done: channels=${channels.length} '
      'failed=${failed.length}/$total ${failed.isEmpty ? '' : failed.join(',')}',
    );

    return _buildResult(
      channels: channels,
      failed: failed,
      subscriptionName: name,
      liveSourceCount: total,
    );
  }

  void dispose() => _client.close();
}
