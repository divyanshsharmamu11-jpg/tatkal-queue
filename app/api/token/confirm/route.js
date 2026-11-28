import { NextResponse } from 'next/server';
import { getSupabaseAdmin, getIstDateString } from '@/lib/supabase';
import { getSessionUser, isValidDescriptor, computeEuclideanDistance } from '@/lib/auth';
import { verifyWithinGeofence } from '@/lib/stations';

const FACE_MATCH_THRESHOLD = 0.5;
const WINDOW_DURATION_MS = 15 * 60 * 1000;

export async function POST(request) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json();
    const station = (body.station || '').toUpperCase().trim();
    const liveDescriptor = body.descriptor;
    const today = getIstDateString();

    if (!station) {
      return NextResponse.json({ error: 'Station code is required.' }, { status: 400 });
    }

    const geoCheck = verifyWithinGeofence({
      stationCode: station,
      userLat: body.lat,
      userLng: body.lng,
      targetLat: body.qrLat,
      targetLng: body.qrLng,
    });

    if (!geoCheck.allowed) {
      return NextResponse.json(
        { error: geoCheck.error, distanceMeters: geoCheck.distanceMeters },
        { status: 403 }
      );
    }

    if (!isValidDescriptor(liveDescriptor)) {
      return NextResponse.json({ error: 'Valid 128-float face descriptor required.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const [{ data: user }, { data: token }] = await Promise.all([
      supabase.from('users').select('face_descriptor').eq('id', sessionUser.userId).single(),
      supabase
        .from('tokens')
        .select('*')
        .eq('user_id', sessionUser.userId)
        .eq('station_code', station)
        .eq('queue_date', today)
        .maybeSingle(),
    ]);

    if (!token) {
      return NextResponse.json({ error: 'No token found for today at this station.' }, { status: 404 });
    }
    if (token.status !== 'RESERVED') {
      return NextResponse.json({ error: 'Token is already ' + token.status + '.', token }, { status: 400 });
    }

    const { data: session } = await supabase
      .from('queue_sessions')
      .select('confirm_window_open, window_opened_at')
      .eq('station_code', station)
      .eq('queue_type', token.queue_type)
      .eq('queue_date', today)
      .maybeSingle();

    if (!session || !session.confirm_window_open) {
      const label = token.queue_type === 'AC' ? 'AC' : 'Non-AC';
      return NextResponse.json(
        { error: 'Confirmation window for ' + label + ' queue is not open.' },
        { status: 403 }
      );
    }

    if (session.window_opened_at && Date.now() - new Date(session.window_opened_at).getTime() > WINDOW_DURATION_MS) {
      return NextResponse.json(
        { error: 'The 15-minute confirmation window has closed.' },
        { status: 403 }
      );
    }

    if (!user || !isValidDescriptor(user.face_descriptor)) {
      return NextResponse.json({ error: 'No check-in face descriptor found on record.' }, { status: 400 });
    }

    const distance = computeEuclideanDistance(user.face_descriptor, liveDescriptor);
    if (distance < FACE_MATCH_THRESHOLD) {
      const { data: updatedToken, error: updateErr } = await supabase
        .from('tokens')
        .update({ status: 'CONFIRMED', confirmed_at: new Date().toISOString() })
        .eq('id', token.id)
        .select('*')
        .single();

      if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 });
      return NextResponse.json({ matched: true, distance: Number(distance.toFixed(4)), token: updatedToken });
    } else {
      const { data: expiredToken, error: expireErr } = await supabase
        .from('tokens')
        .update({ status: 'EXPIRED' })
        .eq('id', token.id)
        .select('*')
        .single();

      if (expireErr) return NextResponse.json({ error: expireErr.message }, { status: 500 });
      return NextResponse.json(
        {
          matched: false,
          distance: Number(distance.toFixed(4)),
          error: 'Face verification failed (distance ' + distance.toFixed(2) + ' >= 0.50). Token marked EXPIRED.',
          token: expiredToken,
        },
        { status: 403 }
      );
    }
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Verification failed' }, { status: 500 });
  }
}
