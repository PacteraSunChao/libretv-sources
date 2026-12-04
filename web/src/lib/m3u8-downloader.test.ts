import { afterEach, describe, expect, it, vi } from 'vitest';
import { decryptSegment, PauseResumeController, runDownloadJob, type DownloadJobOptions, type DownloadProgress } from './m3u8-downloader';
import { parseM3u8Playlist } from './m3u8-parse';

const KEY = crypto.getRandomValues(new Uint8Array(16));
const asBuf = (v: Uint8Array): BufferSource => v.buffer as ArrayBuffer;
const PLAINTEXT = crypto.getRandomValues(new Uint8Array(188 * 3));

async function encryptForIv(plaintext: BufferSource, iv: Uint8Array): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey('raw', asBuf(KEY), 'AES-CBC', false, ['encrypt']);
  return crypto.subtle.encrypt({ name: 'AES-CBC', iv: asBuf(iv) }, cryptoKey, plaintext);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('decryptSegment', () => {
  it('显式 IV：密文往返还原明文', async () => {
    const cipher = await encryptForIv(PLAINTEXT, new Uint8Array(16).fill(0xab));
    const out = await decryptSegment(cipher, asBuf(KEY), 'ab'.repeat(16), 0, 0);
    expect(new Uint8Array(out)).toEqual(PLAINTEXT);
  });

  it('无 IV 属性：IV = mediaSequence + 分片序号（16 字节大端），逐分片递增', async () => {
    // 分片 0（媒体序列号 5 → IV=5）与分片 1（IV=6）用各自正确的 IV 加密
    const ivOf = (seq: number) => {
      const iv = new Uint8Array(16);
      iv[15] = seq;
      return iv;
    };
    const cipher0 = await encryptForIv(PLAINTEXT, ivOf(5));
    const cipher1 = await encryptForIv(PLAINTEXT, ivOf(6));

    const out0 = await decryptSegment(cipher0, asBuf(KEY), undefined, 5, 0);
    expect(new Uint8Array(out0)).toEqual(PLAINTEXT);
    const out1 = await decryptSegment(cipher1, asBuf(KEY), undefined, 5, 1);
    expect(new Uint8Array(out1)).toEqual(PLAINTEXT);
  });

  it('回归：旧实现恒用零向量 IV——对非零序列号分片解密必然失败', async () => {
    // 分片按正确 IV=6 加密；旧实现对无 IV 属性的 KEY 恒用零向量 → 解不出明文
    const cipher = await encryptForIv(PLAINTEXT, ivOf6());
    const zeroIv = '00'.repeat(16);
    const out = await decryptSegment(cipher, asBuf(KEY), zeroIv, 5, 1).catch(
      () => new ArrayBuffer(0)
    );
    const same =
      out.byteLength === PLAINTEXT.byteLength &&
      new Uint8Array(out).every((b, i) => b === PLAINTEXT[i]);
    expect(same).toBe(false);
  });
});

function ivOf6(): Uint8Array {
  const iv = new Uint8Array(16);
  iv[15] = 6;
  return iv;
}

describe('parseM3u8Playlist · mediaSequence 与 AES URI 绝对化', () => {
  it('解析 EXT-X-MEDIA-SEQUENCE，AES key 相对地址转绝对', async () => {
    const playlist = [
      '#EXTM3U',
      '#EXT-X-MEDIA-SEQUENCE:15',
      '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      '#EXTINF:4,',
      'seg0.ts',
      '#EXTINF:4,',
      'seg1.ts',
    ].join('\n');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(playlist, { status: 200 }))
    );

    const parsed = await parseM3u8Playlist('https://cdn.example.com/live/index.m3u8');
    expect(parsed.mediaSequence).toBe(15);
    expect(parsed.aesConf?.uri).toBe('https://cdn.example.com/live/key.bin');
    expect(parsed.segments).toHaveLength(2);
    expect(parsed.segments[0].url).toBe('https://cdn.example.com/live/seg0.ts');
  });

  it('缺省 MEDIA-SEQUENCE 时为 0', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('#EXTM3U\n#EXTINF:4,\nseg.ts', { status: 200 }))
    );
    const parsed = await parseM3u8Playlist('https://cdn.example.com/a.m3u8');
    expect(parsed.mediaSequence).toBe(0);
  });
});

const PLAYLIST = [
  '#EXTM3U',
  '#EXT-X-VERSION:3',
  '#EXT-X-TARGETDURATION:6',
  '#EXT-X-PLAYLIST-TYPE:VOD',
  '#EXTINF:4,',
  's0.ts',
  '#EXTINF:4,',
  's1.ts',
  '#EXTINF:4,',
  's2.ts',
  '#EXT-X-ENDLIST',
].join('\n');

type ChunkStore = Map<string, { body: ArrayBuffer; headers: [string, string][] }>;

