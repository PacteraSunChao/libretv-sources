'use client';

import { useRouter } from 'next/navigation';
import { navigateBack, navigateRoot } from '@/lib/navigation-back';
import { cn } from '@/lib/utils';

/**
 * 子页统一返回按钮：先走 consumeBack（关浮层 / history.back），
 * 未消费则 navigateRoot(fallback) 回到主 Tab 根。
 */
export function PageBackButton({
  fallbackHref = '/',
  className,
  label = '返回',
}: {
  /** 无历史可退时落到的主 Tab 根 */
  fallbackHref?: string;
  className?: string;
  label?: string;
}) {
  const router = useRouter();

  return (
    <button
      type="button"
      className={cn(
        'p-2 -ml-2 rounded-md text-muted hover:text-content hover:bg-hover transition-colors',
        className
      )}
      aria-label={label}
      onClick={() => {
        const handled = navigateBack(() => router.back());
        if (!handled) {
          navigateRoot(fallbackHref, (url) => router.replace(url, { scroll: false }));
        }
      }}
    >
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
      </svg>
    </button>
  );
}
