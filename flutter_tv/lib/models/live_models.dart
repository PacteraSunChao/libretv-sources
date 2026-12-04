/// 选台浏览上下文：决定上下滑 / CH± 的频道范围。
enum BrowseMode { channels, favorites, history }

class LiveSource {
  const LiveSource({
    required this.name,
    required this.url,
    this.epg,
  });

  final String name;
  final String url;
  final String? epg;

  factory LiveSource.fromJson(Map<String, dynamic> json) {
    return LiveSource(
      name: (json['name'] as String?)?.trim().isNotEmpty == true
          ? (json['name'] as String).trim()
          : _hostnameOf(json['url'] as String? ?? ''),
      url: (json['url'] as String).trim(),
      epg: (json['epg'] as String?)?.trim().isNotEmpty == true
          ? (json['epg'] as String).trim()
          : null,
    );
  }

  static String _hostnameOf(String url) {
    try {
      return Uri.parse(url).host;
    } catch (_) {
      return url.isEmpty ? '未命名源' : url;
    }
  }
}

class SourceListPayload {
  const SourceListPayload({
    this.name,
    required this.liveSources,
    this.updated,
  });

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
    return LiveChannel(
      id: json['id'] as String? ?? json['url'] as String? ?? '',
      name: json['name'] as String? ?? '未知频道',
      url: json['url'] as String? ?? '',
      logo: json['logo'] as String?,
      group: json['group'] as String?,
      tvgId: json['tvgId'] as String?,
      rawName: json['rawName'] as String?,
      sourceName: json['sourceName'] as String?,
      sourceUrl: json['sourceUrl'] as String?,
      epg: json['epg'] as String?,
    );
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
