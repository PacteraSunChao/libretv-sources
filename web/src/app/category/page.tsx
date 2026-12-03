'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { AppShell } from '@/components/app-shell';
import { RecommendSection } from '@/components/douban-section';
import type { HomeCategory } from '@/components/category-tabs';

/** 分类页：默认落在「电影」，Pad 侧栏 + 多列网格由 RecommendSection 负责 */
export default function CategoryPage() {
  const router = useRouter();
  const [category, setCategory] = useState<HomeCategory>('movie');

  return (
    <AppShell>
      <Header showSearch />
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-4">
        <h1 className="text-lg font-semibold mb-3">分类浏览</h1>
        <RecommendSection
          category={category}
          onCategoryChange={setCategory}
          onPick={(title) => router.push(`/search?s=${encodeURIComponent(title)}`)}
        />
      </main>
    </AppShell>
  );
}
