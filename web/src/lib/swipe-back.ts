/**
 * 左缘横向滑动返回（Phone/Pad）。
 * 纯手势判定与监听挂载；真正导航交给 navigation-back.consumeBack。
 */

export const SWIPE_BACK_IGNORE_ATTR = 'data-swipe-back-ignore';

/** 左缘触发宽度（CSS px） */
export const EDGE_WIDTH_PX = 28;
/** 位移阈值 */
export const DISTANCE_THRESHOLD_PX = 72;
/** 速度阈值（px/ms） */
export const VELOCITY_THRESHOLD = 0.45;
/** 垂直分量超过水平该比例则判为滚动，取消 */
export const VERTICAL_DOMINANCE = 1.05;

export type SwipeDecision =
  | { action: 'ignore' }
  | { action: 'track' }
  | { action: 'cancel' }
  | { action: 'commit' };

export function isEdgeStart(clientX: number, edgeWidth = EDGE_WIDTH_PX): boolean {
  return clientX >= 0 && clientX <= edgeWidth;
}

/** 起点落在应让位的横向交互区 / 播放器 / 显式忽略标记上 */
export function shouldIgnoreSwipeTarget(target: EventTarget | null): boolean {
  // 不用 instanceof Element：node 单测无 DOM 全局；有 closest 即可
  const start = target as Element | null;
  if (!start || typeof start.closest !== 'function') return false;
  if (start.closest(`[${SWIPE_BACK_IGNORE_ATTR}]`)) return true;
  if (start.closest('.artplayer-app, .artplayer, [data-player], video')) return true;
  if (start.closest('input[type="range"], [role="slider"]')) return true;
  // 已打开的对话框内不抢手势（关闭交给 consumeBack / Escape）
  if (start.closest('[role="dialog"], [role="alertdialog"]')) return true;

  if (typeof getComputedStyle !== 'function') return false;

  let el: Element | null = start;
  while (el) {
    if (typeof (el as HTMLElement).scrollWidth === 'number') {
      const { overflowX } = getComputedStyle(el);
      const html = el as HTMLElement;
      if (
        (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay') &&
        html.scrollWidth > html.clientWidth + 4
      ) {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

export function decideSwipeMove(dx: number, dy: number): SwipeDecision {
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  // 尚未形成明确方向
  if (adx < 8 && ady < 8) return { action: 'track' };
  if (ady > adx * VERTICAL_DOMINANCE) return { action: 'cancel' };
  // 向右滑才是返回
  if (dx <= 0) return { action: 'cancel' };
  return { action: 'track' };
}

export function decideSwipeEnd(
  dx: number,
  dy: number,
  dtMs: number,
  opts?: { distance?: number; velocity?: number; width?: number }
): SwipeDecision {
  if (dx <= 0) return { action: 'cancel' };
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (ady > adx * VERTICAL_DOMINANCE) return { action: 'cancel' };

  const distance = opts?.distance ?? DISTANCE_THRESHOLD_PX;
  const width = opts?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 375);
  const threshold = Math.max(distance, width * 0.18);
  const velocity = dtMs > 0 ? dx / dtMs : 0;
  const velMin = opts?.velocity ?? VELOCITY_THRESHOLD;

  if (dx >= threshold || velocity >= velMin) return { action: 'commit' };
  return { action: 'cancel' };
}

export type AttachSwipeBackOptions = {
  onBack: () => boolean | void;
  /** 返回当前是否允许开始跟踪（如无历史则可禁用视觉，但仍可挂监听） */
  canStart?: () => boolean;
  edgeWidth?: number;
  /** 进度 0..1，用于可选视觉反馈 */
  onProgress?: (progress: number) => void;
};

type GestureState = {
  pointerId: number;
  startX: number;
  startY: number;
  startAt: number;
  dx: number;
  dy: number;
  locked: boolean;
  cancelled: boolean;
};

/**
 * 在 window 上挂载左缘滑动监听，返回卸载函数。
 * 仅响应 touch；mouse 忽略（桌面非目标）。
 */
export function attachSwipeBackGesture(options: AttachSwipeBackOptions): () => void {
  const edgeWidth = options.edgeWidth ?? EDGE_WIDTH_PX;
  let gesture: GestureState | null = null;

  const reset = () => {
    gesture = null;
    options.onProgress?.(0);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    if (e.isPrimary === false) return;
    if (!isEdgeStart(e.clientX, edgeWidth)) return;
    if (shouldIgnoreSwipeTarget(e.target)) return;
    if (options.canStart && !options.canStart()) return;

    gesture = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startAt: performance.now(),
      dx: 0,
      dy: 0,
      locked: false,
      cancelled: false,
    };
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!gesture || e.pointerId !== gesture.pointerId || gesture.cancelled) return;
    gesture.dx = e.clientX - gesture.startX;
    gesture.dy = e.clientY - gesture.startY;

    const decision = decideSwipeMove(gesture.dx, gesture.dy);
    if (decision.action === 'cancel') {
      gesture.cancelled = true;
      options.onProgress?.(0);
      return;
    }

    if (gesture.dx > 10 && !gesture.locked) {
      gesture.locked = true;
    }

    if (gesture.locked && gesture.dx > 0) {
      // 已锁定为横向返回时阻止页面跟手滚动
      e.preventDefault();
      const width = window.innerWidth || 375;
      options.onProgress?.(Math.min(1, gesture.dx / Math.max(DISTANCE_THRESHOLD_PX, width * 0.18)));
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    const g = gesture;
    const dt = Math.max(1, performance.now() - g.startAt);
    const decision = g.cancelled
      ? ({ action: 'cancel' } as const)
      : decideSwipeEnd(g.dx, g.dy, dt);
    reset();
    if (decision.action === 'commit') options.onBack();
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!gesture || e.pointerId !== gesture.pointerId) return;
    reset();
  };

  window.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
  window.addEventListener('pointermove', onPointerMove, { passive: false, capture: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true, capture: true });
  window.addEventListener('pointercancel', onPointerCancel, { passive: true, capture: true });

  return () => {
    window.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('pointermove', onPointerMove, true);
    window.removeEventListener('pointerup', onPointerUp, true);
    window.removeEventListener('pointercancel', onPointerCancel, true);
    reset();
  };
}
