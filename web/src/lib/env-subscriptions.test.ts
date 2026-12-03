import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIXED_SUBSCRIPTION_URL } from './fixed-subscription';
import { getEnvSubscriptions } from './env-subscriptions';

/**
 * DEFAULT_SUBSCRIPTIONS 解析单测。
 * 重点：未配置返回空、仅放行固定 a.json、refreshDays 夹取、地址归一化去重。
 */

const KEY = 'DEFAULT_SUBSCRIPTIONS';
const original = process.env[KEY];

beforeEach(() => {
  delete process.env[KEY];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  if (original === undefined) delete process.env[KEY];
  else process.env[KEY] = original;
  vi.restoreAllMocks();
});

const set = (value: unknown) => {
  process.env[KEY] = typeof value === 'string' ? value : JSON.stringify(value);
};

describe('getEnvSubscriptions', () => {
  it('未设置 / 空值 / 空数组都返回空——不内置任何默认订阅', () => {
    expect(getEnvSubscriptions()).toEqual([]);
    set('   ');
    expect(getEnvSubscriptions()).toEqual([]);
    set([]);
    expect(getEnvSubscriptions()).toEqual([]);
  });

  it('只保留固定 a.json，其它 URL 被过滤', () => {
    set([
      'https://a.example.com/list.json',
      { url: FIXED_SUBSCRIPTION_URL, name: 'LibreTV 源列表', refreshDays: 1 },
      { url: 'https://b.example.com/list.json', name: '备用' },
    ]);

    expect(getEnvSubscriptions()).toEqual([
      { url: FIXED_SUBSCRIPTION_URL, name: 'LibreTV 源列表', refreshDays: 1 },
    ]);
  });

  it('支持字符串与对象两种元素（仅固定 URL）', () => {
    set([FIXED_SUBSCRIPTION_URL, { url: FIXED_SUBSCRIPTION_URL + '/', name: '名称优先' }]);

    expect(getEnvSubscriptions()).toEqual([
      { url: FIXED_SUBSCRIPTION_URL, name: undefined, refreshDays: undefined },
    ]);
  });

  it('refreshDays 夹在 1-365，非法值视为未配置', () => {
    set([
      { url: FIXED_SUBSCRIPTION_URL, refreshDays: 10 },
    ]);
    expect(getEnvSubscriptions().map((s) => s.refreshDays)).toEqual([10]);

    set([{ url: FIXED_SUBSCRIPTION_URL, refreshDays: 0 }]);
    expect(getEnvSubscriptions()[0].refreshDays).toBeUndefined();

    set([{ url: FIXED_SUBSCRIPTION_URL, refreshDays: 999 }]);
    expect(getEnvSubscriptions()[0].refreshDays).toBe(365);

    set([{ url: FIXED_SUBSCRIPTION_URL, refreshDays: '7' }]);
    expect(getEnvSubscriptions()[0].refreshDays).toBe(7);
  });

  it('地址归一化后去重：尾斜杠与空的 ? / # 视为同一订阅，名称取首次出现', () => {
    set([
      { url: FIXED_SUBSCRIPTION_URL + '/', name: '首个' },
      { url: FIXED_SUBSCRIPTION_URL + '?', name: '第二个' },
      { url: FIXED_SUBSCRIPTION_URL + '#', name: '第三个' },
    ]);

    expect(getEnvSubscriptions()).toEqual([
      { url: FIXED_SUBSCRIPTION_URL, name: '首个', refreshDays: undefined },
    ]);
  });

  it('任一项非法则整体忽略（与 DEFAULT_SOURCES 的容错策略一致）', () => {
    set([FIXED_SUBSCRIPTION_URL, 'ftp://a.example.com/list.json']);
    expect(getEnvSubscriptions()).toEqual([]);

    set({ url: FIXED_SUBSCRIPTION_URL });
    expect(getEnvSubscriptions()).toEqual([]);
  });

  it('refreshDays 不影响地址去重：重复条目仍只保留一条', () => {
    set([
      { url: FIXED_SUBSCRIPTION_URL, refreshDays: 10 },
      { url: FIXED_SUBSCRIPTION_URL, refreshDays: 30 },
    ]);

    expect(getEnvSubscriptions()).toEqual([
      { url: FIXED_SUBSCRIPTION_URL, name: undefined, refreshDays: 10 },
    ]);
  });
});
