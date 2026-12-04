'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '@/components/app-shell';
import { CategoryBrowse, type DoubanPick } from '@/components/category-browse';
import { markPendingNav } from '@/components/route-warmer';
import { buildTitleUrl } from '@/lib/utils';

/**
 * 搜豆瓣（原首页 + 分类合并）：
 * 豆瓣选电影/选剧集浏览与搜索；点选条目进入简介+播放源子页。
 * 带 ?s= 时跳到 /search，保持分享链接可用。
 */
export default function DoubanPage() {
  return (
    <Suspense>
      <DoubanContent />
    </Suspense>
  );
}

function DoubanContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const urlQuery = searchParams.get('s') || '';

  useEffect(() => {
    if (urlQuery) {
      router.replace(`/search?s=${encodeURIComponent(urlQuery)}`);
    }
  }, [urlQuery, router]);

  if (urlQuery) {
    return (
      <AppShell>
        <div className="flex-1 flex items-center justify-center text-muted text-sm">正在打开搜片源…</div>
      </AppShell>
    );
  }

  const openSubject = (pick: DoubanPick) => {
    const href = buildTitleUrl(pick);
    markPendingNav(href);
    router.push(href);
  };

  return (
    <AppShell>
      <main className="flex-1 flex flex-col min-h-0 w-full">
        <h1 className="sr-only">搜豆瓣</h1>
        <CategoryBrowse onPick={openSubject} />
      </main>
    </AppShell>
  );
}
