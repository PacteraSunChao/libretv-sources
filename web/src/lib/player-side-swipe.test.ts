import { describe, expect, it } from 'vitest';
import {
  SIDE_ZONE_RATIO,
  applyBrightnessDelta,
  applyVolumeDelta,
  formatBrightnessHint,
  formatVolumeHint,
  isLongPressZone,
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

describe('shouldLockVerticalSwipe', () => {
  it('竖向主导且超过阈值才锁定', () => {
    expect(shouldLockVerticalSwipe(2, 20)).toBe(true);
    expect(shouldLockVerticalSwipe(20, 10)).toBe(false);
    expect(shouldLockVerticalSwipe(0, 8)).toBe(false);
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
