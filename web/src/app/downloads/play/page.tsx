'use client';

import { Suspense, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { Header } from '@/components/header';
import { Spinner } from '@/components/states';
import { db, type DownloadTaskEntry } from '@/lib/db';
import { getCompletedPlayUrl } from '@/lib/download-blob-store';
import { PageBackButton } from '@/components/page-back-button';

const PlayerShell = dynamic(
  () => import('@/components/player-shell').then((m) => m.PlayerShell),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center">
        <Spinner size="lg" />
      </div>
    ),
  }
);

function LocalPlayInner() {
  const sp = useSearchParams();
  const id = sp.get('id') || '';
  const [entry, setEntry] = useState<DownloadTaskEntry | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) {
      setMissing(true);
      setLoading(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      const row = await db.downloads.get(id);
      if (cancelled) return;
      if (!row || row.status !== 'completed') {
        setMissing(true);
        setLoading(false);
        return;
      }
      setEntry(row);
      const playUrl = await getCompletedPlayUrl(id);
      if (cancelled) return;
      if (!playUrl) {
        setMissing(true);
        setLoading(false);
        return;
      }
      setUrl(playUrl);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <AppShell>
      <Header showSearch={false} />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-4 space-y-4">
        <div className="flex items-center gap-2">
          <PageBackButton fallbackHref="/downloads" className="btn-ghost btn-sm !-ml-0" />
          <h1 className="text-sm font-medium text-content truncate">
            {entry?.title || '本地播放'}
          </h1>
        </div>

        {loading ? (
          <div className="aspect-video bg-black rounded-lg flex items-center justify-center">
            <Spinner size="lg" />
          </div>
        ) : missing || !url ? (
          <div className="rounded-xl bg-surface/60 ring-1 ring-line/70 p-8 text-center space-y-3">
            <p className="text-content font-medium">无法播放</p>
            <p className="text-sm text-faint">
              本地文件已失效（例如页面刷新后内存丢失）。请返回下载页重新下载。
            </p>
            <Link href="/downloads" className="btn-primary inline-flex">
              返回下载列表
            </Link>
          </div>
        ) : (
          <div className="aspect-video bg-black rounded-lg overflow-hidden">
            <PlayerShell
              url={url}
              title={entry?.title || '本地播放'}
              adFilter={false}
              autoplayNext={false}
              autoSkipSegments={false}
              volumeBoost={false}
              pendingStart={null}
              onPendingStart={() => {}}
            />
          </div>
        )}
      </main>
    </AppShell>
  );
}

export default function DownloadsPlayPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Spinner size="lg" />
        </div>
      }
    >
      <LocalPlayInner />
    </Suspense>
  );
}
