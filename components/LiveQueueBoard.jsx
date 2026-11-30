'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabaseBrowser, formatIstTime, formatQueueTypeLabel } from '@/lib/supabase';
import WindowCountdown from '@/components/WindowCountdown';

const STATUS_STYLES = {
  RESERVED: 'bg-amber-100 text-amber-800 border-amber-300',
  CONFIRMED: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  SERVED: 'bg-blue-100 text-blue-800 border-blue-300',
  EXPIRED: 'bg-rose-100 text-rose-700 border-rose-300 opacity-70',
};

export default function LiveQueueBoard({
  station,
  queueType = 'NON_AC',
  onQueueTypeChange = null,
  highlightTokenNo = null,
  highlightQueueType = null,
  tvMode = false,
  onRemoveToken = null,
  refreshKey = 0,
}) {
  const [tokens, setTokens] = useState([]);
  const [session, setSession] = useState(null);
  const [serverNow, setServerNow] = useState(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchBoard = useCallback(async () => {
    try {
      const url = '/api/queue?station=' + encodeURIComponent(station) + '&type=' + encodeURIComponent(queueType);
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setTokens(Array.isArray(data.tokens) ? data.tokens : []);
        setSession(data.session || null);
        setServerNow(data.serverNow || null);
      }
    } finally {
      setLoading(false);
    }
  }, [station, queueType]);

  useEffect(() => {
    setLoading(true);
    fetchBoard();

    const channel = supabaseBrowser
      .channel('station-board-' + station + '-' + queueType)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tokens', filter: 'station_code=eq.' + station }, () => fetchBoard())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'queue_sessions', filter: 'station_code=eq.' + station }, () => fetchBoard())
      .subscribe();

    return () => {
      supabaseBrowser.removeChannel(channel);
    };
  }, [station, queueType, refreshKey, fetchBoard]);

  const stats = useMemo(() => {
    const confirmed = (Array.isArray(tokens) ? tokens : []).filter((t) => t.status === 'CONFIRMED');
    const served = (Array.isArray(tokens) ? tokens : []).filter((t) => t.status === 'SERVED');
    const reserved = (Array.isArray(tokens) ? tokens : []).filter((t) => t.status === 'RESERVED');
    return {
      confirmedCount: confirmed.length,
      reservedCount: reserved.length,
      nowServing: served.length > 0 ? served[served.length - 1] : null,
      nextUp: confirmed.length > 0 ? confirmed[0] : null,
    };
  }, [tokens]);

  const filteredTokens = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tokens;
    return (Array.isArray(tokens) ? tokens : []).filter(
      (t) => String(t?.passenger_name || t?.name || '').toLowerCase().includes(q) || String(t?.token_no ?? '') === q.replace('#', '')
    );
  }, [tokens, search]);

  const isAc = queueType === 'AC';

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-500" />
            <h2 className={(tvMode ? 'text-2xl' : 'text-lg') + ' font-bold text-slate-900'}>
              {station + ' — ' + formatQueueTypeLabel(queueType)}
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            {isAc ? 'WCR AC Tatkal Queue (Counter Opens 10:00 AM)' : 'WCR Non-AC / Sleeper Queue (Counter Opens 11:00 AM)'}
          </p>
        </div>

        <div className="flex gap-2 text-xs font-semibold">
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-emerald-700">Confirmed: {stats.confirmedCount}</span>
          <span className="rounded-full bg-amber-50 px-3 py-1 text-amber-700">Reserved: {stats.reservedCount}</span>
        </div>
      </div>

      {onQueueTypeChange && (
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => onQueueTypeChange('NON_AC')}
            className={'rounded-lg py-2 text-xs font-bold transition ' + (queueType === 'NON_AC' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900')}
          >
            Non-AC (Sleeper)
          </button>
          <button
            type="button"
            onClick={() => onQueueTypeChange('AC')}
            className={'rounded-lg py-2 text-xs font-bold transition ' + (queueType === 'AC' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900')}
          >
            AC Class
          </button>
        </div>
      )}

      {session && session.confirm_window_open && session.window_opened_at && (
        <div className="mt-4">
          <WindowCountdown windowOpenedAt={session.window_opened_at} serverNow={serverNow} />
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-blue-600 p-3 text-white">
          <p className="text-[11px] font-medium uppercase tracking-wider text-blue-100">Last Called / At Counter</p>
          <p className={(tvMode ? 'text-2xl' : 'text-lg') + ' mt-0.5 font-extrabold'}>
            {stats.nowServing ? '#' + stats.nowServing.token_no + ' ' + stats.nowServing.passenger_name : 'Not Started'}
          </p>
        </div>

        <div className="rounded-xl bg-emerald-600 p-3 text-white">
          <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-100">Next Confirmed Token</p>
          <p className={(tvMode ? 'text-2xl' : 'text-lg') + ' mt-0.5 font-extrabold'}>
            {stats.nextUp ? '#' + stats.nextUp.token_no + ' ' + stats.nextUp.passenger_name : 'None yet'}
          </p>
        </div>
      </div>

      {!tvMode && (
        <div className="mt-4">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search passenger name or token #..."
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none"
          />
        </div>
      )}

      <div className="mt-4 overflow-x-auto">
        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading live queue...</p>
        ) : filteredTokens.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">
            {'No ' + formatQueueTypeLabel(queueType) + ' tokens issued yet today.'}
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                <th className="py-2.5 pr-2">Token</th>
                <th className="py-2.5 px-2">Passenger</th>
                <th className="py-2.5 px-2">Check-In</th>
                <th className="py-2.5 pl-2 text-right">Status</th>
                {onRemoveToken && <th className="py-2.5 pl-2 text-right">Staff</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTokens.map((item) => {
                const isMine =
                  highlightTokenNo &&
                  item.token_no === highlightTokenNo &&
                  (!highlightQueueType || item.queue_type === highlightQueueType);
                const badgeClass = STATUS_STYLES[item.status] || 'bg-slate-100 text-slate-700';
                const canRemove = onRemoveToken && (item.status === 'RESERVED' || item.status === 'CONFIRMED');
                return (
                  <tr key={item.id} className={isMine ? 'bg-blue-50/80 font-semibold' : 'hover:bg-slate-50'}>
                    <td className={(tvMode ? 'text-xl' : 'text-base') + ' py-3 pr-2 font-bold text-slate-900'}>
                      {(isAc ? 'AC-#' : 'SL-#') + item.token_no}
                    </td>
                    <td className={(tvMode ? 'text-lg' : 'text-sm') + ' py-3 px-2 text-slate-800'}>
                      {item.passenger_name}
                      {isMine && (
                        <span className="ml-2 rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">YOU</span>
                      )}
                    </td>
                    <td className="py-3 px-2 text-xs text-slate-500">{formatIstTime(item.checkin_time)}</td>
                    <td className="py-3 pl-2 text-right">
                      <span className={'inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold ' + badgeClass}>
                        {item.status}
                      </span>
                    </td>
                    {onRemoveToken && (
                      <td className="py-3 pl-2 text-right">
                        {canRemove ? (
                          <button
                            type="button"
                            onClick={() => onRemoveToken(item)}
                            className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-600 hover:text-white"
                          >
                            Remove
                          </button>
                        ) : (
                          <span className="text-xs text-slate-300">—</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
