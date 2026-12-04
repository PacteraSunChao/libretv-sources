'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from './icon';
import { Drawer } from './drawer';
import { MinePanel } from './mine-panel';
import { forceNavDepth, navigateRoot } from '@/lib/navigation-back';
import { markPendingNav } from '@/components/route-warmer';
import { cn } from '@/lib/utils';

type TabId = 'douban' | 'live' | 'search';

const PRIMARY_TABS: {
  id: TabId;
  href: string;
  label: string;
  icon: IconName;
  match: (p: string) => boolean;
}[] = [
  {
    id: 'douban',
    href: '/',
    label: '搜豆瓣',
    icon: 'grid',
    match: (p) => p === '/' || p.startsWith('/title'),
  },
  {
    id: 'live',
    href: '/live',
    label: '电视',
    icon: 'computerDesktop',
    match: (p) => p.startsWith('/live'),
  },
  {
    id: 'search',
    href: '/search',
    label: '搜片源',
    icon: 'search',
    match: (p) => p.startsWith('/search'),
  },
];

type ShellChromeValue = {
  openMine: () => void;
  closeMine: () => void;
  mineOpen: boolean;
};

const ShellChromeContext = createContext<ShellChromeValue | null>(null);

/** 页面顶栏可挂「我的」入口；抽屉状态由 AppShell 统一管理 */
export function useShellChrome(): ShellChromeValue {
  const ctx = useContext(ShellChromeContext);
  if (!ctx) {
    return {
      openMine: () => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('ltv-open-mine'));
        }
      },
      closeMine: () => {},
      mineOpen: false,
    };
  }
  return ctx;
}

export function openMinePanel() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ltv-open-mine'));
  }
}

