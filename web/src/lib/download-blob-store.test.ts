import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCompletedPlayUrl, putCompletedBlob, removeCompletedBlob } from './download-blob-store';

afterEach(async () => {
  vi.unstubAllGlobals();
  try {
    await removeCompletedBlob('id-1');
  } catch {
    /* ignore */
  }
});

describe('download-blob-store', () => {
  it('Cache.put 使用 https://dl.libretv.local key（避免 WebView scheme 失败）', async () => {
    const putUrls: string[] = [];
    vi.stubGlobal('caches', {
      open: async () => ({
        put: async (req: RequestInfo, res: Response) => {
          const url = typeof req === 'string' ? req : req instanceof Request ? req.url : String(req);
          putUrls.push(url);
          void res;
        },
        match: async () => undefined,
        delete: async () => true,
      }),
    });
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:completed-1'),
      revokeObjectURL: vi.fn(),
    });

    const result = await putCompletedBlob(
      'id-1',
      new Blob([new Uint8Array([9])], { type: 'video/mp4' })
    );
    expect(putUrls).toEqual(['https://dl.libretv.local/completed/id-1']);
    expect(result.persisted).toBe(true);
    expect(result.url).toBe('blob:completed-1');
  });

  it('Cache.put 失败时仍返回内存 URL，但 persisted=false', async () => {
    vi.stubGlobal('caches', {
      open: async () => ({
        put: async () => {
          throw new DOMException('Quota exceeded', 'QuotaExceededError');
        },
        match: async () => undefined,
        delete: async () => true,
      }),
    });
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mem-only'),
      revokeObjectURL: vi.fn(),
    });

    const result = await putCompletedBlob(
      'id-1',
      new Blob([new Uint8Array([1])], { type: 'video/mp4' })
    );
    expect(result.url).toBe('blob:mem-only');
    expect(result.persisted).toBe(false);
  });

  it('内存未命中时从 Cache 重建 objectURL', async () => {
    const body = new Uint8Array([1, 2, 3]);
    vi.stubGlobal('caches', {
      open: async () => ({
        put: async () => {},
        match: async () =>
          new Response(body, { headers: { 'Content-Type': 'video/mp4' } }),
        delete: async () => true,
      }),
    });
    const createObjectURL = vi.fn(() => 'blob:from-cache');
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL: vi.fn(),
    });

    // 不先 put 到内存：直接 get（模拟新会话仅 Cache 有数据）
    const url = await getCompletedPlayUrl('id-1');
    expect(url).toBe('blob:from-cache');
    expect(createObjectURL).toHaveBeenCalledTimes(1);
  });
});
