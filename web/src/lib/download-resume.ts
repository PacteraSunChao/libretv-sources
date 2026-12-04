import type { DownloadStatus } from './db';

/**
 * 进程被杀 / 页面刷新后：内存里的 running 句柄没了，但 Dexie 仍是 downloading。
 * 必须改回 waiting，否则调度器不认、UI 只有「暂停」却无句柄，续传入口失效、成不了片。
 *
 * paused 不自动回收：那是用户主动暂停，杀进程后仍显示「继续」，点了再开。
 */
export function orphanStatusesToReclaim(
  status: DownloadStatus,
  hasRunningHandle: boolean
): boolean {
  if (hasRunningHandle) return false;
  return status === 'downloading';
}
