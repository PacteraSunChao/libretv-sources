'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/app-shell';
import { DetailModal } from '@/components/detail-modal';
import { EmptyState, ErrorState, Spinner } from '@/components/states';
import { SmartImage } from '@/components/smart-image';
import { useToast } from '@/components/toast';
import { aggregateResults } from '@/components/video-card';
import { api } from '@/lib/client-api';
import { canNavigateBack } from '@/lib/navigation-back';
import { compactRemarks } from '@/lib/remarks';
import {
  isInDisabledSubscription,
  isSourceDisabled,
  resolveSource,
  useAppStore,
} from '@/lib/store';
import type { SearchResultItem, SourceSearchOutcome } from '@/lib/types';
import { cn, validateSourceUrl } from '@/lib/utils';

/**
 * 搜豆瓣条目子页：左封面 / 右上简介 / 右下订阅源播放资源。
 * Pad 双栏；Phone 纵向堆叠。滑动返回回到搜豆瓣。
 */
export default function TitlePage() {
  return (
    <Suspense>
      <TitleContent />
    </Suspense>
  );
}

function TitleContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();

  const title = (searchParams.get('s') || '').trim().slice(0, 100);
  const subjectId = (searchParams.get('id') || '').trim();
  const coverParam = searchParams.get('cover') || '';
  const yearParam = searchParams.get('year') || '';
  const ratingParam = searchParams.get('rating') || '';
  const isTvParam = searchParams.get('tv') === '1';

  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const subscriptions = useAppStore((s) => s.subscriptions);

  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  const [streamedOutcomes, setStreamedOutcomes] = useState<SourceSearchOutcome[]>([]);
  const [coverFailed, setCoverFailed] = useState(false);

  const sourceName = (key: string) =>
    customAPIs.find((a) => a.key === key)?.name ??
    envSources.find((a) => a.key === key)?.name ??
    key;

  const selectedSources = useMemo(() => {
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      .filter((s) => !isSourceDisabled({ sourceHealth }, s.key))
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, sourceHealth, subscriptions]);

  const subjectQuery = useQuery({
    queryKey: ['douban-subject', subjectId, isTvParam],
    queryFn: ({ signal }) => api.doubanSubject(subjectId, { isTv: isTvParam, signal }),
    enabled: Boolean(subjectId),
    staleTime: 30 * 60_000,
    retry: false,
  });

  const searchQuery = useQuery({
    queryKey: ['title-search', title, selectedKeys, yellowFilter],
    queryFn: ({ signal }) => {
      setStreamedOutcomes([]);
      return api.search(title, selectedSources, yellowFilter, {
        signal,
        onSource: (outcome) => {
          setStreamedOutcomes((prev) => [...prev, outcome]);
          for (const ev of useAppStore.getState().recordSourceHealth([outcome])) {
            toast(
              `「${sourceName(ev.key)}」连续失败，已暂停参与搜索（下次更新片源前不再使用）`,
              'warning'
            );
          }
        },
      });
    },
    enabled: Boolean(title) && selectedSources.length > 0,
    staleTime: 300_000,
  });

  const subject = subjectQuery.data?.item;
  const displayTitle = subject?.title || title;
  const displayCover = subject?.cover || coverParam;
  const displayYear = subject?.year || yearParam;
  const displayRating = subject?.rating || ratingParam;
  const displaySummary = subject?.summary;
  const displaySubtitle =
    subject?.subtitle ||
    [displayYear, subject?.region, subject?.genres?.slice(0, 3).join(' ')].filter(Boolean).join(' · ');

  useEffect(() => setCoverFailed(false), [displayCover, imageProxyMode, customImageProxy]);

  const isSearching = Boolean(title) && searchQuery.isFetching && !searchQuery.data;
  const streamedList = useMemo(
    () => streamedOutcomes.flatMap((o) => o.list),
    [streamedOutcomes]
  );
  const list = useMemo(
    () => searchQuery.data?.list ?? (isSearching ? streamedList : []),
    [searchQuery.data, isSearching, streamedList]
  );
  const groups = useMemo(() => aggregateResults(list), [list]);

  const goBack = () => {
    if (canNavigateBack()) router.back();
    else router.push('/');
  };

  if (!title) {
    return (
      <AppShell>
        <div className="flex-1 flex flex-col items-center justify-center gap-3 px-4">
          <EmptyState
            icon="grid"
            title="缺少片名"
            description="请从「搜豆瓣」点选条目进入"
            action={
              <button type="button" className="btn-primary btn-sm" onClick={() => router.push('/')}>
                回到搜豆瓣
              </button>
            }
          />
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="sticky top-0 z-40 bg-page/95 backdrop-blur border-b border-line">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 h-12 flex items-center gap-1">
          <button
            type="button"
            className="p-2 -ml-1 rounded-md text-muted hover:text-content hover:bg-hover transition-colors"
            onClick={goBack}
            aria-label="返回搜豆瓣"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="text-sm font-medium text-content truncate min-w-0 flex-1">{displayTitle}</h1>
        </div>
      </div>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-4 pb-8">
        <div className="flex flex-col md:flex-row md:items-start gap-4 md:gap-8">
          {/* Phone：封面小图靠左 + 标题并排；Pad：左栏 sticky 大封面 */}
          <div className="flex gap-4 md:contents">
            <aside className="w-[7.25rem] sm:w-[8.5rem] md:w-[14rem] shrink-0 md:sticky md:top-16 self-start">
              <div className="poster-aspect rounded-md overflow-hidden bg-chip ring-1 ring-line/60 shadow-lg shadow-black/25">
                {displayCover && !coverFailed ? (
                  <SmartImage
                    url={displayCover}
                    mode={imageProxyMode}
                    customProxy={customImageProxy}
                    alt={displayTitle}
                    className="w-full h-full object-cover"
                    loading="eager"
                    onExhausted={() => setCoverFailed(true)}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-faint text-xs">
                    暂无封面
                  </div>
                )}
              </div>
            </aside>

            <section aria-label="简介" className="flex-1 min-w-0 search-idle-enter md:hidden">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h2 className="text-lg font-semibold text-content tracking-tight">{displayTitle}</h2>
                {displayRating && (
                  <span className="text-rating font-medium tabular-nums text-sm">
                    {displayRating}
                    <span className="text-faint text-[10px] font-normal ml-0.5">豆瓣</span>
                  </span>
                )}
              </div>
              {displaySubtitle && (
                <p className="mt-1.5 text-xs text-muted leading-relaxed line-clamp-3">{displaySubtitle}</p>
              )}
            </section>
          </div>

          {/* 右：Pad 完整简介 + 全端播放源 */}
          <div className="flex-1 min-w-0 flex flex-col gap-5">
            <section aria-label="简介" className="hidden md:block search-idle-enter">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 className="text-2xl font-semibold text-content tracking-tight">{displayTitle}</h2>
                {displayRating && (
                  <span className="text-rating font-medium tabular-nums text-base">
                    {displayRating}
                    <span className="text-faint text-xs font-normal ml-1">豆瓣</span>
                  </span>
                )}
              </div>
              {displaySubtitle && (
                <p className="mt-1.5 text-sm text-muted leading-relaxed">{displaySubtitle}</p>
              )}
              {(subject?.directors?.length || subject?.actors?.length) && (
                <dl className="mt-3 space-y-1 text-sm">
                  {subject?.directors?.length ? (
                    <div className="flex gap-2">
                      <dt className="text-faint shrink-0 w-10">导演</dt>
                      <dd className="text-content/90 min-w-0">
                        {subject.directors.slice(0, 4).join(' / ')}
                      </dd>
                    </div>
                  ) : null}
                  {subject?.actors?.length ? (
                    <div className="flex gap-2">
                      <dt className="text-faint shrink-0 w-10">主演</dt>
                      <dd className="text-content/90 min-w-0 line-clamp-2">
                        {subject.actors.slice(0, 8).join(' / ')}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              )}
              {subjectQuery.isLoading && subjectId && !displaySummary ? (
                <div className="mt-3 space-y-2">
                  <div className="h-3 w-full rounded bg-chip animate-pulse" />
                  <div className="h-3 w-5/6 rounded bg-chip animate-pulse" />
                  <div className="h-3 w-4/6 rounded bg-chip animate-pulse" />
                </div>
              ) : displaySummary ? (
                <p className="mt-3 text-sm text-muted leading-relaxed whitespace-pre-wrap line-clamp-[10]">
                  {displaySummary}
                </p>
              ) : subjectQuery.isError && subjectId ? (
                <p className="mt-3 text-xs text-faint">简介暂不可用，仍可在下方选择播放源</p>
              ) : null}
            </section>

            {/* Phone：完整剧情与演职员放在封面行下方 */}
            <section aria-label="剧情简介" className="md:hidden search-idle-enter">
              {(subject?.directors?.length || subject?.actors?.length) && (
                <dl className="space-y-1 text-sm">
                  {subject?.directors?.length ? (
                    <div className="flex gap-2">
                      <dt className="text-faint shrink-0 w-10">导演</dt>
                      <dd className="text-content/90 min-w-0">
                        {subject.directors.slice(0, 4).join(' / ')}
                      </dd>
                    </div>
                  ) : null}
                  {subject?.actors?.length ? (
                    <div className="flex gap-2">
                      <dt className="text-faint shrink-0 w-10">主演</dt>
                      <dd className="text-content/90 min-w-0 line-clamp-2">
                        {subject.actors.slice(0, 8).join(' / ')}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              )}
              {subjectQuery.isLoading && subjectId && !displaySummary ? (
                <div className="mt-2 space-y-2">
                  <div className="h-3 w-full rounded bg-chip animate-pulse" />
                  <div className="h-3 w-5/6 rounded bg-chip animate-pulse" />
                </div>
              ) : displaySummary ? (
                <p className="mt-2 text-sm text-muted leading-relaxed whitespace-pre-wrap line-clamp-8">
                  {displaySummary}
                </p>
              ) : subjectQuery.isError && subjectId ? (
                <p className="mt-2 text-xs text-faint">简介暂不可用，仍可在下方选择播放源</p>
              ) : null}
            </section>

            <section aria-label="播放源" className="border-t border-line pt-4">
              <div className="flex items-baseline justify-between gap-3 mb-3">
                <h3 className="text-sm font-medium text-content">播放源</h3>
                <p className="text-xs text-faint tabular-nums">
                  {isSearching ? (
                    <>
                      已就绪 {streamedOutcomes.length}/{selectedSources.length} 源
                    </>
                  ) : searchQuery.data ? (
                    <>{groups.length} 部匹配</>
                  ) : null}
                </p>
              </div>

              {selectedSources.length === 0 ? (
                <EmptyState
                  icon="search"
                  title="正在同步片源"
                  description="首次启动会静默拉取订阅源，请稍候"
                  className="!py-10 !border-0"
                />
              ) : searchQuery.isError && groups.length === 0 && !isSearching ? (
                <ErrorState
                  message="播放源搜索失败，请检查网络后重试"
                  onRetry={() => void searchQuery.refetch()}
                />
              ) : groups.length > 0 ? (
                <ul className="divide-y divide-line/70">
                  {groups.map((group, i) => {
                    const first = group.items[0];
                    const multi = group.items.length > 1;
                    const remarks = compactRemarks(group.remarks);
                    return (
                      <li key={group.key}>
                        <button
                          type="button"
                          onClick={() => setDetailItem(first)}
                          className={cn(
                            'w-full flex items-center gap-3 py-3 text-left',
                            'hover:bg-hover/40 transition-colors duration-200 rounded-sm',
                            'category-poster-enter'
                          )}
                          style={{ animationDelay: `${Math.min(i, 12) * 24}ms` }}
                        >
                          <SourceThumb cover={group.pic || displayCover} title={group.name} />
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-medium text-content truncate">
                              {group.name}
                            </span>
                            <span className="block text-xs text-faint mt-1 truncate">
                              {[
                                group.year,
                                group.typeName,
                                multi ? `${group.items.length} 个源` : first.sourceName,
                                remarks,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          </span>
                          <svg
                            className="w-4 h-4 text-faint shrink-0"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                            aria-hidden
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M9 5l7 7-7 7"
                            />
                          </svg>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : isSearching ? (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-sm text-muted">
                  <Spinner />
                  <p role="status">正在搜索订阅源…</p>
                </div>
              ) : (
                <EmptyState
                  icon="search"
                  title="没有找到匹配的播放源"
                  description="换个片名，或到「搜片源」用关键词再试"
                  className="!py-10 !border-0"
                />
              )}
            </section>
          </div>
        </div>
      </main>

      <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />
    </AppShell>
  );
}

function SourceThumb({ cover, title }: { cover?: string; title: string }) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [cover]);

  if (cover && !failed) {
    return (
      <SmartImage
        url={cover}
        mode={imageProxyMode}
        customProxy={customImageProxy}
        alt={title}
        className="w-11 h-16 object-cover rounded-sm bg-chip shrink-0"
        onExhausted={() => setFailed(true)}
      />
    );
  }
  return <div className="w-11 h-16 rounded-sm bg-chip shrink-0" />;
}
