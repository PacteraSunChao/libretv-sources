import { Spinner } from '@/components/states';

/** 首次进本地下载播放页拉 RSC/播放器分块时的占位 */
export default function DownloadsPlayLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-page">
      <Spinner size="lg" />
    </div>
  );
}
