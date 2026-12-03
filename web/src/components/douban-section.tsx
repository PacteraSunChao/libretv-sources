'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { DoubanItem } from '@/lib/types';
import { MOVIE_TAGS, TV_TAGS, normalizeDoubanCategories } from '@/lib/douban-categories';
import { mergeRecommendationPages, nextRecommendationOffset, RECOMMEND_PAGE_SIZE } from '@/lib/recommendation-pages';
import { CategoryTabs, type HomeCategory } from './category-tabs';
import { ContinueWatching } from './continue-watching';
import { DensePoster } from './dense-poster';
import { HomeHero, HomeHeroSkeleton } from './home-hero';
import { openHiddenSettings } from './header';
import { PosterGrid } from './poster-grid';
import { PosterRow, PosterSlot } from './poster-row';
import { EmptyState, ErrorState, Spinner } from './states';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const CATEGORY_PRESET: Record<Exclude<HomeCategory, 'recommend'>, { type: 'movie' | 'tv'; tag: string; label: string }> = {
  movie: { type: 'movie', tag: '热门', label: '热门电影' },
  tv: { type: 'tv', tag: '热门', label: '热门剧集' },
  show: { type: 'tv', tag: '综艺', label: '热门综艺' },
  anime: { type: 'movie', tag: '动画', label: '热门动漫' },
};

/** 推荐 Tab 默认横向行（爱奇艺式首页信息架构） */
const HOME_ROWS: { key: string; title: string; type: 'movie' | 'tv'; tag: string }[] = [
  { key: 'movie-hot', title: '热门电影', type: 'movie', tag: '热门' },
  { key: 'tv-hot', title: '热门剧集', type: 'tv', tag: '热门' },
  { key: 'show-hot', title: '热门综艺', type: 'tv', tag: '综艺' },
  { key: 'anime-hot', title: '热门动漫', type: 'movie', tag: '动画' },
];

const ROW_PAGE_SIZE = 18;

