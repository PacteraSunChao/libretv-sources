import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/models/live_models.dart';
import 'package:libretv_live/services/local_cache_crypto.dart';
import 'package:libretv_live/services/prefs_service.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late PrefsService prefs;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    prefs = PrefsService(
      crypto: LocalCacheCrypto(
        testKeyBytes: Uint8List.fromList(List<int>.generate(32, (i) => i + 1)),
      ),
    );
  });

  test('saveChannelCatalog 空列表不写入；非空可回读且带拉取时间', () async {
    await prefs.saveChannelCatalog(channels: const [], groups: const ['卫视']);
    expect(await prefs.loadChannelCatalog(), isNull);

    const channels = [
      LiveChannel(id: '1', name: '湖南卫视', url: 'http://b', group: '卫视'),
      LiveChannel(id: '2', name: 'CCTV-1', url: 'http://a', group: '央视'),
    ];
    final at = DateTime.utc(2026, 5, 1, 12);
    await prefs.saveChannelCatalog(
      channels: channels,
      groups: const ['央视', '卫视'],
      subscriptionName: '测试订阅',
      liveSourceCount: 2,
      lastSubscriptionFetchAt: at,
    );

    final loaded = await prefs.loadChannelCatalog();
    expect(loaded, isNotNull);
    expect(loaded!.channels, hasLength(2));
    expect(loaded.groups, ['央视', '卫视']);
    expect(loaded.subscriptionName, '测试订阅');
    expect(loaded.liveSourceCount, 2);
    expect(
      (await prefs.loadLastSubscriptionFetchAt())!.millisecondsSinceEpoch,
      at.millisecondsSinceEpoch,
    );
    expect((await prefs.loadChannelCatalog())!.channels.map((c) => c.name), [
      '湖南卫视',
      'CCTV-1',
    ]);

    final raw = (await SharedPreferences.getInstance()).getString(
      'channel_catalog_enc',
    );
    expect(raw, isNotNull);
    expect(raw!.startsWith('enc:v1:'), isTrue);
    expect(raw.contains('湖南卫视'), isFalse);
  });

  test('明文旧缓存视为无效，触发空目录', () async {
    SharedPreferences.setMockInitialValues({
      'channel_catalog_json': jsonishPlainCatalog(),
      'channel_catalog_enc': '{"channels":[]}',
    });
    prefs = PrefsService(
      crypto: LocalCacheCrypto(
        testKeyBytes: Uint8List.fromList(List<int>.generate(32, (i) => i + 1)),
      ),
    );
    expect(await prefs.loadChannelCatalog(), isNull);
    final sp = await SharedPreferences.getInstance();
    expect(sp.getString('channel_catalog_json'), isNull);
    expect(sp.getString('channel_catalog_enc'), isNull);
  });

  test('last_group / onboarding / 手势提示以密文落盘，并删掉旧明文键', () async {
    await prefs.saveLastChannel(
      const LiveChannel(id: '1', name: 'CCTV-1', url: 'http://a', group: '央视'),
    );
    await prefs.saveOnboardingDone();
    await prefs.saveGestureTipShown();

    expect(await prefs.loadLastGroup(), '央视');
    expect(await prefs.loadOnboardingDone(), isTrue);
    expect(await prefs.loadGestureTipShown(), isTrue);

    final sp = await SharedPreferences.getInstance();
    expect(sp.getString('last_group_enc')!.startsWith('enc:v1:'), isTrue);
    expect(sp.getString('onboarding_done_enc')!.startsWith('enc:v1:'), isTrue);
    expect(
      sp.getString('player_gesture_tip_shown_enc')!.startsWith('enc:v1:'),
      isTrue,
    );
    expect(sp.getString('last_group_enc')!.contains('央视'), isFalse);
    expect(sp.getString('last_group'), isNull);
    expect(sp.getBool('onboarding_done'), isNull);
    expect(sp.getBool('player_gesture_tip_shown'), isNull);
  });

  test('旧明文 last_group / onboarding / 手势提示会迁移后删除', () async {
    SharedPreferences.setMockInitialValues({
      'last_group': '卫视',
      'onboarding_done': true,
      'player_gesture_tip_shown': true,
    });
    prefs = PrefsService(
      crypto: LocalCacheCrypto(
        testKeyBytes: Uint8List.fromList(List<int>.generate(32, (i) => i + 1)),
      ),
    );

    expect(await prefs.loadLastGroup(), '卫视');
    expect(await prefs.loadOnboardingDone(), isTrue);
    expect(await prefs.loadGestureTipShown(), isTrue);

    final sp = await SharedPreferences.getInstance();
    expect(sp.getString('last_group'), isNull);
    expect(sp.getBool('onboarding_done'), isNull);
    expect(sp.getBool('player_gesture_tip_shown'), isNull);
    expect(sp.getString('last_group_enc')!.startsWith('enc:v1:'), isTrue);
    expect(sp.getString('onboarding_done_enc')!.startsWith('enc:v1:'), isTrue);
    expect(
      sp.getString('player_gesture_tip_shown_enc')!.startsWith('enc:v1:'),
      isTrue,
    );
    expect(sp.getString('last_group_enc')!.contains('卫视'), isFalse);
  });

  test('favorites / history 以密文落盘', () async {
    const channels = [
      LiveChannel(id: '1', name: '湖南卫视', url: 'http://b', group: '卫视'),
    ];
    await prefs.saveFavorites(channels);
    await prefs.saveHistory(channels);

    expect(await prefs.loadFavorites(), hasLength(1));
    expect(await prefs.loadHistory(), hasLength(1));

    final sp = await SharedPreferences.getInstance();
    expect(sp.getString('favorites_enc')!.startsWith('enc:v1:'), isTrue);
    expect(sp.getString('history_enc')!.startsWith('enc:v1:'), isTrue);
    expect(sp.getString('favorites_enc')!.contains('http://b'), isFalse);
  });

  test('needsSubscriptionAutoFetch 24h 策略', () {
    const catalog = PlaylistLoadResult(
      channels: [LiveChannel(id: '1', name: 'A', url: 'http://a')],
      groups: [],
      failedSources: [],
    );
    final now = DateTime.utc(2026, 5, 2, 12);

    expect(
      PrefsService.needsSubscriptionAutoFetch(
        catalog: null,
        lastFetchAt: now,
        now: now,
      ),
      isTrue,
    );
    expect(
      PrefsService.needsSubscriptionAutoFetch(
        catalog: catalog,
        lastFetchAt: null,
        now: now,
      ),
      isFalse,
    );
    expect(
      PrefsService.needsSubscriptionAutoFetch(
        catalog: catalog,
        lastFetchAt: now.subtract(const Duration(hours: 23)),
        now: now,
      ),
      isFalse,
    );
    expect(
      PrefsService.needsSubscriptionAutoFetch(
        catalog: catalog,
        lastFetchAt: now.subtract(const Duration(hours: 24)),
        now: now,
      ),
      isTrue,
    );
  });
}

String jsonishPlainCatalog() =>
    '{"channels":[{"id":"1","name":"X","url":"http://x"}],"groups":[]}';
