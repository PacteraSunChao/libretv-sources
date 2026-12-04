import { abortSignalAny, abortSignalTimeout } from './abort-signal';
import { isProxiedUri, PROXY_BASE } from './m3u8';
import { parseM3u8Playlist, type ParsedPlaylist } from './m3u8-parse';
import { StreamingTransmuxer } from './mp4-transmuxer';

/**
 * 整集离线下载：
 * - 分片并发下载（默认 8），单分片 3 次重试，已下载分片写入 Cache Storage
 *   （`libretv-dl-v1` 桶）实现网络层断点——中断后续传不再耗流量；
 * - AES-128 解密用 WebCrypto AES-CBC（HLS 标准），不引入 CryptoJS；
 * - 输出：TS 直接顺序拼接；MP4 经 mux.js 流式转封装（边下边写，不聚整集）；
 * - 保存目标（FS Access / 内存）由调用方在用户手势内选好传入，本模块只管写。
 *
 * 文件层断点的现实约束：FS Access 句柄与内存 Blob 都活不过页面刷新，
 * 因此「断点续传」指网络层——刷新后重试同一任务会跳过已下载的分片，
 * 但需要用户重新选择保存位置。
 */

const DL_CACHE_NAME = 'libretv-dl-v1';
const SEGMENT_TIMEOUT_MS = 20_000;
const MAX_SEGMENT_RETRIES = 3;

export class PauseResumeController {
  private paused = false;
  private waiters: Array<() => void> = [];

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
    const waiters = this.waiters.splice(0);
    for (const w of waiters) w();
  }

  getPaused(): boolean {
    return this.paused;
  }

  async waitIfPaused(): Promise<void> {
    if (!this.paused) return;
    await new Promise<void>((resolve) => this.waiters.push(resolve));
  }

  destroy(): void {
    this.resume();
  }
}

export interface DownloadProgress {
  current: number;
  total: number;
  percentage: number;
  status: 'downloading' | 'processing' | 'done' | 'error';
  message?: string;
}

/**
 * 分片缓存 key。Cache Storage 的 put/match 只接受 http(s) scheme——
 * 自定义字符串（如 `libretv-dl-v1:dl:...`）会被 URL 解析成同名自定义协议，
 * put 直接抛 "Request scheme ... is unsupported"。因此用一段不会被真实
 * 请求的保留域名构造合法 URL，仅作缓存 key 使用；taskId 经编码避免歧义。
 */
const DL_CHUNK_ORIGIN = 'https://dl.libretv.local';

function dlChunkKey(taskId: string, index: number): string {
  return `${DL_CHUNK_ORIGIN}/${encodeURIComponent(taskId)}/${index}`;
}

/**
 * 是否具备断点缓存能力。Cache Storage 只在安全上下文（HTTPS / localhost）存在，
 * HTTP 部署、部分 WebView 与旧浏览器都没有它。下载链路依赖它暂存分片，
 * 缺了只能提前告知，而不是等 caches.open 抛出裸的 ReferenceError。
 */
export function supportsChunkCache(): boolean {
  return typeof caches !== 'undefined';
}

export async function clearDownloadChunks(taskId: string): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    const cache = await caches.open(DL_CACHE_NAME);
    const keys = await cache.keys();
    const prefix = `${DL_CHUNK_ORIGIN}/${encodeURIComponent(taskId)}/`;
    await Promise.all(keys.filter((r) => r.url.startsWith(prefix)).map((r) => cache.delete(r)));
  } catch { /* 忽略 */ }
}

/**
 * 分片取回失败。
 * - retryable：5xx / 408 / 429，退避重试
 * - 404/410：源站缺片（采集站常见），下载侧跳过，与播放器跳坏片一致
 * - 其它 4xx（如 401/403）：整集失败并提示换源——整站拒访，跳片也凑不出可播文件
 */
class SegmentFetchError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status: number
  ) {
    super(message);
  }
}

/**
 * Cache 里标记「已确认源站缺片、写出时跳过」。
 * 安卓 WebView 的 Cache Storage 常会剥掉自定义响应头，因此不能只靠 Header：
 * 用专用 Content-Type + 魔数 body 双保险，读出阶段再识别。
 */
const SKIP_HEADER = 'X-LibreTV-Skip';
const SKIP_CONTENT_TYPE = 'application/x-libretv-skip';
const SKIP_MAGIC = new TextEncoder().encode('\0LIBRETV_SKIP_V1');

