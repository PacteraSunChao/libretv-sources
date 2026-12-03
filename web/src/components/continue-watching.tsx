'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type HistoryEntry } from '@/lib/db';
import { resolveSource, useAppStore } from '@/lib/store';
import { buildWatchUrl, cn, formatTime } from '@/lib/utils';
import { PosterRow, PosterSlot } from './poster-row';
import { SmartImage } from './smart-image';

const ROW_LIMIT = 12;

/** 首页「继续观看」：未看完的历史横滑行；无记录时不渲染 */
export function ContinueWatching({ className }: { className?: string }) {
  const history = useLiveQuery(
    () => db.history.orderBy('timestamp').reverse().limit(40).toArray(),
    []
  );

  const items = useMemo(() => {
    const all = history ?? [];
    const continuing = all.filter(
      (h) => h.playbackPosition > 10 && h.duration > 0 && h.playbackPosition < h.duration * 0.95
    );
    // 优先未看完；不够则用最近观看补齐
    const ids = new Set(continuing.map((h) => h.id));
    const recent = all.filter((h) => !ids.has(h.id));
    return [...continuing, ...recent].slice(0, ROW_LIMIT);
  }, [history]);

  if (!history || items.length === 0) return null;

  return (
    <PosterRow
      title="继续观看"
      className={cn('home-section-enter', className)}
      action={
        <button
          type="button"
          className="text-xs text-muted hover:text-accent transition-colors"
          onClick={() => {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('ltv-open-mine'));
            }
          }}
        >
          全部
        </button>
      }
    >
      {items.map((item, i) => (
        <PosterSlot key={item.id} widthClass="w-[96px] sm:w-[108px]">
          <ContinuePoster item={item} index={i} />
        </PosterSlot>
      ))}
    </PosterRow>
  );
}

function ContinuePoster({ item, index }: { item: HistoryEntry; index: number }) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const [imgFailed, setImgFailed] = useState(false);
  const source = resolveSource({ customAPIs, envSources }, item.sourceKey);

  const hasPercent =
    item.playbackPosition > 10 && item.duration > 0 && item.playbackPosition < item.duration * 0.95;
  const percent = hasPercent ? Math.round((item.playbackPosition / item.duration) * 100) : 0;

  const href = buildWatchUrl({
    sourceKey: item.sourceKey,
    vodId: item.vodId,
    index: item.episodeIndex,
    title: item.title,
    sourceUrl: source?.url,
    detail: source?.detail,
  });

  const meta =
    item.totalEpisodes > 1
      ? `第 ${item.episodeIndex + 1} 集`
      : hasPercent
        ? formatTime(item.playbackPosition)
        : undefined;

  return (
    <Link
      href={href}
      className={cn(
        'group block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 rounded-sm',
        'home-poster-enter'
      )}
      style={{ animationDelay: `${Math.min(index, 10) * 28}ms` }}
      aria-label={meta ? `${item.title}，${meta}` : item.title}
    >
      <div className="relative poster-aspect overflow-hidden rounded-sm bg-chip">
        {item.pic && !imgFailed ? (
          <SmartImage
            url={item.pic}
            mode={imageProxyMode}
            customProxy={customImageProxy}
            alt=""
            className="w-full h-full object-cover transition-transform duration-300 group-active:scale-[1.03]"
            onExhausted={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-full h-full bg-chip" />
        )}
        {hasPercent && (
          <div className="absolute inset-x-0 bottom-0 h-0.5 bg-black/40">
            <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
          </div>
        )}
      </div>
      <p className="mt-1.5 text-xs text-content line-clamp-1 leading-snug">{item.title}</p>
      {meta && <p className="text-[10px] text-faint mt-0.5 tabular-nums">{meta}</p>}
    </Link>
  );
}
