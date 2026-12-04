/**
 * 将 Blob 导出到安卓系统目录（Movies/LibreTV）。
 * 无原生桥时回退为浏览器 download（桌面端）。
 */

import { triggerBrowserDownload } from './download-saver';

export interface LibreTVNativeBridge {
  canSaveToDevice?: () => boolean;
  saveFileBegin: (filename: string, mime: string) => string;
  saveFileChunk: (sessionId: string, base64Chunk: string) => boolean;
  saveFileEnd: (sessionId: string) => boolean;
  saveFileAbort: (sessionId: string) => void;
}

declare global {
  interface Window {
    LibreTVNative?: LibreTVNativeBridge;
  }
}

const CHUNK_BYTES = 256 * 1024;

export function canSaveToNativeDevice(): boolean {
  try {
    const bridge = typeof window !== 'undefined' ? window.LibreTVNative : undefined;
    return Boolean(bridge && typeof bridge.saveFileBegin === 'function' && bridge.canSaveToDevice?.() !== false);
  } catch {
    return false;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * 导出到手机「电影/LibreTV」。成功返回 true。
 * 无原生桥时触发浏览器下载并返回 false（无法确认落盘）。
 */
export async function saveBlobToDevice(
  blob: Blob,
  filename: string
): Promise<{ ok: boolean; via: 'native' | 'browser' }> {
  const bridge = typeof window !== 'undefined' ? window.LibreTVNative : undefined;
  if (!bridge || typeof bridge.saveFileBegin !== 'function') {
    const url = URL.createObjectURL(blob);
    try {
      triggerBrowserDownload(url, filename);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    }
    return { ok: false, via: 'browser' };
  }

  const mime = blob.type || 'video/mp4';
  const sessionId = bridge.saveFileBegin(filename, mime);
  if (!sessionId) {
    return { ok: false, via: 'native' };
  }

  try {
    const buffer = await blob.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
      const slice = bytes.subarray(offset, Math.min(offset + CHUNK_BYTES, bytes.length));
      const ok = bridge.saveFileChunk(sessionId, bytesToBase64(slice));
      if (!ok) {
        bridge.saveFileAbort(sessionId);
        return { ok: false, via: 'native' };
      }
      // 让出主线程，避免大文件导出时页面假死
      if (offset > 0 && offset % (CHUNK_BYTES * 4) === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    const done = bridge.saveFileEnd(sessionId);
    return { ok: done, via: 'native' };
  } catch {
    try {
      bridge.saveFileAbort(sessionId);
    } catch {
      /* ignore */
    }
    return { ok: false, via: 'native' };
  }
}