function isMissingSegmentStatus(status: number): boolean {
  return status === 404 || status === 410;
}

function skippedChunkResponse(): Response {
  return new Response(SKIP_MAGIC.slice(), {
    status: 200,
    headers: {
      [SKIP_HEADER]: '1',
      'Content-Type': SKIP_CONTENT_TYPE,
    },
  });
}

function looksLikeSkipBody(buf: ArrayBuffer): boolean {
  if (buf.byteLength !== SKIP_MAGIC.byteLength) return false;
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < SKIP_MAGIC.length; i++) {
    if (bytes[i] !== SKIP_MAGIC[i]) return false;
  }
  return true;
}

async function chunkIsSkipped(res: Response): Promise<boolean> {
  if (res.headers.get(SKIP_HEADER) === '1') return true;
  const ct = res.headers.get('Content-Type') || '';
  if (ct.includes(SKIP_CONTENT_TYPE)) return true;
  try {
    return looksLikeSkipBody(await res.clone().arrayBuffer());
  } catch {
    return false;
  }
}

async function fetchSegment(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  // 兼容旧安卓 WebView：无原生 AbortSignal.any / timeout
  const res = await fetch(url, {
    signal: abortSignalAny([abortSignalTimeout(SEGMENT_TIMEOUT_MS), signal]),
    headers: { Accept: '*/*' },
  });
  if (!res.ok) {
    // 5xx / 408 / 429 多为源站抖动或限流，值得退避重试；其余 4xx 视为确定性失败
    const retryable = res.status >= 500 || res.status === 408 || res.status === 429;
    throw new SegmentFetchError(`HTTP ${res.status}`, retryable, res.status);
  }
  return res.arrayBuffer();
}

/**
 * 取回单个分片（含退避重试）。
 * - ArrayBuffer：成功
 * - null：源站缺片（404/410），调用方应跳过该片继续
 * - undefined：任务已中止，调用方应直接 return
 */
async function fetchSegmentWithRetry(
  url: string,
  index: number,
  signal: AbortSignal
): Promise<ArrayBuffer | null | undefined> {
  for (let retry = 0; retry < MAX_SEGMENT_RETRIES; retry++) {
    if (signal.aborted) return undefined;
    try {
      return await fetchSegment(url, signal);
    } catch (err) {
      if (signal.aborted) return undefined;
      if (err instanceof SegmentFetchError && !err.retryable) {
        if (isMissingSegmentStatus(err.status)) return null;
        throw new Error(
          `分片 ${index} 源站拒绝（${err.message}），该来源无法完整下载，建议更换来源`
        );
      }
      await new Promise((r) => setTimeout(r, 1000 * (retry + 1)));
    }
  }
  throw new Error(`分片 ${index} 下载失败（已重试 ${MAX_SEGMENT_RETRIES} 次）`);
}

/**
 * HLS AES-128 分片解密（AES-CBC / PKCS7）。
 * IV 规则（RFC 8216 §4.3.2.4）：KEY 带IV 属性时全部分片共用；**无 IV 属性时
 * IV = 分片的媒体序列号（16 字节大端）**，逐分片递增——恒用零向量会导致
 * 首片恰好正确、后续全部解密失败。
 */
function ivForSegment(mediaSequence: number, segmentIndexZeroBased: number): Uint8Array {
  const seq = BigInt(mediaSequence + segmentIndexZeroBased);
  const iv = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    iv[15 - i] = Number((seq >> BigInt(8 * i)) & 0xffn);
  }
  return iv;
}

function hexToBytes(hex: string): Uint8Array {
  return Uint8Array.from(hex.padStart(32, '0').slice(0, 32).match(/.{2}/g)!.map((h) => parseInt(h, 16)));
}

export async function decryptSegment(
  data: ArrayBuffer,
  key: BufferSource,
  ivHex: string | undefined,
  mediaSequence: number,
  segmentIndexZeroBased: number
): Promise<ArrayBuffer> {
  const iv = ivHex ? hexToBytes(ivHex) : ivForSegment(mediaSequence, segmentIndexZeroBased);
  const cryptoKey = await crypto.subtle.importKey('raw', key, 'AES-CBC', false, ['decrypt']);
  return crypto.subtle.decrypt({ name: 'AES-CBC', iv: iv as BufferSource }, cryptoKey, data);
}

