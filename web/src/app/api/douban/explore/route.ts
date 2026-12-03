import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { buildExploreQuery, BROWSE_CATEGORIES, normalizeExploreSort } from '@/lib/douban-categories';
import { fetchDoubanExplore } from '@/lib/douban';

export const runtime = 'nodejs';

/**
 * 豆瓣多维筛选（选电影 / 选剧集）：代理 `/j/new_search_subjects`。
 * Query: type, genre, region, year, sort(T|U|R|S), start
 */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const url = new URL(req.url);
  const type = url.searchParams.get('type') === 'tv' ? 'tv' : 'movie';
  const category =
    BROWSE_CATEGORIES.find((c) => c.type === type) ?? BROWSE_CATEGORIES[0];
  const genre = (url.searchParams.get('genre') || '').trim().slice(0, 20);
  const region = (url.searchParams.get('region') || '').trim().slice(0, 20);
  const year = (url.searchParams.get('year') || '').trim().slice(0, 20);
  const sort = normalizeExploreSort(url.searchParams.get('sort'));
  const start = Math.max(0, parseInt(url.searchParams.get('start') || '0', 10) || 0);

  const query = buildExploreQuery(
    category,
    { genre, region, year },
    sort,
    start
  );

  try {
    const items = await fetchDoubanExplore(query);
    return NextResponse.json({ items });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '豆瓣筛选获取失败' },
      { status: 502 }
    );
  }
}
