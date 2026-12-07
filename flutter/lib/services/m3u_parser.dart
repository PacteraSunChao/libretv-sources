import '../models/live_models.dart';

/// 与 web/src/lib/m3u-parser.ts 对齐的 M3U / DIY-TXT 直播列表解析。
final _attrRe = RegExp(r'([a-zA-Z0-9_-]+)="([^"]*)"');
final _attrStripRe = RegExp(r'[a-zA-Z0-9_-]+="[^"]*"');

String stableId(String input) {
  var h = 5381;
  for (final code in input.codeUnits) {
    h = ((h << 5) + h + code) & 0xFFFFFFFF;
  }
  return h.toRadixString(36);
}

String? normalizeStreamUrl(String raw, [String? baseUrl]) {
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return null;
  try {
    final resolved = baseUrl == null || baseUrl.isEmpty
        ? Uri.parse(trimmed)
        : Uri.parse(baseUrl).resolve(trimmed);
    if (resolved.scheme != 'http' && resolved.scheme != 'https') return null;
    return resolved.toString();
  } catch (_) {
    return null;
  }
}

String _nameFromUrl(String url) {
  try {
    final u = Uri.parse(url);
    final parts = u.pathSegments.where((s) => s.isNotEmpty).toList();
    if (parts.isNotEmpty) {
      final decoded = Uri.decodeComponent(
        parts.last,
      ).replaceAll(RegExp(r'\.(m3u8?|flv|ts|mp4)$', caseSensitive: false), '');
      if (decoded.isNotEmpty) return decoded;
    }
    return u.host;
  } catch (_) {
    return '未命名频道';
  }
}

class _ExtinfContext {
  _ExtinfContext({required this.attrs, required this.title});

  final Map<String, String> attrs;
  final String title;
  String extGroup = '';
}

/// 解析标准 / 非标准 M3U 播放列表；按 URL 去重，仅保留 http(s)。
List<LiveChannel> parseM3u(String content, [String? baseUrl]) {
  if (content.trim().isEmpty) return const [];

  final channels = <LiveChannel>[];
  final seen = <String>{};
  _ExtinfContext? ctx;

  for (final rawLine in content.split(RegExp(r'\r?\n'))) {
    final line = rawLine.trim();
    if (line.isEmpty) continue;

    final upper = line.toUpperCase();
    if (upper.startsWith('#EXTINF')) {
      final attrs = <String, String>{};
      for (final m in _attrRe.allMatches(line)) {
        attrs[m.group(1)!.toLowerCase()] = m.group(2)!.trim();
      }
      final stripped = line
          .replaceAll(_attrStripRe, '')
          .replaceFirst(RegExp(r'^#EXTINF\s*:\s*', caseSensitive: false), '');
      final commaIdx = stripped.indexOf(',');
      final title =
          (commaIdx >= 0 ? stripped.substring(commaIdx + 1) : stripped)
              .trim()
              .replaceAll(RegExp(r'^"+|"+$'), '');
      ctx = _ExtinfContext(attrs: attrs, title: title);
      continue;
    }

    if (upper.startsWith('#EXTGRP:')) {
      final g = line.substring('#EXTGRP:'.length).trim();
      if (ctx != null &&
          g.isNotEmpty &&
          !ctx.attrs.containsKey('group-title')) {
        ctx.extGroup = g;
      }
      continue;
    }

    if (line.startsWith('#')) continue;

    final url = normalizeStreamUrl(line, baseUrl);
    final cur = ctx;
    ctx = null;
    if (url == null || seen.contains(url)) continue;
    seen.add(url);

    final attrs = cur?.attrs ?? const <String, String>{};
    final tvgId = attrs['tvg-id'];
    final logoRaw = attrs['tvg-logo'];
    final logo = logoRaw != null && logoRaw.isNotEmpty
        ? normalizeStreamUrl(logoRaw, baseUrl)
        : null;
    final name = (cur?.title.isNotEmpty == true)
        ? cur!.title
        : _nameFromUrl(url);
    channels.add(
      LiveChannel(
        id: (tvgId != null && tvgId.isNotEmpty) ? tvgId : stableId(url),
        name: name,
        url: url,
        logo: logo,
        group: attrs['group-title']?.isNotEmpty == true
            ? attrs['group-title']
            : (cur?.extGroup.isNotEmpty == true ? cur!.extGroup : null),
        tvgId: tvgId?.isNotEmpty == true ? tvgId : null,
        rawName: attrs['tvg-name']?.isNotEmpty == true
            ? attrs['tvg-name']
            : null,
      ),
    );
  }

  return channels;
}

/// DIY / TVBOX 常见 TXT：`分组名,#genre#` + `频道名,url`
List<LiveChannel> parseDiyTxt(String content, [String? baseUrl]) {
  if (content.trim().isEmpty) return const [];

  final channels = <LiveChannel>[];
  final seen = <String>{};
  var currentGroup = '未分组';

  for (final rawLine in content.split(RegExp(r'\r?\n'))) {
    final line = rawLine.trim();
    if (line.isEmpty || line.startsWith('//')) continue;

    if (line.toLowerCase().contains('#genre#')) {
      final name = line.split(',').first.trim();
      if (name.isNotEmpty) currentGroup = name;
      continue;
    }

    // name,url 或 name,url1#url2（取第一个 http 地址）
    final comma = line.indexOf(',');
    if (comma <= 0) continue;
    final name = line.substring(0, comma).trim();
    final rest = line.substring(comma + 1).trim();
    if (name.isEmpty || rest.isEmpty) continue;

    String? url;
    for (final part in rest.split('#')) {
      final candidate = normalizeStreamUrl(part.trim(), baseUrl);
      if (candidate != null) {
        url = candidate;
        break;
      }
    }
    if (url == null || seen.contains(url)) continue;
    seen.add(url);

    channels.add(
      LiveChannel(id: stableId(url), name: name, url: url, group: currentGroup),
    );
  }

  return channels;
}

/// 自动识别 M3U / DIY-TXT。
List<LiveChannel> parsePlaylist(String content, [String? baseUrl]) {
  final trimmed = content.trimLeft();
  if (trimmed.isEmpty) return const [];

  final looksM3u =
      trimmed.toUpperCase().contains('#EXTM3U') ||
      trimmed.toUpperCase().contains('#EXTINF');
  if (looksM3u) return parseM3u(content, baseUrl);

  // 含 #genre# 或「名称,http」行 → TXT
  if (trimmed.toLowerCase().contains('#genre#') ||
      RegExp(r'^[^,\n]+,\s*https?://', multiLine: true).hasMatch(content)) {
    final txt = parseDiyTxt(content, baseUrl);
    if (txt.isNotEmpty) return txt;
  }

  // 兜底仍走 M3U（裸 URL 列表也能解析出频道）
  return parseM3u(content, baseUrl);
}
