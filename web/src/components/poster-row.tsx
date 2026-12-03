'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** 横向海报行：Phone 首页主形态；右侧淡出暗示可横滑 */
export function PosterRow({
  title,
  action,
  children,
  className,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('mb-6', className)} aria-label={title}>
      {(title || action) && (
        <div className="flex items-end justify-between mb-2.5 px-0.5">
          {title ? <h2 className="text-base font-semibold text-content tracking-tight">{title}</h2> : <span />}
          {action}
        </div>
      )}
      <div className="relative -mx-4">
        <div
          data-swipe-back-ignore
          className="flex gap-2.5 overflow-x-auto hide-scrollbar pb-1 px-4 snap-x"
        >
          {children}
        </div>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[rgb(var(--c-page))] to-transparent md:hidden"
        />
      </div>
    </section>
  );
}

/** 单张海报槽：固定宽 + 2:3 */
export function PosterSlot({
  children,
  className,
  widthClass = 'w-[108px] sm:w-[120px]',
}: {
  children: ReactNode;
  className?: string;
  widthClass?: string;
}) {
  return <div className={cn('snap-start shrink-0', widthClass, className)}>{children}</div>;
}
