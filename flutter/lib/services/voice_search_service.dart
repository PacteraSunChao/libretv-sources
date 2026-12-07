import 'dart:io' show Platform;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:speech_to_text/speech_to_text.dart';

enum VoiceSearchState { idle, listening, error }

/// 适老语音搜台：优先中文 locale；Android 上结束/超时保留已识别文本。
class VoiceSearchService {
  final SpeechToText _speech = SpeechToText();

  VoiceSearchState state = VoiceSearchState.idle;
  String? errorMessage;
  bool _initialized = false;
  bool _available = false;
  String? _resolvedLocaleId;
  String _lastHeard = '';
  bool _emittedFinal = false;

  void Function(String text)? _onFinal;
  void Function()? _onStateChanged;
  void Function(String message)? _sessionErrorHandler;

  bool get isListening => state == VoiceSearchState.listening;
  bool get _isAndroid => !kIsWeb && Platform.isAndroid;

  /// 本轮已识别到的最新文本（含 partial），供 UI 在 stop/超时后采纳。
  String get lastHeard => _lastHeard;

  Future<bool> ensureReady() async {
    if (_initialized) return _available;
    try {
      _available = await _speech.initialize(
        onError: (e) {
          _handlePlatformError(e.errorMsg);
        },
        onStatus: (status) {
          _handleStatus(status);
        },
      );
      _initialized = true;
      if (_available) {
        _resolvedLocaleId = await _resolveChineseLocaleId();
      } else {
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

  /// 从系统已装语言里挑中文，避免写死 zh_CN 在国产机上失效。
  Future<String?> _resolveChineseLocaleId() async {
    try {
      final locales = await _speech.locales();
      if (locales.isEmpty) return null;

      String norm(String id) =>
          id.toLowerCase().replaceAll('-', '_').replaceAll(' ', '');

      const preferred = <String>[
        'zh_cn',
        'zh_hans_cn',
        'cmn_hans_cn',
        'zh_hans',
        'zh',
      ];
      for (final want in preferred) {
        for (final loc in locales) {
          final id = norm(loc.localeId);
          if (id == want || id.startsWith('${want}_')) {
            return loc.localeId;
          }
        }
      }

      for (final loc in locales) {
        final id = norm(loc.localeId);
        final name = loc.name.toLowerCase();
        if (id.startsWith('zh') ||
            id.contains('chinese') ||
            name.contains('中文') ||
            name.contains('chinese')) {
          return loc.localeId;
        }
      }
    } catch (_) {}
    return null;
  }

  void _handleStatus(String status) {
    if (status != 'done' && status != 'notListening') return;
    if (state != VoiceSearchState.listening) return;

    // Android 经常结束会话却不给 finalResult；把最后一次 partial 提成最终结果。
    if (!_emittedFinal && _lastHeard.trim().isNotEmpty) {
      _emittedFinal = true;
      _onFinal?.call(_lastHeard.trim());
    }
    state = VoiceSearchState.idle;
    _onStateChanged?.call();
  }

  void _handlePlatformError(String raw) {
    final lower = raw.toLowerCase();
    // 无匹配 / 超时：Android 上很常见，若已有识别内容则当成功结束，不清空。
    final soft =
        lower.contains('no_match') ||
        lower.contains('speech_timeout') ||
        lower.contains('timeout') ||
        lower.contains('network_timeout');
    if (soft) {
      if (!_emittedFinal && _lastHeard.trim().isNotEmpty) {
        _emittedFinal = true;
        _onFinal?.call(_lastHeard.trim());
      }
      state = VoiceSearchState.idle;
      _onStateChanged?.call();
      return;
    }

    final message = _mapError(raw);
    _setError(message);
    _sessionErrorHandler?.call(message);
  }

  Future<void> start({
    required void Function(String text) onPartial,
    required void Function(String text) onFinal,
    required void Function() onStateChanged,
    void Function(String message)? onError,
  }) async {
    errorMessage = null;
    _lastHeard = '';
    _emittedFinal = false;
    _onFinal = onFinal;
    _onStateChanged = onStateChanged;
    _sessionErrorHandler = (message) {
      onError?.call(message);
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
          _lastHeard = text;
          if (result.finalResult) {
            _emittedFinal = true;
            onFinal(text);
            state = VoiceSearchState.idle;
          } else {
            onPartial(text);
          }
          onStateChanged();
        },
        listenOptions: SpeechListenOptions(
          // null = 系统默认；有中文则用解析到的 localeId。
          localeId: _resolvedLocaleId,
          // 适老：多给一点说话时间；Android 静音超时仍由系统限制。
          listenFor: Duration(seconds: _isAndroid ? 20 : 12),
          pauseFor: Duration(seconds: _isAndroid ? 4 : 3),
          partialResults: true,
          // 避免 Android 瞬时错误把整轮会话 cancel 掉。
          cancelOnError: false,
          // 频道名是短词，confirmation 比 search 更稳。
          listenMode: ListenMode.confirmation,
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
    // stop 后部分机型不会立刻回调 status；主动提升 partial。
    if (!_emittedFinal && _lastHeard.trim().isNotEmpty) {
      _emittedFinal = true;
      _onFinal?.call(_lastHeard.trim());
    }
    if (state == VoiceSearchState.listening) {
      state = VoiceSearchState.idle;
    }
  }

  Future<void> cancel() async {
    try {
      await _speech.cancel();
    } catch (_) {}
    _lastHeard = '';
    _emittedFinal = false;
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
    if (lower.contains('network') && !lower.contains('timeout')) {
      return '语音识别需要网络，请检查网络后重试';
    }
    if (lower.contains('not available') || lower.contains('recognizer')) {
      return '当前设备不支持语音识别，请用手输入频道名';
    }
    return '语音识别出错，请重试或用手输入';
  }

  void dispose() {
    _sessionErrorHandler = null;
    _onFinal = null;
    _onStateChanged = null;
    _speech.cancel();
  }
}
