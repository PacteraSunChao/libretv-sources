/**
 * 已完成下载的应用内 Blob 仓库：
 * - 内存 Map：同会话内立刻可播；
 * - Cache Storage：SPA 内跳转 / 刷新后仍可取回（同源）。
 *
 * Cache key 必须用 http(s) URL：与分片缓存同理，自定义 path-only key
 * 在部分 WebView 上 put 会抛 scheme unsupported，静默失败后刷新即无法点播。
 */

const CACHE_NAME = 'libretv-completed-downloads-v1';
const COMPLETED_ORIGIN = 'https://dl.libretv.local';
const memoryUrls = new Map<string, string>();

function cacheKey(id: string): string {
  return `${COMPLETED_ORIGIN}/completed/${encodeURIComponent(id)}`;
}

export type PutCompletedBlobResult = {
  /** 同会话可播的 object URL（始终有） */
  url: string;
  /** Cache Storage 是否写入成功（刷新后仍可取回） */
  persisted: boolean;
};

export async function putCompletedBlob(id: string, blob: Blob): Promise<PutCompletedBlobResult> {
  const prev = memoryUrls.get(id);
  if (prev) URL.revokeObjectURL(prev);
  const url = URL.createObjectURL(blob);
  memoryUrls.set(id, url);
  let persisted = false;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(
      cacheKey(id),
      new Response(blob, {
        headers: { 'Content-Type': blob.type || 'video/mp4' },
      })
    );
    persisted = true;
  } catch {
    // Cache 配额不足等：保留内存 URL 供本会话播放，由调用方决定勿清分片、勿标已落盘
  }
  return { url, persisted };
}

export async function getCompletedPlayUrl(id: string): Promise<string | null> {
  const mem = memoryUrls.get(id);
  if (mem) return mem;
  try {
    const cache = await caches.open(CACHE_NAME);
    const res = await cache.match(cacheKey(id));
    if (!res) return null;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    memoryUrls.set(id, url);
    return url;
  } catch {
    return null;
  }
}

export async function removeCompletedBlob(id: string): Promise<void> {
  const mem = memoryUrls.get(id);
  if (mem) {
    URL.revokeObjectURL(mem);
    memoryUrls.delete(id);
  }
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.delete(cacheKey(id));
  } catch {
    /* ignore */
  }
}
