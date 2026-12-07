/// 与 android/app/src/main/assets/default-subscriptions.json
/// 以及 web/src/lib/fixed-subscription.ts 保持一致。
const String kDefaultSubscriptionUrl =
    'https://cdn.jsdelivr.net/gh/PacteraSunChao/libretv-sources@main/a.json';

const String kDefaultSubscriptionName = 'LibreTV 源列表';

/// 可通过 `--dart-define=SUBSCRIPTION_URL=...` 覆盖默认订阅地址。
String get subscriptionUrl {
  const fromEnv = String.fromEnvironment('SUBSCRIPTION_URL');
  if (fromEnv.trim().isNotEmpty) return fromEnv.trim();
  return kDefaultSubscriptionUrl;
}
