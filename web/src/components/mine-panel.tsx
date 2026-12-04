'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { CinemaListRow, CinemaSectionTitle } from '@/components/cinema-primitives';
import { EmptyState, LoadingState, Spinner } from '@/components/states';
import { Icon } from '@/components/icon';
import { SmartImage } from '@/components/smart-image';
import {
  db,
  clearAllHistory,
  removeHistory,
  upsertHistory,
  MAX_HISTORY,
  type HistoryEntry,
} from '@/lib/db';
import { buildWatchUrl, cn, formatRelativeTime, formatTime } from '@/lib/utils';
import { useToast } from '@/components/toast';
import { resolveSource, useAppStore } from '@/lib/store';
import { FIXED_SUBSCRIPTION_URL } from '@/lib/fixed-subscription';
import { syncSourceSubscription } from '@/lib/subscription-sync';

/**
 * 「我的」内容：更新片源 / 关于 / 观看记录。
 * Phone 右抽屉与 Pad 侧栏共用，不再作为底部主 Tab。
 */
export function MinePanel({ onNavigate }: { onNavigate?: () => void } = {}) {
  const history = useLiveQuery(
    () => db.history.orderBy('timestamp').reverse().limit(MAX_HISTORY).toArray(),
    []
  );
  const { toast } = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const [tab, setTab] = useState<'history' | 'continuing'>('history');
  const [syncing, setSyncing] = useState(false);

  const continuing = useMemo(
    () =>
      (history ?? []).filter(
        (h) => h.playbackPosition > 10 && h.duration > 0 && h.playbackPosition < h.duration * 0.95
      ),
    [history]
  );

  const list = tab === 'continuing' ? continuing : (history ?? []);

  const syncAllSubscriptions = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      const { vodCount, liveCount } = await syncSourceSubscription(FIXED_SUBSCRIPTION_URL);
      toast(`已同步 ${vodCount} 个点播源、${liveCount} 个直播源`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '订阅同步失败', 'error');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="pb-4">
      <header className="mine-header-enter flex items-center gap-3.5 mb-5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icons/icon-512.png"
          alt=""
          className="w-12 h-12 rounded-2xl shadow-sm ring-1 ring-line/60"
        />
        <div className="min-w-0">
          <h1 className="text-lg font-semibold brand-gradient tracking-wide">LibreTV</h1>
          <p className="text-xs text-faint mt-0.5">在线观看 · 本地进度</p>
        </div>
      </header>

      <section
        aria-label="常用功能"
        className="mine-section-enter mb-6 rounded-xl bg-surface/60 ring-1 ring-line/70 px-3"
      >
        <CinemaListRow
          icon="refresh"
          label="更新片源"
          hint={syncing ? '正在同步订阅…' : '同步内置片源列表'}
          disabled={syncing}
          onClick={() => void syncAllSubscriptions()}
          trailing={
            syncing ? (
              <Spinner size="sm" />
            ) : (
              <span className="text-xs text-faint hidden sm:inline">立即同步</span>
            )
          }
        />
        <CinemaListRow
          icon="download"
          label="下载视频"
          hint="查看下载中与已完成"
          href="/downloads"
          // 不在此同步 onNavigate：关抽屉交给 AppShell 在 pathname 变化后处理，避免打断 Link 跳转
        />
        <CinemaListRow
          icon="link"
          label="关于 LibreTV"
          hint="版本说明与隐私"
          href="/about"
        />
      </section>

      <section aria-label="观看记录" className="mine-section-enter" style={{ animationDelay: '60ms' }}>
        <CinemaSectionTitle
          title="观看记录"
          action={
            tab === 'history' && history && history.length > 0 ? (
              <button
                type="button"
                className="text-xs text-faint hover:text-danger transition-colors"
                onClick={() => setConfirmClear(true)}
              >
                清空
              </button>
            ) : undefined
          }
        />

        <div role="tablist" aria-label="记录类型" className="flex gap-0 mb-3 border-b border-line">
          <HistoryTab active={tab === 'history'} onClick={() => setTab('history')}>
            全部
            {history ? (
              <span className="ml-1 tabular-nums text-faint font-normal">{history.length}</span>
            ) : null}
          </HistoryTab>
          <HistoryTab active={tab === 'continuing'} onClick={() => setTab('continuing')}>
            在追
            <span className="ml-1 tabular-nums text-faint font-normal">{continuing.length}</span>
          </HistoryTab>
        </div>

        {!history ? (
          <LoadingState />
        ) : list.length === 0 ? (
          <EmptyState
            variant="plain"
            title={tab === 'continuing' ? '暂无在追内容' : '暂无观看记录'}
            className="py-10 text-sm"
          />
        ) : (
          <ul className="divide-y divide-line/70">
            {list.map((item, i) => (
              <HistoryRow key={item.id} item={item} index={i} onNavigate={onNavigate} />
            ))}
          </ul>
        )}
      </section>

      <ConfirmDialog
        open={confirmClear}
        danger
        title="清空全部观看历史？"
        message={history ? `将删除 ${history.length} 条观看记录，此操作不可撤销。` : undefined}
        confirmLabel="清空"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          void clearAllHistory().then(() => toast('观看历史已清空', 'success'));
          setConfirmClear(false);
        }}
      />
    </div>
  );
}

function HistoryTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'relative px-3.5 py-2.5 text-sm transition-colors duration-200',
        active ? 'text-content font-semibold' : 'text-muted hover:text-content'
      )}
    >
      {children}
      <span
        aria-hidden
        className={cn(
          'absolute left-1/2 -translate-x-1/2 bottom-0 h-[2.5px] rounded-full bg-accent transition-all duration-200 ease-out',
          active ? 'w-5 opacity-100' : 'w-0 opacity-0'
        )}
      />
    </button>
  );
}

function HistoryRow({
  item,
  index,
  onNavigate,
}: {
  item: HistoryEntry;
  index: number;
  onNavigate?: () => void;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const { toast } = useToast();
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

  return (
    <li
      className="relative group mine-row-enter"
      style={{ animationDelay: `${Math.min(index, 10) * 28}ms` }}
    >
      <Link
        href={href}
        onClick={() => {
          // 关抽屉由 AppShell 在 pathname 变化后处理，勿在此同步 unload Link
          upsertHistory({ ...item, timestamp: Date.now() }).catch(() => {});
        }}
        className="flex items-center gap-3 py-3 pr-10 transition-colors hover:bg-hover/40 rounded-sm -mx-1 px-1"
      >
        {item.pic && !imgFailed ? (
          <SmartImage
            url={item.pic}
            mode={imageProxyMode}
            customProxy={customImageProxy}
            alt=""
            className="w-[52px] h-[78px] object-cover rounded-sm bg-chip shrink-0"
            onExhausted={() => setImgFailed(true)}
          />
        ) : (
          <div className="w-[52px] h-[78px] rounded-sm bg-chip flex items-center justify-center shrink-0">
            <Icon name="home" className="w-4 h-4 text-faint" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-content truncate">{item.title}</div>
          <div className="text-xs text-faint mt-1 flex items-center gap-1.5 flex-wrap">
            {item.totalEpisodes > 0 && (
              <span>
                第 {item.episodeIndex + 1}/{item.totalEpisodes} 集
              </span>
            )}
            {hasPercent && <span>· {formatTime(item.playbackPosition)}</span>}
            <span>· {formatRelativeTime(item.timestamp)}</span>
          </div>
          {hasPercent && (
            <div className="mt-2 h-[3px] bg-chip rounded-full overflow-hidden max-w-[12rem]">
              <div
                className="h-full bg-accent transition-[width] duration-300"
                style={{ width: `${percent}%` }}
              />
            </div>
          )}
        </div>
      </Link>
      <button
        type="button"
        className={cn(
          'absolute right-0 top-1/2 -translate-y-1/2 p-2.5 rounded-full text-faint hover:text-danger hover:bg-hover',
          'opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity'
        )}
        aria-label="删除记录"
        onClick={() => {
          void removeHistory(item.sourceKey, item.vodId).then(() => toast('已删除该记录', 'info'));
        }}
      >
        <Icon name="close" className="w-4 h-4" />
      </button>
    </li>
  );
}
