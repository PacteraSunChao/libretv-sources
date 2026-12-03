'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useLiveQuery } from 'dexie-react-hooks';
import { AppShell } from '@/components/app-shell';
import { Header } from '@/components/header';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState, LoadingState } from '@/components/states';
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
import { api } from '@/lib/client-api';
import { syncSourceSubscription } from '@/lib/subscription-sync';

/** 我的：观看历史 + 更新片源 / 关于；高级设置入口在「关于」页长按 */
export default function MinePage() {
  const history = useLiveQuery(
    () => db.history.orderBy('timestamp').reverse().limit(MAX_HISTORY).toArray(),
    []
  );
  const { toast } = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const [tab, setTab] = useState<'history' | 'fav'>('history');
  const [syncing, setSyncing] = useState(false);

  const continuing = useMemo(
    () =>
      (history ?? []).filter(
        (h) => h.playbackPosition > 10 && h.duration > 0 && h.playbackPosition < h.duration * 0.95
      ),
    [history]
  );

  const list = tab === 'fav' ? continuing : (history ?? []);

  const syncAllSubscriptions = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      let urls = useAppStore.getState().subscriptions.map((s) => s.url);
      if (urls.length === 0) {
        try {
          const status = await api.status();
          urls = (status.defaultSubscriptions ?? []).map((s) => s.url).filter(Boolean);
        } catch {
          toast('无法获取默认订阅列表', 'error');
          return;
        }
        if (urls.length === 0) {
          toast('暂无订阅可同步', 'warning');
          return;
        }
      }

      let vodTotal = 0;
      let liveTotal = 0;
      let ok = 0;
      const errors: string[] = [];

      for (const url of urls) {
        try {
          const { vodCount, liveCount } = await syncSourceSubscription(url);
          vodTotal += vodCount;
          liveTotal += liveCount;
          ok += 1;
        } catch (err) {
          errors.push(err instanceof Error ? err.message : '同步失败');
        }
      }

      if (ok > 0) {
        const suffix =
          errors.length > 0 ? `；${errors.length} 个订阅失败` : urls.length > 1 ? `（${ok}/${urls.length}）` : '';
        toast(`已同步 ${vodTotal} 个点播源、${liveTotal} 个直播源${suffix}`, 'success');
      } else {
        toast(errors[0] ?? '订阅同步失败', 'error');
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <AppShell>
      <Header showSearch={false} />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-4">
        <h1 className="text-lg font-semibold mb-4">我的</h1>

        <div className="flex gap-2 mb-4">
          <TabChip active={tab === 'history'} onClick={() => setTab('history')}>
            观看历史
          </TabChip>
          <TabChip active={tab === 'fav'} onClick={() => setTab('fav')}>
            在追
          </TabChip>
        </div>

        {!history ? (
          <LoadingState />
        ) : list.length === 0 ? (
          <EmptyState
            variant="plain"
            title={tab === 'fav' ? '暂无在追内容' : '暂无观看记录'}
            description={tab === 'fav' ? '播放中途退出的影片会出现在这里' : '看过的影片会出现在这里'}
          />
        ) : (
          <>
            {tab === 'history' && history.length > 0 && (
              <div className="flex justify-end mb-2">
                <button
                  className="text-xs text-faint hover:text-danger"
                  onClick={() => setConfirmClear(true)}
                >
                  清空历史
                </button>
              </div>
            )}
            <ul className="space-y-2">
              {list.map((item) => (
                <HistoryRow key={item.id} item={item} />
              ))}
            </ul>
          </>
        )}

        <div className="mt-10 pt-6 border-t border-line space-y-2">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void syncAllSubscriptions()}
            className="flex items-center justify-between w-full rounded-lg bg-card border border-line px-4 py-3 hover:bg-hover transition-colors disabled:opacity-60"
          >
            <span className="text-sm text-content">更新片源</span>
            <span className="text-xs text-faint">{syncing ? '同步中…' : '点击同步最新订阅'}</span>
          </button>
          <Link
            href="/about"
            className="flex items-center justify-between w-full rounded-lg bg-card border border-line px-4 py-3 hover:bg-hover transition-colors"
          >
            <span className="text-sm text-content">关于 LibreTV</span>
            <span className="text-xs text-faint">查看</span>
          </Link>
        </div>
      </main>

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
    </AppShell>
  );
}

function TabChip({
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
      onClick={onClick}
      className={cn(
        'px-3.5 py-1.5 rounded-full text-sm transition-colors',
        active ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content'
      )}
    >
      {children}
    </button>
  );
}

function HistoryRow({ item }: { item: HistoryEntry }) {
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
    <li className="relative group">
      <Link
        href={href}
        onClick={() => {
          upsertHistory({ ...item, timestamp: Date.now() }).catch(() => {});
        }}
        className="block bg-card hover:bg-hover rounded-lg p-3 pr-10 transition-colors border border-line"
      >
        <div className="flex items-center gap-3">
          {item.pic && !imgFailed ? (
            <SmartImage
              url={item.pic}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt=""
              className="w-12 h-[72px] object-cover rounded bg-chip"
              onExhausted={() => setImgFailed(true)}
            />
          ) : (
            <div className="w-12 h-[72px] rounded bg-chip flex items-center justify-center shrink-0">
              <Icon name="home" className="w-4 h-4 text-faint" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-content truncate">{item.title}</div>
            <div className="text-xs text-faint mt-0.5 flex items-center gap-1.5 flex-wrap">
              {item.totalEpisodes > 0 && (
                <span>
                  第 {item.episodeIndex + 1}/{item.totalEpisodes} 集
                </span>
              )}
              {hasPercent && <span>· {formatTime(item.playbackPosition)}</span>}
              <span>· {formatRelativeTime(item.timestamp)}</span>
            </div>
            {hasPercent && (
              <div className="mt-1.5 h-1 bg-hover rounded-full overflow-hidden">
                <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
              </div>
            )}
          </div>
        </div>
      </Link>
      <button
        className={cn(
          'absolute right-2 top-2 p-2 rounded-full text-faint hover:text-danger',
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