export interface DownloadJobOptions {
  taskId: string;
  url: string;
  title: string;
  format: 'TS' | 'MP4';
  concurrency?: number;
  signal: AbortSignal;
  pause: PauseResumeController;
  onProgress: (p: DownloadProgress) => void;
  /** 在用户手势内选好的保存目标 */
  target: import('./download-saver').SaveTarget;
  /**
   * 经服务器中转下载：m3u8 改由 /api/proxy 拉取，返回内容里的分片/key 已按代理
   * 地址重写，于是整集流量同源经过服务器——源站跨域 / 防盗链 / 混合内容导致
   * 直连失败时的兜底。默认关闭（服务器带宽成本由部署者承担）。
   */
  proxy?: boolean;
}

/** 无 Cache Storage 的降级：串行下载并立即写出，不落缓存（无断点、并发 1） */
async function runStreamingJob(ctx: {
  parsed: ParsedPlaylist;
  format: 'TS' | 'MP4';
  aesKey?: ArrayBuffer;
  target: DownloadJobOptions['target'];
  pause: PauseResumeController;
  signal: AbortSignal;
  total: number;
  report: (current: number, total: number, status: DownloadProgress['status'], message?: string) => void;
}): Promise<number> {
  const { parsed, format, aesKey, target, pause, signal, total, report } = ctx;
  // MP4 转封装同样是流式的：push 一片立刻产出 fMP4 片段写出，无需聚合整集
  const transmuxer =
    format === 'MP4' ? new StreamingTransmuxer(target, { durationSeconds: parsed.totalDuration }) : undefined;
  let skipped = 0;
  let written = 0;
  for (let i = 1; i <= total; i++) {
    if (signal.aborted) return skipped;
    await pause.waitIfPaused();
    const buffer = await fetchSegmentWithRetry(parsed.segments[i - 1].url, i, signal);
    if (buffer === undefined) return skipped;
    if (buffer === null) {
      skipped += 1;
      report(i, total, 'downloading', `已跳过 ${skipped} 个坏片`);
      continue;
    }
    let data: ArrayBuffer = buffer;
    if (aesKey && parsed.aesConf) {
      try {
        data = await decryptSegment(buffer, aesKey, parsed.aesConf.iv, parsed.mediaSequence, i - 1);
      } catch {
        skipped += 1;
        report(i, total, 'downloading', `已跳过 ${skipped} 个坏片`);
        continue;
      }
    }
    try {
      if (transmuxer) await transmuxer.pushAndTransmux(new Uint8Array(data));
      else await target.write(new Uint8Array(data));
    } catch {
      skipped += 1;
      report(i, total, 'downloading', `已跳过 ${skipped} 个坏片`);
      continue;
    }
    written += 1;
    report(i, total, 'downloading', skipped > 0 ? `已跳过 ${skipped} 个坏片` : undefined);
  }
  if (written === 0) {
    throw new Error('全部源站分片缺失，该来源无法下载，建议更换来源');
  }
  if (transmuxer) await transmuxer.finish();
  else await target.close();
  return skipped;
}

/**
 * 把解析阶段的失败翻译成可操作的原因。浏览器直连被 CORS / 混合内容 / DNS 拦下时，
 * fetch 只会给出 `TypeError: Failed to fetch`——对用户没有任何信息量。而下载链路
 * 没有播放器那样的代理回退（player-shell 遇直连致命错误会改走 /api/proxy），
 * 所以「能播不能下」多半卡在这里，必须把下一步该做什么讲清楚。
 */
function describeParseFailure(url: string, err: unknown): string {
  const reason = err instanceof Error ? err.message : '未知错误';
  const base = `播放列表解析失败：${reason}`;
  if (!/failed to fetch|networkerror|load failed/i.test(reason)) return base;
  if (isMixedContentBlocked(url)) {
    return `${base}——该来源是 HTTP 地址，HTTPS 页面无法直连下载（混合内容被拦截），建议更换来源`;
  }
  return `${base}——无法直连该来源（跨域限制或域名不可达），建议更换来源`;
}

/** 页面是 HTTPS 而目标是 http:// 时，浏览器按混合内容策略直接拦截 */
function isMixedContentBlocked(target: string): boolean {
  if (typeof location === 'undefined' || location.protocol !== 'https:') return false;
  return /^http:\/\//i.test(target);
}

/**
 * 执行一次整集下载。调用方（DownloadManager）负责：
 * 在用户手势内 pickSaveTarget、构造 AbortSignal/PauseResumeController、
 * 更新 Dexie 任务状态；本函数只负责解析 → 并发下载 → 顺序写出。
 */