/** 首页推荐区：下划线 Tab + 全幅 Hero + 继续观看 + 横向海报行 */
export function RecommendSection({
  onPick,
  category,
  onCategoryChange,
}: {
  onPick: (title: string) => void;
  category?: HomeCategory;
  onCategoryChange?: (c: HomeCategory) => void;
}) {
  const doubanEnabled = useAppStore((s) => s.doubanEnabled);
  const recommendSource = useAppStore((s) => s.recommendSource);
  const [localCat, setLocalCat] = useState<HomeCategory>('recommend');
  const cat = category ?? localCat;
  const setCat = onCategoryChange ?? setLocalCat;

  if (!doubanEnabled) {
    return (
      <div className="px-4 py-8">
        <EmptyState
          icon="home"
          title="首页推荐尚未开启"
          description="推荐依赖豆瓣数据。请在运维设置中开启「豆瓣推荐」，或先到分类页浏览，也可直接搜索片名。"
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
      <div className="sticky top-14 z-30 bg-page/95 backdrop-blur border-b border-line">
        <div className="max-w-6xl mx-auto">
          <CategoryTabs value={cat} onChange={setCat} />
        </div>
      </div>

      {recommendSource === 'bangumi' && cat === 'recommend' ? (
        <BangumiView onPick={onPick} />
      ) : recommendSource === 'hot-list' && cat === 'recommend' ? (
        <HotListView onPick={onPick} />
      ) : cat === 'recommend' ? (
        <RecommendHome onPick={onPick} />
      ) : (
        <CategoryFeed onPick={onPick} category={cat} />
      )}
    </div>
  );
}

function RecommendHome({ onPick }: { onPick: (title: string) => void }) {
  const rawCategories = useAppStore((s) => s.doubanCategories);
  const categories = useMemo(() => normalizeDoubanCategories(rawCategories), [rawCategories]);
  const customRows = categories.length > 0;

  const rowDefs = useMemo(
    () =>
      customRows
        ? categories.map((c) => ({ key: c.id, title: c.name, type: c.type, tag: c.tag }))
        : HOME_ROWS,
    [customRows, categories]
  );

  const queries = useQueries({
    queries: rowDefs.map((row) => ({
      queryKey: ['home-row', row.type, row.tag, ROW_PAGE_SIZE],
      queryFn: ({ signal }: { signal?: AbortSignal }) =>
        api.douban(row.type, row.tag, 0, ROW_PAGE_SIZE, signal),
      retry: false,
      staleTime: 5 * 60_000,
    })),
  });

  const hero = queries[0]?.data?.items?.[0];
  const anyLoading = queries.some((q) => q.isLoading);
  const allFailed = queries.every((q) => q.isError) && !queries.some((q) => (q.data?.items.length ?? 0) > 0);

  return (
    <div>
      {anyLoading && !hero ? (
        <HomeHeroSkeleton />
      ) : hero ? (
        <HomeHero
          title={hero.title}
          cover={hero.cover}
          subtitle={hero.rating ? `豆瓣评分 ${hero.rating}` : '精选推荐'}
          onPlay={() => onPick(hero.title)}
        />
      ) : null}

      <div className="max-w-6xl w-full mx-auto px-4 pt-4 pb-2">
        <ContinueWatching />

        {allFailed ? (
          <ErrorState message="推荐内容加载失败，请检查网络后重试" onRetry={() => queries.forEach((q) => void q.refetch())} />
        ) : (
          rowDefs.map((row, rowIndex) => {
            const q = queries[rowIndex];
            const items = q?.data?.items ?? [];
            // Hero 已展示首条时，第一行跳过重复封面
            const visible =
              rowIndex === 0 && hero ? items.filter((it) => it.id !== hero.id).slice(0, 16) : items.slice(0, 16);

            if (q?.isLoading) {
              return (
                <PosterRow key={row.key} title={row.title} className="home-section-enter">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <PosterSlot key={i}>
                      <div className="poster-aspect rounded-sm bg-chip animate-pulse" />
                      <div className="h-3 mt-2 w-3/4 rounded bg-chip animate-pulse" />
                    </PosterSlot>
                  ))}
                </PosterRow>
              );
            }

            if (q?.isError || visible.length === 0) return null;

            return (
              <PosterRow key={row.key} title={row.title} className="home-section-enter">
                {visible.map((item, i) => (
                  <PosterSlot key={item.id}>
                    <DensePoster
                      title={item.title}
                      cover={item.cover}
                      rating={item.rating}
                      index={i}
                      onClick={() => onPick(item.title)}
                    />
                  </PosterSlot>
                ))}
              </PosterRow>
            );
          })
        )}
      </div>
    </div>
  );
}

