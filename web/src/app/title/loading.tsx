import { Spinner } from '@/components/states';

/** 首次进豆瓣条目页拉 RSC/分块时的占位 */
export default function TitleLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-page">
      <Spinner size="lg" />
    </div>
  );
}
