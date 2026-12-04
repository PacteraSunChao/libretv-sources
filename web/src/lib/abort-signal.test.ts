import { describe, expect, it } from 'vitest';
import { abortSignalAny, abortSignalTimeout, installAbortSignalPolyfill } from './abort-signal';

describe('abortSignalAny', () => {
  it('任一源信号 abort 即触发组合信号', () => {
    const a = new AbortController();
    const b = new AbortController();
    const merged = abortSignalAny([a.signal, b.signal]);
    expect(merged.aborted).toBe(false);
    b.abort();
    expect(merged.aborted).toBe(true);
  });

  it('源信号已 aborted 时立即 aborted', () => {
    const a = new AbortController();
    a.abort();
    const merged = abortSignalAny([a.signal]);
    expect(merged.aborted).toBe(true);
  });
});

describe('abortSignalTimeout', () => {
  it('超时后 abort', async () => {
    // 原生 AbortSignal.timeout 不吃 vitest fake timers，用真实短延时
    const s = abortSignalTimeout(30);
    expect(s.aborted).toBe(false);
    await new Promise((r) => setTimeout(r, 60));
    expect(s.aborted).toBe(true);
  });
});

describe('installAbortSignalPolyfill', () => {
  it('可补齐缺失的静态方法', () => {
    const AS = AbortSignal as unknown as {
      any?: unknown;
      timeout?: unknown;
    };
    const prevAny = AS.any;
    const prevTimeout = AS.timeout;
    try {
      delete AS.any;
      delete AS.timeout;
      installAbortSignalPolyfill();
      expect(typeof AS.any).toBe('function');
      expect(typeof AS.timeout).toBe('function');
      const c = new AbortController();
      const m = (AS.any as (s: AbortSignal[]) => AbortSignal)([c.signal]);
      expect(m.aborted).toBe(false);
      c.abort();
      expect(m.aborted).toBe(true);
    } finally {
      AS.any = prevAny;
      AS.timeout = prevTimeout;
    }
  });
});
