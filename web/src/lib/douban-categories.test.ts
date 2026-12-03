import { describe, expect, it } from 'vitest';
import {
  BROWSE_CATEGORIES,
  BROWSE_FILTERS,
  BROWSE_SORTS,
  DOUBAN_NAME_MAX_LENGTH,
  DOUBAN_TAG_MAX_LENGTH,
  MAX_DOUBAN_CATEGORIES,
  MOVIE_TAGS,
  TV_TAGS,
  buildExploreQuery,
  isBrowseAllValue,
  normalizeDoubanCategories,
  normalizeExploreSort,
  yearChipToRange,
  type DoubanCategory,
} from './douban-categories';

const category = (name: string, type: DoubanCategory['type'], tag: string, id = `${type}:${tag}`): DoubanCategory => ({
  id,
  name,
  type,
  tag,
});

describe('normalizeDoubanCategories', () => {
  it('非数组输入一律回到空列表', () => {
    expect(normalizeDoubanCategories(undefined)).toEqual([]);
    expect(normalizeDoubanCategories(null)).toEqual([]);
    expect(normalizeDoubanCategories({ name: '韩国电影' })).toEqual([]);
  });

  it('去掉首尾空格，空名称/空标签的条目不进入首页', () => {
    const result = normalizeDoubanCategories([
      category('  韩国电影  ', 'movie', '  韩国  ', ''),
      category('没填标签', 'movie', '   '),
      category('  ', 'tv', '悬疑'),
      null,
      'oops',
    ]);
    expect(result).toEqual([category('韩国电影', 'movie', '韩国')]);
  });

  it('type 非法时按 movie 处理，tag 与名称按后端上限截断', () => {
    const result = normalizeDoubanCategories([
      { id: 'x', name: 'a'.repeat(DOUBAN_NAME_MAX_LENGTH + 5), type: 'anime', tag: 'b'.repeat(DOUBAN_TAG_MAX_LENGTH + 5) },
    ]);
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe('movie');
    expect(result[0].name).toHaveLength(DOUBAN_NAME_MAX_LENGTH);
    expect(result[0].tag).toHaveLength(DOUBAN_TAG_MAX_LENGTH);
  });

  it('id 冲突时补后缀，保证每个条目 key 唯一', () => {
    const result = normalizeDoubanCategories([
      category('韩国电影', 'movie', '韩国', 'dup'),
      category('韩国剧', 'tv', '韩国', 'dup'),
      category('悬疑', 'tv', '悬疑', 'dup'),
    ]);
    expect(result.map((c) => c.id)).toEqual(['dup', 'dup#2', 'dup#3']);
  });

  it('超过上限时截断，保留前面的栏目顺序', () => {
    const input = Array.from({ length: MAX_DOUBAN_CATEGORIES + 5 }, (_, i) => category(`栏目${i}`, 'movie', `tag${i}`));
    const result = normalizeDoubanCategories(input);
    expect(result).toHaveLength(MAX_DOUBAN_CATEGORIES);
    expect(result[0].name).toBe('栏目0');
    expect(result.at(-1)?.name).toBe(`栏目${MAX_DOUBAN_CATEGORIES - 1}`);
  });

  it('内置标签保留 issue #988 提到的例子，并贴近豆瓣选片分区', () => {
    expect(MOVIE_TAGS).toContain('韩国');
    expect(MOVIE_TAGS).toContain('华语');
    expect(MOVIE_TAGS).toContain('豆瓣高分');
    expect(TV_TAGS).toContain('美剧');
    expect(TV_TAGS).toContain('综艺');
    expect(TV_TAGS).toContain('日本动画');
  });
});

describe('BROWSE_CATEGORIES Douban IA', () => {
  it('一级只有选电影 / 选剧集，主 tags 为电影/电视剧', () => {
    expect(BROWSE_CATEGORIES.map((c) => c.id)).toEqual(['movie', 'tv']);
    expect(BROWSE_CATEGORIES.map((c) => c.label)).toEqual(['选电影', '选剧集']);
    expect(BROWSE_CATEGORIES.map((c) => c.primaryTag)).toEqual(['电影', '电视剧']);
  });

  it('排序对齐官网 T/U/R/S', () => {
    expect(BROWSE_SORTS.map((s) => s.id)).toEqual(['T', 'U', 'R', 'S']);
  });

  it('筛选维可组合：类型/地区/年代三行独立', () => {
    expect(BROWSE_FILTERS.movie.map((r) => r.key)).toEqual(['genre', 'region', 'year']);
    expect(BROWSE_FILTERS.tv.map((r) => r.key)).toEqual(['genre', 'region', 'year']);
    expect(BROWSE_FILTERS.movie.find((r) => r.key === 'region')?.options.some((o) => o.value === '香港')).toBe(
      true
    );
  });
});

describe('yearChipToRange / normalizeExploreSort / buildExploreQuery', () => {
  const movie = BROWSE_CATEGORIES.find((c) => c.id === 'movie')!;
  const tv = BROWSE_CATEGORIES.find((c) => c.id === 'tv')!;

  it('识别空串与字面「全部」', () => {
    expect(isBrowseAllValue('')).toBe(true);
    expect(isBrowseAllValue('  ')).toBe(true);
    expect(isBrowseAllValue('全部')).toBe(true);
    expect(isBrowseAllValue('喜剧')).toBe(false);
  });

  it('年代映射为 year_range', () => {
    expect(yearChipToRange('')).toBe('');
    expect(yearChipToRange('2024')).toBe('2024,2024');
    expect(yearChipToRange('2010年代')).toBe('2010,2019');
    expect(yearChipToRange('90年代')).toBe('1990,1999');
    expect(yearChipToRange('更早')).toBe('1900,1959');
  });

  it('排序码归一化，兼容旧 recommend/time/rank', () => {
    expect(normalizeExploreSort('T')).toBe('T');
    expect(normalizeExploreSort('U')).toBe('U');
    expect(normalizeExploreSort('recommend')).toBe('T');
    expect(normalizeExploreSort('time')).toBe('R');
    expect(normalizeExploreSort('rank')).toBe('S');
    expect(normalizeExploreSort('nope')).toBe('T');
  });

  it('全部+综合 = 仅 primaryTag + sort T，接近官网落地', () => {
    const q = buildExploreQuery(movie, { genre: '', region: '', year: '' }, 'T', 0);
    expect(q).toMatchObject({
      tags: '电影',
      genres: '',
      countries: '',
      yearRange: '',
      sort: 'T',
      range: '0,10',
      start: 0,
    });
  });

  it('类型+地区+年代可叠加进同一请求', () => {
    const q = buildExploreQuery(
      movie,
      { genre: '喜剧', region: '香港', year: '90年代' },
      'S',
      20
    );
    expect(q).toMatchObject({
      tags: '电影',
      genres: '喜剧',
      countries: '香港',
      yearRange: '1990,1999',
      sort: 'S',
      start: 20,
    });
  });

  it('剧集特殊标签写入 tags，标准类型写入 genres', () => {
    const tagged = buildExploreQuery(tv, { genre: '美剧', region: '', year: '' }, 'T');
    expect(tagged.tags).toBe('电视剧,美剧');
    expect(tagged.genres).toBe('');

    const genre = buildExploreQuery(tv, { genre: '悬疑', region: '中国大陆', year: '2020' }, 'U');
    expect(genre.tags).toBe('电视剧');
    expect(genre.genres).toBe('悬疑');
    expect(genre.countries).toBe('中国大陆');
    expect(genre.yearRange).toBe('2020,2020');
    expect(genre.sort).toBe('U');
  });
});
