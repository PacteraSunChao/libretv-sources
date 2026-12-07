import 'dart:convert';
import 'dart:typed_data';

import 'package:encrypt/encrypt.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// 本地频道缓存的静态加密。提高随手导出 SharedPreferences / 备份的门槛；
/// 越狱或 root 设备仍可能取出密钥，不能当作 DRM。
class LocalCacheCrypto {
  LocalCacheCrypto({FlutterSecureStorage? secureStorage, this._testKeyBytes})
    : _secureStorage =
          secureStorage ??
          const FlutterSecureStorage(
            aOptions: AndroidOptions(),
            iOptions: IOSOptions(
              accessibility: KeychainAccessibility.first_unlock_this_device,
            ),
          );

  static const _secureKeyName = 'libretv_local_cache_aes256';
  static const _blobPrefix = 'enc:v1:';

  final FlutterSecureStorage _secureStorage;
  final Uint8List? _testKeyBytes;

  Key? _cachedKey;
  Encrypter? _encrypter;

  Future<Key> _key() async {
    final cached = _cachedKey;
    if (cached != null) return cached;

    final test = _testKeyBytes;
    if (test != null) {
      if (test.length != 32) {
        throw StateError('test AES key must be 32 bytes');
      }
      return _cachedKey = Key(test);
    }

    final existing = await _secureStorage.read(key: _secureKeyName);
    if (existing != null && existing.isNotEmpty) {
      final bytes = base64Decode(existing);
      if (bytes.length == 32) {
        return _cachedKey = Key(bytes);
      }
    }

    final generated = Key.fromSecureRandom(32);
    await _secureStorage.write(
      key: _secureKeyName,
      value: base64Encode(generated.bytes),
    );
    return _cachedKey = generated;
  }

  Future<Encrypter> _aes() async {
    final ready = _encrypter;
    if (ready != null) return ready;
    final key = await _key();
    return _encrypter = Encrypter(AES(key, mode: AESMode.gcm, padding: null));
  }

  /// 把 UTF-8 明文封成 prefs 可存的密文。
  Future<String> seal(String plaintext) async {
    final encrypter = await _aes();
    final iv = IV.fromSecureRandom(12);
    final encrypted = encrypter.encrypt(plaintext, iv: iv);
    return '$_blobPrefix${iv.base64}:${encrypted.base64}';
  }

  /// 解密失败返回 null，调用方按空缓存处理。
  Future<String?> open(String blob) async {
    if (!blob.startsWith(_blobPrefix)) return null;
    final body = blob.substring(_blobPrefix.length);
    final sep = body.indexOf(':');
    if (sep <= 0 || sep >= body.length - 1) return null;
    try {
      final iv = IV.fromBase64(body.substring(0, sep));
      final cipher = Encrypted.fromBase64(body.substring(sep + 1));
      final encrypter = await _aes();
      return encrypter.decrypt(cipher, iv: iv);
    } catch (_) {
      return null;
    }
  }

  bool looksEncrypted(String raw) => raw.startsWith(_blobPrefix);
}
