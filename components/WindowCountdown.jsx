'use client';

import { useEffect, useState } from 'react';

const WINDOW_DURATION_SEC = 15 * 60;

export default function WindowCountdown({ windowOpenedAt, serverNow, onExpire }) {
  const [remainingSec, setRemainingSec] = useState(null);

  useEffect(() => {
    if (!windowOpenedAt) {
      setRemainingSec(null);
      return;
    }

    const openedMs = new Date(windowOpenedAt).getTime();
    const serverOffsetMs = serverNow ? new Date(serverNow).getTime() - Date.now() : 0;

    function tick() {
      const alignedNowMs = Date.now() + serverOffsetMs;
      const elapsedSec = Math.floor((alignedNowMs - openedMs) / 1000);
      const left = Math.max(0, WINDOW_DURATION_SEC - elapsedSec);
      setRemainingSec(left);
      if (left === 0 && onExpire) {
        onExpire();
      }
    }

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [windowOpenedAt, serverNow, onExpire]);

  if (remainingSec === null) return null;

  const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
  const secs = String(remainingSec % 60).padStart(2, '0');
  const pct = Math.min(100, Math.max(0, (remainingSec / WINDOW_DURATION_SEC) * 100));
  const isUrgent = remainingSec > 0 && remainingSec <= 180;
  const isElapsed = remainingSec === 0;

  const boxClass = isElapsed
    ? 'border-rose-300 bg-rose-50 text-rose-900'
    : isUrgent
    ? 'border-amber-300 bg-amber-50 text-amber-900'
    : 'border-emerald-300 bg-emerald-50 text-emerald-950';

  const barClass = isElapsed ? 'bg-rose-600' : isUrgent ? 'bg-amber-500' : 'bg-emerald-600';

  return (
    <div className={'rounded-xl border p-3 ' + boxClass}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wide">
          {isElapsed ? '15-Min Window Elapsed' : 'Selfie Window Time Left'}
        </span>
        <span className="font-mono text-lg font-black tabular-nums">
          {mins + ':' + secs}
        </span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-black/10">
        <div
          className={'h-full transition-all duration-500 ' + barClass}
          style={{ width: pct + '%' }}
        />
      </div>
    </div>
  );
}
