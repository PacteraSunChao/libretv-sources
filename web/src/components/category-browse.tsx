'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import {
  BROWSE_CATEGORIES,
  BROWSE_FILTERS,
  BROWSE_SORTS,
  EMPTY_BROWSE_FILTERS,
  type BrowseCategoryId,
  type BrowseFilterState,
  type DoubanExploreSort,
} from '@/lib/douban-categories';
import {
  EXPLORE_PAGE_SIZE,
  mergeRecommendationPages,
  nextRecommendationOffset,
} from '@/lib/recommendation-pages';
import { openHiddenSettings } from './header';
import { MineEntryButton } from './app-shell';
import { PosterGrid } from './poster-grid';
import { EmptyState, ErrorState, Spinner } from './states';
import { SmartImage } from './smart-image';
import { Icon } from './icon';
import type { DoubanSuggestItem } from '@/lib/types';

/** 点选豆瓣条目后进入 /title 子页所需字段 */
export type DoubanPick = {
  title: string;
  id?: string;
  cover?: string;
  year?: string;
  rating?: string;
  isTv?: boolean;
};

/**
 * 搜豆瓣：对齐豆瓣「选电影 / 选剧集」多维可组合筛选；
 * 搜索走豆瓣 rexxar search/subjects（接近官网），点选后进入简介 + 播放源子页。
 */
