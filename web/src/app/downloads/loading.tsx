import { Spinner } from '@/components/states';

/** 首次进下载页拉 RSC/分块时给反馈，避免「点了没反应」的观感 */
export default function DownloadsLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-page">
      <Spinner size="lg" />
    </div>
  );
}
