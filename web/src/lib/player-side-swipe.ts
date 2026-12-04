/**
 * 播放器左右半屏竖滑：左侧亮度、右侧音量。
 * 纯判定与数值换算；DOM / ArtPlayer 绑定见 attach 层。
 */

export type SideSwipeKind = 'brightness' | 'volume';

/** 左半屏亮度，右半屏音量 */
export function sideSwipeKind(clientX: number, width: number): SideSwipeKind | null {
  if (!(width > 0) || !Number.isFinite(clientX)) return null;
  return clientX < width / 2 ? 'brightness' : 'volume';
}

/**
 * 是否应锁定为竖滑调节（而非长按倍速 / 横向滑动）。
 * 上滑增大、下滑减小（与常见播放器一致）。
 */
export function shouldLockVerticalSwipe(dx: number, dy: number, lockPx = 12): boolean {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (ady < lockPx) return false;
  return ady > adx * 1.2;
}

/** 将竖向位移换算为 0..1 区间变化量（上滑为正） */
export function verticalDeltaRatio(dy: number, height: number): number {
  if (!(height > 0)) return 0;
  return -dy / height;
}

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

/** 亮度：CSS filter 用，约 0.2～1.8，1 为原样 */
export function clampBrightness(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.min(1.8, Math.max(0.2, v));
}

export function applyVolumeDelta(start: number, dy: number, height: number): number {
  return clamp01(start + verticalDeltaRatio(dy, height));
}

export function applyBrightnessDelta(start: number, dy: number, height: number): number {
  // 整屏高度约覆盖 1.0 亮度跨度
  return clampBrightness(start + verticalDeltaRatio(dy, height));
}

export function formatVolumeHint(volume: number): string {
  return `音量 ${Math.round(clamp01(volume) * 100)}%`;
}

export function formatBrightnessHint(brightness: number): string {
  // 以 1.0 为 100% 展示，便于理解
  return `亮度 ${Math.round((clampBrightness(brightness) / 1) * 100)}%`;
}
