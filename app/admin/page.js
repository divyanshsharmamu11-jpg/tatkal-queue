'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { formatQueueTypeLabel } from '@/lib/supabase';
import LiveQueueBoard from '@/components/LiveQueueBoard';
import WindowCountdown from '@/components/WindowCountdown';

function AdminConsoleContent() {
  const searchParams = useSearchParams();
  const station = (searchParams.get('station') || 'KOTA').toUpperCase().trim();

  const [queueType, setQueueType] = useState('AC');
  const [boardRefreshKey, setBoardRefreshKey] = useState(0);
  const [adminPin, setAdminPin] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [session, setSession] = useState(null);
  const [serverNow, setServerNow] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const fetchSession = useCallback(async () => {
    const url = '/api/queue?station=' + encodeURIComponent(station) + '&type=' + encodeURIComponent(queueType);
    const res = await fetch(url, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      setSession(data.session);
      setServerNow(data.serverNow || null);
    }
  }, [station, queueType]);

  useEffect(() => {
    if (unlocked) fetchSession();
  }, [unlocked, fetchSession]);

  async function callAdminApi(action, extraPayload = {}) {
    setBusy(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch('/api/admin/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-pin': adminPin },
        body: JSON.stringify({ action, station, queueType, ...extraPayload }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || 'Action failed' });
        return null;
      }
      return data;
    } catch {
      setFeedback({ type: 'error', text: 'Network error' });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function handleUnlock(e) {
    e.preventDefault();
    const res = await callAdminApi('VERIFY_PIN');
    if (res && res.ok) setUnlocked(true);
  }

  async function handleOpenWindow() {
    const res = await callAdminApi('OPEN_WINDOW');
    if (res && res.session) {
      setSession(res.session);
      setServerNow(new Date().toISOString());
      setFeedback({
        type: 'success',
        text: '15-min Confirmation Window OPENED for ' + formatQueueTypeLabel(queueType) + '.',
      });
    }
  }

  async function handleCloseAndExpire() {
    if (!window.confirm('Close window & expire all unconfirmed ' + formatQueueTypeLabel(queueType) + ' tokens?')) return;
    const res = await callAdminApi('CLOSE_AND_EXPIRE');
    if (res && res.session) {
      setSession(res.session);
      setFeedback({
        type: 'success',
        text: 'Window closed for ' + formatQueueTypeLabel(queueType) + '. Expired ' + res.expiredCount + ' token(s).',
      });
    }
  }

  async function handleCallNext() {
    const res = await callAdminApi('CALL_NEXT');
    if (res && res.served) {
      const prefix = queueType === 'AC' ? 'AC-#' : 'SL-#';
      setFeedback({
        type: 'success',
        text: 'Called ' + prefix + res.served.token_no + ' (' + res.served.passenger_name + ') -> Marked SERVED.',
      });
    }
  }

  async function handleRemoveToken(item) {
    const prefix = item.queue_type === 'AC' ? 'AC-#' : 'SL-#';
    if (!window.confirm('Remove ' + prefix + item.token_no + ' (' + item.passenger_name + ') from the queue?')) return;
    const res = await callAdminApi('REMOVE_TOKEN', { tokenId: item.id });
    if (res && res.removed) {
      setFeedback({
        type: 'success',
        text: 'Removed ' + prefix + res.removed.token_no + ' (' + res.removed.passenger_name + ') -> Marked EXPIRED.',
      });
    }
  }

  if (!unlocked) {
    return (
      <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center p-4">
        <form onSubmit={handleUnlock} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <span className="text-xs font-bold uppercase tracking-wider text-blue-600">Railway Staff Only</span>
          <h1 className="mt-1 text-xl font-extrabold text-slate-900">{'Counter Console — ' + station}</h1>
          <p className="mt-1 text-xs text-slate-500">Enter the station staff PIN configured in server environment variables.</p>

          {feedback.text && <p className="mt-3 rounded-lg bg-red-50 p-2.5 text-xs font-medium text-red-700">{feedback.text}</p>}

          <input
            type="password"
            inputMode="numeric"
            required
            value={adminPin}
            onChange={(e) => setAdminPin(e.target.value)}
            placeholder="Enter Staff Admin PIN"
            className="mt-4 w-full rounded-xl border border-slate-300 px-4 py-3 text-center text-lg font-bold tracking-widest focus:border-blue-600 focus:outline-none"
          />

          <button
            type="submit"
            disabled={busy}
            className="mt-4 w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white hover:bg-slate-800 disabled:bg-slate-400"
          >
            {busy ? 'Checking PIN...' : 'Unlock Counter Controls'}
          </button>
        </form>
      </main>
    );
  }

  const isOpen = Boolean(session && session.confirm_window_open);
  const feedbackBoxClass = feedback.type === 'error'
    ? 'border-red-200 bg-red-50 text-red-800'
    : 'border-emerald-200 bg-emerald-50 text-emerald-800';

  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4 pb-16">
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-900 px-5 py-4 text-white">
        <div>
          <span className="text-xs uppercase tracking-wider text-slate-400">WCR Staff Counter Control</span>
          <h1 className="text-xl font-extrabold">{station} STATION</h1>
        </div>
        <span className={'rounded-full px-3 py-1 text-xs font-bold ' + (isOpen ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-300')}>
          {isOpen ? 'WINDOW: OPEN' : 'WINDOW: CLOSED'}
        </span>
      </header>

      <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm">
        <button
          type="button"
          onClick={() => setQueueType('AC')}
          className={'rounded-xl py-3 text-sm font-extrabold transition ' + (queueType === 'AC' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
        >
          AC Class Queue (10:00 AM)
        </button>
        <button
          type="button"
          onClick={() => setQueueType('NON_AC')}
          className={'rounded-xl py-3 text-sm font-extrabold transition ' + (queueType === 'NON_AC' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100')}
        >
          Non-AC (Sleeper) Queue (11:00 AM)
        </button>
      </div>

      {isOpen && session.window_opened_at && (
        <WindowCountdown windowOpenedAt={session.window_opened_at} serverNow={serverNow} />
      )}

      {feedback.text && (
        <div className={'rounded-xl border p-3.5 text-sm font-medium ' + feedbackBoxClass}>
          {feedback.text}
        </div>
      )}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          disabled={busy || isOpen}
          onClick={handleOpenWindow}
          className="rounded-2xl bg-emerald-600 p-4 text-left text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
        >
          <p className="text-xs font-semibold uppercase opacity-80">15-Min Selfie Window</p>
          <p className="mt-1 text-base font-extrabold">Confirm Window Start</p>
          <p className="mt-1 text-xs opacity-90">{'Opens ' + formatQueueTypeLabel(queueType)}</p>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={handleCloseAndExpire}
          className="rounded-2xl bg-rose-600 p-4 text-left text-white shadow-sm hover:bg-rose-700 disabled:bg-slate-400"
        >
          <p className="text-xs font-semibold uppercase opacity-80">After 15-Min Cutoff</p>
          <p className="mt-1 text-base font-extrabold">Expire Unconfirmed</p>
          <p className="mt-1 text-xs opacity-90">Closes window & expires no-shows</p>
        </button>

        <button
          type="button"
          disabled={busy}
          onClick={handleCallNext}
          className="rounded-2xl bg-blue-600 p-4 text-left text-white shadow-sm hover:bg-blue-700 disabled:bg-slate-400"
        >
          <p className="text-xs font-semibold uppercase opacity-80">Counter Dispatch</p>
          <p className="mt-1 text-base font-extrabold">Call Next Token →</p>
          <p className="mt-1 text-xs opacity-90">{'Serves lowest CONFIRMED (' + (queueType === 'AC' ? 'AC' : 'SL') + ')'}</p>
        </button>
      </section>

      <LiveQueueBoard refreshKey={boardRefreshKey} station={station} queueType={queueType} onRemoveToken={handleRemoveToken} />
    </main>
  );
}

export default function AdminPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading admin console...</div>}>
      <AdminConsoleContent />
    </Suspense>
  );
}
