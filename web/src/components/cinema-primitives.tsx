'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { Icon, type IconName } from './icon';

/** 影院分区标题：首页 / 搜索 / 我的 共用，避免各页各写一套字号 */
export function CinemaSectionTitle({
  title,
  action,
  className,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-end justify-between gap-3 mb-2.5', className)}>
      <h2 className="text-base font-semibold text-content tracking-tight">{title}</h2>
      {action}
    </div>
  );
}

/** 「我的」列表行：无卡片阴影，仅底部分割线 */
export function CinemaListRow({
  label,
  hint,
  icon,
  href,
  onClick,
  disabled,
  trailing,
}: {
  label: string;
  hint?: string;
  icon?: IconName;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  trailing?: ReactNode;
}) {
  const body = (
    <>
      <span className="flex items-center gap-3 min-w-0">
        {icon && (
          <span className="flex items-center justify-center w-9 h-9 rounded-lg bg-chip text-muted shrink-0">
            <Icon name={icon} className="w-[18px] h-[18px]" />
          </span>
        )}
        <span className="min-w-0">
          <span className="block text-[15px] text-content">{label}</span>
          {hint && <span className="block text-xs text-faint mt-0.5 truncate">{hint}</span>}
        </span>
      </span>
      <span className="flex items-center gap-2 shrink-0 text-faint">
        {trailing}
        {href && !disabled && (
          <Icon name="chevronDown" className="w-4 h-4 -rotate-90 opacity-60" />
        )}
      </span>
    </>
  );

  const className = cn(
    'flex items-center justify-between gap-3 w-full px-1 py-3.5 text-left',
    'border-b border-line/80 last:border-b-0',
    'transition-colors duration-200',
    disabled ? 'opacity-60 cursor-wait' : 'hover:bg-hover/60 active:bg-hover'
  );

  if (href && !disabled) {
    return (
      <Link href={href} className={className} onClick={onClick}>
        {body}
      </Link>
    );
  }

  return (
    <button type="button" disabled={disabled} onClick={onClick} className={className}>
      {body}
    </button>
  );
}

/** 搜索页热词 / 历史：轻量 chip，非 pill 堆叠 */
export function KeywordChip({
  children,
  onClick,
  onRemove,
  muted = false,
}: {
  children: ReactNode;
  onClick: () => void;
  onRemove?: () => void;
  muted?: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center max-w-full rounded-md text-xs transition-colors duration-200',
        muted ? 'bg-transparent text-muted' : 'bg-chip/80 text-muted hover:text-content hover:bg-hover'
      )}
    >
      <button
        type="button"
        onClick={onClick}
        className="px-2.5 py-1.5 truncate max-w-[9.5rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-md"
      >
        {children}
      </button>
      {onRemove && (
        <button
          type="button"
          aria-label="删除"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="pr-1.5 pl-0.5 py-1.5 text-faint hover:text-danger"
        >
          <Icon name="close" className="w-3 h-3" />
        </button>
      )}
    </span>
  );
}
