# LibreTV 每日实测源

每天自动抓取社区上游候选源 → **实测可用性** → 写入本仓库 `a.json`，供 LibreTV 订阅。  
同时提供 Android APK 源码（`android/`）。

## 订阅地址（只用这一条）

```text
https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json
```

备用：

```text
https://gh-proxy.com/https://raw.githubusercontent.com/PacteraSunChao/libretv-sources/main/a.json
https://ghfast.top/https://raw.githubusercontent.com/PacteraSunChao/libretv-sources/main/a.json
```

在 LibreTV：**设置 → 源管理 → 数据源订阅** 粘贴上述地址。

## 自动更新

- Workflow：**Daily Source Check**（唯一 Actions）
- 每天**北京时间 00:00**（UTC 16:00），也可手动 Run workflow

| 文件 | 说明 |
|---|---|
| `a.json` | LibreTV SourceList（点播 + 直播） |
| `output/` | 检测报告与备份产物 |
| `android/` | 可打包 APK 的客户端源码 |

## Android APK

见 [`android/README.md`](android/README.md)。默认只订阅本仓库的 `a.json`。

```bash
cd android && ./prepare-tools.sh && ./build-apk.sh
```

## 本地测活

```bash
node sources/checker.mjs --timeout 12000
node sources/checker.mjs --full --timeout 12000
```

上游：`sources/upstreams.json`。

## 说明

本仓库只做接口可用性检测与列表整理，不存储、不代理任何影视内容。请合法合规使用。
