/// 选台浏览上下文：决定上下滑 / CH± 的频道范围。
enum BrowseMode { channels, favorites, history }

class LiveSource {
  const LiveSource({required this.name, required this.url, this.epg});

  final String name;
  final String url;
  final String? epg;
}

class SourceListPayload {
  const SourceListPayload({this.name, required this.liveSources, this.updated});

  final String? name;
  final List<LiveSource> liveSources;
  final String? updated;
}

class LiveChannel {
  const LiveChannel({
    required this.id,
    required this.name,
    required this.url,
    this.logo,
    this.group,
    this.tvgId,
    this.rawName,
    this.sourceName,
    this.sourceUrl,
    this.epg,
  });

  final String id;
  final String name;
  final String url;
  final String? logo;
  final String? group;
  final String? tvgId;
  final String? rawName;
  final String? sourceName;
  final String? sourceUrl;
  final String? epg;

  LiveChannel copyWith({
    String? sourceName,
    String? sourceUrl,
    String? epg,
    String? group,
  }) {
    return LiveChannel(
      id: id,
      name: name,
      url: url,
      logo: logo,
      group: group ?? this.group,
      tvgId: tvgId,
      rawName: rawName,
      sourceName: sourceName ?? this.sourceName,
      sourceUrl: sourceUrl ?? this.sourceUrl,
      epg: epg ?? this.epg,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'url': url,
    'logo': logo,
    'group': group,
    'tvgId': tvgId,
    'rawName': rawName,
    'sourceName': sourceName,
    'sourceUrl': sourceUrl,
    'epg': epg,
  };

  factory LiveChannel.fromJson(Map<String, dynamic> json) {
    final url = _jsonString(json['url']) ?? '';
    return LiveChannel(
      id: _jsonString(json['id']) ?? url,
      name: _jsonString(json['name']) ?? '未知频道',
      url: url,
      logo: _jsonString(json['logo']),
      group: _jsonString(json['group']),
      tvgId: _jsonString(json['tvgId']),
      rawName: _jsonString(json['rawName']),
      sourceName: _jsonString(json['sourceName']),
      sourceUrl: _jsonString(json['sourceUrl']),
      epg: _jsonString(json['epg']),
    );
  }

  static String? _jsonString(dynamic value) {
    if (value is! String) return null;
    final trimmed = value.trim();
    return trimmed.isEmpty ? null : trimmed;
  }
}

class PlaylistLoadResult {
  const PlaylistLoadResult({
    required this.channels,
    required this.groups,
    required this.failedSources,
    this.subscriptionName,
    this.liveSourceCount = 0,
  });

  final List<LiveChannel> channels;
  final List<String> groups;
  final List<String> failedSources;
  final String? subscriptionName;
  final int liveSourceCount;
}
