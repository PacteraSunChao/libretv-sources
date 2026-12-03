# LibreTV Android 客户端源码

本目录是可打包 APK 的 Android 工程（内置 Node 运行时 + LibreTV standalone）。

默认订阅本仓库根目录每日测活产物：

```text
https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json
```

## 构建

需要 JDK 17、Android SDK 34、Gradle 8.6。

```bash
cd android
./prepare-tools.sh   # 首次：准备工具链
./build-apk.sh       # 产出 dist/LibreTV-*-debug.apk
```

`KEEP_BUILTIN_SOURCES=1`（默认）会把 `assets/default-*.json` 打进 APK。

## 说明

- 包名：`com.libretv.client`
- 仅 arm64-v8a
- `jniLibs/` 与 `libretv-standalone.bin` 为构建期运行时，已随仓库提供
