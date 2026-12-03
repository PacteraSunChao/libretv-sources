'use client';

import { AppShell } from '@/components/app-shell';
import { Header, openHiddenSettings } from '@/components/header';
import { useRef } from 'react';
import { useToast } from '@/components/toast';

export default function AboutPage() {
  const { toast } = useToast();
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  return (
    <AppShell>
      <Header showSearch={false} />
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-10 space-y-8">
        <section
          onMouseDown={() => {
            pressTimer.current = setTimeout(() => {
              openHiddenSettings();
              toast('已打开高级设置', 'info');
            }, 1200);
          }}
          onMouseUp={() => {
            if (pressTimer.current) clearTimeout(pressTimer.current);
          }}
          onMouseLeave={() => {
            if (pressTimer.current) clearTimeout(pressTimer.current);
          }}
          onTouchStart={() => {
            pressTimer.current = setTimeout(() => {
              openHiddenSettings();
              toast('已打开高级设置', 'info');
            }, 1200);
          }}
          onTouchEnd={() => {
            if (pressTimer.current) clearTimeout(pressTimer.current);
          }}
        >
          <h1 className="text-xl font-bold text-content mb-3">关于 LibreTV</h1>
          <p className="text-sm text-muted leading-relaxed">
            LibreTV 是一个免费的在线视频搜索与观看平台。输入片名即可在多个点播源中聚合搜索，
            无需注册、无内嵌广告、不存储任何视频文件。所有播放内容均来自第三方公开接口。
          </p>
          <p className="text-xs text-faint mt-2">长按本段可打开高级设置</p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-content mb-2.5">快捷键</h2>
          <ul className="text-sm text-muted space-y-1.5 list-disc list-inside">
            <li>
              <code className="text-accent">空格</code> 播放 / 暂停
            </li>
            <li>
              <code className="text-accent">←</code> / <code className="text-accent">→</code> 快退 /
              快进 5 秒
            </li>
            <li>
              <code className="text-accent">↑</code> / <code className="text-accent">↓</code> 音量调节
            </li>
            <li>
              <code className="text-accent">F</code> 切换全屏
            </li>
            <li>移动端长按视频可 3 倍速播放</li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-semibold text-content mb-2.5">隐私与数据</h2>
          <p className="text-sm text-muted leading-relaxed">
            你的搜索历史、观看进度等数据仅保存在本设备中，不会上传到服务器。
          </p>
        </section>
      </main>
    </AppShell>
  );
}
