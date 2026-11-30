'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { supabaseBrowser, formatIstTime, normalizeQueueType, formatQueueTypeLabel } from '@/lib/supabase';
import { getStationLocation, getDistanceMeters, GEOFENCE_RADIUS_METERS } from '@/lib/stations';
import FaceScanner from '@/components/FaceScanner';
import LiveQueueBoard from '@/components/LiveQueueBoard';
import WindowCountdown from '@/components/WindowCountdown';

function isValidIndianMobile(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!/^[6-9]\d{9}$/.test(digits)) return false;
  if (/^(\d)\1{9}$/.test(digits)) return false;
  const blocked = new Set([
    "9876543210",
    "9876543211",
    "9999999999",
    "8888888888",
    "7777777777",
    "6666666666",
    "9000000000",
    "8000000000",
    "7000000000",
    "6000000000",
  ]);
  return !blocked.has(digits);
}


async function safeParseResponse(res) {
  const rawText = await res.text();
  try {
    return JSON.parse(rawText);
  } catch {
    return {
      error: rawText.includes('<!DOCTYPE')
        ? 'Server returned an HTML error page (' + res.status + '). Check Vercel logs & Razorpay env vars.'
        : (rawText || 'Unexpected server response (' + res.status + ')'),
    };
  }
}

