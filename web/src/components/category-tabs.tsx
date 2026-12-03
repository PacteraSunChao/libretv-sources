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

/** 首页一级 Tab：下划线选中态，与分类页 PrimaryTabs 同一产品语言 */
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
      className={cn('flex gap-0 overflow-x-auto hide-scrollbar px-2', className)}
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
