import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NAV_DEPTH_KEY,
  canNavigateBack,
  consumeBack,
  forceNavDepth,
  getNavDepth,
  getTopOverlay,
  hasCloseableOverlay,
  installHistoryDepthTracking,
  isRootPath,
  navigateRoot,
  resetHistoryDepthTrackingForTests,
  tryCloseTopOverlay,
} from './navigation-back';

afterEach(() => {
  resetHistoryDepthTrackingForTests();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('getNavDepth / canNavigateBack', () => {
  it('无标记 → depth 0，不可返回', () => {
    expect(getNavDepth(null)).toBe(0);
    expect(canNavigateBack({})).toBe(false);
  });

  it('depth>0 → 可返回', () => {
    expect(getNavDepth({ [NAV_DEPTH_KEY]: 2 })).toBe(2);
    expect(canNavigateBack({ [NAV_DEPTH_KEY]: 1 })).toBe(true);
  });
});

describe('isRootPath', () => {
  it('主 Tab 为根', () => {
    expect(isRootPath('/')).toBe(true);
    expect(isRootPath('/live')).toBe(true);
    expect(isRootPath('/search')).toBe(true);
    expect(isRootPath('/mine')).toBe(true);
  });

  it('子页非根', () => {
    expect(isRootPath('/watch')).toBe(false);
    expect(isRootPath('/title')).toBe(false);
    expect(isRootPath('/downloads')).toBe(false);
    expect(isRootPath('/about')).toBe(false);
  });
});

describe('installHistoryDepthTracking', () => {
  it('pushState 递增 depth，replaceState 保持', () => {
    const states: unknown[] = [{ [NAV_DEPTH_KEY]: 0 }];
    const hist = {
      get state() {
        return states[states.length - 1];
      },
      pushState(state: unknown) {
        states.push(state);
      },
      replaceState(state: unknown) {
        states[states.length - 1] = state;
      },
    };
    vi.stubGlobal('window', { history: hist });
    vi.stubGlobal('history', hist);

    installHistoryDepthTracking();
    expect(getNavDepth(hist.state)).toBe(0);

    window.history.pushState({ foo: 1 }, '', '/search');
    expect(getNavDepth(window.history.state)).toBe(1);

    window.history.replaceState({ bar: 2 }, '', '/search?s=a');
    expect(getNavDepth(window.history.state)).toBe(1);
    expect((window.history.state as { bar?: number }).bar).toBe(2);
  });

  it('replaceState 显式传入 depth 0 可打回根', () => {
    const states: unknown[] = [{ [NAV_DEPTH_KEY]: 3 }];
    const hist = {
      get state() {
        return states[states.length - 1];
      },
      pushState(state: unknown) {
        states.push(state);
      },
      replaceState(state: unknown) {
        states[states.length - 1] = state;
      },
    };
    vi.stubGlobal('window', { history: hist });
    vi.stubGlobal('history', hist);

    installHistoryDepthTracking();
    window.history.replaceState({ [NAV_DEPTH_KEY]: 0 }, '', '/');
    expect(getNavDepth(window.history.state)).toBe(0);
  });
});

describe('navigateRoot / forceNavDepth', () => {
  it('navigateRoot 调用 replace 并强制 depth=0', async () => {
    const states: unknown[] = [{ [NAV_DEPTH_KEY]: 2 }];
    const hist = {
      get state() {
        return states[states.length - 1];
      },
      pushState(state: unknown) {
        states.push(state);
      },
      replaceState(state: unknown) {
        states[states.length - 1] = state;
      },
    };
    vi.stubGlobal('window', { history: hist });
    vi.stubGlobal('history', hist);
    installHistoryDepthTracking();

    const replace = vi.fn((href: string) => {
      window.history.replaceState({ href }, '', href);
    });
    navigateRoot('/live', replace);
    expect(replace).toHaveBeenCalledWith('/live');
    await Promise.resolve();
    expect(getNavDepth(window.history.state)).toBe(0);
  });

  it('forceNavDepth 直接改写', () => {
    const states: unknown[] = [{ [NAV_DEPTH_KEY]: 4 }];
    const hist = {
      get state() {
        return states[states.length - 1];
      },
      pushState() {},
      replaceState(state: unknown) {
        states[states.length - 1] = state;
      },
    };
    vi.stubGlobal('window', { history: hist });
    vi.stubGlobal('history', hist);
    installHistoryDepthTracking();
    forceNavDepth(0);
    expect(getNavDepth(window.history.state)).toBe(0);
  });
});

describe('getTopOverlay / tryCloseTopOverlay / consumeBack', () => {
  it('取最后一个可见 dialog 为顶层', () => {
    const bottom = { getAttribute: () => null, getClientRects: () => [{}] };
    const top = { getAttribute: () => null, getClientRects: () => [{}] };
    const doc = {
      querySelectorAll: () => [bottom, top],
    } as unknown as Document;
    expect(getTopOverlay(doc)).toBe(top);
    expect(hasCloseableOverlay(doc)).toBe(true);
  });

  it('有 dialog 时派发 Escape 并视为已消费', () => {
    const overlay = {
      getAttribute: () => null,
      getClientRects: () => [{}],
    };
    const doc = {
      querySelectorAll: () => [overlay],
    } as unknown as Document;
    const dispatchEvent = vi.fn();
    class FakeKeyboardEvent {
      key: string;
      constructor(_type: string, init?: { key?: string }) {
        this.key = init?.key ?? '';
      }
    }
    vi.stubGlobal('KeyboardEvent', FakeKeyboardEvent);
    vi.stubGlobal('window', { dispatchEvent });

    expect(tryCloseTopOverlay(doc)).toBe(true);
    expect(dispatchEvent).toHaveBeenCalled();
    const ev = dispatchEvent.mock.calls[0][0] as { key: string };
    expect(ev.key).toBe('Escape');
  });

  it('无可返回历史时 consumeBack 返回 false 且不调用 goBack', () => {
    const goBack = vi.fn();
    const doc = { querySelectorAll: () => [] } as unknown as Document;
    expect(consumeBack(goBack, { state: { [NAV_DEPTH_KEY]: 0 }, document: doc })).toBe(false);
    expect(goBack).not.toHaveBeenCalled();
  });

  it('有深度时调用 goBack 并返回 true', () => {
    const goBack = vi.fn();
    const doc = { querySelectorAll: () => [] } as unknown as Document;
    expect(consumeBack(goBack, { state: { [NAV_DEPTH_KEY]: 3 }, document: doc })).toBe(true);
    expect(goBack).toHaveBeenCalledOnce();
  });
});
