/**
 * 搜豆瓣：对齐豆瓣「选电影 / 选剧集」多维筛选。
 *
 * 浏览走 `/j/new_search_subjects`（类型 / 地区 / 年代 / 排序可组合）。
 * 首页横向行仍可用旧 `/j/search_subjects` 单 tag；自定义栏目 { name, type, tag }
 * 经 normalizeDoubanCategories 归一化。
 */

export type DoubanCategoryType = 'movie' | 'tv';

export interface DoubanCategory {
  /** 稳定标识，供 React key 与当前选中项比对 */
  id: string;
  /** 首页展示的栏目名 */
  name: string;
  type: DoubanCategoryType;
  /** 豆瓣搜索标签，与后端 slice(0, 20) 保持一致 */
  tag: string;
}

/** 栏目过多会把设置页和首页都撑爆，与后端 tag 上限一起做硬约束 */
export const MAX_DOUBAN_CATEGORIES = 20;
export const DOUBAN_NAME_MAX_LENGTH = 12;
export const DOUBAN_TAG_MAX_LENGTH = 20;

/** 豆瓣选电影常用 tag（首页横向行 / 自定义栏目预设） */
export const MOVIE_TAGS = [
  '热门',
  '最新',
  '经典',
  '豆瓣高分',
  '冷门佳片',
  '华语',
  '欧美',
  '韩国',
  '日本',
  '动作',
  '喜剧',
  '爱情',
  '科幻',
  '悬疑',
  '恐怖',
  '动画',
];

/**
 * 豆瓣选剧集常用 tag。
 * 豆瓣没有独立「综艺 / 动漫」一级分区，综艺与日本动画都挂在剧集标签下。
 */
export const TV_TAGS = [
  '热门',
  '国产剧',
  '综艺',
  '美剧',
  '英剧',
  '韩剧',
  '日剧',
  '港剧',
  '日本动画',
  '纪录片',
];

/** 搜豆瓣一级 Tab：严格对齐豆瓣「选电影 / 选剧集」 */
export type BrowseCategoryId = 'movie' | 'tv';

/**
 * 豆瓣多维排序码（new_search_subjects / rexxar tag）：
 * T=综合排序、U=近期热度、R=首映(首播)时间、S=高分优先
 */
export type DoubanExploreSort = 'T' | 'U' | 'R' | 'S';

/** @deprecated 旧单 tag API 排序；首页横向行仍在用 */
export type DoubanSort = 'recommend' | 'time' | 'rank';

export interface BrowseCategory {
  id: BrowseCategoryId;
  label: string;
  type: DoubanCategoryType;
  /** new_search_subjects 的主 tags：电影 / 电视剧 */
  primaryTag: string;
}

export interface BrowseFilterOption {
  label: string;
  /** 空字符串 =「全部」 */
  value: string;
}

export interface BrowseFilterRow {
  key: 'genre' | 'region' | 'year';
  label: string;
  options: BrowseFilterOption[];
}

/** 可组合筛选状态：各维独立，「全部」为空串 */
export interface BrowseFilterState {
  genre: string;
  region: string;
  year: string;
}

export const EMPTY_BROWSE_FILTERS: BrowseFilterState = {
  genre: '',
  region: '',
  year: '',
};

export const BROWSE_CATEGORIES: BrowseCategory[] = [
  { id: 'movie', label: '选电影', type: 'movie', primaryTag: '电影' },
  { id: 'tv', label: '选剧集', type: 'tv', primaryTag: '电视剧' },
];

export const BROWSE_SORTS: { id: DoubanExploreSort; label: string }[] = [
  { id: 'T', label: '综合排序' },
  { id: 'U', label: '近期热度' },
  { id: 'R', label: '首映时间' },
  { id: 'S', label: '高分优先' },
];

