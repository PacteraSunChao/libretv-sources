'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, type ReactNode } from 'react';
import { Icon, type IconName } from './icon';
import { cn } from '@/lib/utils';

type TabId = 'home' | 'category' | 'live' | 'search' | 'mine';

const TABS: { id: TabId; href: string; label: string; icon: IconName; match: (p: string) => boolean }[] = [
  { id: 'home', href: '/', label: '首页', icon: 'home', match: (p) => p === '/' },
  {
    id: 'category',
    href: '/category',
    label: '分类',
    icon: 'grid',
    match: (p) => p.startsWith('/category'),
  },
  {
    id: 'live',
    href: '/live',
    label: '直播',
    icon: 'bolt',
    match: (p) => p.startsWith('/live'),
  },
  {
    id: 'search',
    href: '/search',
    label: '搜索',
    icon: 'search',
    match: (p) => p.startsWith('/search'),
  },
  { id: 'mine', href: '/mine', label: '我的', icon: 'user', match: (p) => p.startsWith('/mine') },
];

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
  const homeHasSearch = pathname === '/' && Boolean(searchParams.get('s'));

  const isActive = (tab: (typeof TABS)[number]) => {
    if (tab.id === 'search') return tab.match(pathname) || homeHasSearch;
    if (tab.id === 'home') return pathname === '/' && !homeHasSearch;
    return tab.match(pathname);
  };

  return (
    <div className="min-h-screen flex md:flex-row flex-col bg-page">
      <aside className="hidden md:flex md:flex-col md:w-52 lg:w-56 shrink-0 border-r border-line bg-surface/80 sticky top-0 h-screen py-5 px-3">
        <Link href="/" className="flex items-center gap-2 px-2 mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-512.png" alt="" className="w-8 h-8 rounded-lg" />
          <span className="font-semibold brand-gradient text-lg tracking-wide">LibreTV</span>
        </Link>
        <nav className="flex flex-col gap-1" aria-label="主导航">
          {TABS.map((tab) => {
            const active = isActive(tab);
            return (
              <Link
                key={tab.id}
                href={tab.href}
                className={cn(
                  'flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm transition-colors',
                  active
                    ? 'bg-accent/15 text-accent font-medium'
                    : 'text-muted hover:text-content hover:bg-hover'
                )}
              >
                <Icon name={tab.icon} className="w-5 h-5" />
                {tab.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col app-shell-pad md:pb-0">{children}</div>

      <nav
        aria-label="底部导航"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-line bg-surface/95 backdrop-blur pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14">
          {TABS.map((tab) => {
            const active = isActive(tab);
            return (
              <Link
                key={tab.id}
                href={tab.href}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 text-[11px] transition-colors',
                  active ? 'text-accent' : 'text-muted'
                )}
              >
                <Icon name={tab.icon} className="w-5 h-5" />
                {tab.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
