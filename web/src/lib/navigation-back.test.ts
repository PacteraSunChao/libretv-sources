import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NAV_DEPTH_KEY,
  canNavigateBack,
  consumeBack,
  getNavDepth,
  installHistoryDepthTracking,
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
});

describe('tryCloseTopOverlay / consumeBack', () => {
  it('有 dialog 时派发 Escape 并视为已消费', () => {
    const doc = {
      querySelector: (sel: string) => (sel.includes('dialog') ? { role: 'dialog' } : null),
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
    const doc = { querySelector: () => null } as unknown as Document;
    expect(consumeBack(goBack, { state: { [NAV_DEPTH_KEY]: 0 }, document: doc })).toBe(false);
    expect(goBack).not.toHaveBeenCalled();
  });

  it('有深度时调用 goBack 并返回 true', () => {
    const goBack = vi.fn();
    const doc = { querySelector: () => null } as unknown as Document;
    expect(consumeBack(goBack, { state: { [NAV_DEPTH_KEY]: 3 }, document: doc })).toBe(true);
    expect(goBack).toHaveBeenCalledOnce();
  });
});