/** 极简 Cache Storage 替身：只实现 runDownloadJob 用到的 match/put/keys/delete（保留 headers，供跳过标记） */
function stubCaches(
  onPut?: () => Promise<void>,
  opts?: { stripCustomHeaders?: boolean }
): ChunkStore {
  const store: ChunkStore = new Map();
  const cache = {
    match: async (req: Request) => {
      const hit = store.get(req.url);
      return hit
        ? new Response(hit.body.slice(0), { headers: hit.headers })
        : undefined;
    },
    put: async (req: Request, res: Response) => {
      if (onPut) {
        await onPut();
        return;
      }
      let headers = [...res.headers.entries()];
      // 模拟部分安卓 WebView：Cache.put 后自定义头丢失
      if (opts?.stripCustomHeaders) {
        headers = headers.filter(
          ([k]) => !/^x-/i.test(k) && k.toLowerCase() !== 'content-type'
        );
      }
      store.set(req.url, {
        body: await res.arrayBuffer(),
        headers,
      });
    },
    keys: async () => [...store.keys()].map((u) => new Request(u)),
    delete: async (req: Request) => store.delete(req.url),
  };
  vi.stubGlobal('caches', { open: async () => cache });
  return store;
}

function seedChunk(store: ChunkStore, taskId: string, index: number, bytes: Uint8Array): void {
  const url = `https://dl.libretv.local/${encodeURIComponent(taskId)}/${index}`;
  store.set(url, {
    body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    headers: [['content-type', 'video/mp2t']],
  });
}

function jobOptions(overrides: Partial<DownloadJobOptions> = {}): DownloadJobOptions {
  return {
    taskId: 'task-1',
    url: 'https://cdn.example.com/index.m3u8',
    title: '测试剧集',
    format: 'TS',
    concurrency: 1,
    signal: new AbortController().signal,
    pause: new PauseResumeController(),
    onProgress: () => {},
    target: { kind: 'memory', filename: 't.mp4', write: async () => {}, close: async () => {}, abort: async () => {}, savedUrl: () => null },
    ...overrides,
  };
}