export async function runDownloadJob(opts: DownloadJobOptions): Promise<void> {
  const { taskId, url, format, signal, pause, onProgress, target } = opts;
  const concurrency = Math.min(Math.max(opts.concurrency ?? 8, 1), 16);

  // 内部硬停控制器：任一 worker 判失败就掐掉其余 worker。否则 Promise.all 已经
  // reject、任务早已标记失败，后台 worker 还在继续请求分片耗流量。与外部 signal
  // 组合后，用户取消（外部 abort）的语义保持不变。
  const hardStop = new AbortController();
  const jobSignal = abortSignalAny([signal, hardStop.signal]);

  const report = (current: number, total: number, status: DownloadProgress['status'], message?: string) => {
    onProgress({
      current,
      total,
      percentage: total > 0 ? Math.round((current / total) * 100) : 0,
      status,
      message,
    });
  };

  // —— 解析（重试 2 次） ——
  // 代理模式：m3u8 经 /api/proxy 拉取，代理会把内容里的分片/key 一并重写为代理
  // 地址，因此后续分片请求自动同源——这是直连被 CORS / 混合内容拦下时的兜底
  // （与播放器一致：player-shell 遇致命直连错误也会改走代理）。
  const playlistUrl = opts.proxy && !isProxiedUri(url) ? `${PROXY_BASE}${encodeURIComponent(url)}` : url;
  let parsed: ParsedPlaylist;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      parsed = await parseM3u8Playlist(playlistUrl, 0, undefined, { stripLeadAd: true });
      lastErr = undefined;
      break;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr || !parsed!) {
    throw new Error(describeParseFailure(url, lastErr));
  }
  if (parsed.byterange) throw new Error('该集使用 BYTERANGE 分片，暂不支持下载');

  const total = parsed.segments.length;
  report(0, total, 'downloading');

  // —— AES key 预取 ——
  let aesKey: ArrayBuffer | undefined;
  if (parsed.aesConf) {
    const res = await fetch(parsed.aesConf.uri, { signal: jobSignal });
    if (!res.ok) throw new Error(`解密密钥加载失败：HTTP ${res.status}`);
    aesKey = await res.arrayBuffer();
  }

  // —— 无 Cache Storage（HTTP 页面 / 老浏览器）：退化为串行「边下边写」 ——
  // 没有断点、并发为 1，但功能可用；原先这条路径是直接失败的
  if (!supportsChunkCache()) {
    const skipped = await runStreamingJob({
      parsed,
      format,
      aesKey,
      target,
      pause,
      signal: jobSignal,
      total,
      report,
    });
    if (!jobSignal.aborted) {
      report(
        total,
        total,
        'done',
        skipped > 0 ? `跳过 ${skipped} 个坏片` : undefined
      );
    }
    return;
  }

  // —— 并发下载分片（Cache Storage 断点） ——
  const cache = await caches.open(DL_CACHE_NAME);
  const chunkKey = (index: number) => dlChunkKey(taskId, index);
  let cursor = 0;
  let skipped = 0;
  // 恢复：统计已有分片数作为起点（含此前已标记跳过的缺片）
  // 长剧上千片时连续 await 会占满微任务队列，拖慢首次进下载页的软导航——每 32 片让出一帧
  let current = 0;
  for (let i = 1; i <= total; i++) {
    const hit = await cache.match(new Request(chunkKey(i)));
    if (!hit) continue;
    current += 1;
    if (await chunkIsSkipped(hit)) skipped += 1;
    if (i % 32 === 0) {
      await new Promise<void>((r) => setTimeout(r, 0));
    }
  }
  report(current, total, 'downloading', skipped > 0 ? `已跳过 ${skipped} 个坏片` : undefined);

  const worker = async (): Promise<void> => {
    while (true) {
      if (jobSignal.aborted) return;
      // 占号必须紧跟循环条件、在任何 await 之前：并发 worker 会同时停在循环顶部，
      // 那时 cursor 还是同一个值；先 await 再 ++ 就会各自越过 total 取到不存在的
      // 分片号——分片数 ≤ 并发数时必然发生，长视频则在尾部偶发——
      // 表现为 parsed.segments[index - 1] 为 undefined 的 TypeError。
      if (cursor >= total) return;
      const index = ++cursor; // 1 基
      await pause.waitIfPaused();
      if (jobSignal.aborted) return;
      const cached = await cache.match(new Request(chunkKey(index)));
      if (cached) {
        // 已在恢复预统计里计入，不再累加——否则续传时进度重复计数超过 100%
        continue;
      }
      const buffer = await fetchSegmentWithRetry(parsed.segments[index - 1].url, index, jobSignal);
      if (buffer === undefined) return;
      try {
        if (buffer === null) {
          await cache.put(new Request(chunkKey(index)), skippedChunkResponse());
          skipped += 1;
        } else {
          await cache.put(
            new Request(chunkKey(index)),
            new Response(buffer.slice(0), { headers: { 'Content-Type': 'video/mp2t' } })
          );
        }
      } catch (err) {
        // 配额不足等存储层错误：浏览器原文（QuotaExceededError）用户看不懂
        throw new Error(
          `分片缓存写入失败（浏览器存储空间可能不足）：${err instanceof Error ? err.message : String(err)}`
        );
      }
      current += 1;
      report(current, total, 'downloading', skipped > 0 ? `已跳过 ${skipped} 个坏片` : undefined);
    }
  };
  try {
    await Promise.all(Array.from({ length: concurrency }, worker));
  } catch (err) {
    // 先把在途的其它 worker 掐掉再向上抛：任务已判失败，不该继续耗流量
    hardStop.abort();
    throw err;
  }
  if (jobSignal.aborted) return;

  // —— 顺序写出（转封装 / 拼接）；缺片标记跳过，与播放器跳坏片一致 ——
  report(total, total, 'processing', skipped > 0 ? `已跳过 ${skipped} 个坏片` : undefined);
  let written = 0;

  /**
   * 读出缓存分片。
   * - marked：下载阶段已计入 skipped，写出时直接略过
   * - soft：写出时新发现（空包/头被剥/解密失败），需补计 skipped
   */
  const readSegmentPayload = async (
    index: number,
    resp: Response
  ): Promise<{ kind: 'marked' } | { kind: 'soft' } | { kind: 'data'; data: ArrayBuffer }> => {
    if (await chunkIsSkipped(resp)) return { kind: 'marked' };
    const data = await resp.arrayBuffer();
    if (looksLikeSkipBody(data) || data.byteLength === 0) return { kind: 'soft' };
    if (!(aesKey && parsed.aesConf)) return { kind: 'data', data };
    try {
      const decrypted = await decryptSegment(
        data,
        aesKey,
        parsed.aesConf.iv,
        parsed.mediaSequence,
        index - 1
      );
      return { kind: 'data', data: decrypted };
    } catch {
      return { kind: 'soft' };
    }
  };

  if (format === 'MP4') {
    // 传入整集时长：mux.js 恒把 moov 时长写成 0xFFFFFFFF（timescale 90000
    // → 播放器显示 13:15:21），必须在写出 initSegment 前回填真实值
    const transmuxer = new StreamingTransmuxer(target, { durationSeconds: parsed.totalDuration });
    for (let i = 1; i <= total; i++) {
      if (jobSignal.aborted) return;
      await pause.waitIfPaused();
      const resp = await cache.match(new Request(chunkKey(i)));
      if (!resp) throw new Error(`分片 ${i} 缓存丢失，请重试`);
      const payload = await readSegmentPayload(i, resp);
      if (payload.kind === 'marked') continue;
      if (payload.kind === 'soft') {
        skipped += 1;
        continue;
      }
      try {
        await transmuxer.pushAndTransmux(new Uint8Array(payload.data));
        written += 1;
      } catch {
        // 缺片后时间戳不连续等：跳过该片继续装，避免进度已满却整集标失败
        skipped += 1;
      }
    }
    if (written === 0) {
      throw new Error('全部源站分片缺失，该来源无法下载，建议更换来源');
    }
    await transmuxer.finish();
  } else {
    for (let i = 1; i <= total; i++) {
      if (jobSignal.aborted) return;
      await pause.waitIfPaused();
      const resp = await cache.match(new Request(chunkKey(i)));
      if (!resp) throw new Error(`分片 ${i} 缓存丢失，请重试`);
      const payload = await readSegmentPayload(i, resp);
      if (payload.kind === 'marked') continue;
      if (payload.kind === 'soft') {
        skipped += 1;
        continue;
      }
      await target.write(new Uint8Array(payload.data));
      written += 1;
    }
    if (written === 0) {
      throw new Error('全部源站分片缺失，该来源无法下载，建议更换来源');
    }
    await target.close();
  }
  report(total, total, 'done', skipped > 0 ? `跳过 ${skipped} 个坏片` : undefined);
}
