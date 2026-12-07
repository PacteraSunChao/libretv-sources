import 'package:flutter_test/flutter_test.dart';
import 'package:libretv_live/main.dart';
import 'package:libretv_live/ui/theme.dart';
import 'package:material_ui/material_ui.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('app boots to live shell', (tester) async {
    await tester.pumpWidget(const LibreTvLiveApp());
    expect(find.byType(MaterialApp), findsOneWidget);
    await tester.pump();
    expect(find.byType(Image), findsWidgets);
    expect(
      tester.widget<Scaffold>(find.byType(Scaffold)).backgroundColor,
      TvTheme.splashBg,
    );
  });
}
