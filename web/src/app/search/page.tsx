'use client';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AppShell, MineEntryButton } from '@/components/app-shell';
import { DetailModal } from '@/components/detail-modal';
import { DensePoster } from '@/components/dense-poster';
import { PosterGrid } from '@/components/poster-grid';
import { CinemaSectionTitle, KeywordChip } from '@/components/cinema-primitives';
import { SearchHistoryDropdown, useSearchHistory } from '@/components/search-history';
import { EmptyState } from '@/components/states';
import { Icon } from '@/components/icon';
import { useToast } from '@/components/toast';
import { useAppStore, resolveSource, isInDisabledSubscription, isSourceDisabled } from '@/lib/store';
import { api } from '@/lib/client-api';
import type { SearchResultItem, SourceSearchOutcome } from '@/lib/types';
import { aggregateResults } from '@/components/video-card';
import { compactRemarks } from '@/lib/remarks';
import { cn, formatDisableTtl, validateSourceUrl } from '@/lib/utils';

const RESULT_PAGE_SIZE = 60;

/**
 * 搜片源：纯播放资源搜索引擎。
 * 无豆瓣海报流 / 推荐 Hero；大搜索框 + 历史 + 多源结果。
 * 搜索历史仅本页写入，与「搜豆瓣」隔离。
 */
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
    searchHistory.close();
    // 已在搜片源根 Tab：改 query 用 replace，避免每次搜索多一层返回栈
    router.replace(`/search?s=${encodeURIComponent(query)}`, { scroll: false });
    searchHistory.record(query);
  };

  const clearQuery = () => {
    setInput('');
    router.replace('/search', { scroll: false });
    requestAnimationFrame(() => inputRef.current?.focus());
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

  const historyTerms = searchHistory.matches.map((h) => h.text);

  return (
    <AppShell>
      <div className="sticky top-0 z-40 bg-page/95 backdrop-blur border-b border-line">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-start gap-2">
          <div ref={searchHistory.containerRef} className="relative flex-1 min-w-0">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(input);
              }}
            >
              <div
                className={cn(
                  'flex items-center min-h-[3.25rem] gap-2 pl-4 pr-1.5 rounded-2xl border border-line bg-chip/90',
                  'focus-within:border-accent focus-within:ring-1 focus-within:ring-accent/35',
                  'transition-[border-color,box-shadow] duration-200',
                  searchHistory.visible && 'rounded-b-none border-accent'
                )}
              >
                <Icon name="search" className="w-5 h-5 text-faint shrink-0" />
                <input
                  ref={inputRef}
                  className="flex-1 min-w-0 h-12 bg-transparent text-base text-content placeholder:text-faint focus:outline-none"
                  placeholder="输入片名，聚合订阅源搜索播放资源…"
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
                  role="combobox"
                  aria-expanded={searchHistory.visible}
                  aria-controls="search-page-history"
                  aria-autocomplete="list"
                  aria-label="搜索播放资源"
                  autoFocus={!urlQuery}
                />
                {input && (
                  <button
                    type="button"
                    aria-label="清除"
                    className="p-2 rounded-full text-faint hover:text-content hover:bg-hover transition-colors"
                    onClick={clearQuery}
                  >
                    <Icon name="close" className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="submit"
                  className="btn-primary !rounded-xl h-10 px-4 shrink-0"
                  aria-label="搜索"
                >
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
          <MineEntryButton className="mt-2" />
        </div>
      </div>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-4">
        <h1 className="sr-only">搜片源</h1>

        {!urlQuery && (
          <div className="search-idle-enter space-y-8 pt-6 pb-10">
            {historyTerms.length > 0 ? (
              <section aria-label="搜索历史">
                <CinemaSectionTitle
                  title="最近搜索"
                  action={
                    <button
                      type="button"
                      className="text-xs text-faint hover:text-danger transition-colors"
                      onClick={() => void searchHistory.clearAll()}
                    >
                      清空
                    </button>
                  }
                />
                <div className="flex flex-wrap gap-2">
                  {historyTerms.map((term) => (
                    <KeywordChip
                      key={term}
                      onClick={() => runSearch(term)}
                      onRemove={() => searchHistory.remove(term)}
                    >
                      {term}
                    </KeywordChip>
                  ))}
                </div>
              </section>
            ) : (
              <EmptyState
                icon="search"
                title="输入片名开始搜索"
                description="聚合多源在线结果，支持电影、剧集与综艺"
                className="!py-12 !border-0"
              />
            )}
          </div>
        )}

        {urlQuery && (
          <section aria-label="搜索结果" className="pb-8">
            <div className="flex items-baseline justify-between gap-3 mb-3">
              <p className="text-sm text-muted min-w-0">
                “<span className="text-content">{urlQuery}</span>” 的播放资源
                {isSearching ? (
                  <span className="text-faint">
                    {' '}
                    · 已就绪 {streamedOutcomes.length}/{selectedSources.length} 源
                  </span>
                ) : (
                  searchQuery.data && (
                    <span className="text-faint"> · {groups.length} 部</span>
                  )
                )}
              </p>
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
                <PosterGrid dense className="category-grid-enter">
                  {visibleGroups.map((group, i) => {
                    const first = group.items[0];
                    const multi = group.items.length > 1;
                    const remarks = compactRemarks(group.remarks);
                    return (
                      <DensePoster
                        key={group.key}
                        title={group.name}
                        cover={group.pic}
                        rating={remarks || undefined}
                        badge={multi ? `${group.items.length}源` : undefined}
                        meta={[group.year, group.typeName].filter(Boolean).join(' · ') || undefined}
                        index={i}
                        onClick={() => setDetailItem(first)}
                      />
                    );
                  })}
                </PosterGrid>
                {groups.length > visibleCount && (
                  <div className="flex justify-center mt-5">
                    <button
                      type="button"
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
                title="没有找到匹配的播放资源"
                description="换个关键词，或先到「搜豆瓣」确认片名"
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
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i}>
          <div className="poster-aspect rounded-sm bg-chip animate-pulse" />
          <div className="h-3 mt-2 w-3/4 rounded bg-chip animate-pulse" />
        </div>
      ))}
    </div>
  );
}
