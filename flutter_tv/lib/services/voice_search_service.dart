import 'package:speech_to_text/speech_to_text.dart';

enum VoiceSearchState { idle, listening, error }

/// 适老语音搜台：zh_CN，模拟器不可用时优雅降级。
class VoiceSearchService {
  final SpeechToText _speech = SpeechToText();

  VoiceSearchState state = VoiceSearchState.idle;
  String? errorMessage;
  bool _initialized = false;
  bool _available = false;
  void Function(String message)? _sessionErrorHandler;

  bool get isListening => state == VoiceSearchState.listening;

  Future<bool> ensureReady() async {
    if (_initialized) return _available;
    try {
      _available = await _speech.initialize(
        onError: (e) {
          _setError(_mapError(e.errorMsg));
          _sessionErrorHandler?.call(errorMessage!);
        },
        onStatus: (status) {
          if (status == 'done' || status == 'notListening') {
            if (state == VoiceSearchState.listening) {
              state = VoiceSearchState.idle;
            }
          }
        },
      );
      _initialized = true;
      if (!_available) {
        _setError('当前设备不支持语音识别，请用手输入频道名');
      }
      return _available;
    } catch (_) {
      _initialized = true;
      _available = false;
      _setError('当前设备不支持语音识别，请用手输入频道名');
      return false;
    }
  }

  Future<void> start({
    required void Function(String text) onPartial,
    required void Function(String text) onFinal,
    required void Function() onStateChanged,
    void Function(String message)? onError,
  }) async {
    errorMessage = null;
    _sessionErrorHandler = (message) {
      onError?.call(message);
      // 提示后立刻回到 idle，避免麦克风图标一直保持红色。
      clearError();
      onStateChanged();
    };

    final ok = await ensureReady();
    onStateChanged();
    if (!ok) {
      final msg = errorMessage ?? '当前设备不支持语音识别，请用手输入频道名';
      onError?.call(msg);
      clearError();
      onStateChanged();
      return;
    }

    if (_speech.isListening) {
      await _speech.stop();
    }

    state = VoiceSearchState.listening;
    onStateChanged();

    try {
      await _speech.listen(
        onResult: (result) {
          final text = result.recognizedWords.trim();
          if (text.isEmpty) return;
          if (result.finalResult) {
            onFinal(text);
            state = VoiceSearchState.idle;
          } else {
            onPartial(text);
          }
          onStateChanged();
        },
        listenOptions: SpeechListenOptions(
          localeId: 'zh_CN',
          listenFor: const Duration(seconds: 12),
          pauseFor: const Duration(seconds: 3),
          partialResults: true,
          cancelOnError: true,
          listenMode: ListenMode.search,
        ),
      );
    } catch (_) {
      _setError('语音识别失败，请重试或用手输入');
      onError?.call(errorMessage!);
      clearError();
      onStateChanged();
    }
  }

  Future<void> stop() async {
    try {
      await _speech.stop();
    } catch (_) {}
    if (state == VoiceSearchState.listening) {
      state = VoiceSearchState.idle;
    }
  }

  Future<void> cancel() async {
    try {
      await _speech.cancel();
    } catch (_) {}
    state = VoiceSearchState.idle;
  }

  void clearError() {
    if (state == VoiceSearchState.error) {
      state = VoiceSearchState.idle;
      errorMessage = null;
    }
  }

  void _setError(String message) {
    state = VoiceSearchState.error;
    errorMessage = message;
  }

  String _mapError(String raw) {
    final lower = raw.toLowerCase();
    if (lower.contains('permission') ||
        lower.contains('denied') ||
        lower.contains('not authorized') ||
        lower.contains('authorize')) {
      return '需要麦克风权限才能语音搜台，请在系统设置中开启';
    }
    if (lower.contains('network')) {
      return '语音识别需要网络，请检查网络后重试';
    }
    if (lower.contains('not available') || lower.contains('recognizer')) {
      return '当前设备不支持语音识别，请用手输入频道名';
    }
    return '语音识别出错，请重试或用手输入';
  }

  void dispose() {
    _sessionErrorHandler = null;
    _speech.cancel();
  }
}
