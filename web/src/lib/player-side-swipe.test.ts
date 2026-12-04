import { describe, expect, it } from 'vitest';
import {
  SIDE_ZONE_RATIO,
  applyBrightnessDelta,
  applyVolumeDelta,
  formatBrightnessHint,
  formatVolumeHint,
  isLongPressZone,
  resolveEdgeGestureAxis,
  shouldLockVerticalSwipe,
  sideSwipeKind,
} from './player-side-swipe';

describe('sideSwipeKind / isLongPressZone', () => {
  it('左右各 1/4 为亮度/音量，中间为长按区', () => {
    const w = 400;
    const edge = w * SIDE_ZONE_RATIO; // 100
    expect(sideSwipeKind(10, w)).toBe('brightness');
    expect(sideSwipeKind(edge - 1, w)).toBe('brightness');
    expect(sideSwipeKind(edge, w)).toBeNull();
    expect(sideSwipeKind(w / 2, w)).toBeNull();
    expect(sideSwipeKind(w - edge - 1, w)).toBeNull();
    expect(sideSwipeKind(w - edge, w)).toBe('volume');
    expect(sideSwipeKind(w - 10, w)).toBe('volume');

    expect(isLongPressZone(w / 2, w)).toBe(true);
    expect(isLongPressZone(10, w)).toBe(false);
    expect(isLongPressZone(w - 10, w)).toBe(false);
  });

  it('无效宽度返回 null', () => {
    expect(sideSwipeKind(10, 0)).toBeNull();
  });
});

describe('resolveEdgeGestureAxis', () => {
  it('未过阈值不定轴', () => {
    expect(resolveEdgeGestureAxis(5, 10)).toBeNull();
    expect(resolveEdgeGestureAxis(0, 8)).toBeNull();
  });

  it('竖向明显占优 → vertical；横向占优 → horizontal', () => {
    expect(resolveEdgeGestureAxis(2, 40)).toBe('vertical');
    expect(resolveEdgeGestureAxis(40, 2)).toBe('horizontal');
    expect(shouldLockVerticalSwipe(2, 40)).toBe(true);
    expect(shouldLockVerticalSwipe(40, 2)).toBe(false);
  });

  it('斜滑两边都不占优时继续等待', () => {
    expect(resolveEdgeGestureAxis(30, 30)).toBeNull();
    expect(resolveEdgeGestureAxis(25, 30)).toBeNull();
  });
});

describe('applyVolumeDelta / applyBrightnessDelta', () => {
  it('上滑增大音量', () => {
    expect(applyVolumeDelta(0.5, -100, 200)).toBeCloseTo(1, 5);
    expect(applyVolumeDelta(0.5, 100, 200)).toBeCloseTo(0, 5);
  });

  it('亮度有上下限', () => {
    expect(applyBrightnessDelta(1, -200, 100)).toBe(1.8);
    expect(applyBrightnessDelta(1, 200, 100)).toBe(0.2);
  });
});

describe('hint', () => {
  it('格式化百分比文案', () => {
    expect(formatVolumeHint(0.42)).toBe('音量 42%');
    expect(formatBrightnessHint(1)).toBe('亮度 100%');
  });
});
