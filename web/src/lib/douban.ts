import type { DoubanItem, DoubanSubjectDetail, DoubanSuggestItem } from './types';
import type { DoubanExploreQuery } from './douban-categories';
import { normalizeExploreSort } from './douban-categories';
import { fetchUpstream, getCache, setCache } from './fetch-utils';

/**
 * 豆瓣推荐 / 多维筛选 / 搜索（服务端直连，带内存缓存与降级链）。
 * 旧版在浏览器里经公共 CORS 代理请求豆瓣（隐私差且不稳定），
 * 重构后由服务端直连，仅在直连被拒时降级到公共代理。
 */

const DOUBAN_API = 'https://movie.douban.com/j/search_subjects';
const DOUBAN_EXPLORE_API = 'https://movie.douban.com/j/new_search_subjects';
const DOUBAN_SUGGEST_API = 'https://movie.douban.com/j/subject_suggest';
const DOUBAN_ABSTRACT_API = 'https://movie.douban.com/j/subject_abstract';
const DOUBAN_REXXAR_SEARCH = 'https://m.douban.com/rexxar/api/v2/search/subjects';
const DOUBAN_REXXAR_MOVIE = 'https://m.douban.com/rexxar/api/v2/movie';
const DOUBAN_REXXAR_TV = 'https://m.douban.com/rexxar/api/v2/tv';
const CACHE_TTL = 10 * 60 * 1000;
const SUGGEST_CACHE_TTL = 5 * 60 * 1000;
const SUBJECT_CACHE_TTL = 30 * 60 * 1000;
/** new_search_subjects 每页固定约 20 条 */
export const DOUBAN_EXPLORE_PAGE_SIZE = 20;
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const MOBILE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.0 Mobile/15E148 Safari/604.1';

interface DoubanRawSubject {
  id: string;
  title: string;
  cover: string;
  rate: string;
  url?: string;
}

interface DoubanRawSuggest {
  id?: string | number;
  title?: string;
  year?: string;
  img?: string;
  type?: string;
  sub_type?: string;
  episode?: string;
}

function fallbackProxies(): string[] {
  const proxies: string[] = [];
  if (process.env.FALLBACK_CORS_PROXY) proxies.push(process.env.FALLBACK_CORS_PROXY);
  return proxies;
}

const DOUBAN_SORTS = new Set(['recommend', 'time', 'rank']);

