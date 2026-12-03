'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** 旧「分类」入口：并入搜豆瓣 */
export default function CategoryRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/');
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-page text-muted text-sm">
      正在打开搜豆瓣…
    </div>
  );
}
