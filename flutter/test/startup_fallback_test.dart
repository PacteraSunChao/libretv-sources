import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/models/live_models.dart';
import 'package:libretv_live/ui/home_page.dart';

void main() {
  const failed = LiveChannel(
    id: '2',
    name: 'CCTV-2',
    url: 'http://2',
    group: '央视',
  );
  const channels = [
    LiveChannel(id: '1', name: 'CCTV-1', url: 'http://1', group: '央视'),
    failed,
    LiveChannel(id: '3', name: '湖南卫视', url: 'http://3', group: '卫视'),
  ];

  test('启动频道失败时优先换同一分组的下一台', () {
    final next = startupFallbackChannel(failed: failed, channels: channels);
    expect(next?.url, 'http://1');
  });

  test('同组没有其他台时换到列表中的其他频道', () {
    const only = LiveChannel(
      id: '9',
      name: '广东卫视',
      url: 'http://9',
      group: '广东',
    );
    final next = startupFallbackChannel(
      failed: only,
      channels: [...channels, only],
    );
    expect(next?.url, 'http://1');
  });

  test('列表里没有可换的台时不自动换台', () {
    expect(
      startupFallbackChannel(failed: failed, channels: const [failed]),
      isNull,
    );
  });
}
