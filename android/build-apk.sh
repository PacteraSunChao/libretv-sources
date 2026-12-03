#!/usr/bin/env bash
# 构建 LibreTV 安卓客户端 APK（debug 签名，可直接侧载）。
set -euo pipefail

ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TOOLS="${LIBRETV_TOOLS:-/tmp/libretv-apk-tools}"
SDK="${ANDROID_HOME:-/tmp/androidsdk}"

JAVA_HOME="$(ls -d "$TOOLS"/jdk-*/Contents/Home 2>/dev/null | head -1 || true)"
if [ -z "$JAVA_HOME" ] || [ ! -x "$JAVA_HOME/bin/java" ]; then
  echo "缺少 JDK 17，请先执行 ./prepare-tools.sh" >&2; exit 1
fi
if [ ! -f "$SDK/platforms/android-34/android.jar" ]; then
  echo "缺少 Android SDK 34，请先执行 ./prepare-tools.sh" >&2; exit 1
fi
if [ ! -x "$TOOLS/gradle-8.6/bin/gradle" ]; then
  echo "缺少 Gradle 8.6，请先执行 ./prepare-tools.sh" >&2; exit 1
fi

export JAVA_HOME ANDROID_HOME="$SDK"
export PATH="$JAVA_HOME/bin:$PATH"
printf 'sdk.dir=%s\n' "$SDK" > "$ROOT/local.properties"

# ---------------------------------------------------------------- 预置源策略
#
# 默认 KEEP_BUILTIN_SOURCES=1：把 assets 里的 default-*.json 打进 APK。
# 点播/直播源表应为空；只保留 DEFAULT_SUBSCRIPTIONS 订阅入口，
# 真正的源在首启同步订阅后才出现。设 KEEP_BUILTIN_SOURCES=0 则构建期移开这些资产。
SOURCE_ASSETS="libretv-settings.json sources.json default-sources.json default-live-sources.json default-subscriptions.json"
MOVED_ASSETS=""
restore_source_assets() {
  for f in $MOVED_ASSETS; do
    if [ -f "$ROOT/.oss-bak-$f" ]; then
      mv "$ROOT/.oss-bak-$f" "$ROOT/app/src/main/assets/$f" || true
    fi
  done
}
trap restore_source_assets EXIT INT TERM

if [ "${KEEP_BUILTIN_SOURCES:-1}" = "0" ]; then
  for f in $SOURCE_ASSETS; do
    if [ -f "$ROOT/app/src/main/assets/$f" ]; then
      mv "$ROOT/app/src/main/assets/$f" "$ROOT/.oss-bak-$f"
      MOVED_ASSETS="$MOVED_ASSETS $f"
      echo "[源] 构建期移开 ${f}（KEEP_BUILTIN_SOURCES=0）"
    fi
  done
  echo "[源] 开源版：APK 内不含任何预置源"
else
  echo "[源] 保留预置资产（KEEP_BUILTIN_SOURCES=1；点播/直播表应为空，仅订阅入口有内容）"
  for f in default-sources.json default-live-sources.json default-subscriptions.json; do
    if [ -f "$ROOT/app/src/main/assets/$f" ]; then
      echo "[源]   - $f"
    else
      echo "[源]   ! 缺少 $f" >&2
    fi
  done
fi

# 手机本地服务运行时：Node ELF + 官方 standalone 包（构建期下载，带缓存）
PY="${PY:-python3}"
NODE_LIB="$ROOT/app/src/main/jniLibs/arm64-v8a/libnode.so"
NODE_TAR="$ROOT/app/src/main/assets/libretv-standalone.bin"
if [ "${LIBRETV_NODE_REFRESH:-0}" = "1" ] || [ ! -f "$NODE_LIB" ] || [ ! -f "$NODE_TAR" ]; then
  echo "[Node] 准备手机本地服务运行时 ..."
  "$PY" "$ROOT/tools/prepare-node.py" || { echo "[Node] 运行时准备失败" >&2; exit 1; }
else
  echo "[Node] 运行时已缓存，跳过（LIBRETV_NODE_REFRESH=1 可强制刷新）"
fi

cd "$ROOT"
"$TOOLS/gradle-8.6/bin/gradle" assembleDebug --no-daemon --console=plain

APK="$ROOT/app/build/outputs/apk/debug/app-debug.apk"
if [ ! -f "$APK" ]; then
  echo "构建结束但未找到 APK：$APK" >&2; exit 1
fi
# 产物名带版本号：版本升了旧文件不会被覆盖，用户侧也不会装错包
# 注意：macOS BSD sed 不支持 \s，须用 POSIX [[:space:]]
VER="$(sed -n "s/^[[:space:]]*versionName[[:space:]]*'\([^']*\)'.*/\1/p" "$ROOT/app/build.gradle" | head -1)"
[ -n "$VER" ] || VER="unknown"
mkdir -p "$ROOT/dist"
OUT="$ROOT/dist/LibreTV-${VER}-debug.apk"
cp "$APK" "$OUT"
echo "=== 产物 ==="
ls -lh "$OUT"
shasum -a 256 "$OUT"
