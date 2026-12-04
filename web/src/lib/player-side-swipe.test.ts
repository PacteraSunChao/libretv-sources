import { describe, expect, it } from 'vitest';
import {
  applyBrightnessDelta,
  applyVolumeDelta,
  formatBrightnessHint,
  formatVolumeHint,
  shouldLockVerticalSwipe,
  sideSwipeKind,
} from './player-side-swipe';

describe('sideSwipeKind', () => {
  it('左半亮度右半音量', () => {
    expect(sideSwipeKind(10, 200)).toBe('brightness');
    expect(sideSwipeKind(99, 200)).toBe('brightness');
    expect(sideSwipeKind(100, 200)).toBe('volume');
    expect(sideSwipeKind(190, 200)).toBe('volume');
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