/** 官网选电影/选剧集常见类型（对齐 tag / rexxar 类型维） */
const GENRE_OPTIONS: BrowseFilterOption[] = [
  { label: '全部', value: '' },
  { label: '剧情', value: '剧情' },
  { label: '喜剧', value: '喜剧' },
  { label: '动作', value: '动作' },
  { label: '爱情', value: '爱情' },
  { label: '科幻', value: '科幻' },
  { label: '动画', value: '动画' },
  { label: '悬疑', value: '悬疑' },
  { label: '惊悚', value: '惊悚' },
  { label: '恐怖', value: '恐怖' },
  { label: '犯罪', value: '犯罪' },
  { label: '同性', value: '同性' },
  { label: '音乐', value: '音乐' },
  { label: '歌舞', value: '歌舞' },
  { label: '传记', value: '传记' },
  { label: '历史', value: '历史' },
  { label: '战争', value: '战争' },
  { label: '西部', value: '西部' },
  { label: '奇幻', value: '奇幻' },
  { label: '冒险', value: '冒险' },
  { label: '灾难', value: '灾难' },
  { label: '武侠', value: '武侠' },
  { label: '纪录片', value: '纪录片' },
];

/** 官网地区维：香港/台湾（非「中国香港」）才能命中 new_search_subjects */
const REGION_OPTIONS: BrowseFilterOption[] = [
  { label: '全部', value: '' },
  { label: '中国大陆', value: '中国大陆' },
  { label: '美国', value: '美国' },
  { label: '香港', value: '香港' },
  { label: '台湾', value: '台湾' },
  { label: '日本', value: '日本' },
  { label: '韩国', value: '韩国' },
  { label: '英国', value: '英国' },
  { label: '法国', value: '法国' },
  { label: '德国', value: '德国' },
  { label: '意大利', value: '意大利' },
  { label: '西班牙', value: '西班牙' },
  { label: '印度', value: '印度' },
  { label: '泰国', value: '泰国' },
  { label: '俄罗斯', value: '俄罗斯' },
  { label: '加拿大', value: '加拿大' },
  { label: '澳大利亚', value: '澳大利亚' },
  { label: '爱尔兰', value: '爱尔兰' },
  { label: '瑞典', value: '瑞典' },
  { label: '巴西', value: '巴西' },
  { label: '丹麦', value: '丹麦' },
];

function currentYearChips(): BrowseFilterOption[] {
  const y = new Date().getFullYear();
  const years: BrowseFilterOption[] = [{ label: '全部', value: '' }];
  for (let i = 0; i < 6; i++) {
    const v = String(y - i);
    years.push({ label: v, value: v });
  }
  years.push(
    { label: '10年代', value: '2010年代' },
    { label: '00年代', value: '2000年代' },
    { label: '90年代', value: '90年代' },
    { label: '80年代', value: '80年代' },
    { label: '更早', value: '更早' }
  );
  return years;
}

/** 剧集额外形式/标签（写入 tags，可与类型/地区/年代叠加） */
const TV_EXTRA_TAGS: BrowseFilterOption[] = [
  { label: '全部', value: '' },
  { label: '国产剧', value: '国产剧' },
  { label: '美剧', value: '美剧' },
  { label: '英剧', value: '英剧' },
  { label: '韩剧', value: '韩剧' },
  { label: '日剧', value: '日剧' },
  { label: '港剧', value: '港剧' },
  { label: '日本动画', value: '日本动画' },
  { label: '综艺', value: '综艺' },
  { label: '纪录片', value: '纪录片' },
  { label: '真人秀', value: '真人秀' },
  { label: '脱口秀', value: '脱口秀' },
];

/**
 * 二级筛选：类型 / 地区 / 年代可组合（非互斥）。
 * 剧集「类型」行同时含官网 genres + 常用剧集标签（写入 tags）。
 */
export const BROWSE_FILTERS: Record<BrowseCategoryId, BrowseFilterRow[]> = {
  movie: [
    { key: 'genre', label: '类型', options: GENRE_OPTIONS },
    { key: 'region', label: '地区', options: REGION_OPTIONS },
    { key: 'year', label: '年代', options: currentYearChips() },
  ],
  tv: [
    {
      key: 'genre',
      label: '类型',
      options: [
        ...TV_EXTRA_TAGS,
        ...GENRE_OPTIONS.filter((o) => o.value && !TV_EXTRA_TAGS.some((t) => t.value === o.value)),
      ],
    },
    { key: 'region', label: '地区', options: REGION_OPTIONS },
    { key: 'year', label: '年代', options: currentYearChips() },
  ],
};

