# LibreTV 每日实测源

基于 [WDXwang/maccms-source-checker](https://github.com/WDXwang/maccms-source-checker) 改造：  
每天自动抓取社区上游候选源 → **实测可用性** → 只把可用源写入本仓库的 `a.json`，供 LibreTV 订阅。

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

- Workflow：**Daily Source Check**（唯一保留的 Actions）
- 时间：每天 UTC 00:30（约北京时间 08:30）
- 也可在 Actions 页面手动 **Run workflow**

产物：

| 文件 | 说明 |
|---|---|
| `a.json` | LibreTV SourceList（点播 + 直播） |
| `output/a.json` | 同上备份 |
| `output/tvbox.json` | TVBox 格式（可选） |
| `output/report.md` | 当日检测报告 |

## 本地运行

```bash
node sources/checker.mjs --timeout 12000
# 完整测活（更慢）：
node sources/checker.mjs --full --timeout 12000
```

上游列表：`sources/upstreams.json`（可自行增删）。

## 说明

本仓库只做接口可用性检测与列表整理，不存储、不代理任何影视内容。请合法合规使用。
