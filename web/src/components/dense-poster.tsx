'use client';

import { useEffect, useState } from 'react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { SmartImage } from './smart-image';

/** 无卡片描边的密海报：封面 + 标题 + 评分（首页 / 分类 / 搜索共用视觉语言） */
export function DensePoster({
  title,
  cover,
  rating,
  badge,
  meta,
  index = 0,
  onClick,
  className,
}: {
  title: string;
  cover?: string;
  rating?: string;
  /** 左下角轻量角标（如「3源」），保持克制 */
  badge?: string;
  /** 标题下一行次要信息 */
  meta?: string;
  index?: number;
  onClick: () => void;
  className?: string;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => setImgFailed(false), [cover]);

  const aria = [title, rating && `评分 ${rating}`, badge, meta].filter(Boolean).join('，');

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'group w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-sm',
        'home-poster-enter',
        className
      )}
      style={{ animationDelay: `${Math.min(index, 12) * 28}ms` }}
      aria-label={aria}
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
        {badge && (
          <span className="absolute bottom-1 left-1 text-[10px] text-white/90 bg-black/55 px-1 py-0.5 rounded">
            {badge}
          </span>
        )}
      </div>
      <p className="mt-1.5 text-xs text-content line-clamp-2 leading-snug">{title}</p>
      {meta && <p className="mt-0.5 text-[10px] text-faint truncate">{meta}</p>}
    </button>
  );
}
