'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/header';
import { AppShell } from '@/components/app-shell';
import { DetailModal } from '@/components/detail-modal';
import { AggregatedCard, aggregateResults, DoubanCard } from '@/components/video-card';
import { PosterGrid } from '@/components/poster-grid';
import { useAppStore, resolveSource, isInDisabledSubscription, isSourceDisabled } from '@/lib/store';
import { api } from '@/lib/client-api';
import type { SearchResultItem, SourceSearchOutcome } from '@/lib/types';
import { SearchHistoryDropdown, useSearchHistory } from '@/components/search-history';
import { cn, formatDisableTtl, validateSourceUrl } from '@/lib/utils';
import { useToast } from '@/components/toast';
import { EmptyState } from '@/components/states';
import { Icon } from '@/components/icon';

const RESULT_PAGE_SIZE = 60;

export default function SearchPage() {
  return (
    <Suspense>
      <SearchContent />
    </Suspense>
  );
}

function SearchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const urlQuery = searchParams.get('s') || '';
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const subscriptions = useAppStore((s) => s.subscriptions);
  const [input, setInput] = useState(urlQuery);
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  const [streamedOutcomes, setStreamedOutcomes] = useState<SourceSearchOutcome[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (urlQuery) setInput(urlQuery);
  }, [urlQuery]);

  const sourceName = (key: string) =>
    customAPIs.find((a) => a.key === key)?.name ??
    envSources.find((a) => a.key === key)?.name ??
    key;

  const selectedSources = useMemo(() => {
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      .filter((s) => !isSourceDisabled({ sourceHealth }, s.key))
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, sourceHealth, subscriptions]);

  const searchQuery = useQuery({
    queryKey: ['search', urlQuery, selectedKeys, yellowFilter],
    queryFn: ({ signal }) => {
      setStreamedOutcomes([]);
      return api.search(urlQuery.slice(0, 100), selectedSources, yellowFilter, {
        signal,
        onSource: (outcome) => {
          setStreamedOutcomes((prev) => [...prev, outcome]);
          for (const ev of useAppStore.getState().recordSourceHealth([outcome])) {
            toast(
              ev.permanent
                ? `「${sourceName(ev.key)}」多次失败，已暂停参与搜索`
                : `「${sourceName(ev.key)}」连续失败，已停用 ${formatDisableTtl(ev.ttlMs ?? 0)}`,
              'warning'
            );
          }
        },
      });
    },
    enabled: Boolean(urlQuery) && selectedSources.length > 0,
    staleTime: 300_000,
  });

  const searchHistory = useSearchHistory(input);

  const runSearch = (q: string) => {
    const query = q.trim().slice(0, 100);
    if (!query) {
      toast('请输入搜索内容', 'info');
      inputRef.current?.focus();
      return;
    }
    if (selectedSources.length === 0) {
      toast('源列表同步中，请稍后再试', 'warning');
      return;
    }
    router.push(`/search?s=${encodeURIComponent(query)}`, { scroll: false });
    searchHistory.record(query);
  };

  const isSearching = Boolean(urlQuery) && searchQuery.isFetching && !searchQuery.data;
  const streamedList = useMemo(
    () => streamedOutcomes.flatMap((o) => o.list),
    [streamedOutcomes]
  );
  const list = useMemo(
    () => searchQuery.data?.list ?? (isSearching ? streamedList : []),
    [searchQuery.data, isSearching, streamedList]
  );
  const groups = useMemo(() => aggregateResults(list), [list]);
  const [visibleCount, setVisibleCount] = useState(RESULT_PAGE_SIZE);
  const visibleGroups = useMemo(() => groups.slice(0, visibleCount), [groups, visibleCount]);
  useEffect(() => setVisibleCount(RESULT_PAGE_SIZE), [groups]);

  return (
    <AppShell>
      <Header
        showSearch
        onSearchSubmit={(q) => runSearch(q)}
      />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-4">
        <h1 className="sr-only">搜索</h1>

        {/* 首屏无关键词时展示大搜索区 */}
        {!urlQuery && (
          <section className="flex flex-col items-center mt-10 mb-8">
            <p className="text-muted text-sm mb-4">输入片名，聚合多源结果</p>
            <div ref={searchHistory.containerRef} className="relative w-full max-w-2xl">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch(input);
                }}
              >
                <div
                  className={cn(
                    'flex items-stretch min-h-12 pl-4 border rounded-xl border-line bg-chip',
                    'focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/40',
                    searchHistory.visible && 'rounded-b-none border-accent'
                  )}
                >
                  <input
                    ref={inputRef}
                    className="flex-1 min-w-0 pr-2 bg-transparent text-sm focus:outline-none"
                    placeholder="输入影片名称..."
                    value={input}
                    maxLength={100}
                    onChange={(e) => {
                      setInput(e.target.value);
                      searchHistory.resetActive();
                    }}
                    onFocus={searchHistory.onFocus}
                    onKeyDown={(e) =>
                      searchHistory.onKeyDown(e, (t) => {
                        setInput(t);
                        runSearch(t);
                      })
                    }
                    aria-label="搜索影片"
                  />
                  <button type="submit" className="btn-primary !rounded-l-none !rounded-r-xl px-4">
                    <Icon name="search" className="w-4 h-4" />
                    搜索
                  </button>
                </div>
              </form>
              {searchHistory.visible && (
                <SearchHistoryDropdown
                  id="search-page-history"
                  matches={searchHistory.matches}
                  activeIndex={searchHistory.activeIndex}
                  onPick={(t) => {
                    setInput(t);
                    runSearch(t);
                  }}
                  onRemove={searchHistory.remove}
                  onClearAll={searchHistory.clearAll}
                />
              )}
            </div>
          </section>
        )}

        {urlQuery && (
          <section aria-label="搜索结果" className="mb-10">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm text-muted">
                “<span className="text-content">{urlQuery}</span>” 的搜索结果
                {isSearching ? (
                  <span className="text-faint">
                    （已就绪 {streamedOutcomes.length}/{selectedSources.length} 个源…）
                  </span>
                ) : (
                  searchQuery.data && (
                    <span className="text-faint">（{groups.length} 部）</span>
                  )
                )}
              </h2>
            </div>

            {selectedSources.length === 0 ? (
              <EmptyState
                icon="search"
                title="正在同步片源"
                description="首次启动会静默拉取订阅源，请稍候再搜"
                className="!py-16"
              />
            ) : list.length > 0 ? (
              <>
                {/* Phone/Pad：优先海报网格；多源聚合用卡片列表兜底宽屏 */}
                <div className="md:hidden">
                  <PosterGrid dense>
                    {visibleGroups.map((group) => {
                      const first = group.items[0];
                      return (
                        <DoubanCard
                          key={group.key}
                          item={{
                            title: group.name,
                            cover: group.pic || '',
                            rating: group.remarks,
                          }}
                          onClick={() => setDetailItem(first)}
                        />
                      );
                    })}
                  </PosterGrid>
                </div>
                <div className="hidden md:grid grid-cols-2 lg:grid-cols-3 gap-3 items-start">
                  {visibleGroups.map((group) => (
                    <AggregatedCard
                      key={group.key}
                      group={group}
                      sources={selectedSources}
                      onOpen={(item) => setDetailItem(item)}
                    />
                  ))}
                </div>
                {groups.length > visibleCount && (
                  <div className="flex justify-center mt-4">
                    <button
                      className="btn-ghost btn-sm"
                      onClick={() => setVisibleCount((v) => v + RESULT_PAGE_SIZE)}
                    >
                      加载更多（还有 {groups.length - visibleCount} 部）
                    </button>
                  </div>
                )}
              </>
            ) : isSearching ? (
              <ResultsSkeleton />
            ) : (
              <EmptyState
                icon="search"
                title="没有找到匹配的结果"
                description="请尝试其他关键词"
                className="!py-16"
              />
            )}
          </section>
        )}
      </main>
      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </AppShell>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid grid-cols-3 md:grid-cols-5 gap-2.5">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i}>
          <div className="aspect-[2/3] rounded-lg bg-chip animate-pulse" />
          <div className="h-3 mt-2 rounded bg-chip animate-pulse" />
        </div>
      ))}
    </div>
  );
}
