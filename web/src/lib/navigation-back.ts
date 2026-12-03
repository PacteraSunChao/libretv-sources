/**
 * 应用内返回导航（滑动返回 / Android 系统返回共用）。
 *
 * 痛点：Android WebView 直接 web.goBack() 会与 Next App Router 历史不同步，
 * 且 history.length 不可靠（前进栈存在时 length 不回落），易滑出空白页。
 *
 * 做法：给 history.state 打上 __ltvDepth；push +1、replace 保持、pop 恢复。
 * depth===0 视为应用根，不再后退。
 */

export const NAV_DEPTH_KEY = '__ltvDepth';

type DepthState = { [NAV_DEPTH_KEY]?: number };

let installed = false;

function asRecord(state: unknown): Record<string, unknown> {
  return state && typeof state === 'object' ? { ...(state as Record<string, unknown>) } : {};
}

function withDepth(state: unknown, depth: number): Record<string, unknown> {
  return { ...asRecord(state), [NAV_DEPTH_KEY]: Math.max(0, depth) };
}

/** 安装 pushState/replaceState 补丁；幂等，应在客户端尽早调用 */
export function installHistoryDepthTracking(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const hist = window.history;
  const current = hist.state as DepthState | null;
  if (current?.[NAV_DEPTH_KEY] == null) {
    hist.replaceState(withDepth(current, 0), '');
  }

  const rawPush = hist.pushState.bind(hist);
  const rawReplace = hist.replaceState.bind(hist);

  hist.pushState = (state, title, url) => {
    const prev = Number((hist.state as DepthState | null)?.[NAV_DEPTH_KEY]) || 0;
    return rawPush(withDepth(state, prev + 1), title, url);
  };

  hist.replaceState = (state, title, url) => {
    const incoming = state && typeof state === 'object' ? (state as DepthState)[NAV_DEPTH_KEY] : undefined;
    const depth =
      typeof incoming === 'number' ? incoming : Number((hist.state as DepthState | null)?.[NAV_DEPTH_KEY]) || 0;
    return rawReplace(withDepth(state, depth), title, url);
  };
}

/** 测试用：重置安装标记（不恢复原生 push/replace） */
export function resetHistoryDepthTrackingForTests(): void {
  installed = false;
}

export function getNavDepth(state: unknown = typeof window !== 'undefined' ? window.history.state : null): number {
  const d = (state as DepthState | null)?.[NAV_DEPTH_KEY];
  return typeof d === 'number' && d > 0 ? d : 0;
}

export function canNavigateBack(state?: unknown): boolean {
  return getNavDepth(state) > 0;
}

/** 若有模态层则派发 Escape 关闭，返回是否关闭了某层 */
export function tryCloseTopOverlay(doc: Document = document): boolean {
  const overlay = doc.querySelector('[role="alertdialog"], [role="dialog"]');
  if (!overlay) return false;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}

/**
 * 统一消费一次「返回」：先关浮层，再 router.back()。
 * @returns true 表示已处理（Android 不应再 web.goBack）
 */
export function consumeBack(goBack: () => void, options?: { document?: Document; state?: unknown }): boolean {
  const doc = options?.document ?? (typeof document !== 'undefined' ? document : undefined);
  if (doc && tryCloseTopOverlay(doc)) return true;
  if (!canNavigateBack(options?.state)) return false;
  goBack();
  return true;
}

declare global {
  interface Window {
    /** Android 壳调用：返回是否已由前端消费 */
    __ltvConsumeBack?: () => boolean;
  }
}
