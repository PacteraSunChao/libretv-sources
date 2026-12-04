import { describe, expect, it } from 'vitest';
import { orphanStatusesToReclaim } from './download-resume';

describe('orphanStatusesToReclaim', () => {
  it('无运行句柄的 downloading 需回收为 waiting', () => {
    expect(orphanStatusesToReclaim('downloading', false)).toBe(true);
  });

  it('paused 不自动回收（保留用户暂停，点继续再开）', () => {
    expect(orphanStatusesToReclaim('paused', false)).toBe(false);
  });

  it('仍有句柄或排队/终态不回收', () => {
    expect(orphanStatusesToReclaim('downloading', true)).toBe(false);
    expect(orphanStatusesToReclaim('waiting', false)).toBe(false);
    expect(orphanStatusesToReclaim('completed', false)).toBe(false);
    expect(orphanStatusesToReclaim('error', false)).toBe(false);
  });
});
