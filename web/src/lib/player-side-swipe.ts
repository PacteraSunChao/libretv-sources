/**
 * 播放器左右边缘竖滑：左侧亮度、右侧音量；中间区域留给长按倍速。
 * 纯判定与数值换算；DOM / ArtPlayer 绑定见 attach 层。
 */

export type SideSwipeKind = 'brightness' | 'volume';

/** 左右各占播放器宽度的比例（1/4）；中间 1/2 响应长按 3 倍速 */
export const SIDE_ZONE_RATIO = 1 / 4;

/**
 * 相对播放器左缘的 x（0..width）：
 * 左 1/4 → 亮度；右 1/4 → 音量；中间 → null（不抢长按）。
 */
export function sideSwipeKind(
  xInPlayer: number,
  width: number,
  edgeRatio = SIDE_ZONE_RATIO
): SideSwipeKind | null {
  if (!(width > 0) || !Number.isFinite(xInPlayer)) return null;
  const edge = width * edgeRatio;
  if (xInPlayer < edge) return 'brightness';
  if (xInPlayer >= width - edge) return 'volume';
  return null;
}

/** 是否落在中间长按倍速区 */
export function isLongPressZone(
  xInPlayer: number,
  width: number,
  edgeRatio = SIDE_ZONE_RATIO
): boolean {
  return sideSwipeKind(xInPlayer, width, edgeRatio) === null && width > 0;
}

export type EdgeGestureAxis = 'vertical' | 'horizontal';

/**
 * 侧缘手势定轴：与 ArtPlayer 全画面横向拖进度互斥。
 * - 未过阈值 → null（继续等）
 * - 某一轴明显占优 → 锁定该轴；斜滑宁可再等，也不两边同时响应
 */
export function resolveEdgeGestureAxis(
  dx: number,
  dy: number,
  lockPx = 20,
  dominance = 1.5
): EdgeGestureAxis | null {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (Math.max(adx, ady) < lockPx) return null;
  if (ady > adx * dominance) return 'vertical';
  if (adx > ady * dominance) return 'horizontal';
  return null;
}

/** @deprecated 用 resolveEdgeGestureAxis；保留给旧调用点 */
export function shouldLockVerticalSwipe(dx: number, dy: number, lockPx = 20): boolean {
  return resolveEdgeGestureAxis(dx, dy, lockPx) === 'vertical';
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
  return clampBrightness(start + verticalDeltaRatio(dy, height));
}

export function formatVolumeHint(volume: number): string {
  return `音量 ${Math.round(clamp01(volume) * 100)}%`;
}

export function formatBrightnessHint(brightness: number): string {
  return `亮度 ${Math.round((clampBrightness(brightness) / 1) * 100)}%`;
}
