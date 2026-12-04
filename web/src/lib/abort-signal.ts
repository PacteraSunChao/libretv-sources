/**
 * AbortSignal.any / AbortSignal.timeout 兼容层。
 * 安卓 WebView（Chromium &lt; 116）无 AbortSignal.any，下载会直接抛
 * 「AbortSignal.any is not a function」。Node 18+ / 新浏览器走原生。
 *
 * 注意：必须在模块加载时缓存原生实现。若把本函数再挂回 AbortSignal.any，
 * 运行时再读 AbortSignal.any 会递归到自身，造成无限递归。
 */

const nativeAny: ((signals: AbortSignal[]) => AbortSignal) | null =
  typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function'
    ? AbortSignal.any.bind(AbortSignal)
    : null;

const nativeTimeout: ((ms: number) => AbortSignal) | null =
  typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout.bind(AbortSignal)
    : null;

function polyfillTimeout(ms: number): AbortSignal {
  const c = new AbortController();
  const timer = setTimeout(() => {
    try {
      c.abort();
    } catch {
      /* ignore */
    }
  }, ms);
  c.signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
    },
    { once: true }
  );
  return c.signal;
}

function polyfillAny(signals: AbortSignal[]): AbortSignal {
  const c = new AbortController();
  const onAbort = () => {
    try {
      c.abort();
    } catch {
      /* ignore */
    }
    cleanup();
  };
  const cleanup = () => {
    for (const s of signals) {
      s.removeEventListener('abort', onAbort);
    }
  };
  for (const s of signals) {
    if (s.aborted) {
      c.abort();
      return c.signal;
    }
    s.addEventListener('abort', onAbort);
  }
  c.signal.addEventListener('abort', cleanup, { once: true });
  return c.signal;
}

export function abortSignalTimeout(ms: number): AbortSignal {
  return nativeTimeout ? nativeTimeout(ms) : polyfillTimeout(ms);
}

export function abortSignalAny(signals: AbortSignal[]): AbortSignal {
  return nativeAny ? nativeAny(signals) : polyfillAny(signals);
}

/** 客户端启动时补齐原生静态方法，使既有 AbortSignal.any/timeout 调用在旧 WebView 可用 */
export function installAbortSignalPolyfill(): void {
  if (typeof AbortSignal === 'undefined') return;
  const AS = AbortSignal as unknown as {
    any?: (signals: AbortSignal[]) => AbortSignal;
    timeout?: (ms: number) => AbortSignal;
  };
  if (typeof AS.any !== 'function') {
    AS.any = polyfillAny;
  }
  if (typeof AS.timeout !== 'function') {
    AS.timeout = polyfillTimeout;
  }
}