export function CategoryBrowse({ onPick }: { onPick: (pick: DoubanPick) => void }) {
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const [categoryId, setCategoryId] = useState<BrowseCategoryId>('movie');
  /** 类型 / 地区 / 年代各自独立，可叠加（对齐豆瓣官网） */
  const [filters, setFilters] = useState<BrowseFilterState>(EMPTY_BROWSE_FILTERS);
  const [sort, setSort] = useState<DoubanExploreSort>('T');
  const [doubanQuery, setDoubanQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(doubanQuery.trim().slice(0, 40)), 280);
    return () => window.clearTimeout(t);
  }, [doubanQuery]);

  const category = BROWSE_CATEGORIES.find((c) => c.id === categoryId) ?? BROWSE_CATEGORIES[0];
  const filterRows = BROWSE_FILTERS[category.id];
  const searching = debouncedQuery.length > 0;

  const switchCategory = (id: BrowseCategoryId) => {
    if (id === categoryId) return;
    setCategoryId(id);
    setFilters(EMPTY_BROWSE_FILTERS);
    setSort('T');
  };

  const selectFilter = (rowKey: keyof BrowseFilterState, next: string) => {
    setFilters((prev) => ({ ...prev, [rowKey]: next }));
  };

  const browseQuery = useInfiniteQuery({
    queryKey: [
      'category-browse-explore',
      category.type,
      filters.genre,
      filters.region,
      filters.year,
      sort,
      EXPLORE_PAGE_SIZE,
    ],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      api.doubanExplore(
        {
          type: category.type,
          genre: filters.genre || undefined,
          region: filters.region || undefined,
          year: filters.year || undefined,
          sort,
          start: pageParam,
        },
        signal
      ),
    getNextPageParam: (last, pages, offset) =>
      nextRecommendationOffset(last, pages, offset, EXPLORE_PAGE_SIZE),
    retry: false,
    enabled: doubanEnabled && !searching,
  });

  const suggestQuery = useQuery({
    queryKey: ['douban-suggest', debouncedQuery],
    queryFn: ({ signal }) => api.doubanSuggest(debouncedQuery, signal),
    enabled: doubanEnabled && searching,
    staleTime: 60_000,
  });

  const items = useMemo(
    () => mergeRecommendationPages(browseQuery.data?.pages ?? []),
    [browseQuery.data]
  );
  const suggestItems = suggestQuery.data?.items ?? [];
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = browseQuery;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (
      searching ||
      !target ||
      !hasNextPage ||
      isFetching ||
      isFetchNextPageError ||
      typeof IntersectionObserver === 'undefined'
    )
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [
    searching,
    hasNextPage,
    isFetching,
    isFetchNextPageError,
    fetchNextPage,
    category.type,
    filters.genre,
    filters.region,
    filters.year,
    sort,
  ]);

  if (!doubanEnabled) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          icon="grid"
          title="搜豆瓣尚未开启"
          description="本页依赖豆瓣选片数据。请在运维设置中开启「豆瓣推荐」，或先添加订阅源后再来浏览。"
          action={
            <button type="button" className="btn-primary btn-sm" onClick={() => openHiddenSettings()}>
              打开设置
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-0 flex-1">
      {/* Sticky：豆瓣搜索 + 选电影/选剧集 + chips */}
      <div className="sticky top-0 z-30 bg-page/95 backdrop-blur border-b border-line">
        <div className="max-w-6xl mx-auto">
          <div className="flex items-center gap-2 px-4 pt-2.5 pb-2">
            <div className="relative flex-1 min-w-0">
              <Icon
                name="search"
                className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-faint pointer-events-none"
              />
              <input
                ref={searchInputRef}
                className="input w-full h-10 pl-9 pr-9 rounded-xl bg-chip/90 border-line text-[15px]"
                aria-label="在豆瓣中搜索"
                placeholder="在豆瓣搜索电影、剧集…"
                value={doubanQuery}
                maxLength={40}
                onChange={(e) => setDoubanQuery(e.target.value)}
              />
              {doubanQuery && (
                <button
                  type="button"
                  aria-label="清除"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-faint hover:text-content hover:bg-hover"
                  onClick={() => {
                    setDoubanQuery('');
                    requestAnimationFrame(() => searchInputRef.current?.focus());
                  }}
                >
                  <Icon name="close" className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <MineEntryButton />
          </div>

          {!searching && (
            <>
              <PrimaryTabs value={categoryId} onChange={switchCategory} />

              <div className="px-4 pb-2.5 space-y-1.5">
                {filterRows.map((row) => (
                  <FilterChipRow
                    key={row.key}
                    label={row.label}
                    options={row.options.map((o) => ({ label: o.label, value: o.value }))}
                    activeValue={filters[row.key]}
                    onSelect={(v) => selectFilter(row.key, v)}
                  />
                ))}
                <FilterChipRow
                  label="排序"
                  options={BROWSE_SORTS.map((s) => ({
                    label:
                      s.id === 'R'
                        ? categoryId === 'tv'
                          ? '首播时间'
                          : '首映时间'
                        : s.label,
                    value: s.id,
                  }))}
                  activeValue={sort}
                  onSelect={(v) => setSort((v as DoubanExploreSort) || 'T')}
                  hideAll
                />
              </div>
            </>
          )}

          {searching && (
            <p className="px-4 pb-2.5 text-xs text-faint">
              豆瓣搜索结果 · 点选后打开简介与播放源
            </p>
          )}
        </div>
      </div>

      <div className="max-w-6xl w-full mx-auto px-4 py-3 flex-1">
        {searching ? (
          <SuggestResults
            loading={suggestQuery.isLoading}
            error={suggestQuery.isError}
            items={suggestItems}
            onRetry={() => void suggestQuery.refetch()}
            onPick={onPick}
          />
        ) : browseQuery.isError && items.length === 0 ? (
          <ErrorState message="豆瓣内容加载失败，请检查网络后重试" onRetry={() => void browseQuery.refetch()} />
        ) : browseQuery.isLoading ? (
          <BrowseSkeleton />
        ) : items.length === 0 ? (
          <EmptyState
            variant="plain"
            title="该组合暂无内容"
            description="试试放宽类型、地区或年代；剧集接口偶发为空时可稍后再试"
            className="py-12 text-sm"
          />
        ) : (
          <PosterGrid dense className="category-grid-enter">
            {items.map((item, i) => (
              <CategoryPoster
                key={item.id}
                title={item.title}
                cover={item.cover}
                rating={item.rating}
                index={i}
                onClick={() =>
                  onPick({
                    title: item.title,
                    id: item.id,
                    cover: item.cover,
                    rating: item.rating,
                    isTv: item.isTv,
                  })
                }
              />
            ))}
          </PosterGrid>
        )}

        {!searching && items.length > 0 && (
          <div ref={loadMoreRef} className="text-center text-sm text-muted py-6">
            {browseQuery.isFetchingNextPage ? (
              <p role="status" className="inline-flex items-center gap-2 justify-center">
                <Spinner size="sm" />
                正在加载更多…
              </p>
            ) : browseQuery.isFetchNextPageError ? (
              <div role="status">
                <p>加载更多失败</p>
                <button
                  type="button"
                  className="btn-ghost btn-sm mt-2"
                  onClick={() => void browseQuery.fetchNextPage({ cancelRefetch: false })}
                >
                  重试
                </button>
              </div>
            ) : browseQuery.hasNextPage ? (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => void browseQuery.fetchNextPage({ cancelRefetch: false })}
              >
                加载更多
              </button>
            ) : (
              <p role="status" className="text-faint text-xs">
                已显示全部 {items.length} 部
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SuggestResults({
  loading,
  error,
  items,
  onRetry,
  onPick,
}: {
  loading: boolean;
  error: boolean;
  items: DoubanSuggestItem[];
  onRetry: () => void;
  onPick: (pick: DoubanPick) => void;
}) {
  if (error && items.length === 0) {
    return <ErrorState message="豆瓣搜索失败，请稍后重试" onRetry={onRetry} />;
  }
  if (loading) {
    return (
      <ul className="space-y-2 search-idle-enter">
        {Array.from({ length: 6 }).map((_, i) => (
          <li key={i} className="h-16 rounded-lg bg-chip animate-pulse" />
        ))}
      </ul>
    );
  }
  if (items.length === 0) {
    return (
      <EmptyState
        variant="plain"
        title="豆瓣没有匹配的条目"
        description="换个关键词，或清空搜索继续按标签浏览"
        className="py-12 text-sm"
      />
    );
  }

  return (
    <ul className="divide-y divide-line/70 search-idle-enter" aria-label="豆瓣搜索结果">
      {items.map((item, i) => (
        <li key={`${item.id}-${i}`}>
          <button
            type="button"
            onClick={() =>
              onPick({
                title: item.title,
                id: item.id,
                cover: item.cover,
                year: item.year,
                isTv: item.isTv,
              })
            }
            className={cn(
              'w-full flex items-center gap-3 py-3 text-left rounded-sm',
              'hover:bg-hover/50 transition-colors duration-200',
              'category-poster-enter'
            )}
            style={{ animationDelay: `${Math.min(i, 10) * 24}ms` }}
          >
            <SuggestCover cover={item.cover} />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-content truncate">{item.title}</span>
              <span className="block text-xs text-faint mt-1">
                {[item.year, item.subType || (item.isTv ? '剧集' : '电影')].filter(Boolean).join(' · ')}
              </span>
            </span>
            <span className="text-xs text-accent shrink-0">详情</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SuggestCover({ cover }: { cover?: string }) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => setImgFailed(false), [cover]);

  if (cover && !imgFailed) {
    return (
      <SmartImage
        url={cover}
        mode={imageProxyMode}
        customProxy={customImageProxy}
        alt=""
        className="w-11 h-16 object-cover rounded-sm bg-chip shrink-0"
        onExhausted={() => setImgFailed(true)}
      />
    );
  }
  return <div className="w-11 h-16 rounded-sm bg-chip shrink-0" />;
}

function PrimaryTabs({
  value,
  onChange,
}: {
  value: BrowseCategoryId;
  onChange: (id: BrowseCategoryId) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="豆瓣分区"
      data-swipe-back-ignore
      className="flex gap-0 overflow-x-auto hide-scrollbar px-2"
    >
      {BROWSE_CATEGORIES.map((c) => {
        const active = c.id === value;
        return (
          <button
            key={c.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(c.id)}
            className={cn(
              'relative shrink-0 px-4 py-3 text-[15px] transition-colors duration-200',
              active ? 'text-content font-semibold' : 'text-muted hover:text-content'
            )}
          >
            {c.label}
            <span
              aria-hidden
              className={cn(
                'absolute left-1/2 -translate-x-1/2 bottom-0 h-[2.5px] rounded-full bg-accent transition-all duration-200 ease-out',
                active ? 'w-5 opacity-100' : 'w-0 opacity-0'
              )}
            />
          </button>
        );
      })}
    </div>
  );
}

function FilterChipRow({
  label,
  options,
  activeValue,
  onSelect,
  hideAll = false,
}: {
  label: string;
  options: { label: string; value: string }[];
  activeValue: string;
  onSelect: (value: string) => void;
  hideAll?: boolean;
}) {
  return (
    <div className="flex items-center gap-2 min-w-0" data-swipe-back-ignore>
      <span className="shrink-0 text-[11px] text-faint w-7 text-right tabular-nums">{label}</span>
      <div className="flex-1 min-w-0 overflow-x-auto hide-scrollbar">
        <div className="flex gap-1.5 w-max pr-2">
          {options.map((opt) => {
            const active = hideAll
              ? activeValue === opt.value
              : activeValue === opt.value || (!activeValue && !opt.value);
            return (
              <button
                key={`${label}-${opt.value || 'all'}`}
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(opt.value)}
                className={cn(
                  'shrink-0 px-2.5 py-1 text-xs rounded-md transition-all duration-200',
                  active
                    ? 'bg-accent/15 text-accent font-medium scale-[1.02]'
                    : 'text-muted hover:text-content hover:bg-hover'
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** 无卡片描边的密海报：封面 + 标题 + 评分 */
function CategoryPoster({
  title,
  cover,
  rating,
  index,
  onClick,
}: {
  title: string;
  cover: string;
  rating?: string;
  index: number;
  onClick: () => void;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => setImgFailed(false), [cover]);

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-sm',
        'category-poster-enter'
      )}
      style={{ animationDelay: `${Math.min(index, 12) * 28}ms` }}
      aria-label={rating ? `${title}，评分 ${rating}` : title}
    >
      <div className="relative poster-aspect overflow-hidden rounded-sm bg-chip">
        {cover && !imgFailed ? (
          <SmartImage
            url={cover}
            mode={imageProxyMode}
            customProxy={customImageProxy}
            alt=""
            className="w-full h-full object-cover transition-transform duration-300 group-active:scale-[1.03]"
            onExhausted={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-full h-full bg-chip" />
        )}
        {rating && (
          <span className="absolute top-1 right-1 text-[10px] font-medium tabular-nums text-rating bg-black/65 px-1 py-0.5 rounded">
            {rating}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-xs text-content line-clamp-2 leading-snug">{title}</p>
    </button>
  );
}

function BrowseSkeleton() {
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
