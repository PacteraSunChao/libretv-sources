# LibreTV Android 客户端源码

本目录是可打包 APK 的 Android 工程（内置 Node 运行时 + LibreTV standalone）。

壳层为**全屏 WebView**：日志 / 设置 / 沉浸等原生面板已移除，UI 由 `../web` 影视化前端提供。

默认订阅本仓库根目录每日测活产物（静默同步）：

```text
https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json
```

`assets/default-sources.json` 与 `assets/default-live-sources.json` 均为空数组：
拉取订阅成功前，应用内没有任何内置点播/直播源。首启靠 `DEFAULT_SUBSCRIPTIONS` 拉 `a.json` 后才出现源。

## 构建

需要 JDK 17、Android SDK 34、Gradle 8.6。

```bash
# 可选：改完 web/ 后重打 standalone 进 assets
../scripts/build-web-to-android.sh

cd android
./prepare-tools.sh   # 首次：准备工具链
./build-apk.sh       # 产出 dist/LibreTV-*-debug.apk
```

`KEEP_BUILTIN_SOURCES=1`（默认）会把 `assets/default-*.json` 打进 APK（点播/直播表为空，仅保留订阅入口）。

## 说明

- 包名：`com.libretv.client`
- 仅 arm64-v8a
- Phone + Pad 响应式；配色为深色影院风（琥珀金强调）
- `jniLibs/` 与 `libretv-standalone.bin` 为构建期运行时，已随仓库提供
