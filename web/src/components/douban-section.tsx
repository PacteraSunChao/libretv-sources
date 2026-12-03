'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import type { DoubanItem } from '@/lib/types';
import {
  MOVIE_TAGS,
  TV_TAGS,
  normalizeDoubanCategories,
  type DoubanCategory,
} from '@/lib/douban-categories';
import { mergeRecommendationPages, nextRecommendationOffset, RECOMMEND_PAGE_SIZE } from '@/lib/recommendation-pages';
import { DoubanCard } from './video-card';
import { CategoryTabs, type HomeCategory } from './category-tabs';
import { HomeHero } from './home-hero';
import { PosterGrid } from './poster-grid';
import { PosterRow, PosterSlot } from './poster-row';

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const CATEGORY_PRESET: Record<Exclude<HomeCategory, 'recommend'>, { type: 'movie' | 'tv'; tag: string }> = {
  movie: { type: 'movie', tag: '热门' },
  tv: { type: 'tv', tag: '热门' },
  show: { type: 'tv', tag: '综艺' },
  anime: { type: 'movie', tag: '动画' },
};

/** 首页推荐区：分类 Tab + Banner + 横向海报行（Phone）/ 网格（Pad） */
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

  if (!doubanEnabled) return null;

  return (
    <div>
      <CategoryTabs value={cat} onChange={setCat} className="mb-4" />
      {recommendSource === 'bangumi' && cat === 'recommend' ? (
        <BangumiView onPick={onPick} />
      ) : recommendSource === 'hot-list' && cat === 'recommend' ? (
        <HotListView onPick={onPick} />
      ) : (
        <DoubanView onPick={onPick} category={cat} />
      )}
    </div>
  );
}

