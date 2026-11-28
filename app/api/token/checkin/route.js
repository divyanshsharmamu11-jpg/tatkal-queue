import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin, normalizeQueueType } from '@/lib/supabase';
import { getSessionUser, isValidDescriptor } from '@/lib/auth';
import { verifyWithinGeofence } from '@/lib/stations';

function isValidTesterKey(key) {
  const expected = process.env.ADMIN_PIN;
  return Boolean(expected && key && String(key) === String(expected));
}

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
    const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = body;
    const bypassGeo = Boolean(body.testerMode && isValidTesterKey(body.testerKey));

    if (!station) {
      return NextResponse.json({ error: 'Station code is required.' }, { status: 400 });
    }

    // 1. Always verify ₹10 Razorpay payment signature
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      return NextResponse.json({ error: 'Server payment configuration missing.' }, { status: 500 });
    }
    if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
      return NextResponse.json({ error: '₹10 service fee payment is required before token issuance.' }, { status: 402 });
    }

    const expectedSignature = crypto
      .createHmac('sha256', keySecret)
      .update(razorpayOrderId + '|' + razorpayPaymentId)
      .digest('hex');

    if (expectedSignature !== razorpaySignature) {
      return NextResponse.json({ error: 'Invalid payment signature. Token not issued.' }, { status: 403 });
    }

    // 2. Verify 100m GPS unless key-verified tester bypass is used
    if (!bypassGeo) {
      const geoCheck = verifyWithinGeofence({
        stationCode: station,
        userLat: body.lat,
        userLng: body.lng,
        targetLat: body.qrLat,
        targetLng: body.qrLng,
      });

      if (!geoCheck.allowed) {
        return NextResponse.json({ error: geoCheck.error }, { status: 403 });
      }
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

    const { data: finalToken } = await supabase
      .from('tokens')
      .update({
        payment_id: razorpayPaymentId,
        payment_order_id: razorpayOrderId,
        amount_paid_paise: 1000,
      })
      .eq('id', token.id)
      .select('*')
      .single();

    return NextResponse.json({ token: finalToken || token });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Check-in failed' }, { status: 500 });
  }
}
