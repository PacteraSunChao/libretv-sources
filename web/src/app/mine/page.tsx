'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { openMinePanel } from '@/components/app-shell';

/** 旧「我的」Tab：改为侧栏/抽屉，深链仍可用 */
export default function MineRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    openMinePanel();
    router.replace('/?panel=mine');
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-page text-muted text-sm">
      正在打开我的…
    </div>
  );
}
