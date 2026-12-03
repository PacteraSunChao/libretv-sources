'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Pad / 搜索结果海报网格：Phone 3 列，Pad 4–6 列 */
export function PosterGrid({
  children,
  className,
  dense = false,
}: {
  children: ReactNode;
  className?: string;
  /** 搜索结果可更密 */
  dense?: boolean;
}) {
  return (
    <div
      className={cn(
        dense
          ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5'
          : 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3',
        className
      )}
    >
      {children}
    </div>
  );
}
