/**
 * 下载文件的保存目标：
 * - 安卓壳 / 无 FS Access：应用内内存聚合（可点播，不强制浏览器下载）；
 * - 桌面 Chromium：可选 showSaveFilePicker 边下边写盘。
 */

export interface SaveTarget {
  /** 'fs' = 磁盘直写；'memory' = 内存聚合 */
  kind: 'fs' | 'memory';
  /** 建议文件名：内存模式重复触发保存时沿用 */
  filename: string;
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(): Promise<void>;
  /**
   * close() 之后可取到的 Blob objectURL，供应用内播放 / 保存到设备复用。
   * fs 直写恒为 null。
   */
  savedUrl(): string | null;
}

export function supportsFileSystemAccess(): boolean {
  return typeof window !== 'undefined' && 'showSaveFilePicker' in window;
}

export function detectSavingCapability(): 'fs-access' | 'memory' {
  return supportsFileSystemAccess() ? 'fs-access' : 'memory';
}

export class UserCancelledError extends Error {
  constructor() {
    super('用户取消了保存');
  }
}

/**
 * 把 objectURL 交给浏览器下载。注意这只是「发起」保存：没有任何回执可等。
 */
export function triggerBrowserDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
  }, 0);
}

/** 丢弃内存模式保留的 Blob：任务记录删除时调用。 */
export function releaseSavedBlob(target: SaveTarget): void {
  const url = target.savedUrl();
  if (url) URL.revokeObjectURL(url);
}

type MemoryTargetOptions = {
  confirmOverBytes?: number;
  /** false：仅生成 Blob URL 供应用内播放，不触发浏览器下载 */
  autoBrowserDownload?: boolean;
};

/** 内存聚合目标。 */
export function createMemoryTarget(
  filename: string,
  confirmOverBytesOrOpts: number | MemoryTargetOptions = 500 * 1024 * 1024
): SaveTarget & { getBlob: () => Blob | null } {
  const opts: MemoryTargetOptions =
    typeof confirmOverBytesOrOpts === 'number'
      ? { confirmOverBytes: confirmOverBytesOrOpts, autoBrowserDownload: true }
      : confirmOverBytesOrOpts;
  const confirmOverBytes = opts.confirmOverBytes ?? 500 * 1024 * 1024;
  const autoBrowserDownload = opts.autoBrowserDownload !== false;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let done = false;
  let aborted = false;
  let url: string | null = null;
  let blobRef: Blob | null = null;
  const flush = () => {
    if (aborted || url) return;
    done = true;
    // write() 已 slice 拷贝；此处按视图字节组 Blob（勿用整段 .buffer，否则成片错乱）。
    const blob = new Blob(chunks as unknown as BlobPart[], {
      type: filename.toLowerCase().endsWith('.ts') ? 'video/mp2t' : 'video/mp4',
    });
    chunks.length = 0;
    blobRef = blob;
    url = URL.createObjectURL(blob);
    if (autoBrowserDownload) triggerBrowserDownload(url, filename);
  };
  return {
    kind: 'memory',
    filename,
    async write(data) {
      if (done) return;
      bytes += data.byteLength;
      if (bytes > confirmOverBytes && bytes - data.byteLength <= confirmOverBytes) {
        if (
          !window.confirm(
            `下载体积已超过 ${Math.round(confirmOverBytes / 1024 / 1024)}MB，继续将暂存在内存中，可能导致页面卡顿。是否继续？`
          )
        ) {
          throw new Error('用户取消了下载（内存超限）');
        }
      }
      // 拷贝后再存：mux.js 等会复用底层 ArrayBuffer，只存视图会在后续分片写出时被覆盖
      chunks.push(data.slice());
    },
    async close() {
      flush();
    },
    async abort() {
      aborted = true;
      done = true;
      chunks.length = 0;
    },
    savedUrl: () => url,
    getBlob: () => blobRef,
  };
}

/** 应用内可播：不弹系统保存框、不自动浏览器下载。 */
export function createInAppMemoryTarget(
  filename: string
): SaveTarget & { getBlob: () => Blob | null } {
  return createMemoryTarget(filename, { autoBrowserDownload: false });
}

/**
 * 选择保存目标。安卓壳 / 无 FS Access 时走应用内内存目标，保证完成后可点播。
 */
export async function pickSaveTarget(
  filename: string,
  estimatedBytes?: number
): Promise<SaveTarget> {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isAndroid = /Android/i.test(ua);
  // 安卓壳：应用内可播，不触发浏览器下载
  if (isAndroid) {
    if (estimatedBytes && estimatedBytes > 500 * 1024 * 1024) {
      if (
        !window.confirm(
          '该视频体积较大，将暂存在应用内，可能导致页面卡顿。是否继续？'
        )
      ) {
        throw new UserCancelledError();
      }
    }
    return createInAppMemoryTarget(filename);
  }
  if (!supportsFileSystemAccess()) {
    if (estimatedBytes && estimatedBytes > 500 * 1024 * 1024) {
      if (
        !window.confirm(
          '该视频体积较大（未提供磁盘直写能力的环境），将暂存在内存中，可能导致页面卡顿。是否继续？'
        )
      ) {
        throw new UserCancelledError();
      }
    }
    return createMemoryTarget(filename);
  }
  try {
    const picker = (
      window as unknown as {
        showSaveFilePicker: (opts: {
          suggestedName: string;
        }) => Promise<{ createWritable: () => Promise<WritableStream> }>;
      }
    ).showSaveFilePicker;
    const handle = await picker({ suggestedName: filename });
    const writable = await handle.createWritable();
    const writer = writable.getWriter();
    return {
      kind: 'fs',
      filename,
      async write(data) {
        await writer.write(data);
      },
      async close() {
        await writer.close();
      },
      async abort() {
        try {
          await writer.abort();
        } catch {
          /* 已关闭则忽略 */
        }
      },
      savedUrl: () => null,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new UserCancelledError();
    }
  }
  if (estimatedBytes && estimatedBytes > 500 * 1024 * 1024) {
    if (
      !window.confirm(
        '该视频体积较大（未提供磁盘直写能力的环境），将暂存在内存中，可能导致页面卡顿。是否继续？'
      )
    ) {
      throw new UserCancelledError();
    }
  }
  return createMemoryTarget(filename);
}
