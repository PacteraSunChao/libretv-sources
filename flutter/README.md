# SunTV（Flutter Pad 直播）

Pad 优先的 Flutter 直播客户端（包名 `org.sun.tv.live`），UX 参考 [OwnTV](https://github.com/ahXN00/OwnTV) 的「播放器优先」思路：**打开即播、频道侧栏、手势换台**。只保留电视直播；播放源与 Android / Web LibreTV **共用同一订阅**。

订阅地址（写死，无需登录 / 配置向导）：

`https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json`

本目录是独立 App，**不会**改动 `android/` 或 `web/` LibreTV。

## 打开即播流程

1. 启动 → 沉浸全屏播放器
2. 若有上次频道 → **立刻开播**（不自动拉订阅）
3. 若无上次频道 / 空缓存 → 首次拉取订阅（load，非「刷新」）；任一直播源解析出频道后 → **马上播第一个**
4. 点按显示 / 隐藏控件；点「频道」或 ← 打开列表面板；上下滑 / ↑↓ 换台
5. **右上角刷新按钮** 才是「刷新订阅」的唯一途径（无设置页 / 无长按刷新）

## OwnTV 启发（自实现，未复制资源）

| 模式 | 本应用 |
|------|--------|
| Player-first / Last channel 启动 | 全屏播放器首页，记住上次频道 |
| Left → 频道列表玻璃侧栏 | 平板（最短边 ≥600）：左侧滑入频道面板 |
| CH± / Up-Down 换台 | 上下滑、方向键、控件按钮 |
| OK 显隐控件 | 轻触画面 |
| 远端优先、少步骤 | 无登录、无源配置、无 VOD/Xtream |

刻意不做：VOD、Xtream/Stalker、复杂 EPG、多源配置向导。

## 环境

- Flutter 3.22+ / Dart 3（已在 3.50 验证）
- Android SDK（APK）或 Xcode（iOS）
- 依赖 media_kit 播放 HLS / 常见直播流

## 运行（Pad / 模拟器）

```bash
cd flutter
flutter pub get
flutter devices
# 平板或横屏模拟器
flutter run -d <deviceId>
```

覆盖订阅（可选）：

```bash
flutter run --dart-define=SUBSCRIPTION_URL=https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json
```

配置入口：`lib/config.dart`。

### Pad 建议

- 横屏使用体验最佳（侧栏 + 大画面）
- 手机竖屏：全屏播放 + 上滑/点菜单打开底部频道抽屉
- 操作：轻触显隐 · 上下滑换台 · 长按收藏 · 右上角刷新订阅

## 订阅格式

LibreTV-SourceList JSON，只用 `liveSources`：

```json
{
  "name": "LibreTV 源列表",
  "liveSources": [
    { "name": "聚合直播", "url": "https://example.com/list.m3u" }
  ]
}
```

每个 URL 再解析为 M3U（`#EXTINF` / `group-title`）或 DIY TXT（`分组,#genre#` + `频道,url`）。

## 功能

- 打开即播；分组筛选 + 轻量搜索
- media_kit 直播；控件自动隐藏
- Pad 侧栏 / Phone 底部抽屉选台
- 右上角刷新订阅；长按切换收藏；本地记住上次频道

## 打包

Android 和 iOS 都用 Fastlane：

```bash
cd flutter
fastlane android apk
fastlane ios release
```

打包时会读取当前 Git 提交次数，写入 APK 的 `versionCode` 和 iOS 的 `CFBundleVersion`。版本名仍用 `pubspec.yaml` 里的 `1.0.0`。

产物：

- APK：`build/app/outputs/flutter-apk/app-release.apk`
- IPA：`build/ios/ipa/*.ipa`

iOS 需要本机 Xcode 已登录可用于 `org.sun.tv.live` 的 Apple 开发者账号。

## 测试

```bash
flutter test
```
