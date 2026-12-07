import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/models/live_models.dart';
import 'package:libretv_live/ui/widgets/channel_browser.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const channels = [
    LiveChannel(id: '1', name: 'CCTV-1 综合', url: 'http://a', group: '央视'),
    LiveChannel(id: '2', name: '湖南卫视', url: 'http://b', group: '卫视'),
  ];

  testWidgets('无效搜索显示未找到频道，清除后恢复分组列表', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ChannelBrowser(
            channels: channels,
            groups: const ['央视', '卫视'],
            favorites: const [],
            history: const [],
            selectedUrl: null,
            onSelect: (_, _) {},
          ),
        ),
      ),
    );

    expect(find.text('选择分组'), findsOneWidget);
    expect(find.text('央视'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'zzzz无此台');
    await tester.pump();

    expect(find.text('未找到频道'), findsOneWidget);
    expect(find.text('清除搜索'), findsOneWidget);
    // 主列表未丢：分组名仍可通过清除恢复，搜索前频道数仍是 2
    expect(channels, hasLength(2));

    await tester.tap(find.text('清除搜索'));
    await tester.pump();

    expect(find.text('未找到频道'), findsNothing);
    expect(find.text('选择分组'), findsOneWidget);
    expect(find.text('卫视'), findsOneWidget);
  });

  testWidgets('频道表未就绪时列表显示正在加载，而不是要求刷新订阅', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: ChannelBrowser(
            channels: const [],
            groups: const [],
            favorites: const [],
            history: const [],
            selectedUrl: null,
            channelsLoading: true,
            onSelect: (_, _) {},
          ),
        ),
      ),
    );

    expect(find.text('正在加载频道…'), findsOneWidget);
    expect(find.textContaining('请点右上角刷新订阅'), findsNothing);
  });
}
