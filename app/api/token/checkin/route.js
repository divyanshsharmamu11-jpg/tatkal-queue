import { NextResponse } from 'next/server';
import { getSupabaseAdmin, normalizeQueueType } from '@/lib/supabase';
import { getSessionUser, isValidDescriptor } from '@/lib/auth';
import { verifyWithinGeofence } from '@/lib/stations';

export async function POST(request) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json({ error: 'Please log in first.' }, { status: 401 });
    }

    const body = await request.json();
    const station = (body.station || '').toUpperCase().trim();
    const queueType = normalizeQueueType(body.queueType);
    const descriptor = body.descriptor;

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

    if (!isValidDescriptor(descriptor)) {
      return NextResponse.json({ error: 'Valid 128-float face descriptor is required.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { error: updateErr } = await supabase
      .from('users')
      .update({ face_descriptor: descriptor })
      .eq('id', sessionUser.userId);

    if (updateErr) {
      return NextResponse.json({ error: updateErr.message }, { status: 500 });
    }

    const { data: token, error: rpcErr } = await supabase.rpc('issue_tatkal_token', {
      p_user_id: sessionUser.userId,
      p_station_code: station,
      p_queue_type: queueType,
    });

    if (rpcErr) {
      return NextResponse.json({ error: rpcErr.message }, { status: 500 });
    }

    return NextResponse.json({ token, distanceMeters: geoCheck.distanceMeters });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Check-in failed' }, { status: 500 });
  }
}