async function fetchSearchSubjects(
  type: 'movie' | 'tv',
  tag: string,
  pageStart: number,
  pageSize: number,
  sort: string
): Promise<DoubanRawSubject[] | undefined> {
  const target = `${DOUBAN_API}?type=${type}&tag=${encodeURIComponent(tag)}&sort=${sort}&page_limit=${pageSize}&page_start=${pageStart}`;

  // 1) 服务端直连
  try {
    const res = await fetchUpstream(target, {
      timeoutMs: 8000,
      headers: { 'User-Agent': UA, Referer: 'https://movie.douban.com/', Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as { subjects?: DoubanRawSubject[] };
      if (data.subjects) return data.subjects;
    }
  } catch {
    // 忽略，走降级
  }

  // 2) 降级：经 FALLBACK_CORS_PROXY
  for (const proxy of fallbackProxies()) {
    try {
      const res = await fetchUpstream(proxy + encodeURIComponent(target), {
        timeoutMs: 8000,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as { subjects?: DoubanRawSubject[] };
        if (data.subjects) return data.subjects;
      }
    } catch {
      // 继续尝试下一个
    }
  }

  return undefined;
}

export async function fetchDoubanRecommend(
  type: 'movie' | 'tv',
  tag: string,
  pageStart: number,
  pageSize: number,
  sort: 'recommend' | 'time' | 'rank' = 'recommend'
): Promise<DoubanItem[]> {
  const safeSort = DOUBAN_SORTS.has(sort) ? sort : 'recommend';
  const cacheKey = `douban:${type}:${tag}:${safeSort}:${pageStart}:${pageSize}`;
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return cached;

  let raw = await fetchSearchSubjects(type, tag, pageStart, pageSize, safeSort);

  // 豆瓣近期对 type=tv 常直接返回 []，相同 tag 用 type=movie 仍有可分页列表
  if (type === 'tv' && Array.isArray(raw) && raw.length === 0) {
    const asMovie = await fetchSearchSubjects('movie', tag, pageStart, pageSize, safeSort);
    if (asMovie && asMovie.length > 0) raw = asMovie;
  }

  if (!raw) throw new Error('豆瓣推荐获取失败');

  const items: DoubanItem[] = raw.map((s) => ({
    id: s.id,
    title: s.title,
    cover: s.cover,
    rating: s.rate && s.rate !== '0' ? s.rate : undefined,
    isTv: type === 'tv',
  }));

  setCache(cacheKey, items, CACHE_TTL);
  return items;
}

interface ExploreRawSubject {
  id?: string;
  title?: string;
  cover?: string;
  rate?: string;
  url?: string;
}

function buildExploreUrl(query: DoubanExploreQuery): string {
  const sp = new URLSearchParams();
  sp.set('sort', normalizeExploreSort(query.sort));
  sp.set('range', query.range || '0,10');
  sp.set('tags', query.tags || '');
  sp.set('genres', query.genres || '');
  sp.set('countries', query.countries || '');
  sp.set('year_range', query.yearRange || '');
  sp.set('start', String(Math.max(0, query.start || 0)));
  return `${DOUBAN_EXPLORE_API}?${sp.toString()}`;
}

async function fetchExploreRaw(query: DoubanExploreQuery): Promise<ExploreRawSubject[] | undefined> {
  const target = buildExploreUrl(query);
  const headers = {
    'User-Agent': UA,
    Referer: 'https://movie.douban.com/tag/',
    Accept: 'application/json',
  };

  try {
    const res = await fetchUpstream(target, { timeoutMs: 8000, headers });
    if (res.ok) {
      const data = (await res.json()) as { data?: ExploreRawSubject[] };
      if (Array.isArray(data.data)) return data.data;
    }
  } catch {
    // 忽略，走降级
  }

  for (const proxy of fallbackProxies()) {
    try {
      const res = await fetchUpstream(proxy + encodeURIComponent(target), {
        timeoutMs: 8000,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as { data?: ExploreRawSubject[] };
        if (Array.isArray(data.data)) return data.data;
      }
    } catch {
      // 继续
    }
  }

  return undefined;
}

/**
 * 豆瓣多维筛选（选电影/选剧集）：`/j/new_search_subjects`
 * tags + genres + countries + year_range + sort(T/U/R/S) 可组合。
 */
export async function fetchDoubanExplore(query: DoubanExploreQuery): Promise<DoubanItem[]> {
  const sort = normalizeExploreSort(query.sort);
  const start = Math.max(0, query.start || 0);
  const cacheKey = [
    'douban-explore',
    query.type,
    query.tags,
    query.genres,
    query.countries,
    query.yearRange,
    sort,
    query.range || '0,10',
    start,
  ].join(':');
  const cached = getCache<DoubanItem[]>(cacheKey);
  if (cached) return cached;

  const raw = await fetchExploreRaw({ ...query, sort, start });
  if (!raw) throw new Error('豆瓣筛选获取失败');

  const items: DoubanItem[] = raw
    .filter((s) => s.id && s.title && s.cover)
    .map((s) => ({
      id: String(s.id),
      title: String(s.title),
      cover: String(s.cover),
      rating: s.rate && s.rate !== '0' ? s.rate : undefined,
      isTv: query.type === 'tv',
    }));

  setCache(cacheKey, items, CACHE_TTL);
  return items;
}

interface RexxarSearchTarget {
  id?: string | number;
  title?: string;
  year?: string;
  cover_url?: string;
  card_subtitle?: string;
  uri?: string;
  rating?: { value?: number };
}

interface RexxarSearchItem {
  target?: RexxarSearchTarget;
  target_id?: string;
  target_type?: string;
  type_name?: string;
}

/** 签名封面易过期，尽量还原成稳定的 doubanio 海报地址 */
function stableDoubanCover(coverUrl: string | undefined): string | undefined {
  if (!coverUrl) return undefined;
  const m = coverUrl.match(/\/public\/(p\d+\.(?:jpg|webp|png))/i);
  if (m) return `https://img2.doubanio.com/view/photo/s_ratio_poster/public/${m[1]}`;
  return coverUrl;
}

async function fetchRexxarSearchRaw(query: string, start: number, count: number): Promise<RexxarSearchItem[] | undefined> {
  const sp = new URLSearchParams({
    q: query,
    start: String(start),
    count: String(count),
  });
  const target = `${DOUBAN_REXXAR_SEARCH}?${sp.toString()}`;
  const headers = {
    'User-Agent': MOBILE_UA,
    Referer: 'https://m.douban.com/search/',
    Accept: 'application/json',
  };

  const data = await fetchJsonDirectOrProxy<{
    subjects?: { items?: RexxarSearchItem[] };
  }>(target, headers);
  const items = data?.subjects?.items;
  return Array.isArray(items) ? items : undefined;
}

async function fetchSuggestRaw(query: string): Promise<DoubanRawSuggest[] | undefined> {
  const target = `${DOUBAN_SUGGEST_API}?q=${encodeURIComponent(query)}`;

  try {
    const res = await fetchUpstream(target, {
      timeoutMs: 8000,
      headers: { 'User-Agent': UA, Referer: 'https://movie.douban.com/', Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as DoubanRawSuggest[];
      if (Array.isArray(data)) return data;
    }
  } catch {
    // 忽略，走降级
  }

  for (const proxy of fallbackProxies()) {
    try {
      const res = await fetchUpstream(proxy + encodeURIComponent(target), {
        timeoutMs: 8000,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as DoubanRawSuggest[];
        if (Array.isArray(data)) return data;
      }
    } catch {
      // 继续尝试下一个
    }
  }

  return undefined;
}

function mapSuggestRaw(raw: DoubanRawSuggest[]): DoubanSuggestItem[] {
  return raw
    .filter((s) => s.title && s.id != null)
    .map((s) => {
      const subType = typeof s.sub_type === 'string' ? s.sub_type : undefined;
      const type = typeof s.type === 'string' ? s.type : undefined;
      const isTv =
        type === 'tv' ||
        Boolean(s.episode) ||
        (subType != null && /剧|综艺|动画|番/.test(subType));
      return {
        id: String(s.id),
        title: String(s.title),
        year: typeof s.year === 'string' && s.year !== '0' ? s.year : undefined,
        cover: typeof s.img === 'string' ? s.img : undefined,
        subType,
        isTv,
      };
    });
}

function mapRexxarSearchItems(items: RexxarSearchItem[]): DoubanSuggestItem[] {
  const out: DoubanSuggestItem[] = [];
  for (const item of items) {
    const t = item.target;
    if (!t?.title || t.id == null) continue;
    // 榜单合集等非作品
    if (item.target_type === 'subject_collection' || /subject_collection/.test(t.uri || '')) continue;
    const uri = t.uri || '';
    const typeName = item.type_name || '';
    const isTv =
      item.target_type === 'tv' ||
      /\/tv\//.test(uri) ||
      typeName === '电视剧' ||
      typeName === '剧集';
    const subtitle = typeof t.card_subtitle === 'string' ? t.card_subtitle : undefined;
    out.push({
      id: String(t.id),
      title: t.title,
      year: t.year && t.year !== '0' ? t.year : undefined,
      cover: stableDoubanCover(t.cover_url),
      subType: typeName || subtitle?.split(' / ')[1],
      isTv,
    });
  }
  return out;
}

/**
 * 豆瓣搜索：优先 rexxar search/subjects（对齐官网搜索排序），
 * 失败时回退 subject_suggest 联想。
 */
export async function fetchDoubanSuggest(query: string): Promise<DoubanSuggestItem[]> {
  const q = query.trim().slice(0, 40);
  if (!q) return [];

  const cacheKey = `douban-search:${q}`;
  const cached = getCache<DoubanSuggestItem[]>(cacheKey);
  if (cached) return cached;

  const rexxar = await fetchRexxarSearchRaw(q, 0, 20);
  if (rexxar && rexxar.length > 0) {
    const items = mapRexxarSearchItems(rexxar);
    if (items.length > 0) {
      setCache(cacheKey, items, SUGGEST_CACHE_TTL);
      return items;
    }
  }

  const raw = await fetchSuggestRaw(q);
  if (!raw) throw new Error('豆瓣搜索失败');
  const items = mapSuggestRaw(raw);
  setCache(cacheKey, items, SUGGEST_CACHE_TTL);
  return items;
}

interface RexxarSubject {
  id?: string | number;
  title?: string;
  intro?: string;
  year?: string;
  cover_url?: string;
  pic?: { large?: string; normal?: string };
  cover?: { url?: string };
  rating?: { value?: number };
  genres?: string[];
  countries?: string[];
  directors?: { name?: string }[];
  actors?: { name?: string }[];
  card_subtitle?: string;
  is_tv?: boolean;
}

interface AbstractSubject {
  id?: string;
  title?: string;
  release_year?: string;
  rate?: string;
  region?: string;
  types?: string[];
  directors?: string[];
  actors?: string[];
  is_tv?: boolean;
  short_comment?: { content?: string };
}

async function fetchJsonDirectOrProxy<T>(
  target: string,
  headers: Record<string, string>
): Promise<T | undefined> {
  try {
    const res = await fetchUpstream(target, { timeoutMs: 8000, headers });
    if (res.ok) return (await res.json()) as T;
  } catch {
    // 忽略，走降级
  }
  for (const proxy of fallbackProxies()) {
    try {
      const res = await fetchUpstream(proxy + encodeURIComponent(target), {
        timeoutMs: 8000,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) return (await res.json()) as T;
    } catch {
      // 继续
    }
  }
  return undefined;
}

function mapRexxar(raw: RexxarSubject, fallbackIsTv?: boolean): DoubanSubjectDetail | undefined {
  if (raw.id == null || !raw.title) return undefined;
  const cover =
    raw.cover_url ||
    raw.pic?.large ||
    raw.pic?.normal ||
    (typeof raw.cover === 'object' ? raw.cover?.url : undefined);
  const rating =
    typeof raw.rating?.value === 'number' && raw.rating.value > 0
      ? String(raw.rating.value)
      : undefined;
  return {
    id: String(raw.id),
    title: raw.title,
    cover,
    year: raw.year && raw.year !== '0' ? raw.year : undefined,
    rating,
    summary: typeof raw.intro === 'string' && raw.intro.trim() ? raw.intro.trim() : undefined,
    genres: Array.isArray(raw.genres) ? raw.genres.filter(Boolean) : undefined,
    region: Array.isArray(raw.countries) ? raw.countries.filter(Boolean).join(' / ') : undefined,
    directors: Array.isArray(raw.directors)
      ? raw.directors.map((d) => d.name).filter((n): n is string => Boolean(n))
      : undefined,
    actors: Array.isArray(raw.actors)
      ? raw.actors.map((a) => a.name).filter((n): n is string => Boolean(n))
      : undefined,
    isTv: typeof raw.is_tv === 'boolean' ? raw.is_tv : fallbackIsTv,
    subtitle: typeof raw.card_subtitle === 'string' ? raw.card_subtitle : undefined,
  };
}

function mapAbstract(raw: AbstractSubject): DoubanSubjectDetail | undefined {
  if (!raw.id || !raw.title) return undefined;
  // abstract 标题常带英文名与年份：`肖申克的救赎 The Shawshank… (1994)`，去掉尾部括号年份
  const title = raw.title.replace(/\s*\(\d{4}\)\s*$/, '').trim() || raw.title;
  const comment =
    typeof raw.short_comment?.content === 'string' ? raw.short_comment.content.trim() : undefined;
  return {
    id: String(raw.id),
    title,
    year: raw.release_year && raw.release_year !== '0' ? raw.release_year : undefined,
    rating: raw.rate && raw.rate !== '0' ? raw.rate : undefined,
    summary: comment,
    genres: Array.isArray(raw.types) ? raw.types.filter(Boolean) : undefined,
    region: typeof raw.region === 'string' ? raw.region : undefined,
    directors: Array.isArray(raw.directors) ? raw.directors.filter(Boolean) : undefined,
    actors: Array.isArray(raw.actors) ? raw.actors.filter(Boolean) : undefined,
    isTv: Boolean(raw.is_tv),
  };
}

async function fetchRexxarSubject(
  id: string,
  preferTv: boolean
): Promise<DoubanSubjectDetail | undefined> {
  const order = preferTv
    ? ([DOUBAN_REXXAR_TV, DOUBAN_REXXAR_MOVIE] as const)
    : ([DOUBAN_REXXAR_MOVIE, DOUBAN_REXXAR_TV] as const);
  for (const base of order) {
    const raw = await fetchJsonDirectOrProxy<RexxarSubject>(`${base}/${id}`, {
      'User-Agent': MOBILE_UA,
      Referer: 'https://m.douban.com/',
      Accept: 'application/json',
    });
    const mapped = raw ? mapRexxar(raw, base === DOUBAN_REXXAR_TV) : undefined;
    if (mapped?.title) return mapped;
  }
  return undefined;
}

async function fetchAbstractSubject(id: string): Promise<DoubanSubjectDetail | undefined> {
  const raw = await fetchJsonDirectOrProxy<{ subject?: AbstractSubject }>(
    `${DOUBAN_ABSTRACT_API}?subject_id=${encodeURIComponent(id)}`,
    {
      'User-Agent': UA,
      Referer: 'https://movie.douban.com/',
      Accept: 'application/json',
    }
  );
  return raw?.subject ? mapAbstract(raw.subject) : undefined;
}

function mergeSubject(
  primary: DoubanSubjectDetail | undefined,
  secondary: DoubanSubjectDetail | undefined
): DoubanSubjectDetail | undefined {
  if (!primary) return secondary;
  if (!secondary) return primary;
  return {
    ...primary,
    cover: primary.cover || secondary.cover,
    summary: primary.summary || secondary.summary,
    year: primary.year || secondary.year,
    rating: primary.rating || secondary.rating,
    genres: primary.genres?.length ? primary.genres : secondary.genres,
    region: primary.region || secondary.region,
    directors: primary.directors?.length ? primary.directors : secondary.directors,
    actors: primary.actors?.length ? primary.actors : secondary.actors,
    subtitle: primary.subtitle || secondary.subtitle,
    isTv: primary.isTv ?? secondary.isTv,
    title: primary.title || secondary.title,
  };
}

/**
 * 豆瓣条目详情：优先 rexxar（完整 intro），失败或字段不全时补 subject_abstract。
 * isTv 仅作请求顺序提示，最终以接口返回为准。
 */
export async function fetchDoubanSubject(
  id: string,
  isTv?: boolean
): Promise<DoubanSubjectDetail> {
  const subjectId = id.trim();
  if (!/^\d+$/.test(subjectId)) throw new Error('无效的豆瓣条目 ID');

  const cacheKey = `douban-subject:${subjectId}`;
  const cached = getCache<DoubanSubjectDetail>(cacheKey);
  if (cached) return cached;

  const preferTv = Boolean(isTv);
  let item = await fetchRexxarSubject(subjectId, preferTv);
  if (!item || !item.summary || !item.cover || !item.rating) {
    item = mergeSubject(item, await fetchAbstractSubject(subjectId));
  }
  if (!item) throw new Error('豆瓣详情获取失败');

  setCache(cacheKey, item, SUBJECT_CACHE_TTL);
  return item;
}
