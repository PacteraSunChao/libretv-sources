import 'package:material_ui/material_ui.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/main.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('app boots to live shell', (tester) async {
    await tester.pumpWidget(const LibreTvLiveApp());
    expect(find.byType(MaterialApp), findsOneWidget);
    // 首帧可能是启动转圈，或已进入全屏播放壳
    await tester.pump();
    expect(
      find.byType(CircularProgressIndicator).evaluate().isNotEmpty ||
          find.textContaining('SunTV').evaluate().isNotEmpty ||
          find.textContaining('直播').evaluate().isNotEmpty ||
          find.textContaining('电视').evaluate().isNotEmpty,
      isTrue,
    );
  });
}
