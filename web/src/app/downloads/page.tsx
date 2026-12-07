'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { Header } from '@/components/header';
import { Icon } from '@/components/icon';
import {
  DOWNLOADS_UPDATED_EVENT,
  requestDownloadAction,
} from '@/components/download-manager';
import { db, type DownloadTaskEntry } from '@/lib/db';
import { cn } from '@/lib/utils';
import { PageBackButton } from '@/components/page-back-button';
import { markPendingNav } from '@/components/route-warmer';

type Tab = 'active' | 'completed';

const ACTIVE: DownloadTaskEntry['status'][] = [
  'waiting',
  'downloading',
  'paused',
  'error',
];

const statusLabel: Record<DownloadTaskEntry['status'], string> = {
  waiting: '排队中',
  downloading: '下载中',
  paused: '已暂停',
  completed: '已完成',
  error: '失败',
};

export default function DownloadsPage() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('active');
  const [tasks, setTasks] = useState<DownloadTaskEntry[]>([]);

  const refresh = useCallback(() => {
    void db.downloads.orderBy('createdAt').reverse().toArray().then(setTasks);
  }, []);

  useEffect(() => {
    refresh();
    const onUpd = () => refresh();
    window.addEventListener(DOWNLOADS_UPDATED_EVENT, onUpd);
    const timer = window.setInterval(refresh, 1500);
    return () => {
      window.removeEventListener(DOWNLOADS_UPDATED_EVENT, onUpd);
      window.clearInterval(timer);
    };
  }, [refresh]);

  const list = useMemo(
    () =>
      tab === 'active'
        ? tasks.filter((t) => ACTIVE.includes(t.status))
        : tasks.filter((t) => t.status === 'completed'),
    [tasks, tab]
  );

  return (
    <AppShell>
      <Header showSearch={false} />
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-6 space-y-4">
        <div className="flex items-center gap-1">
          <PageBackButton />
          <h1 className="text-xl font-semibold text-content">下载视频</h1>
        </div>

        <div className="flex rounded-lg bg-chip p-1 gap-1">
          {(
            [
              { id: 'active' as const, label: '正在下载' },
              { id: 'completed' as const, label: '已完成' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              className={cn(
                'flex-1 py-2 text-sm rounded-md transition-colors',
                tab === t.id
                  ? 'bg-surface text-content shadow-sm'
                  : 'text-faint hover:text-content'
              )}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {list.length === 0 ? (
          <p className="py-16 text-center text-sm text-faint">
            {tab === 'active'
              ? '暂无进行中的下载。在播放页点下载图标即可加入队列。'
              : '暂无已完成的下载。'}
          </p>
        ) : (
          <ul className="space-y-3">
            {list.map((t) => {
              const pct =
                t.total > 0
                  ? Math.min(100, Math.round((t.finished / t.total) * 100))
                  : 0;
              return (
                <li key={t.id} className="rounded-xl bg-surface/60 ring-1 ring-line/70 p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      disabled={t.status !== 'completed'}
                      onClick={() => {
                        if (t.status === 'completed') {
                          const href = `/downloads/play?id=${encodeURIComponent(t.id)}`;
                          markPendingNav(href);
                          router.push(href);
                        }
                      }}
                    >
                      <p className="text-sm text-content truncate">{t.title}</p>
                      <p className="text-xs text-faint mt-0.5">
                        {t.format} · {statusLabel[t.status]}
                        {t.status === 'downloading' && t.total > 0
                          ? ` · ${t.finished}/${t.total}`
                          : ''}
                        {t.status === 'completed'
                          ? ' · 点击播放'
                          : ''}
                      </p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {t.status === 'downloading' && (
                        <button
                          type="button"
                          aria-label="暂停"
                          title="暂停"
                          className="p-1.5 rounded bg-chip hover:bg-hover text-content"
                          onClick={() =>
                            requestDownloadAction({ type: 'pause-resume', id: t.id })
                          }
                        >
                          <Icon name="pause" className="w-4 h-4" />
                        </button>
                      )}
                      {(t.status === 'paused' ||
                        t.status === 'waiting' ||
                        t.status === 'error') && (
                        <button
                          type="button"
                          aria-label="继续"
                          title="继续"
                          className="p-1.5 rounded bg-chip hover:bg-hover text-content"
                          onClick={() =>
                            requestDownloadAction({ type: 'pause-resume', id: t.id })
                          }
                        >
                          <Icon name="play" className="w-4 h-4" />
                        </button>
                      )}
                      {t.status === 'completed' && t.savedToDisk === false && (
                        <button
                          type="button"
                          className="px-2 py-1 rounded bg-chip hover:bg-hover text-xs text-content"
                          onClick={() =>
                            requestDownloadAction({ type: 'redownload', id: t.id })
                          }
                        >
                          重新下载
                        </button>
                      )}
                      {/* 手机图标与删除同尺寸；二者拉开间距，减少误触 */}
                      <div className="flex items-center gap-3 ml-1">
                        {t.status === 'completed' && (
                          <button
                            type="button"
                            aria-label="保存到手机"
                            title="保存到手机"
                            className="p-1.5 rounded bg-chip hover:bg-hover text-content"
                            onClick={() =>
                              requestDownloadAction({ type: 'save-to-device', id: t.id })
                            }
                          >
                            <Icon name="devicePhone" className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="删除"
                          className="p-1.5 rounded bg-chip hover:bg-hover text-content"
                          onClick={() =>
                            requestDownloadAction({ type: 'cancel', id: t.id })
                          }
                        >
                          <Icon name="close" className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                  {(t.status === 'downloading' ||
                    t.status === 'paused' ||
                    t.status === 'completed') &&
                    t.total > 0 && (
                      <div className="h-1.5 rounded-full bg-chip overflow-hidden">
                        <div
                          className="h-full bg-accent transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                </li>
              );
            })}
          </ul>
        )}

        <p className="text-xs text-faint">
          应用内可直接点播；点手机图标会写入系统「电影/LibreTV」目录，文件管理与相册可见。
          刷新后若无法播放，请重新下载。也可从{' '}
          <Link href="/" className="text-accent underline-offset-2 hover:underline">
            首页
          </Link>{' '}
          继续找片。
        </p>
      </main>
    </AppShell>
  );
}
