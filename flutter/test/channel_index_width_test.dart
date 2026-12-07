import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/models/live_models.dart';
import 'package:libretv_live/ui/widgets/channel_browser.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  List<LiveChannel> channelsOf(int count) {
    return [
      for (var i = 1; i <= count; i++)
        LiveChannel(
          id: '$i',
          name: '频道$i',
          url: 'http://example.com/$i',
          group: '测试',
        ),
    ];
  }

  Future<void> pumpFavorites(
    WidgetTester tester,
    List<LiveChannel> favorites, {
    TextScaler textScaler = TextScaler.noScaling,
  }) async {
    await tester.pumpWidget(
      MaterialApp(
        home: MediaQuery(
          data: MediaQueryData(textScaler: textScaler),
          child: Scaffold(
            body: ChannelBrowser(
              channels: favorites,
              groups: const ['测试'],
              favorites: favorites,
              history: const [],
              selectedUrl: null,
              initialMode: BrowseMode.favorites,
              onSelect: (_, _) {},
            ),
          ),
        ),
      ),
    );
    await tester.pump();
  }

  ScrollPosition listPosition(WidgetTester tester) {
    final scrollable = find.descendant(
      of: find.byType(ListView),
      matching: find.byType(Scrollable),
    );
    expect(scrollable, findsOneWidget);
    return tester.state<ScrollableState>(scrollable).position;
  }

  Future<void> jumpToIndex(WidgetTester tester, int index, int total) async {
    final position = listPosition(tester);
    final t = total <= 1 ? 0.0 : (index - 1) / (total - 1);
    position.jumpTo(position.maxScrollExtent * t);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 200));
  }

  Future<void> expectIndexSingleLine(WidgetTester tester, String label) async {
    final finder = find.byWidgetPredicate(
      (widget) =>
          widget is Text &&
          widget.data == label &&
          widget.maxLines == 1 &&
          widget.softWrap == false,
    );
    expect(finder, findsOneWidget);
    final paragraph = tester.renderObject<RenderParagraph>(finder);
    expect(paragraph.maxLines, 1);
    expect(paragraph.softWrap, isFalse);
    expect(paragraph.didExceedMaxLines, isFalse);
    final scaledFontSize = paragraph.textScaler.scale(
      paragraph.text.style!.fontSize!,
    );
    expect(paragraph.size.height, lessThan(scaledFontSize * 1.6));

    final box = tester.renderObject<RenderBox>(
      find.ancestor(of: finder, matching: find.byType(SizedBox)).first,
    );
    expect(paragraph.size.width, lessThanOrEqualTo(box.size.width + 0.5));
  }

  testWidgets('999 与 9999 的频道序号都保持单行', (tester) async {
    const total = 9999;
    await pumpFavorites(tester, channelsOf(total));

    expect(find.text('1'), findsOneWidget);
    await expectIndexSingleLine(tester, '1');

    await jumpToIndex(tester, 999, total);
    await expectIndexSingleLine(tester, '999');

    await jumpToIndex(tester, 9999, total);
    await expectIndexSingleLine(tester, '9999');
  });

  testWidgets('系统字体放大后 9999 仍不折行', (tester) async {
    const total = 9999;
    await pumpFavorites(
      tester,
      channelsOf(total),
      textScaler: const TextScaler.linear(1.3),
    );

    await jumpToIndex(tester, 9999, total);
    await expectIndexSingleLine(tester, '9999');
  });
}
