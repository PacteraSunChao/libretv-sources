import { NextResponse } from 'next/server';
import { guardRequest } from '@/lib/api-guard';
import { fetchDoubanSubject } from '@/lib/douban';

export const runtime = 'nodejs';

/** 豆瓣条目详情：封面 / 评分 / 剧情简介（rexxar + subject_abstract） */
export async function GET(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  const url = new URL(req.url);
  const id = (url.searchParams.get('id') || '').trim();
  const isTv = url.searchParams.get('tv') === '1' || url.searchParams.get('isTv') === '1';
  if (!id) {
    return NextResponse.json({ error: '缺少条目 ID' }, { status: 400 });
  }

  try {
    const item = await fetchDoubanSubject(id, isTv);
    return NextResponse.json({ item });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '豆瓣详情获取失败' },
      { status: 502 }
    );
  }
}
