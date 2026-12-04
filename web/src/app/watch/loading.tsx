import { Spinner } from '@/components/states';

/** 首次进播放页拉 RSC / 播放器分块时的占位，避免「点了剧集没反应」 */
export default function WatchLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-page">
      <Spinner size="lg" />
    </div>
  );
}
