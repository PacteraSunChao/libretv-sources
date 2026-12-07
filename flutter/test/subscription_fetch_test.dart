import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:libretv_live/services/subscription_service.dart';

http.Response _jsonOk(String body) {
  return http.Response.bytes(
    utf8.encode(body),
    200,
    headers: {'content-type': 'application/json; charset=utf-8'},
  );
}

void main() {
  const cdnUrl =
      'https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json';
  const payload = '''
{
  "name": "LibreTV 每日实测源",
  "liveSources": [
    {"name": "聚合直播", "url": "https://cdn.example.com/a.m3u"}
  ]
}
''';

  test(
    'falls back to jsDelivr after GitHub raw fails and accepts the next valid JSON',
    () async {
      final requested = <String>[];
      final client = MockClient((request) async {
        requested.add(request.url.toString());
        if (request.url.host == 'raw.githubusercontent.com') {
          return http.Response('not found', 404);
        }
        if (request.url.host == 'cdn.jsdelivr.net') {
          return http.Response(
            'Package size exceeded the configured limit of 50 MB.',
            403,
          );
        }
        if (request.url.host == 'fastly.jsdelivr.net') {
          return _jsonOk(payload);
        }
        return http.Response('unexpected ${request.url}', 500);
      });

      final service = SubscriptionService(client: client);
      addTearDown(service.dispose);

      final result = await service.fetchSourceList(cdnUrl);
      expect(result.name, 'LibreTV 每日实测源');
      expect(result.liveSources, hasLength(1));
      expect(requested, [
        'https://raw.githubusercontent.com/PacteraSunChao/libretv-sources/main/a.json',
        cdnUrl,
        'https://fastly.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json',
      ]);
    },
  );

  test('does not treat a 200 HTML/text body as a valid subscription', () async {
    final requested = <String>[];
    final client = MockClient((request) async {
      requested.add(request.url.toString());
      if (request.url.host == 'cdn.jsdelivr.net') {
        return _jsonOk(payload);
      }
      return http.Response(
        'Package size exceeded the configured limit of 50 MB.',
        200,
      );
    });

    final service = SubscriptionService(client: client);
    addTearDown(service.dispose);

    final result = await service.fetchSourceList(cdnUrl);
    expect(result.liveSources.single.name, '聚合直播');
    expect(requested.first, contains('raw.githubusercontent.com'));
    expect(requested, contains(cdnUrl));
  });

  test('throws the last HTTP error when every candidate fails', () async {
    final client = MockClient((request) async {
      return http.Response('forbidden', 403);
    });
    final service = SubscriptionService(client: client);
    addTearDown(service.dispose);

    expect(
      () => service.fetchSourceList(cdnUrl),
      throwsA(
        isA<StateError>().having(
          (e) => e.message,
          'message',
          '订阅请求失败: HTTP 403',
        ),
      ),
    );
  });
}
