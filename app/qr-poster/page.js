'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import { STATION_COORDS } from '@/lib/stations';

function QrPosterContent() {
  const searchParams = useSearchParams();
  const initialStation = (searchParams.get('station') || 'KOTA').toUpperCase().trim();

  const [station, setStation] = useState(initialStation);
  const [baseUrl, setBaseUrl] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    setBaseUrl(window.location.origin);
  }, []);

  useEffect(() => {
    const preset = STATION_COORDS[station.toUpperCase().trim()];
    if (preset) {
      setLat(String(preset.lat));
      setLng(String(preset.lng));
    }
  }, [station]);

  function handleUseCurrentGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition((pos) => {
      setLat(pos.coords.latitude.toFixed(6));
      setLng(pos.coords.longitude.toFixed(6));
    });
  }

  const cleanStation = station.toUpperCase().trim() || 'KOTA';
  const qrLink =
    baseUrl +
    '/q?station=' +
    encodeURIComponent(cleanStation) +
    (lat && lng ? '&lat=' + encodeURIComponent(lat) + '&lng=' + encodeURIComponent(lng) : '');

  useEffect(() => {
    if (!baseUrl) return;
    QRCode.toDataURL(qrLink, { width: 520, margin: 2 }).then(setQrDataUrl);
  }, [baseUrl, qrLink]);

  return (
    <main className="mx-auto max-w-2xl p-4 sm:p-8">
      {/* Controls Bar (Hidden when printing) */}
      <div className="mb-6 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase text-slate-500">Station Code</label>
            <input
              type="text"
              value={station}
              onChange={(e) => setStation(e.target.value.toUpperCase())}
              maxLength={6}
              className="mt-1 w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm font-bold uppercase"
            />
          </div>

          <div className="flex-1 min-w-[200px]">
            <label className="block text-[11px] font-bold uppercase text-slate-500">App Domain URL</label>
            <input
              type="text"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-700"
          >
            Print A4 Poster
          </button>
        </div>

        <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500">QR Pin Latitude (300m Center)</label>
            <input
              type="text"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              placeholder="25.2226900"
              className="mt-1 w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500">QR Pin Longitude (300m Center)</label>
            <input
              type="text"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              placeholder="75.8806982"
              className="mt-1 w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <button
            type="button"
            onClick={handleUseCurrentGps}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Pin My Current GPS
          </button>
        </div>
      </div>

      {/* Single Unified Printable A4 Station Poster */}
      <div className="rounded-3xl border-4 border-slate-900 bg-white p-6 text-center shadow-lg print:border-2 print:shadow-none sm:p-10">
        <div className="inline-block rounded-full bg-slate-900 px-4 py-1 text-xs font-extrabold uppercase tracking-widest text-white">
          Indian Railways • West Central Railway
        </div>
        <h1 className="mt-3 text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">
          {cleanStation + ' JUNCTION — DIGITAL TATKAL QUEUE'}
        </h1>
        <p className="mt-1 text-base font-semibold text-slate-700">
          डिजिटल तत्काल टोकन प्रणाली • अब रात भर लाइन में लगने की आवश्यकता नहीं
        </p>

        {/* Single Large Station QR Code */}
        <div className="mx-auto mt-6 max-w-sm rounded-3xl border-4 border-blue-600 bg-blue-50/40 p-6">
          <p className="text-sm font-black uppercase tracking-wider text-blue-800">
            Scan for AC & Non-AC (Sleeper) Token
          </p>
          {qrDataUrl && (
            <img src={qrDataUrl} alt="Station Tatkal QR" className="mx-auto mt-3 h-64 w-64 rounded-xl bg-white p-2.5 shadow-sm" />
          )}
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-900">
            <span>300m GPS Geofence Active • Must Scan at Station</span>
          </div>
          <p className="mt-2 break-all font-mono text-[10px] text-slate-500">
            {qrLink}
          </p>
        </div>

        {/* 3-Step Passenger Instructions */}
        <div className="mt-6 grid grid-cols-3 gap-3 rounded-2xl bg-slate-100 p-4 text-left text-xs">
          <div>
            <p className="font-extrabold text-slate-900">1. 4:00 AM Check-In</p>
            <p className="mt-0.5 text-slate-600">Stand within 300m of this QR, choose AC or Sleeper, and take a live selfie.</p>
          </div>
          <div>
            <p className="font-extrabold text-slate-900">2. 15-Min Confirm</p>
            <p className="mt-0.5 text-slate-600">When staff opens the 15-min window, re-scan your face within 300m of QR.</p>
          </div>
          <div>
            <p className="font-extrabold text-slate-900">3. Live TV Call</p>
            <p className="mt-0.5 text-slate-600">Watch the live board on your phone or TV and approach the counter.</p>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function QrPosterPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading poster generator...</div>}>
      <QrPosterContent />
    </Suspense>
  );
}