describe('runDownloadJob · 源站缺片与存储错误', () => {
  it('分片 404 跳过坏片：不重试该片，其余分片继续下完', async () => {
    stubCaches();
    const calls: string[] = [];
    const progress: DownloadProgress[] = [];
    const written: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        if (url.endsWith('s1.ts')) return new Response('', { status: 404 });
        return new Response(new Uint8Array([0x47, 0x40, 0x11, 0x10]), { status: 200 });
      })
    );

    await runDownloadJob(
      jobOptions({
        onProgress: (p) => progress.push(p),
        target: {
          kind: 'memory',
          filename: 't.ts',
          write: async (chunk) => {
            written.push(chunk.byteLength);
          },
          close: async () => {},
          abort: async () => {},
          savedUrl: () => null,
        },
      })
    );

    // 不重试坏片；三片都请求过（中间一片 404）
    expect(calls.filter((u) => u.endsWith('.ts')).sort()).toEqual([
      'https://cdn.example.com/s0.ts',
      'https://cdn.example.com/s1.ts',
      'https://cdn.example.com/s2.ts',
    ]);
    // 只写出两片好数据
    expect(written).toHaveLength(2);
    const done = progress.find((p) => p.status === 'done');
    expect(done?.message).toMatch(/跳过 1 个坏片/);
  });

  it('断点续传：已缓存分片不再请求，缺片补齐后仍能完整写出', async () => {
    const store = stubCaches();
    seedChunk(store, 'task-1', 1, new Uint8Array([0x11]));
    seedChunk(store, 'task-1', 3, new Uint8Array([0x33]));
    const fetchedTs: string[] = [];
    const written: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        if (url.endsWith('.ts')) {
          fetchedTs.push(url);
          return new Response(new Uint8Array([0x22]), { status: 200 });
        }
        return new Response('', { status: 404 });
      })
    );

    await runDownloadJob(
      jobOptions({
        target: {
          kind: 'memory',
          filename: 't.ts',
          write: async (chunk) => {
            written.push(...chunk);
          },
          close: async () => {},
          abort: async () => {},
          savedUrl: () => null,
        },
      })
    );

    expect(fetchedTs).toEqual(['https://cdn.example.com/s1.ts']);
    expect(written).toEqual([0x11, 0x22, 0x33]);
  });

  it('Cache 剥掉头时仍靠魔数 body 识别跳过，不把坏片写进成品', async () => {
    stubCaches(undefined, { stripCustomHeaders: true });
    const written: number[] = [];
    const progress: DownloadProgress[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        if (url.endsWith('s1.ts')) return new Response('', { status: 404 });
        return new Response(new Uint8Array([0x47, 0x40, 0x11, 0x10]), { status: 200 });
      })
    );

    await runDownloadJob(
      jobOptions({
        onProgress: (p) => progress.push(p),
        target: {
          kind: 'memory',
          filename: 't.ts',
          write: async (chunk) => {
            written.push(chunk.byteLength);
          },
          close: async () => {},
          abort: async () => {},
          savedUrl: () => null,
        },
      })
    );

    expect(written).toHaveLength(2);
    expect(progress.find((p) => p.status === 'done')?.message).toMatch(/跳过 1 个坏片/);
  });

  it('分片 403 仍整集失败（防盗链，不是缺片）', async () => {
    stubCaches();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        if (url.endsWith('s1.ts')) return new Response('', { status: 403 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );

    await expect(runDownloadJob(jobOptions())).rejects.toThrow(
      /分片 2 源站拒绝（HTTP 403）.+建议更换来源/
    );
  });

  it('5xx 仍走退避重试，重试耗尽后才失败', async () => {
    stubCaches();
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
      return new Response('', { status: 503 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const job = runDownloadJob(jobOptions());
    const assertion = expect(job).rejects.toThrow(/已重试 3 次/);
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;

    const segCalls = fetchMock.mock.calls.filter(([input]) => String(input).endsWith('.ts'));
    expect(segCalls).toHaveLength(3);
    vi.useRealTimers();
  });

  it('缓存写入失败（如配额不足）时给出可读提示', async () => {
    stubCaches(async () => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );

    await expect(runDownloadJob(jobOptions())).rejects.toThrow(/存储空间可能不足/);
  });

  it('写出失败（如用户取消内存超限）必须整任务失败，不能吞成跳过坏片后标完成', async () => {
    // 无 Cache → 串行边下边写路径；旧实现把 target.write 抛错当跳片继续
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47, 0x40, 0x11, 0x10]), { status: 200 });
      })
    );
    let writes = 0;

    await expect(
      runDownloadJob(
        jobOptions({
          format: 'TS',
          target: {
            kind: 'memory',
            filename: 't.ts',
            write: async () => {
              writes += 1;
              if (writes >= 2) throw new Error('用户取消了下载（内存超限）');
            },
            close: async () => {},
            abort: async () => {},
            savedUrl: () => null,
          },
        })
      )
    ).rejects.toThrow(/用户取消了下载（内存超限）/);
  });

  it('环境无 Cache Storage（HTTP 访问 / 老浏览器）：退化为串行边下边写而非直接失败', async () => {
    // 不提供 caches：等价于非安全上下文。旧行为是抛「不支持浏览器缓存」，
    // 现改为串行下载 + 立即写出（无断点、并发 1），功能仍可用
    vi.stubGlobal('caches', undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );
    const written: number[] = [];
    const progress: DownloadProgress[] = [];

    await runDownloadJob(
      jobOptions({
        target: {
          kind: 'memory',
          filename: 't.mp4',
          write: async (d) => void written.push(d.byteLength),
          close: async () => {},
          abort: async () => {},
          savedUrl: () => null,
        },
        onProgress: (p) => progress.push(p),
      })
    );

    expect(written).toHaveLength(3);
    expect(progress.at(-1)?.status).toBe('done');
  });

  it('回归：分片数少于并发数时不越界取号（旧实现 8 个 worker 下必然 TypeError）', async () => {
    // 并发 worker 同时停在循环顶部时 cursor 还是同一个值，旧写法先 await 再 ++，
    // 于是 index 会越过 total 取到不存在的分片：parsed.segments[index - 1] undefined。
    // 短片（分片数 ≤ 并发数）必然触发，长视频则在尾部偶发——默认 jobOptions 用
    // concurrency: 1 掩盖了这条路径，所以这里显式开并发。
    stubCaches();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('index.m3u8')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );
    const written: number[] = [];
    const progress: DownloadProgress[] = [];

    await runDownloadJob(
      jobOptions({
        concurrency: 8,
        format: 'TS',
        target: {
          kind: 'memory',
          filename: 't.ts',
          write: async (d) => void written.push(d.byteLength),
          close: async () => {},
          abort: async () => {},
          savedUrl: () => null,
        },
        onProgress: (p) => progress.push(p),
      })
    );

    expect(written).toHaveLength(3);
    expect(progress.at(-1)?.status).toBe('done');
  });

  it('proxy 开启：m3u8 经 /api/proxy 拉取（直连被 CORS / 混合内容拦下时的兜底）', async () => {
    stubCaches();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        calls.push(url);
        if (url.startsWith('/api/proxy?')) return new Response(PLAYLIST, { status: 200 });
        return new Response(new Uint8Array([0x47]), { status: 200 });
      })
    );

    await runDownloadJob(jobOptions({ proxy: true }));

    expect(calls[0]).toBe(`/api/proxy?url=${encodeURIComponent('https://cdn.example.com/index.m3u8')}`);
    expect(calls).not.toContain('https://cdn.example.com/index.m3u8');
  });

  it('跨域或域名不可达导致的 Failed to fetch 翻译成「建议更换来源」', async () => {
    stubCaches();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    await expect(runDownloadJob(jobOptions())).rejects.toThrow(
      /无法直连该来源（跨域限制或域名不可达），建议更换来源/
    );
  });

  it('HTTPS 页面遇到 http 来源时提示混合内容被拦截', async () => {
    stubCaches();
    vi.stubGlobal('location', { protocol: 'https:' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      })
    );

    await expect(runDownloadJob(jobOptions({ url: 'http://cdn.example.com/index.m3u8' }))).rejects.toThrow(
      /混合内容被拦截/
    );
  });
});