function DoubanView({ onPick, category }: { onPick: (title: string) => void; category: HomeCategory }) {
  const rawCategories = useAppStore((s) => s.doubanCategories);
  const categories = useMemo(() => normalizeDoubanCategories(rawCategories), [rawCategories]);
  const custom = categories.length > 0 && category === 'recommend';
  const first = categories[0];
  const [activeId, setActiveId] = useState<string | null>(first?.id ?? null);
  const preset = category === 'recommend' ? null : CATEGORY_PRESET[category];
  const [type, setType] = useState<'movie' | 'tv'>(preset?.type ?? first?.type ?? 'movie');
  const [tag, setTag] = useState(preset?.tag ?? first?.tag ?? '热门');
  const loadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (preset) {
      setType(preset.type);
      setTag(preset.tag);
      setActiveId(null);
      return;
    }
    if (!custom) {
      setType('movie');
      setTag('热门');
      setActiveId(null);
      return;
    }
    if (!categories.some((c) => c.id === activeId)) {
      const next = categories[0];
      setActiveId(next.id);
      setType(next.type);
      setTag(next.tag);
    }
  }, [custom, categories, activeId, preset]);

  const query = useInfiniteQuery({
    queryKey: ['douban-scroll', type, tag, RECOMMEND_PAGE_SIZE],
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

  const selectCategory = (c: DoubanCategory) => {
    if (c.id === activeId) return;
    setActiveId(c.id);
    setType(c.type);
    setTag(c.tag);
  };

  return (
    <section aria-label="影视推荐">
      {custom ? (
        <div className="flex flex-wrap gap-1.5 mb-4">
          {categories.map((c) => (
            <button
              key={c.id}
              className={cn(
                'px-2.5 py-1 rounded-full text-xs transition-colors',
                c.id === activeId ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
              )}
              onClick={() => selectCategory(c)}
            >
              {c.name}
            </button>
          ))}
        </div>
      ) : category === 'recommend' ? (
        <div className="flex flex-wrap gap-1.5 mb-4">
          <TypeButton active={type === 'movie'} onClick={() => { setType('movie'); setTag('热门'); }}>
            电影
          </TypeButton>
          <TypeButton active={type === 'tv'} onClick={() => { setType('tv'); setTag('热门'); }}>
            剧集
          </TypeButton>
          {tags.slice(0, 6).map((t) => (
            <ChipButton key={t} active={t === tag} onClick={() => setTag(t)}>
              {t}
            </ChipButton>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5 mb-4">
          {(type === 'movie' ? MOVIE_TAGS : TV_TAGS).slice(0, 8).map((t) => (
            <ChipButton key={t} active={t === tag} onClick={() => setTag(t)}>
              {t}
            </ChipButton>
          ))}
        </div>
      )}

      {query.isError && items.length === 0 ? (
        <div className="text-center text-sm text-faint py-8">
          <p>推荐内容加载失败</p>
          <button className="btn-ghost btn-sm mt-2" onClick={() => void query.refetch()}>
            重试
          </button>
        </div>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : items.length === 0 ? (
        <p className="text-center text-sm text-faint py-8">该分类暂无推荐内容</p>
      ) : (
        <>
          {hero && (
            <HomeHero
              title={hero.title}
              cover={hero.cover}
              subtitle={hero.rating ? `豆瓣 ${hero.rating}` : undefined}
              onPlay={() => onPick(hero.title)}
            />
          )}

          {/* Phone：横向行；Pad：网格 */}
          <div className="md:hidden">
            <PosterRow title="精彩推荐">
              {rest.slice(0, 18).map((item) => (
                <PosterSlot key={item.id}>
                  <DoubanCard item={item} onClick={() => onPick(item.title)} />
                </PosterSlot>
              ))}
            </PosterRow>
            {rest.length > 18 && (
              <PosterRow title="更多精选">
                {rest.slice(18, 36).map((item) => (
                  <PosterSlot key={item.id}>
                    <DoubanCard item={item} onClick={() => onPick(item.title)} />
                  </PosterSlot>
                ))}
              </PosterRow>
            )}
          </div>
          <div className="hidden md:block">
            <PosterGrid>
              {rest.map((item) => (
                <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
              ))}
            </PosterGrid>
          </div>
        </>
      )}

      {items.length > 0 && (
        <div ref={loadMoreRef} data-recommendation-more className="text-center text-sm text-muted py-6">
          {query.isFetchingNextPage ? (
            <p role="status">正在加载更多推荐...</p>
          ) : query.isFetchNextPageError ? (
            <div role="status">
              <p>加载更多失败，已加载内容仍可浏览</p>
              <button
                className="btn-ghost btn-sm mt-2"
                onClick={() => void query.fetchNextPage({ cancelRefetch: false })}
              >
                重试加载更多
              </button>
            </div>
          ) : query.hasNextPage ? (
            <button className="btn-ghost btn-sm" onClick={() => void query.fetchNextPage({ cancelRefetch: false })}>
              加载更多
            </button>
          ) : (
            <p role="status">已显示全部 {items.length} 部推荐</p>
          )}
        </div>
      )}
    </section>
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

  return (
    <section aria-label="新番放送推荐">
      <div className="flex flex-wrap gap-1.5 mb-4">
        <ChipButton active={weekday === 'all'} onClick={() => setWeekday('all')}>
          全部
        </ChipButton>
        {WEEKDAYS.map((name, i) => (
          <ChipButton key={name} active={weekday === i + 1} onClick={() => setWeekday(i + 1)}>
            {name}
          </ChipButton>
        ))}
      </div>
      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <PosterGrid>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </PosterGrid>
      )}
    </section>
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

  return (
    <section aria-label="影视榜单推荐">
      <div className="flex flex-wrap gap-1.5 mb-4">
        {HOT_LISTS.map((l) => (
          <ChipButton key={l.id} active={listId === l.id} onClick={() => setListId(l.id)}>
            {l.label}
          </ChipButton>
        ))}
      </div>
      {query.isError ? (
        <p className="text-center text-sm text-faint py-8">推荐内容加载失败</p>
      ) : query.isLoading ? (
        <GridSkeleton />
      ) : (
        <PosterGrid>
          {items.map((item) => (
            <DoubanCard key={item.id} item={item} onClick={() => onPick(item.title)} />
          ))}
        </PosterGrid>
      )}
    </section>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i}>
          <div className="aspect-[2/3] rounded-lg bg-chip animate-pulse" />
          <div className="h-3 mt-2 rounded bg-chip animate-pulse" />
        </div>
      ))}
    </div>
  );
}

function ChipButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      className={cn(
        'px-2.5 py-1 rounded-full text-xs transition-colors',
        active ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function TypeButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      className={cn(
        'px-3.5 py-1.5 rounded-md text-sm transition-colors',
        active ? 'bg-accent text-on-accent' : 'text-muted hover:text-content'
      )}
      onClick={onClick}
      aria-pressed={active}
    >
      {children}
    </button>
  );
}
