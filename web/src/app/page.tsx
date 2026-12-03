'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Header } from '@/components/header';
import { RecommendSection } from '@/components/douban-section';
import { AppShell } from '@/components/app-shell';
import type { HomeCategory } from '@/components/category-tabs';
import { DetailModal } from '@/components/detail-modal';
import type { SearchResultItem } from '@/lib/types';

/**
 * 首页：分类 Tab + Banner + 海报流（爱奇艺式信息架构）。
 * 带 ?s= 时跳到 /search，保持分享链接可用。
 */
export default function HomePage() {
  return (
    <Suspense>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const urlQuery = searchParams.get('s') || '';
  const [category, setCategory] = useState<HomeCategory>('recommend');
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);

  useEffect(() => {
    if (urlQuery) {
      router.replace(`/search?s=${encodeURIComponent(urlQuery)}`);
    }
  }, [urlQuery, router]);

  if (urlQuery) {
    return (
      <AppShell>
        <div className="flex-1 flex items-center justify-center text-muted text-sm">正在打开搜索…</div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <Header showSearch />
      <main className="relative flex-1 max-w-6xl w-full mx-auto px-4 py-4">
        <h1 className="sr-only">LibreTV 首页</h1>
        <RecommendSection
          category={category}
          onCategoryChange={setCategory}
          onPick={(title) => {
            router.push(`/search?s=${encodeURIComponent(title)}`);
          }}
        />
      </main>
      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </AppShell>
  );
}
