'use client';

import { useAppStore } from '@/lib/store';
import { SmartImage } from './smart-image';
import { cn } from '@/lib/utils';

/** 首页 Banner：取推荐流首条大海报 */
export function HomeHero({
  title,
  cover,
  subtitle,
  onPlay,
  className,
}: {
  title: string;
  cover?: string;
  subtitle?: string;
  onPlay: () => void;
  className?: string;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);

  return (
    <section
      className={cn(
        'relative mb-5 overflow-hidden rounded-xl bg-card border border-line',
        'aspect-[16/9] md:aspect-[21/9] max-h-[280px] md:max-h-[320px]',
        className
      )}
      aria-label="精选推荐"
    >
      {cover ? (
        <SmartImage
          url={cover}
          mode={imageProxyMode}
          customProxy={customImageProxy}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 bg-chip" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-page via-page/50 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-4 md:p-6 flex flex-col gap-2 items-start">
        <h2 className="text-xl md:text-2xl font-semibold text-content line-clamp-2 drop-shadow">
          {title}
        </h2>
        {subtitle && <p className="text-xs text-muted line-clamp-1">{subtitle}</p>}
        <button type="button" className="btn-primary mt-1" onClick={onPlay}>
          立即观看
        </button>
      </div>
    </section>
  );
}
