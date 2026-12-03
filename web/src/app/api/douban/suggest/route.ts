import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchDoubanSuggest } from '@/lib/douban';

export const runtime = 'nodejs';

/** 豆瓣搜索：优先 rexxar search/subjects，失败回退 subject_suggest */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 40);
  if (!q) {
    return NextResponse.json({ items: [] });
  }

  try {
    const items = await fetchDoubanSuggest(q);
    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '豆瓣搜索失败' },
      { status: 502 }
    );
  }
}
