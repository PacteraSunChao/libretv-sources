'use client';

import { cn } from '@/lib/utils';

export type HomeCategory = 'recommend' | 'movie' | 'tv' | 'show' | 'anime';

export const HOME_CATEGORIES: { id: HomeCategory; label: string }[] = [
  { id: 'recommend', label: '推荐' },
  { id: 'movie', label: '电影' },
  { id: 'tv', label: '剧集' },
  { id: 'show', label: '综艺' },
  { id: 'anime', label: '动漫' },
];

/** 首页分类横滑 Tab（Phone 顶栏下方 / Pad 可顶栏并列） */
export function CategoryTabs({
  value,
  onChange,
  className,
}: {
  value: HomeCategory;
  onChange: (v: HomeCategory) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label="内容分类"
      data-swipe-back-ignore
      className={cn(
        'flex gap-1 overflow-x-auto hide-scrollbar -mx-1 px-1 snap-x',
        className
      )}
    >
      {HOME_CATEGORIES.map((c) => {
        const active = c.id === value;
        return (
          <button
            key={c.id}
            role="tab"
            aria-selected={active}
            type="button"
            onClick={() => onChange(c.id)}
            className={cn(
              'snap-start shrink-0 px-3.5 py-1.5 text-sm rounded-full transition-colors',
              active
                ? 'bg-accent text-on-accent font-medium'
                : 'bg-transparent text-muted hover:text-content hover:bg-hover'
            )}
          >
            {c.label}
          </button>
        );
      })}
    </div>
  );
}
