import { normalizeSubscriptionUrl } from './source-list';

/**
 * 应用内唯一允许的数据源订阅（SourceList）地址。
 * 与 android/app/src/main/assets/default-subscriptions.json 保持一致；
 * 客户端禁止以任何方式添加/删除/替换其它订阅 URL。
 */
export const FIXED_SUBSCRIPTION_URL =
  'https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json';

export const FIXED_SUBSCRIPTION_NAME = 'LibreTV 源列表';

/** 是否为应用内唯一允许的订阅地址（归一化后比较） */
export function isFixedSubscriptionUrl(raw: string): boolean {
  return normalizeSubscriptionUrl(raw) === FIXED_SUBSCRIPTION_URL;
}
