#!/bin/sh
# 打包时用当前提交次数作为 build 号。Android versionCode 必须是整数，所以不用 commit hash。
set -e
ROOT="$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)"
COUNT="$(git -C "$ROOT" rev-list --count HEAD)"
case "$COUNT" in
  ''|*[!0-9]*)
    echo "无法读取提交号: $COUNT" >&2
    exit 1
    ;;
esac
printf '%s\n' "$COUNT"
