import type { DoubanResponse } from './types';

export const RECOMMEND_PAGE_SIZE = 50;
/** 豆瓣 new_search_subjects 固定页长 */
export const EXPLORE_PAGE_SIZE = 20;

/** Keep the source's first occurrence and ordering when pages overlap. */
export function mergeRecommendationPages(pages: DoubanResponse[]) {
  const seen = new Set<string>();
  return pages.flatMap((page) => page.items).filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/** A short page can still have a successor; stop only on empty/repeated pages. */
export function nextRecommendationOffset(
  last: DoubanResponse,
  pages: DoubanResponse[],
  offset: number,
  pageSize: number = RECOMMEND_PAGE_SIZE
) {
  const previous = new Set(pages.slice(0, -1).flatMap((page) => page.items.map((item) => item.id)));
  return last.items.some((item) => !previous.has(item.id)) ? offset + pageSize : undefined;
}
