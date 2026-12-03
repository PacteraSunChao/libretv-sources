'use client';

import { useAppStore } from '@/lib/store';
import { SmartImage } from './smart-image';
import { cn } from '@/lib/utils';

/**
 * 首页全幅 Hero：边到边视觉面 + 品牌感标题 + 一句副文案 + 主 CTA。
 * 不做徽章 / 贴纸类浮层，底部渐变只为可读性。
 */
export function HomeHero({
  title,
  cover,
  subtitle,
  onPlay,
  brand = 'LibreTV',
  className,
}: {
  title: string;
  cover?: string;
  subtitle?: string;
  onPlay: () => void;
  brand?: string;
  className?: string;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);

  return (
    <section
      className={cn(
        'relative w-full overflow-hidden home-hero-enter',
        'h-[min(58vw,280px)] sm:h-[min(48vw,320px)] md:h-[340px]',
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

      {/* 可读性渐变：底部沉入页底色，两侧略压暗 */}
      <div
        aria-hidden
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(to top, rgb(var(--c-page)) 0%, rgb(var(--c-page) / 0.55) 42%, transparent 78%)',
        }}
      />
      <div aria-hidden className="absolute inset-0 bg-gradient-to-r from-black/35 via-transparent to-black/20" />

      <div className="absolute inset-x-0 bottom-0 px-4 md:px-8 pb-5 md:pb-7 pt-16 max-w-6xl mx-auto">
        <p className="text-[11px] tracking-[0.18em] uppercase text-accent/90 mb-1.5 font-medium">
          {brand}
        </p>
        <h2 className="text-[1.35rem] sm:text-2xl md:text-3xl font-semibold text-content leading-tight line-clamp-2 max-w-xl">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1.5 text-xs sm:text-sm text-muted line-clamp-1 max-w-md">{subtitle}</p>
        )}
        <button type="button" className="btn-primary mt-3.5 px-5" onClick={onPlay}>
          立即观看
        </button>
      </div>
    </section>
  );
}

/** Hero 占位骨架 */
export function HomeHeroSkeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'w-full bg-chip animate-pulse',
        'h-[min(58vw,280px)] sm:h-[min(48vw,320px)] md:h-[340px]',
        className
      )}
      aria-hidden
    />
  );
}
