/**
 * 应用内返回导航（滑动返回 / 返回按钮 / Android 系统返回共用）。
 *
 * 模型：
 * - 主 Tab（/、/live、/search）为根：互切用 navigateRoot，强制 depth=0，不进返回栈；
 * - 子页 push 递增 depth；同页 query 用 replace 保持 depth；
 * - consumeBack：先关最顶层浮层，再 history.back；根上返回 false 供安卓进后台。
 */

export const NAV_DEPTH_KEY = '__ltvDepth';

/** 主 Tab 根路径（不含 query） */
export const ROOT_PATHS = new Set(['/', '/live', '/search']);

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
    const incoming =
      state && typeof state === 'object' ? (state as DepthState)[NAV_DEPTH_KEY] : undefined;
    const depth =
      typeof incoming === 'number'
        ? incoming
        : Number((hist.state as DepthState | null)?.[NAV_DEPTH_KEY]) || 0;
    return rawReplace(withDepth(state, depth), title, url);
  };
}

/** 测试用：重置安装标记（不恢复原生 push/replace） */
export function resetHistoryDepthTrackingForTests(): void {
  installed = false;
}

export function getNavDepth(
  state: unknown = typeof window !== 'undefined' ? window.history.state : null
): number {
  const d = (state as DepthState | null)?.[NAV_DEPTH_KEY];
  return typeof d === 'number' && d > 0 ? d : 0;
}

export function canNavigateBack(state?: unknown): boolean {
  return getNavDepth(state) > 0;
}

/** 是否为主 Tab 根路径 */
export function isRootPath(pathname: string): boolean {
  if (!pathname) return false;
  const path = pathname.split('?')[0].split('#')[0] || '/';
  if (ROOT_PATHS.has(path)) return true;
  // 旧入口 /mine 会落到首页面板，视为根侧
  if (path === '/mine') return true;
  return false;
}

/** 是否存在可关浮层（供手势 canStart） */
export function hasCloseableOverlay(doc: Document = document): boolean {
  return getTopOverlay(doc) != null;
}

/**
 * 取最顶层可见 dialog/alertdialog（querySelectorAll 最后一个匹配）。
 * 隐藏节点跳过（display:none / aria-hidden / 无尺寸）。
 */
export function getTopOverlay(doc: Document = document): Element | null {
  const nodes = doc.querySelectorAll('[role="alertdialog"], [role="dialog"]');
  for (let i = nodes.length - 1; i >= 0; i--) {
    const el = nodes[i];
    if (!el) continue;
    if (el.getAttribute('aria-hidden') === 'true') continue;
    const html = el as HTMLElement;
    if (typeof html.getClientRects === 'function' && html.getClientRects().length === 0) {
      // 无布局盒：可能未挂载完成或 display:none
      if (typeof getComputedStyle === 'function') {
        const style = getComputedStyle(html);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
      } else {
        continue;
      }
    }
    return el;
  }
  return null;
}

/** 若有模态层则派发 Escape 关闭最顶层，返回是否关闭了某层 */
export function tryCloseTopOverlay(doc: Document = document): boolean {
  if (!getTopOverlay(doc)) return false;
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  return true;
}

/**
 * 统一消费一次「返回」：先关浮层，再 router.back()。
 * @returns true 表示已处理（Android 不应再 web.goBack / 进后台）
 */
export function consumeBack(
  goBack: () => void,
  options?: { document?: Document; state?: unknown }
): boolean {
  const doc =
    options?.document ?? (typeof document !== 'undefined' ? document : undefined);
  if (doc && tryCloseTopOverlay(doc)) return true;
  if (!canNavigateBack(options?.state)) return false;
  goBack();
  return true;
}

/** 强制写入当前 history.state 的 depth（不改 URL） */
export function forceNavDepth(depth: number): void {
  if (typeof window === 'undefined') return;
  installHistoryDepthTracking();
  window.history.replaceState(withDepth(window.history.state, depth), '');
}

/**
 * 回到主 Tab 根：用 App Router 的 replace 换页，并强制 depth=0。
 * 供底栏/侧栏 Tab、Logo 使用（互切不进返回栈）。
 *
 * @param replace 通常为 `(url) => router.replace(url, { scroll: false })`
 */
export function navigateRoot(
  href: string,
  replace: (href: string) => void
): void {
  const url = href.startsWith('/') ? href : `/${href}`;
  replace(url);
  // Next 的 replace 会走我们的 replaceState patch；显式再钉一次 0，避免残留 depth
  if (typeof queueMicrotask === 'function') {
    queueMicrotask(() => forceNavDepth(0));
  } else {
    forceNavDepth(0);
  }
}

/**
 * 消费一次返回。需传入 goBack（通常 () => router.back()）。
 * 未消费时调用方可再 navigateRoot(fallback, replace)。
 */
export function navigateBack(goBack: () => void): boolean {
  return consumeBack(goBack);
}

declare global {
  interface Window {
    /** Android 壳调用：返回是否已由前端消费 */
    __ltvConsumeBack?: () => boolean;
  }
}
