/**
 * 系统全屏（ArtPlayer `fullscreen`）期间锁定横屏；退出后解锁。
 * 网页全屏（`fullscreenWeb`）不在此处理——保持页内放大即可。
 *
 * Screen Orientation API 在不少 WebView 里会抛错或无权限，一律 try/catch；
 * Android 壳另在 WebChromeClient 全屏回调里 setRequestedOrientation 兜底。
 */
export function lockLandscapeForNativeFullscreen(active: boolean): void {
  try {
    const orientation = globalThis.screen?.orientation as
      | (ScreenOrientation & { lock?: (t: string) => Promise<void> })
      | undefined;
    if (!orientation) return;
    if (active) {
      void orientation.lock?.('landscape').catch(() => {});
    } else {
      try {
        orientation.unlock?.();
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
}