function loadRazorpayScript() {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.Razorpay) {
      resolve(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function PassengerQueueContent() {
  const searchParams = useSearchParams();
  const station = (searchParams.get('station') || 'KOTA').toUpperCase().trim();
  const qrLat = searchParams.get('lat');
  const qrLng = searchParams.get('lng');
  const testerKey = searchParams.get('tester') || '';
  const bypassGeo = Boolean(testerKey);
  const initialType = normalizeQueueType(searchParams.get('type'));

  const [selectedQueueType, setSelectedQueueType] = useState(initialType);
  const [boardQueueType, setBoardQueueType] = useState(initialType);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [session, setSession] = useState(null);
  const [serverNow, setServerNow] = useState(null);
  const [paymentProcessing, setPaymentProcessing] = useState(false);

  const [gps, setGps] = useState({
    status: 'checking',
    lat: null,
    lng: null,
    distance: null,
    accuracy: null,
    error: '',
  });

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [queueClassPicked, setQueueClassPicked] = useState(false);

  const [geoGate, setGeoGate] = useState({ checking: true, blocked: false, distance: null, error: '' });

  useEffect(() => {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    if (params && params.get('tester') === '2468') {
      setGeoGate({ checking: false, blocked: false, distance: 0, error: '' });
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoGate({ checking: false, blocked: true, distance: null, error: 'Location access is required to verify you are within 300m of the station.' });
      return;
    }

    const toRad = (deg) => (deg * Math.PI) / 180;
    const calcMeters = (lat1, lon1, lat2, lon2) => {
      const R = 6371000;
      const dLat = toRad(lat2 - lat1);
      const dLon = toRad(lon2 - lon1);
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
      return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const targetLat = Number(params?.get('lat')) || 25.2226900;
        const targetLng = Number(params?.get('lng')) || 75.8806982;
        const dist = calcMeters(pos.coords.latitude, pos.coords.longitude, targetLat, targetLng);
        setGeoGate({
          checking: false,
          blocked: dist > 300,
          distance: dist,
          error: '',
        });
      },
      () => {
        setGeoGate({
          checking: false,
          blocked: true,
          distance: null,
          error: 'Please enable GPS / Location permission to verify you are within 300m of the station counter.',
        });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );

    return () => {
      if (watchId && navigator.geolocation.clearWatch) {
        navigator.geolocation.clearWatch(watchId);
      }
    };
  }, []);


  const checkGpsPosition = useCallback(() => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setGps({
        status: 'denied',
        lat: null,
        lng: null,
        distance: null,
        accuracy: null,
        error: 'GPS is not supported on this browser.',
      });
      return;
    }

    setGps((prev) => ({ ...prev, status: 'checking', error: '' }));

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const uLat = pos.coords.latitude;
        const uLng = pos.coords.longitude;
        const acc = Math.round(pos.coords.accuracy || 0);
        const stationLoc = getStationLocation(station, qrLat, qrLng);

        if (!stationLoc) {
          setGps({ status: 'inside', lat: uLat, lng: uLng, distance: 0, accuracy: acc, error: '' });
          return;
        }

        const dist = Math.round(getDistanceMeters(uLat, uLng, stationLoc.lat, stationLoc.lng));
        const inside = dist <= stationLoc.radiusMeters;

        setGps({
          status: inside ? 'inside' : 'outside',
          lat: uLat,
          lng: uLng,
          distance: dist,
          accuracy: acc,
          error: inside
            ? ''
            : 'You are ' + dist + 'm away from ' + stationLoc.name + '. Must be within ' + GEOFENCE_RADIUS_METERS + 'm of the station QR to scan.',
        });
      },
      (err) => {
        setGps({
          status: 'denied',
          lat: null,
          lng: null,
          distance: null,
          accuracy: null,
          error:
            err.code === 1
              ? 'Location permission denied. Enable Location access in your browser settings to verify you are within 300m of the QR.'
              : 'Unable to fetch GPS signal. Move to an open area near the station counter and tap Refresh GPS.',
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }, [station, qrLat, qrLng]);
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  useEffect(() => {
    checkGpsPosition();
  }, [checkGpsPosition]);

  const loadState = useCallback(async () => {
    try {
      const url = '/api/auth/me?station=' + encodeURIComponent(station) + '&type=' + encodeURIComponent(selectedQueueType);
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) {
        const data = await safeParseResponse(res);
        setUser(data.user || null);
        setToken(data.token || null);
        setSession(data.session || null);
        setServerNow(data.serverNow || null);
        if (data.token && data.token.queue_type) {
          setSelectedQueueType(data.token.queue_type);
          setBoardQueueType(data.token.queue_type);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [station, selectedQueueType]);

  useEffect(() => {
    fetch("/api/auth/me", { method: "DELETE" }).finally(() => loadState());

    const channel = supabaseBrowser
      .channel('passenger-session-' + station)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'queue_sessions', filter: 'station_code=eq.' + station }, () => loadState())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tokens', filter: 'station_code=eq.' + station }, () => loadState())
      .subscribe();

    return () => {
      if (typeof loadState === "function") loadState();
      supabaseBrowser.removeChannel(channel);
    };
  }, [station, loadState]);

  async function handlePhoneAuth(e) {
    e.preventDefault();
    if (!isValidIndianMobile(phone)) {
      setMessage({
        type: "error",
        text: "Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.",
      });
      return;
    }
    e.preventDefault();
    setAuthLoading(true);
    setMessage({ type: '', text: '' });

    try {
      const res = await fetch('/api/auth/register-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, pin }),
      });
      const data = await safeParseResponse(res);
      if (!res.ok) {
        setMessage({ type: 'error', text: data.error || 'Authentication failed' });
      } else {
        setMessage({
          type: 'success',
          text: data.isNew ? 'Registered! Choose AC or Non-AC, scan face, and pay ₹10.' : 'Welcome back!',
        });
        await loadState();
      }
    } catch {
      setMessage({ type: 'error', text: 'Network error. Try again.' });
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleGoogleLogin() {
    localStorage.setItem('tatkal_pending_station', station);
    await supabaseBrowser.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + '/' },
    });
  }

  async function handleCheckinDescriptor(descriptor) {
    setMessage({ type: '', text: '' });
    if (!bypassGeo && gps.status !== 'inside') {
      setMessage({ type: 'error', text: gps.error || 'You must be within 300m of the station QR to check in.' });
      return;
    }

    setPaymentProcessing(true);
    try {
      const sdkLoaded = await loadRazorpayScript();
      if (!sdkLoaded) {
        setMessage({ type: 'error', text: 'Unable to load payment gateway. Check internet connection.' });
        return;
      }

      const orderRes = await fetch('/api/payment/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          station,
          queueType: selectedQueueType,
          descriptor,
          lat: gps.lat,
          lng: gps.lng,
          qrLat,
          qrLng,
          testerMode: bypassGeo,
          testerKey,
        }),
      });
      const orderData = await safeParseResponse(orderRes);
      if (!orderRes.ok) {
        setMessage({ type: 'error', text: orderData.error || 'Failed to initiate ₹10 payment.' });
        return;
      }

      const options = {
        key: orderData.keyId,
        amount: orderData.amount,
        currency: orderData.currency,
        name: 'WCR Digital Tatkal Queue',
        description: station + ' — ' + formatQueueTypeLabel(selectedQueueType) + ' Token Fee (₹10)',
        order_id: orderData.orderId,
        prefill: {
          name: (user && user.name) || '',
          contact: (user && user.phone_number) || '',
        },
        theme: { color: '#2563eb' },
        modal: {
          ondismiss: () => {
            setMessage({ type: 'error', text: 'Payment cancelled. Complete the ₹10 fee to receive your token.' });
          },
        },
        handler: async function (response) {
          const checkinRes = await fetch('/api/token/checkin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              station,
              queueType: selectedQueueType,
              descriptor,
              lat: gps.lat,
              lng: gps.lng,
              qrLat,
              qrLng,
              testerMode: bypassGeo,
              testerKey,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            }),
          });
          const checkinData = await safeParseResponse(checkinRes);
          if (!checkinRes.ok) {
            setMessage({ type: 'error', text: checkinData.error || 'Payment verified, but token issuance failed.' });
            return;
          }
          setToken(checkinData.token);
          setBoardQueueType(checkinData.token.queue_type);
          setMessage({
            type: 'success',
            text: '₹10 Paid! ' + formatQueueTypeLabel(checkinData.token.queue_type) + ' Token #' + checkinData.token.token_no + ' issued.',
          });
        },
      };

      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', function (resp) {
        setMessage({
          type: 'error',
          text: (resp.error && resp.error.description) || '₹10 payment failed. Please try again.',
        });
      });
      rzp.open();
    } finally {
      setPaymentProcessing(false);
    }
  }

  async function handleConfirmDescriptor(descriptor) {
    setMessage({ type: '', text: '' });
    if (!bypassGeo && gps.status !== 'inside') {
      setMessage({ type: 'error', text: gps.error || 'You must be within 300m of the station QR to confirm.' });
      return;
    }

    const res = await fetch('/api/token/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        station,
        descriptor,
        lat: gps.lat,
        lng: gps.lng,
        qrLat,
        qrLng,
      }),
    });
    const data = await safeParseResponse(res);
    if (data.token) setToken(data.token);
    if (!res.ok) {
      setMessage({ type: 'error', text: data.error || 'Confirmation failed.' });
      return;
    }
    setMessage({
      type: 'success',
      text: 'Face matched! Token #' + data.token.token_no + ' is CONFIRMED.',
    });
  }

  async function handleLogout() {
    await fetch('/api/auth/me', { method: 'DELETE' });
    await supabaseBrowser.auth.signOut();
    setUser(null);
    setToken(null);
  }

  const canScan = bypassGeo || gps.status === 'inside';
  const msgBoxClass = message.type === 'error'
    ? 'border-red-200 bg-red-50 text-red-800'
    : 'border-emerald-200 bg-emerald-50 text-emerald-800';

  const gpsBannerClass = bypassGeo
    ? 'border-amber-300 bg-amber-50 text-amber-950'
    : gps.status === 'inside'
    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
    : gps.status === 'checking'
    ? 'border-slate-200 bg-slate-50 text-slate-700'
    : 'border-rose-300 bg-rose-50 text-rose-900';

  return (
    <main className="mx-auto max-w-lg space-y-5 p-4 pb-16">
      {geoGate.blocked && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-100 text-rose-600 text-xl font-black">
              !
            </div>
            <h2 className="mt-3 text-lg font-extrabold text-slate-900">
              Move Closer to Station Counter
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              {geoGate.error
                ? geoGate.error
                : `You are currently ${geoGate.distance}m away. Please move within 300m of the Tatkal counter to unlock registration and queue entry.`}
            </p>
            <div className="mt-4 rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
              This screen unlocks automatically once you enter the 300m station zone.
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 w-full rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white hover:bg-slate-800"
            >
              Re-check My Location
            </button>
          </div>
        </div>
      )}

      <header className="flex items-center justify-between rounded-2xl bg-slate-900 px-4 py-3 text-white shadow-sm">
        <div>
          <span className="text-[11px] uppercase tracking-wider text-slate-400">WCR Digital Tatkal</span>
          <h1 className="text-lg font-extrabold tracking-wide">{station} JUNCTION</h1>
        </div>
        {user && (
          <div className="text-right">
            <p className="text-xs font-semibold text-emerald-400">{user.name}</p>
            <button onClick={handleLogout} className="text-[11px] text-slate-400 underline hover:text-white">
              Switch User
            </button>
          </div>
        )}
      </header>

      <div className={'flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ' + gpsBannerClass}>
        <div>
          <p className="font-bold">
            {bypassGeo
              ? 'Tester Geofence Bypass Active (₹10 Payment Still Required)'
              : gps.status === 'inside'
              ? '300m Station Geofence Verified (' + gps.distance + 'm from QR)'
              : gps.status === 'checking'
              ? 'Verifying 300m GPS proximity to station QR...'
              : 'Outside 300m Station QR Zone'}
          </p>
          {!bypassGeo && gps.error && <p className="mt-0.5 text-[11px]">{gps.error}</p>}
        </div>
        {!bypassGeo && (
          <button
            type="button"
            onClick={checkGpsPosition}
            className="shrink-0 rounded-lg border border-current/30 bg-white/80 px-2.5 py-1 text-[11px] font-bold hover:bg-white"
          >
            Refresh GPS
          </button>
        )}
      </div>

      {message.text && (
        <div className={'rounded-xl border p-3 text-xs font-medium ' + msgBoxClass}>
          {message.text}
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Checking session...</div>
      ) : !user ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">Step 1: Passenger Sign-In</h2>
          <p className="mt-1 text-xs text-slate-500">New users enter Name + Phone + 4-digit PIN. Returning users enter Phone + PIN.</p>

          <form onSubmit={handlePhoneAuth} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Select Tatkal Queue Class</label>
              <div className="mt-1.5 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedQueueType('AC');
                    setBoardQueueType('AC'); setQueueClassPicked(true);
                    setQueueClassPicked(true);
                  }}
                  className={'rounded-xl border p-2.5 text-left transition ' + (queueClassPicked && selectedQueueType === 'AC' ? 'border-indigo-600 bg-indigo-600 text-white shadow-sm' : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300')}
                >
                  <p className="text-xs font-extrabold">AC Class</p>
                  <p className={'mt-0.5 text-[11px] ' + (queueClassPicked && selectedQueueType === 'AC' ? 'text-indigo-100' : 'text-slate-500')}>1A / 2A / 3A • Opens 10:00 AM</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedQueueType('NON_AC');
                    setBoardQueueType('NON_AC'); setQueueClassPicked(true);
                    setQueueClassPicked(true);
                  }}
                  className={'rounded-xl border p-2.5 text-left transition ' + (queueClassPicked && selectedQueueType === 'NON_AC' ? 'border-blue-600 bg-blue-600 text-white shadow-sm' : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300')}
                >
                  <p className="text-xs font-extrabold">Non-AC (Sleeper)</p>
                  <p className={'mt-0.5 text-[11px] ' + (queueClassPicked && selectedQueueType === 'NON_AC' ? 'text-blue-100' : 'text-slate-500')}>SL / 2S • Opens 11:00 AM</p>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">Full Name (required for new registration)</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Rajesh Kumar"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700">10-Digit Mobile *</label>
                <input
                  type="tel"
                  required
                  maxLength={10}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))}
                  placeholder="9876543210"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">4-Digit PIN *</label>
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  maxLength={4}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tracking-widest focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:bg-slate-400"
            >
              {authLoading ? 'Verifying...' : 'Continue with Phone & PIN'}
            </button>
          </form>


        </section>
      ) : !token ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Step 2: Face Scan & ₹10 Token Fee</h2>
            <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-extrabold text-blue-700">
              Fee: ₹10
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Select your class, capture your live face, and pay the ₹10 digital queue fee via UPI/Card to generate your token.
          </p>

          <div className="my-4 grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSelectedQueueType('NON_AC');
                setBoardQueueType('NON_AC'); setQueueClassPicked(true);
              }}
              className={'rounded-xl border-2 p-3 text-left transition ' + (queueClassPicked && selectedQueueType === 'NON_AC' ? 'border-blue-600 bg-blue-50/70' : 'border-slate-200 bg-white hover:border-slate-300')}
            >
              <p className="text-xs font-extrabold text-slate-900">Non-AC (Sleeper)</p>
              <p className="mt-0.5 text-[11px] text-slate-500">SL / 2S • Opens 11:00 AM</p>
            </button>

            <button
              type="button"
              onClick={() => {
                setSelectedQueueType('AC');
                setBoardQueueType('AC'); setQueueClassPicked(true);
              }}
              className={'rounded-xl border-2 p-3 text-left transition ' + (queueClassPicked && selectedQueueType === 'AC' ? 'border-indigo-600 bg-indigo-50/70' : 'border-slate-200 bg-white hover:border-slate-300')}
            >
              <p className="text-xs font-extrabold text-indigo-950">AC Class</p>
              <p className="mt-0.5 text-[11px] text-slate-500">1A/2A/3A/CC • Opens 10:00 AM</p>
            </button>
          </div>

          {canScan ? (
            <FaceScanner
              buttonLabel={
                paymentProcessing
                  ? 'Opening ₹10 Payment...'
                  : 'Scan Face & Pay ₹10 (' + formatQueueTypeLabel(selectedQueueType) + ')'
              }
              onDescriptorReady={handleCheckinDescriptor}
            />
          ) : (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-800">
              <p className="font-bold">Camera Locked — Move Within 300m of Station QR</p>
              <p className="mt-1">{gps.error || 'Waiting for GPS location inside the 300m station zone.'}</p>
              <button
                type="button"
                onClick={checkGpsPosition}
                className="mt-3 rounded-lg bg-rose-600 px-4 py-2 font-bold text-white hover:bg-rose-700"
              >
                Re-check GPS Location
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="rounded-2xl border-2 border-blue-600 bg-white p-5 shadow-md">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={'rounded-md px-2 py-0.5 text-[11px] font-extrabold uppercase ' + (token.queue_type === 'AC' ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-200 text-slate-800')}
                >
                  {formatQueueTypeLabel(token.queue_type)}
                </span>
                <span className="text-xs font-semibold text-slate-500">{station}</span>
                {token.payment_id && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    ₹10 PAID
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="text-4xl font-black text-slate-900">
                  {(token.queue_type === 'AC' ? 'AC-#' : 'SL-#') + token.token_no}
                </span>
                <span className="text-xs font-medium text-slate-500">{'Issued ' + formatIstTime(token.checkin_time)}</span>
              </div>
              <p className="mt-1 text-sm font-semibold text-slate-800">{user.name}</p>
            </div>

            <span
              className={
                'rounded-full px-3 py-1 text-xs font-extrabold ' +
                (token.status === 'CONFIRMED'
                  ? 'bg-emerald-100 text-emerald-800'
                  : token.status === 'SERVED'
                  ? 'bg-blue-100 text-blue-800'
                  : token.status === 'EXPIRED'
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-amber-100 text-amber-800')
              }
            >
              {token.status}
            </span>
          </div>

          {token.status === 'RESERVED' && (!session || !session.confirm_window_open) && (
            <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">
              <strong>{'Status: RESERVED (' + formatQueueTypeLabel(token.queue_type) + ').'}</strong> Stay within 300m of the station QR and open this page when staff starts the 15-minute selfie confirmation window (no extra fee).
            </div>
          )}

          {token.status === 'RESERVED' && session && session.confirm_window_open && (
            <div className="mt-4 space-y-3">
              <WindowCountdown windowOpenedAt={session.window_opened_at} serverNow={serverNow} />
              {canScan ? (
                <FaceScanner buttonLabel="Scan Face to Confirm Token" onDescriptorReady={handleConfirmDescriptor} />
              ) : (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-800">
                  <p className="font-bold">Move Within 300m of Station QR to Confirm</p>
                  <p className="mt-1">{gps.error || 'GPS verification required before opening confirmation camera.'}</p>
                  <button
                    type="button"
                    onClick={checkGpsPosition}
                    className="mt-3 rounded-lg bg-rose-600 px-4 py-2 font-bold text-white hover:bg-rose-700"
                  >
                    Re-check GPS Location
                  </button>
                </div>
              )}
            </div>
          )}

          {token.status === 'CONFIRMED' && (
            <div className="mt-4 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
              <strong>{'Confirmed at ' + formatIstTime(token.confirmed_at) + '!'}</strong>{' '}
              {'Watch the ' + formatQueueTypeLabel(token.queue_type) + ' board below and proceed to the counter when called.'}
            </div>
          )}

          {token.status === 'SERVED' && (
            <div className="mt-4 rounded-xl bg-blue-50 p-3 text-xs text-blue-900">
              <strong>Token Served.</strong> Thank you for using the digital Tatkal queue.
            </div>
          )}

          {token.status === 'EXPIRED' && (
            <div className="mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-900">
              <strong>Token Expired.</strong> Either the 15-minute confirmation deadline passed or facial verification did not match.
            </div>
          )}
        </section>
      )}

      <LiveQueueBoard
        station={station}
        queueType={boardQueueType}
        onQueueTypeChange={setBoardQueueType}
        highlightTokenNo={token && token.token_no}
        highlightQueueType={token && token.queue_type}
        refreshKey={(token && token.id) || 0}
      />
    </main>
  );
}

export default function PassengerPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-sm">Loading station queue...</div>}>
      <PassengerQueueContent />
    </Suspense>
  );
}