/** 剧集标签（非标准 genres）→ 作为额外 tags 传给豆瓣 */
const TV_TAG_VALUES = new Set(
  TV_EXTRA_TAGS.map((o) => o.value).filter(Boolean)
);

export function isBrowseAllValue(value: string): boolean {
  const t = value.trim();
  return !t || t === '全部' || t.startsWith('全部');
}

/** 年代 chip → new_search_subjects 的 year_range；空 = 不限 */
export function yearChipToRange(year: string): string {
  const y = year.trim();
  if (isBrowseAllValue(y)) return '';
  if (/^\d{4}$/.test(y)) return `${y},${y}`;
  const decade: Record<string, string> = {
    '2020年代': '2020,2029',
    '2010年代': '2010,2019',
    '2000年代': '2000,2009',
    '90年代': '1990,1999',
    '80年代': '1980,1989',
    '70年代': '1970,1979',
    '60年代': '1960,1969',
    更早: '1900,1959',
  };
  return decade[y] || '';
}

export function normalizeExploreSort(sort: string | undefined | null): DoubanExploreSort {
  if (sort === 'U' || sort === 'R' || sort === 'S' || sort === 'T') return sort;
  // 兼容旧 UI 值
  if (sort === 'time') return 'R';
  if (sort === 'rank') return 'S';
  if (sort === 'recommend' || sort === 'hot') return 'T';
  return 'T';
}

/** 传给 /api/douban/explore 的查询参数 */
export interface DoubanExploreQuery {
  type: DoubanCategoryType;
  /** 主形式 tags，如 电影 / 电视剧；可追加剧集标签 */
  tags: string;
  genres: string;
  countries: string;
  yearRange: string;
  sort: DoubanExploreSort;
  /** 评分区间，官网默认 0,10 */
  range: string;
  start: number;
}

/**
 * 将一级分类 + 可组合筛选 + 排序映射为豆瓣 explore 请求。
 * 「全部」= 仅 primaryTag + sort=T + range=0,10，接近官网落地列表。
 */
export function buildExploreQuery(
  category: BrowseCategory,
  filters: BrowseFilterState,
  sort: DoubanExploreSort | string,
  start = 0
): DoubanExploreQuery {
  const genre = filters.genre.trim();
  const region = filters.region.trim();
  const year = filters.year.trim();

  const tagParts = [category.primaryTag];
  let genres = '';

  if (!isBrowseAllValue(genre)) {
    if (category.id === 'tv' && TV_TAG_VALUES.has(genre)) {
      tagParts.push(genre);
    } else {
      genres = genre;
    }
  }

  return {
    type: category.type,
    tags: tagParts.join(','),
    genres,
    countries: isBrowseAllValue(region) ? '' : region,
    yearRange: yearChipToRange(year),
    sort: normalizeExploreSort(sort),
    range: '0,10',
    start: Math.max(0, start),
  };
}

/** @deprecated 旧互斥 tag 模型；保留给测试迁移期 */
export function isBrowseAllTag(tag: string): boolean {
  return isBrowseAllValue(tag);
}

/**
 * 归一化持久化/导入的栏目列表：空名称或空标签的条目在编辑过程中允许存在，
 * 但不会进入首页（用户填完即自动生效）。
 */
export function normalizeDoubanCategories(input: unknown): DoubanCategory[] {
  if (!Array.isArray(input)) return [];
  const out: DoubanCategory[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    if (out.length >= MAX_DOUBAN_CATEGORIES) break;
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, DOUBAN_NAME_MAX_LENGTH) : '';
    const tag = typeof item.tag === 'string' ? item.tag.trim().slice(0, DOUBAN_TAG_MAX_LENGTH) : '';
    if (!name || !tag) continue;
    const type: DoubanCategoryType = item.type === 'tv' ? 'tv' : 'movie';
    const base = typeof item.id === 'string' && item.id.trim()
      ? item.id.trim().slice(0, 40)
      : `${type}:${tag}`;
    let id = base;
    let suffix = 2;
    while (seen.has(id)) id = `${base}#${suffix++}`;
    seen.add(id);
    out.push({ id, name, type, tag });
  }
  return out;
}
