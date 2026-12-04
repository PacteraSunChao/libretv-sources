import { Spinner } from '@/components/states';

/** 首次进直播页拉 RSC / LivePlayer 分块时的占位 */
export default function LiveLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-page">
      <Spinner size="lg" />
    </div>
  );
}
