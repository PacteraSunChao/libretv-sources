#!/usr/bin/env bash
# 构建 web/（LibreTV 改造版）standalone，并写入 android assets。
set -euo pipefail
ROOT="$(cd -P "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB="$ROOT/web"
ASSETS="$ROOT/android/app/src/main/assets"
OUT_BIN="$ASSETS/libretv-standalone.bin"

if [ ! -f "$WEB/package.json" ]; then
  echo "缺少 web/ 工程" >&2
  exit 1
fi

cd "$WEB"
if [ ! -d node_modules ]; then
  npm ci
fi

export DOCKER_BUILD=1
npm run build

STAGE="$WEB/.next/standalone"
if [ ! -f "$STAGE/server.js" ]; then
  NESTED="$(find "$STAGE" -maxdepth 8 -type f -name server.js ! -path '*/node_modules/*' | head -1 || true)"
  if [ -n "$NESTED" ]; then
    STAGE="$(cd "$(dirname "$NESTED")" && pwd)"
  fi
fi
if [ ! -f "$STAGE/server.js" ]; then
  echo "standalone 产物缺失：$WEB/.next/standalone/server.js" >&2
  exit 1
fi

mkdir -p "$STAGE/.next"
rm -rf "$STAGE/.next/static"
cp -R "$WEB/.next/static" "$STAGE/.next/static"
rm -rf "$STAGE/public"
cp -R "$WEB/public" "$STAGE/public"

TMP="$(mktemp -t libretv-standalone.XXXXXX.tar.gz)"
tar -C "$STAGE" -czf "$TMP" .
mkdir -p "$ASSETS"
cp -f "$TMP" "$OUT_BIN"
rm -f "$TMP"

if [ -f "$ASSETS/node-runtime.json" ]; then
  python3 - <<PY
import hashlib, json
from pathlib import Path
p = Path("$ASSETS")
standalone = (p / "libretv-standalone.bin").read_bytes()
sha = hashlib.sha256(standalone).hexdigest()
meta_path = p / "node-runtime.json"
meta = json.loads(meta_path.read_text(encoding="utf-8"))
meta["runtimeSha256"] = sha
meta["note"] = "built from web/ via scripts/build-web-to-android.sh"
meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print("runtimeSha256", sha[:16], "size", len(standalone))
PY
fi

echo "=== 已写入 $OUT_BIN ==="
ls -lh "$OUT_BIN"
