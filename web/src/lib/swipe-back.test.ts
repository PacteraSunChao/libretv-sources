import { describe, expect, it } from 'vitest';
import {
  decideSwipeEnd,
  decideSwipeMove,
  isEdgeStart,
  shouldIgnoreSwipeTarget,
  SWIPE_BACK_IGNORE_ATTR,
} from './swipe-back';

describe('isEdgeStart', () => {
  it('左缘内为 true', () => {
    expect(isEdgeStart(0)).toBe(true);
    expect(isEdgeStart(28)).toBe(true);
    expect(isEdgeStart(29)).toBe(false);
  });
});

describe('decideSwipeMove / decideSwipeEnd', () => {
  it('垂直占优 → cancel', () => {
    expect(decideSwipeMove(10, 30).action).toBe('cancel');
  });

  it('向左 → cancel', () => {
    expect(decideSwipeMove(-20, 2).action).toBe('cancel');
    expect(decideSwipeEnd(-40, 0, 100).action).toBe('cancel');
  });

  it('足够位移 → commit', () => {
    expect(decideSwipeEnd(90, 5, 200, { distance: 72, width: 375 }).action).toBe('commit');
  });

  it('位移不足但速度快 → commit', () => {
    expect(decideSwipeEnd(40, 0, 50, { distance: 72, velocity: 0.45, width: 375 }).action).toBe(
      'commit'
    );
  });

  it('位移与速度都不足 → cancel', () => {
    expect(decideSwipeEnd(30, 0, 200, { distance: 72, velocity: 0.45, width: 375 }).action).toBe(
      'cancel'
    );
  });
});

describe('shouldIgnoreSwipeTarget', () => {
  const mockEl = (match: (sel: string) => boolean) =>
    ({
      closest: (sel: string) => (match(sel) ? ({} as Element) : null),
      parentElement: null,
    }) as unknown as Element;

  it('显式忽略标记', () => {
    const el = mockEl((sel) => sel.includes(SWIPE_BACK_IGNORE_ATTR));
    expect(shouldIgnoreSwipeTarget(el)).toBe(true);
  });

  it('播放器区域', () => {
    const el = mockEl((sel) => sel.includes('.artplayer'));
    expect(shouldIgnoreSwipeTarget(el)).toBe(true);
  });

  it('普通节点不忽略', () => {
    const el = mockEl(() => false);
    expect(shouldIgnoreSwipeTarget(el)).toBe(false);
  });
});
