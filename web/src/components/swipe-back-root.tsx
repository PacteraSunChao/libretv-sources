'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  canNavigateBack,
  hasCloseableOverlay,
  installHistoryDepthTracking,
  navigateBack,
} from '@/lib/navigation-back';
import { attachSwipeBackGesture } from '@/lib/swipe-back';

/**
 * 全站滑动返回根：挂在 Providers 下，覆盖 AppShell 页与 /watch 等无壳页。
 * - 跟踪 history 深度
 * - 左缘触摸滑动 → navigateBack（与按钮 / 安卓系统返回同一管线）
 * - 有可关浮层时即使 depth=0 也允许起手（先关面板）
 * - 暴露 window.__ltvConsumeBack 给 Android 系统返回
 */
export function SwipeBackRoot() {
  const router = useRouter();
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    installHistoryDepthTracking();

    const go = () => router.back();
    const consume = () => navigateBack(go);
    window.__ltvConsumeBack = consume;

    const detach = attachSwipeBackGesture({
      canStart: () => canNavigateBack() || hasCloseableOverlay(),
      onBack: consume,
      onProgress: setProgress,
    });

    return () => {
      detach();
      if (window.__ltvConsumeBack === consume) delete window.__ltvConsumeBack;
    };
  }, [router]);

  if (progress <= 0) return null;

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-y-0 left-0 z-[100] w-1 rounded-r-full bg-accent/80 transition-[opacity,transform] duration-75"
      style={{
        opacity: 0.25 + progress * 0.75,
        transform: `scaleY(${0.35 + progress * 0.65})`,
      }}
    />
  );
}