function CategoryFeed({ onPick, category }: { onPick: (title: string) => void; category: Exclude<HomeCategory, 'recommend'> }) {
  const preset = CATEGORY_PRESET[category];
  const type = preset.type;
  const [tag, setTag] = useState(preset.tag);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTag(preset.tag);
  }, [preset.tag, category]);

  const query = useInfiniteQuery({
    queryKey: ['home-feed', type, tag, RECOMMEND_PAGE_SIZE],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api.douban(type, tag, pageParam, RECOMMEND_PAGE_SIZE, signal),
    getNextPageParam: (last, pages, offset) => nextRecommendationOffset(last, pages, offset),
    retry: false,
  });

  const tags = type === 'movie' ? MOVIE_TAGS : TV_TAGS;
  const items = useMemo(() => mergeRecommendationPages(query.data?.pages ?? []), [query.data]);
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query;
  const hero = items[0];
  const rest = items.slice(1);

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasNextPage || isFetching || isFetchNextPageError || typeof IntersectionObserver === 'undefined')
      return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage, type, tag]);

  return (
    <div>
      {query.isLoading && !hero ? (
        <HomeHeroSkeleton />
      ) : hero ? (
        <HomeHero
          title={hero.title}
          cover={hero.cover}
          subtitle={hero.rating ? `豆瓣评分 ${hero.rating}` : preset.label}
          onPlay={() => onPick(hero.title)}
        />
      ) : null}

      <div className="max-w-6xl w-full mx-auto px-4 pt-3 pb-2">
        <FilterChipRow
          className="mb-4"
          options={tags.slice(0, 10).map((t) => ({ label: t, tag: t }))}
          activeTag={tag}
          onSelect={setTag}
          hideAll
        />

        {query.isError && items.length === 0 ? (
          <ErrorState message="推荐内容加载失败，请检查网络后重试" onRetry={() => void query.refetch()} />
        ) : query.isLoading ? (
          <RowSkeleton />
        ) : items.length === 0 ? (
          <EmptyState variant="plain" title="该分类暂无推荐内容" className="py-12 text-sm" />
        ) : (
          <>
            <div className="md:hidden">
              <PosterRow title={preset.label} className="home-section-enter">
                {rest.slice(0, 18).map((item, i) => (
                  <PosterSlot key={item.id}>
                    <DensePoster
                      title={item.title}
                      cover={item.cover}
                      rating={item.rating}
                      index={i}
                      onClick={() => onPick(item.title)}
                    />
                  </PosterSlot>
                ))}
              </PosterRow>
              {rest.length > 18 && (
                <PosterRow title="更多精选" className="home-section-enter">
                  {rest.slice(18, 36).map((item, i) => (
                    <PosterSlot key={item.id}>
                      <DensePoster
                        title={item.title}
                        cover={item.cover}
                        rating={item.rating}
                        index={i}
                        onClick={() => onPick(item.title)}
                      />
                    </PosterSlot>
                  ))}
                </PosterRow>
              )}
            </div>
            <div className="hidden md:block home-section-enter">
              <PosterGrid dense>
                {rest.map((item, i) => (
                  <DensePoster
                    key={item.id}
                    title={item.title}
                    cover={item.cover}
                    rating={item.rating}
                    index={i}
                    onClick={() => onPick(item.title)}
                  />
                ))}
              </PosterGrid>
            </div>
          </>
        )}

        {items.length > 0 && (
          <div ref={loadMoreRef} className="text-center text-sm text-muted py-6">
            {query.isFetchingNextPage ? (
              <p role="status" className="inline-flex items-center gap-2 justify-center">
                <Spinner size="sm" />
                正在加载更多…
              </p>
            ) : query.isFetchNextPageError ? (
              <div role="status">
                <p>加载更多失败</p>
                <button
                  type="button"
                  className="btn-ghost btn-sm mt-2"
                  onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
                >
                  重试
                </button>
              </div>
            ) : query.hasNextPage ? (
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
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

function BangumiView({ onPick }: { onPick: (title: string) => void }) {
  const [weekday, setWeekday] = useState<number | 'all'>('all');
  const query = useQuery({
    queryKey: ['bangumi-calendar'],
    queryFn: ({ signal }) => api.bangumiCalendar(signal),
  });

  let items: DoubanItem[] = [];
  if (query.data) {
    items =
      weekday === 'all'
        ? query.data.days.flatMap((d) => d.items)
        : (query.data.days.find((d) => d.weekday === weekday)?.items ?? []);
  }

  const hero = items[0];

  return (
    <div>
      {query.isLoading ? (
        <HomeHeroSkeleton />
      ) : hero ? (
        <HomeHero
          title={hero.title}
          cover={hero.cover}
          subtitle="新番放送"
          onPlay={() => onPick(hero.title)}
        />
      ) : null}

      <div className="max-w-6xl w-full mx-auto px-4 pt-3 pb-2">
        <ContinueWatching />
        <FilterChipRow
          className="mb-4"
          options={[
            { label: '全部', tag: 'all' },
            ...WEEKDAYS.map((name, i) => ({ label: name, tag: String(i + 1) })),
          ]}
          activeTag={weekday === 'all' ? 'all' : String(weekday)}
          onSelect={(t) => setWeekday(t === 'all' ? 'all' : Number(t))}
          hideAll
        />
        {query.isError ? (
          <ErrorState message="推荐内容加载失败" onRetry={() => void query.refetch()} />
        ) : query.isLoading ? (
          <GridSkeleton />
        ) : items.length === 0 ? (
          <EmptyState variant="plain" title="暂无新番内容" className="py-12 text-sm" />
        ) : (
          <PosterGrid dense className="home-section-enter">
            {items.slice(1).map((item, i) => (
              <DensePoster
                key={item.id}
                title={item.title}
                cover={item.cover}
                rating={item.rating}
                index={i}
                onClick={() => onPick(item.title)}
              />
            ))}
          </PosterGrid>
        )}
      </div>
    </div>
  );
}

const HOT_LISTS = [
  { id: 'douban_movie_weekly', label: '电影周榜' },
  { id: 'douban_tv_chinese', label: '国产剧周榜' },
  { id: 'douban_tv_global', label: '海外剧周榜' },
  { id: 'douban_show_chinese', label: '国内综艺' },
  { id: 'douban_show_global', label: '海外综艺' },
  { id: 'baidu_teleplay', label: '百度热播剧' },
];

function HotListView({ onPick }: { onPick: (title: string) => void }) {
  const [listId, setListId] = useState(HOT_LISTS[0].id);
  const query = useQuery({
    queryKey: ['hot-list', listId],
    queryFn: ({ signal }) => api.hotList(listId, signal),
  });
  const items = query.data?.items ?? [];
  const hero = items[0];

  return (
    <div>
      {query.isLoading ? (
        <HomeHeroSkeleton />
      ) : hero ? (
        <HomeHero
          title={hero.title}
          cover={hero.cover}
          subtitle={HOT_LISTS.find((l) => l.id === listId)?.label}
          onPlay={() => onPick(hero.title)}
        />
      ) : null}

      <div className="max-w-6xl w-full mx-auto px-4 pt-3 pb-2">
        <ContinueWatching />
        <FilterChipRow
          className="mb-4"
          options={HOT_LISTS.map((l) => ({ label: l.label, tag: l.id }))}
          activeTag={listId}
          onSelect={setListId}
          hideAll
        />
        {query.isError ? (
          <ErrorState message="推荐内容加载失败" onRetry={() => void query.refetch()} />
        ) : query.isLoading ? (
          <GridSkeleton />
        ) : items.length === 0 ? (
          <EmptyState variant="plain" title="该榜单暂无内容" className="py-12 text-sm" />
        ) : (
          <PosterGrid dense className="home-section-enter">
            {items.slice(1).map((item, i) => (
              <DensePoster
                key={item.id}
                title={item.title}
                cover={item.cover}
                rating={item.rating}
                index={i}
                onClick={() => onPick(item.title)}
              />
            ))}
          </PosterGrid>
        )}
      </div>
    </div>
  );
}

function FilterChipRow({
  options,
  activeTag,
  onSelect,
  hideAll = false,
  className,
}: {
  options: { label: string; tag: string }[];
  activeTag: string;
  onSelect: (tag: string) => void;
  hideAll?: boolean;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center gap-2 min-w-0', className)} data-swipe-back-ignore>
      <div className="flex-1 min-w-0 overflow-x-auto hide-scrollbar">
        <div className="flex gap-1.5 w-max pr-2">
          {options.map((opt) => {
            const active = hideAll ? activeTag === opt.tag : activeTag === opt.tag || (!activeTag && !opt.tag);
            return (
              <button
                key={opt.tag || 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(opt.tag)}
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

function RowSkeleton() {
  return (
    <PosterRow title="加载中">
      {Array.from({ length: 6 }).map((_, i) => (
        <PosterSlot key={i}>
          <div className="poster-aspect rounded-sm bg-chip animate-pulse" />
          <div className="h-3 mt-2 w-3/4 rounded bg-chip animate-pulse" />
        </PosterSlot>
      ))}
    </PosterRow>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i}>
          <div className="poster-aspect rounded-sm bg-chip animate-pulse" />
          <div className="h-3 mt-2 rounded bg-chip animate-pulse" />
        </div>
      ))}
    </div>
  );
}
