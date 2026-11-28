'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabaseBrowser } from '@/lib/supabase';
import LiveQueueBoard from '@/components/LiveQueueBoard';

function HomeContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [stationCode, setStationCode] = useState('KOTA');
  const tvStation = searchParams.get('tv');

  useEffect(() => {
    const { data: authListener } = supabaseBrowser.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN' && session && session.access_token) {
        const savedStation = localStorage.getItem('tatkal_pending_station') || 'KOTA';
        const res = await fetch('/api/auth/google-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken: session.access_token }),
        });
        if (res.ok) {
          router.push('/q?station=' + encodeURIComponent(savedStation));
        }
      }
    });
    return () => authListener.subscription.unsubscribe();
  }, [router]);

  if (tvStation) {
    const code = tvStation.toUpperCase();
    return (
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <LiveQueueBoard station={code} queueType="AC" tvMode={true} />
          <LiveQueueBoard station={code} queueType="NON_AC" tvMode={true} />
        </div>
      </main>
    );
  }

  function handleEnterStation(e) {
    e.preventDefault();
    const clean = stationCode.toUpperCase().trim() || 'KOTA';
    router.push('/q?station=' + encodeURIComponent(clean));
  }

  const encodedCode = encodeURIComponent(stationCode || 'KOTA');

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center p-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 inline-flex items-center rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
          West Central Railway • Digital Tatkal Queue
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900">No More Overnight Platform Lines</h1>
        <p className="mt-2 text-sm text-slate-600">
          Scan the station QR code to claim your AC or Non-AC (Sleeper) digital token at 4:00 AM, rest safely, and confirm your presence with a quick 15-minute selfie check.
        </p>

        <form onSubmit={handleEnterStation} className="mt-6 space-y-3">
          <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
            Enter Station Code (or scan Station QR)
          </label>
          <input
            type="text"
            value={stationCode}
            onChange={(e) => setStationCode(e.target.value.toUpperCase())}
            placeholder="e.g. KOTA, SWM, BTE, JBP"
            maxLength={6}
            className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base font-bold uppercase tracking-wider text-slate-900 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700"
          >
            Open Passenger Queue →
          </button>
        </form>

        <div className="mt-6 flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
          <a href={'/admin?station=' + encodedCode} className="font-semibold text-slate-700 hover:text-blue-600">
            Staff Console
          </a>
          <span>•</span>
          <a href={'/?tv=' + encodedCode} className="font-semibold text-slate-700 hover:text-blue-600">
            Station TV Board
          </a>
          <span>•</span>
          <a href={'/qr-poster?station=' + encodedCode} className="font-semibold text-blue-600 hover:underline">
            Print QR Poster
          </a>
        </div>
      </div>
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading...</div>}>
      <HomeContent />
    </Suspense>
  );
}
