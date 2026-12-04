'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Spinner } from './states';

/** 入队事件名与 download-manager 保持一致（避免循环依赖） */
const ADD_TASK_EVENT = 'libretv:add-download';
const PENDING_NAV_EVENT = 'libretv:pending-nav';

/**
 * 首次软导航容易卡的路由（本机 Node 装载 page 模块 + 前端分块）。
 * `/` 是启动页，不必列入。
 */
const COLD_PATHS = [
  '/watch',
  '/downloads',
  '/downloads/play',
  '/title',
  '/live',
  '/search',
  '/about',
] as const;

function isColdPath(pathname: string): boolean {
  if (pathname === '/watch' || pathname === '/title' || pathname === '/live' || pathname === '/search' || pathname === '/about') {
    return true;
  }
  return pathname === '/downloads' || pathname.startsWith('/downloads/');
}

/** 点击后立刻盖一层遮罩：软导航等 RSC/分块时不再「像没点上」 */
export function markPendingNav(href: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PENDING_NAV_EVENT, { detail: href }));
  }
}

/**
 * 冷路由预热 + 跳转遮罩：
 * - 首屏空闲后预取常用冷路由，并拉一次 HTML 预热本机 Node 模块；
 * - 顺带预加载点播/直播播放器 chunk；
 * - 入队下载时再预热下载相关页；
 * - 点进冷路由时立刻显示遮罩，pathname 变化后收起。
 */
export function RouteWarmer() {
  const router = useRouter();
  const pathname = usePathname() || '/';
  const [pending, setPending] = useState(false);

  useEffect(() => {
    setPending(false);
  }, [pathname]);

  useEffect(() => {
    let cancelled = false;

    const warmClient = () => {
      if (cancelled) return;
      for (const path of COLD_PATHS) {
        try {
          router.prefetch(path);
        } catch {
          /* ignore */
        }
        // 顺带打 HTML：Android 本机 Node 首次装载 page 模块往往要数秒
        void fetch(path, { credentials: 'same-origin', cache: 'force-cache' }).catch(() => {});
      }
      void import('@/components/player-shell');
      void import('@/components/live-player');
    };

    const ric = typeof window !== 'undefined' ? window.requestIdleCallback?.bind(window) : undefined;
    const handle = ric
      ? ric(() => warmClient(), { timeout: 2000 })
      : window.setTimeout(warmClient, 600);

    return () => {
      cancelled = true;
      if (ric && typeof handle === 'number') {
        window.cancelIdleCallback?.(handle);
      } else {
        window.clearTimeout(handle as number);
      }
    };
  }, [router]);

  useEffect(() => {
    const warmDownloads = () => {
      for (const path of ['/downloads', '/downloads/play'] as const) {
        try {
          router.prefetch(path);
        } catch {
          /* ignore */
        }
        void fetch(path, { credentials: 'same-origin', cache: 'force-cache' }).catch(() => {});
      }
    };
    window.addEventListener(ADD_TASK_EVENT, warmDownloads);
    return () => window.removeEventListener(ADD_TASK_EVENT, warmDownloads);
  }, [router]);

  useEffect(() => {
    const arm = (href: string | null | undefined) => {
      if (!href) return;
      try {
        const url = new URL(href, window.location.origin);
        if (url.origin !== window.location.origin) return;
        if (!isColdPath(url.pathname)) return;
        if (url.pathname === pathname) return;
        setPending(true);
      } catch {
        /* ignore */
      }
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const anchor = (e.target as Element | null)?.closest?.('a[href]');
      if (!anchor) return;
      arm(anchor.getAttribute('href'));
    };

    const onPending = (e: Event) => {
      arm((e as CustomEvent<string>).detail || '/watch');
    };

    window.addEventListener('click', onClick, true);
    window.addEventListener(PENDING_NAV_EVENT, onPending);
    return () => {
      window.removeEventListener('click', onClick, true);
      window.removeEventListener(PENDING_NAV_EVENT, onPending);
    };
  }, [pathname]);

  // 兜底：遮罩若因导航失败一直挂着，数秒后自动收起
  useEffect(() => {
    if (!pending) return;
    const t = window.setTimeout(() => setPending(false), 20000);
    return () => window.clearTimeout(t);
  }, [pending]);

  if (!pending) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-page/85"
      role="status"
      aria-live="polite"
      aria-label="正在打开页面"
    >
      <Spinner size="lg" />
    </div>
  );
}
