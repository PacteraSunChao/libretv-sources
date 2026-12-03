import Artplayer from 'artplayer';

/**
 * Phone / Pad 统一手势（本产品不做桌面播放假设）：
 * - 单击：仅切换控制栏（不播放/暂停）
 * - 双击：播放/暂停
 * - 禁用双击进系统全屏
 *
 * ArtPlayer 默认在「非移动 UA」上是单击播放/暂停、双击全屏。
 * Android WebView / iPad 通常走移动分支，这里用 capture 拦截把语义钉死，
 * 避免桌面式 UA（部分 Pad「桌面网站」模式）落到桌面分支。
 */
export function applyPhonePadGestures(art: Artplayer): () => void {
  Artplayer.DBCLICK_FULLSCREEN = false;
  Artplayer.MOBILE_CLICK_PLAY = false;
  Artplayer.MOBILE_DBCLICK_PLAY = true;

  const video = art.template?.$video as HTMLVideoElement | undefined;
  if (!video) return () => {};

  let clickTimes: number[] = [];
  const onClickCapture = (event: Event) => {
    // 拦住 ArtPlayer 内置 click 分支，改走 Phone/Pad 语义
    event.stopImmediatePropagation();
    const now = Date.now();
    clickTimes.push(now);
    const windowMs = Artplayer.DBCLICK_TIME || 300;
    const clicks = clickTimes.filter((t) => now - t <= windowMs);
    switch (clicks.length) {
      case 1:
        // 单击只翻控制栏；不 emit('click')，避免库在 isMobile 时再 toggle 一次
        art.controls.show = !art.controls.show;
        clickTimes = clicks;
        break;
      case 2:
        if (!art.isLock) art.toggle();
        clickTimes = [];
        break;
      default:
        clickTimes = [];
    }
  };

  video.addEventListener('click', onClickCapture, true);
  return () => {
    video.removeEventListener('click', onClickCapture, true);
  };
}
