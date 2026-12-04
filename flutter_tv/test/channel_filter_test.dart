import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/models/live_models.dart';
import 'package:libretv_live/ui/widgets/channel_filter.dart';

void main() {
  const channels = [
    LiveChannel(id: '1', name: 'CCTV-1 综合', url: 'http://a', group: '央视'),
    LiveChannel(id: '2', name: '湖南卫视', url: 'http://b', group: '卫视'),
    LiveChannel(id: '3', name: '浙江卫视', url: 'http://c', group: '卫视'),
  ];

  test('filterChannels 不修改主列表', () {
    final master = List<LiveChannel>.of(channels);
    final filtered = filterChannels(master, query: '不存在的频道名zzz');
    expect(filtered, isEmpty);
    expect(master, hasLength(3));
    expect(identical(filtered, master), isFalse);
  });

  test('空查询 + 分组限制返回该组副本', () {
    final filtered = filterChannels(
      channels,
      restrictToGroup: true,
      group: '卫视',
    );
    expect(filtered.map((c) => c.name), ['湖南卫视', '浙江卫视']);
    expect(channels, hasLength(3));
  });

  test('无匹配时返回空视图，主列表仍完整', () {
    final filtered = filterChannels(channels, query: 'garbage');
    expect(filtered, isEmpty);
    expect(channels.map((c) => c.name).toList(), [
      'CCTV-1 综合',
      '湖南卫视',
      '浙江卫视',
    ]);
  });

  test('按名称匹配（跨分组）', () {
    final filtered = filterChannels(channels, query: '卫视');
    expect(filtered.map((c) => c.name), ['湖南卫视', '浙江卫视']);
  });
}
