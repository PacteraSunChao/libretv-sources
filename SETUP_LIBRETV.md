# 维护说明

## 打开 Actions 写权限

Settings → Actions → General → Workflow permissions → **Read and write** → Save

## 手动跑一次

Actions → **Daily Source Check** → Run workflow

## 增删上游

编辑 `sources/upstreams.json` 后提交即可：

- `upstreams`：点播候选（`tvbox_sites` / `maccms_list` / `libretv_list`）
- `liveUpstreams`：直播 m3u/txt
