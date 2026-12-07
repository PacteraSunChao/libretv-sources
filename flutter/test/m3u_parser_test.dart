import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/services/m3u_parser.dart';
import 'package:libretv_live/services/subscription_service.dart';

void main() {
  group('parseM3u', () {
    test('parses standard EXTINF attrs', () {
      const m3u = '''
#EXTM3U
#EXTINF:-1 tvg-id="cctv1" tvg-name="CCTV1" tvg-logo="https://img/logo1.png" group-title="央视",CCTV-1 综合
https://stream.example.com/cctv1.m3u8
#EXTINF:-1 tvg-id="cctv5" group-title="体育",CCTV-5 体育
https://stream.example.com/cctv5.m3u8
''';
      final channels = parseM3u(m3u);
      expect(channels, hasLength(2));
      expect(channels[0].name, 'CCTV-1 综合');
      expect(channels[0].group, '央视');
      expect(channels[0].logo, 'https://img/logo1.png');
      expect(channels[1].group, '体育');
    });

    test('resolves relative urls', () {
      final channels = parseM3u(
        '#EXTINF:-1,测试\nlive/a.m3u8',
        'https://cdn.example.com/list/index.m3u',
      );
      expect(channels.single.url, 'https://cdn.example.com/list/live/a.m3u8');
    });

    test('dedupes by url', () {
      const m3u = '''
#EXTM3U
#EXTINF:-1,A
https://s.example.com/same.m3u8
#EXTINF:-1,B
https://s.example.com/same.m3u8
''';
      expect(parseM3u(m3u), hasLength(1));
    });
  });

  group('parseDiyTxt', () {
    test('parses genre groups', () {
      const txt = '''
央视频道,#genre#
CCTV1,https://a.example.com/1.m3u8
CCTV2,https://a.example.com/2.m3u8
卫视,#genre#
湖南卫视,https://a.example.com/hn.m3u8
''';
      final channels = parseDiyTxt(txt);
      expect(channels, hasLength(3));
      expect(channels[0].group, '央视频道');
      expect(channels[2].name, '湖南卫视');
      expect(channels[2].group, '卫视');
    });
  });

  group('parseSourceListPayload', () {
    test('reads liveSources from LibreTV SourceList', () {
      final payload = parseSourceListPayload({
        'name': 'LibreTV 每日实测源',
        'sources': [
          {'name': '点播', 'url': 'https://vod.example.com/api'},
        ],
        'liveSources': [
          {
            'name': '聚合直播',
            'url': 'https://cdn.example.com/a.m3u',
            'epg': 'https://cdn.example.com/e.xml',
          },
          {'name': 'dup', 'url': 'https://cdn.example.com/a.m3u'},
        ],
      });
      expect(payload.name, 'LibreTV 每日实测源');
      expect(payload.liveSources, hasLength(1));
      expect(payload.liveSources.single.epg, 'https://cdn.example.com/e.xml');
    });
  });

  group('playlistUrlCandidates', () {
    test('unwraps ghfast.top and adds jsDelivr fallback', () {
      const proxied =
          'https://ghfast.top/https://raw.githubusercontent.com/vbskycn/iptv/master/tv/iptv4.m3u';
      final candidates = playlistUrlCandidates(proxied);
      expect(
        candidates.first,
        'https://raw.githubusercontent.com/vbskycn/iptv/master/tv/iptv4.m3u',
      );
      expect(
        candidates,
        contains(
          'https://cdn.jsdelivr.net/gh/vbskycn/iptv@master/tv/iptv4.m3u',
        ),
      );
      expect(candidates.last, proxied);
    });

    test('leaves non-proxy URLs alone', () {
      const direct = 'https://live.example.com/tv/ipv6.m3u';
      expect(playlistUrlCandidates(direct), [direct]);
      expect(unwrapGithubProxyUrl(direct), isNull);
    });
  });

  group('sourceListUrlCandidates', () {
    test('tries GitHub raw first and keeps jsDelivr as fallback', () {
      const url =
          'https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json';
      expect(sourceListUrlCandidates(url), [
        'https://raw.githubusercontent.com/PacteraSunChao/libretv-sources/main/a.json',
        url,
        'https://fastly.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json',
        'https://gcore.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json',
      ]);
    });

    test('keeps GitHub raw first and adds jsDelivr mirrors after it', () {
      const url =
          'https://raw.githubusercontent.com/PacteraSunChao/libretv-sources/main/a.json';
      expect(sourceListUrlCandidates(url), [
        url,
        'https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json',
        'https://fastly.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json',
        'https://gcore.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json',
      ]);
    });

    test('leaves unrelated subscription URLs alone', () {
      const url = 'https://example.com/subscribe/a.json';
      expect(sourceListUrlCandidates(url), [url]);
    });
  });
}