export function AppShell({
  children,
  hideChrome = false,
}: {
  children: ReactNode;
  hideChrome?: boolean;
}) {
  if (hideChrome) return <>{children}</>;
  return (
    <Suspense fallback={<div className="min-h-screen bg-page">{children}</div>}>
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}

function AppShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname() || '/';
  const searchParams = useSearchParams();
  const router = useRouter();
  const [mineOpen, setMineOpen] = useState(false);

  const openMine = useCallback(() => setMineOpen(true), []);
  const closeMine = useCallback(() => setMineOpen(false), []);

  /** 主 Tab / Logo：replace + depth=0，互切不进返回栈 */
  const goRoot = useCallback(
    (href: string) => {
      // 首次切到 /live、/search：立刻遮罩；已在该 Tab 则不盖，避免遮罩卡住
      if ((href === '/live' || href === '/search') && pathname !== href) {
        markPendingNav(href);
      }
      navigateRoot(href, (url) => router.replace(url, { scroll: false }));
    },
    [router, pathname]
  );

  useEffect(() => {
    const h = () => setMineOpen(true);
    window.addEventListener('ltv-open-mine', h);
    return () => window.removeEventListener('ltv-open-mine', h);
  }, []);

  // 路由变化后再关「我的」：若在 Link onClick 里同步 closeMine，Drawer 会卸掉
  // 正在点击的 <Link>，部分 WebView / 首次冷路由下表现为点了「下载视频」不跳转或卡住很久。
  useEffect(() => {
    setMineOpen(false);
  }, [pathname]);

  // 壳一挂上就预取主 Tab + 常见子页；打开「我的」时再补下载/关于
  useEffect(() => {
    for (const path of ['/watch', '/downloads', '/title', '/live', '/search'] as const) {
      try {
        router.prefetch(path);
      } catch {
        /* ignore */
      }
    }
  }, [router]);

  useEffect(() => {
    if (!mineOpen) return;
    for (const path of ['/downloads', '/about'] as const) {
      try {
        router.prefetch(path);
      } catch {
        /* ignore */
      }
    }
  }, [mineOpen, router]);

  // 旧链 /mine → /?panel=mine 打开「我的」，随后清掉 query 避免反复弹出
  useEffect(() => {
    if (searchParams.get('panel') !== 'mine') return;
    openMine();
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('panel');
    const next = url.pathname + (url.searchParams.toString() ? `?${url.searchParams}` : '');
    window.history.replaceState({}, '', next);
    forceNavDepth(0);
  }, [searchParams, openMine]);

  const chrome = useMemo(
    () => ({ openMine, closeMine, mineOpen }),
    [openMine, closeMine, mineOpen]
  );

  const isActive = (tab: (typeof PRIMARY_TABS)[number]) => tab.match(pathname);

  return (
    <ShellChromeContext.Provider value={chrome}>
      <div className="min-h-screen flex md:flex-row flex-col bg-page">
        {/* Pad：持久左侧轨 —— md 图标轨 / lg 展开文案；底部「我的」 */}
        <aside className="hidden md:flex md:flex-col md:w-[4.75rem] lg:w-56 shrink-0 border-r border-line bg-surface/85 sticky top-0 h-screen py-5 px-2 lg:px-3 shell-rail-enter">
          <button
            type="button"
            onClick={() => goRoot('/')}
            className="flex items-center justify-center lg:justify-start gap-2.5 px-1 lg:px-2 mb-8"
            aria-label="LibreTV"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/icons/icon-512.png" alt="" className="w-9 h-9 rounded-xl shadow-sm ring-1 ring-line/50" />
            <span className="hidden lg:inline font-semibold brand-gradient text-lg tracking-wide">
              LibreTV
            </span>
          </button>

          <nav className="flex flex-col gap-1" aria-label="主导航">
            {PRIMARY_TABS.map((tab) => {
              const active = isActive(tab);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => goRoot(tab.href)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'group relative flex flex-col lg:flex-row items-center lg:gap-2.5',
                    'px-1.5 py-2.5 lg:px-3 rounded-xl text-[11px] lg:text-sm transition-all duration-200',
                    active
                      ? 'bg-accent/15 text-accent font-medium'
                      : 'text-muted hover:text-content hover:bg-hover'
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'absolute left-0 top-1/2 -translate-y-1/2 w-[3px] rounded-r-full bg-accent transition-all duration-200',
                      active ? 'h-5 opacity-100' : 'h-0 opacity-0'
                    )}
                  />
                  <Icon name={tab.icon} className="w-5 h-5" />
                  <span className="mt-1 lg:mt-0 leading-none">{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-auto pt-4 border-t border-line/70">
            {/* 底部「我的」：仅 Heroicons user outline，不显示文案（含 lg 展开轨） */}
            <button
              type="button"
              onClick={openMine}
              aria-label="我的"
              aria-pressed={mineOpen}
              className={cn(
                'w-full flex items-center justify-center lg:justify-start',
                'px-1.5 py-2.5 lg:px-3 rounded-xl transition-all duration-200',
                mineOpen
                  ? 'bg-accent/15 text-accent'
                  : 'text-muted hover:text-content hover:bg-hover'
              )}
            >
              <Icon name="user" className="w-5 h-5" />
            </button>
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col app-shell-pad md:pb-0">{children}</div>

        {/* Phone：仅 3 个主模式 */}
        <nav
          aria-label="底部导航"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-line bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
        >
          <div className="grid grid-cols-3 h-14">
            {PRIMARY_TABS.map((tab) => {
              const active = isActive(tab);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => goRoot(tab.href)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors duration-200',
                    active ? 'text-accent' : 'text-muted'
                  )}
                >
                  <Icon name={tab.icon} className="w-5 h-5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </nav>

        <Drawer
          open={mineOpen}
          onClose={closeMine}
          title="我的"
          width="max-w-md"
          mobileFull
          resetScrollKey={mineOpen ? 'mine-open' : 'mine-closed'}
        >
          <MinePanel onNavigate={closeMine} />
        </Drawer>
      </div>
    </ShellChromeContext.Provider>
  );
}

/** Phone 顶栏右侧「我的」：仅 user outline 图标，无文案、不用品牌 LOGO */
export function MineEntryButton({ className }: { className?: string }) {
  const { openMine, mineOpen } = useShellChrome();
  return (
    <button
      type="button"
      onClick={openMine}
      aria-label="我的"
      aria-pressed={mineOpen}
      title="我的"
      className={cn(
        'md:hidden shrink-0 p-2 rounded-full ring-1 ring-line/70 bg-chip/80 text-muted',
        'hover:bg-hover hover:text-content transition-colors duration-200',
        mineOpen && 'bg-accent/15 text-accent ring-accent/40',
        className
      )}
    >
      <Icon name="user" className="w-5 h-5" />
    </button>
  );
}
