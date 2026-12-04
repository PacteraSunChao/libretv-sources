import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';
import 'package:media_kit/media_kit.dart';

import 'models/live_models.dart';
import 'services/prefs_service.dart';
import 'ui/home_page.dart';
import 'ui/onboarding_page.dart';
import 'ui/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  MediaKit.ensureInitialized();
  // 允许任意方向观看（竖屏/横屏）。
  if (!kIsWeb) {
    await SystemChrome.setPreferredOrientations(const [
      DeviceOrientation.portraitUp,
      DeviceOrientation.portraitDown,
      DeviceOrientation.landscapeLeft,
      DeviceOrientation.landscapeRight,
    ]);
  }
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  runApp(const LibreTvLiveApp());
}

class LibreTvLiveApp extends StatelessWidget {
  const LibreTvLiveApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SunTV',
      debugShowCheckedModeBanner: false,
      theme: TvTheme.dark(),
      home: const LaunchGate(),
    );
  }
}

/// 首帧根据 prefs 决定进引导页或主播放页；已完成引导则跳过。
class LaunchGate extends StatefulWidget {
  const LaunchGate({super.key});

  @override
  State<LaunchGate> createState() => _LaunchGateState();
}

class _LaunchGateState extends State<LaunchGate> {
  final _prefs = PrefsService();

  bool? _onboardingDone;
  PlaylistLoadResult? _seed;

  @override
  void initState() {
    super.initState();
    _resolve();
  }

  Future<void> _resolve() async {
    final done = await _prefs.loadOnboardingDone();
    if (!mounted) return;
    setState(() => _onboardingDone = done);
  }

  void _onOnboardingCompleted(PlaylistLoadResult result) {
    setState(() {
      _seed = result;
      _onboardingDone = true;
    });
  }

  @override
  Widget build(BuildContext context) {
    final done = _onboardingDone;
    if (done == null) {
      // 与原生启动图一致：黑底 + 居中 Logo，避免白闪/转圈。
      return const Scaffold(
        backgroundColor: Colors.black,
        body: Center(
          child: FractionallySizedBox(
            widthFactor: 0.28,
            child: AspectRatio(
              aspectRatio: 1,
              child: Image(
                image: AssetImage('assets/branding/suntv-logo.png'),
                fit: BoxFit.contain,
              ),
            ),
          ),
        ),
      );
    }

    if (!done) {
      return OnboardingPage(onCompleted: _onOnboardingCompleted);
    }

    return HomePage(initialResult: _seed);
  }
}
