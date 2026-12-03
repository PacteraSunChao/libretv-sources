# 方案 B：每日自动测活 → 生成 LibreTV 订阅 `a.json`

本仓库基于 [WDXwang/maccms-source-checker](https://github.com/WDXwang/maccms-source-checker) 改造：

- 每天自动抓取多个上游候选源
- **实测**点播（`?ac=list` / 搜索 / 播放地址 / m3u8）与直播
- 只把可用源写入：
  - **`a.json`**（仓库根目录，LibreTV SourceList）
  - `output/a.json`（同内容备份）
  - `output/tvbox.json`（TVBox 格式，可选）

## 1. 推到你自己的 GitHub

在本机目录 `/Users/gientech/Desktop/maccms-source-checker` 执行：

```bash
# 方式 A：推到已有仓库 PacteraSunChao/libretv-sources（会覆盖该仓库内容，先确认）
git remote remove origin 2>/dev/null || true
git remote add origin https://github.com/PacteraSunChao/libretv-sources.git
git branch -M main
git add -A
git commit -m "feat: 方案B 每日测活并输出 LibreTV a.json"
git push -u origin main --force   # 若仓库已有内容且你确定要替换才用 --force

# 方式 B：新建专用仓库，例如 libretv-source-checker
# 在 GitHub 新建空仓库后：
# git remote add origin https://github.com/PacteraSunChao/libretv-source-checker.git
# git push -u origin main
```

## 2. 打开 GitHub Actions

1. 打开仓库 → **Settings → Actions → General**
2. 允许 Actions 读写（Workflow permissions → Read and write）
3. 打开 **Actions** 页 → 选 **Daily Source Check** → **Run workflow**
4. 跑完后根目录应出现/更新 `a.json`

定时：每天 UTC 00:30（北京时间约 08:30）自动跑。

## 3. LibreTV / APK 订阅地址（只用这一条）

把 `YOUR` 换成你的用户名/仓库名：

```text
https://cdn.jsdelivr.net/gh/YOUR/REPO@main/a.json
https://gh-proxy.com/https://raw.githubusercontent.com/YOUR/REPO/main/a.json
https://ghfast.top/https://raw.githubusercontent.com/YOUR/REPO/main/a.json
```

推荐优先 **jsDelivr** 或 **gh-proxy**（手机访问 raw 常失败）。

## 4. 本地先试跑（可选）

```bash
cd /Users/gientech/Desktop/maccms-source-checker
node sources/checker.mjs --timeout 12000
# 完整测活（更慢）：
# node sources/checker.mjs --full --timeout 12000
ls -lh a.json output/a.json output/report.md
```

## 5. 增删上游

编辑 `sources/upstreams.json`：

- `upstreams`：点播候选（`tvbox_sites` / `maccms_list` / `libretv_list`）
- `liveUpstreams`：直播 m3u/txt

改完 push 后，第二天（或手动 Run workflow）生效。

## 说明

- 全部失效时 workflow 会以非 0 退出码结束（便于发现问题）
- 输出仅做可用性检测，不含影视内容；请合法合规使用
