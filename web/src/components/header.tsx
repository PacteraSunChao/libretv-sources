'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { SourceManagerDrawer } from './source-manager';
import { Icon } from './icon';
import { SearchHistoryDropdown, useSearchHistory } from './search-history';
import { MineEntryButton } from './app-shell';
import { navigateRoot } from '@/lib/navigation-back';
import { markPendingNav } from '@/components/route-warmer';
import { cn } from '@/lib/utils';

/**
 * 顶栏：大点击区搜索入口（影视化）。
 * showSearch 时写入的是「搜片源」历史，勿挂在搜豆瓣页。
 * 运维设置默认不露出，由 HiddenSettingsListener + openHiddenSettings 触发。
 * Phone 右侧「我的」走侧栏抽屉，不再占用底 Tab。
 */
export function Header({
  showSearch = true,
  compact = false,
  showMine = true,
  title,
  onSearchSubmit,
}: {
  showSearch?: boolean;
  compact?: boolean;
  showMine?: boolean;
  /** 无搜索时显示的标题（如「电视」） */
  title?: string;
  onSearchSubmit?: (q: string) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const searchHistory = useSearchHistory(query);

  const submitSearch = (text: string) => {
    const q = text.trim().slice(0, 100);
    if (!q) return;
    searchHistory.close();
    searchHistory.record(q);
    if (onSearchSubmit) onSearchSubmit(q);
    else {
      const href = `/search?s=${encodeURIComponent(q)}`;
      markPendingNav(href);
      router.push(href, { scroll: false });
    }
  };

  const pickHistory = (text: string) => {
    setQuery(text);
    submitSearch(text);
  };

  return (
    <header className="sticky top-0 z-40 bg-surface/90 backdrop-blur border-b border-line">
      <div className={cn('max-w-6xl mx-auto px-4 flex items-center gap-3', compact ? 'h-12' : 'h-14')}>
        <button
          type="button"
          aria-label="搜豆瓣"
          className="flex items-center gap-2 shrink-0 md:hidden"
          onClick={() => navigateRoot('/', (url) => router.replace(url, { scroll: false }))}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icons/icon-512.png" alt="" className="w-7 h-7 rounded-lg" />
          {!showSearch && (
            <span className="font-semibold brand-gradient">{title || 'LibreTV'}</span>
          )}
        </button>

        {!showSearch && title && (
          <h1 className="hidden md:block text-sm font-semibold text-content tracking-wide">{title}</h1>
        )}

        {showSearch && (
          <form
            className="flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              submitSearch(query);
            }}
          >
            <div ref={searchHistory.containerRef} className="relative">
              <Icon
                name="search"
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-faint pointer-events-none"
              />
              <input
                className={cn(
                  'input w-full h-10 pl-9 pr-3 rounded-full bg-chip border-line',
                  searchHistory.visible && 'rounded-b-none border-accent border-b-line'
                )}
                aria-label="搜索播放资源"
                placeholder="搜索播放资源…"
                value={query}
                maxLength={100}
                onChange={(e) => {
                  setQuery(e.target.value);
                  searchHistory.resetActive();
                }}
                onFocus={searchHistory.onFocus}
                onKeyDown={(e) => searchHistory.onKeyDown(e, pickHistory)}
                role="combobox"
                aria-expanded={searchHistory.visible}
                aria-controls="header-search-history"
                aria-autocomplete="list"
              />
              {searchHistory.visible && (
                <SearchHistoryDropdown
                  id="header-search-history"
                  matches={searchHistory.matches}
                  activeIndex={searchHistory.activeIndex}
                  onPick={pickHistory}
                  onRemove={searchHistory.remove}
                  onClearAll={searchHistory.clearAll}
                />
              )}
            </div>
          </form>
        )}

        {!showSearch && <div className="flex-1" />}

        {showMine && <MineEntryButton />}
      </div>
    </header>
  );
}

/** 供「我的 → 关于」长按打开运维设置 */
export function openHiddenSettings() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ltv-open-settings'));
  }
}

export function HiddenSettingsListener() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = () => setOpen(true);
    window.addEventListener('ltv-open-settings', h);
    return () => window.removeEventListener('ltv-open-settings', h);
  }, []);
  return <SourceManagerDrawer open={open} onClose={() => setOpen(false)} />;
}
