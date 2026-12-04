import { Spinner } from '@/components/states';

/** 首次进关于页的占位（页很轻，主要为齐套冷路由体验） */
export default function AboutLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-page">
      <Spinner size="lg" />
    </div>
  );
}