import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getSupabaseAdmin, normalizeQueueType } from '@/lib/supabase';
import { getSessionUser, isValidDescriptor } from '@/lib/auth';
import { verifyWithinGeofence } from '@/lib/stations';

function isValidTesterKey(key) {
  const expected = process.env.ADMIN_PIN;
  return Boolean(expected && key && String(key) === String(expected));
}

function isPaymentRequired() {
  const keyId = (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '').trim();
  return keyId.startsWith('rzp_live_');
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
    const requirePayment = isPaymentRequired();

    if (!station) {
      return NextResponse.json({ error: 'Station code is required.' }, { status: 400 });
    }

    if (requirePayment) {
      const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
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
    }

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

    const { data: rpcData, error: rpcErr } = await supabase.rpc('issue_tatkal_token', {
      p_user_id: sessionUser.userId,
      p_station_code: station,
      p_queue_type: queueType,
    });

    if (rpcErr) {
      return NextResponse.json({ error: rpcErr.message }, { status: 500 });
    }

    const issuedToken = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    if (!issuedToken || !issuedToken.id) {
      return NextResponse.json({ error: 'Token RPC returned empty result. Check Supabase SQL function.' }, { status: 500 });
    }

    // Best-effort update for optional payment columns (won't fail if columns aren't added yet)
    const { data: updatedToken } = await supabase
      .from('tokens')
      .update({
        payment_id: requirePayment ? razorpayPaymentId : 'TEST_MODE_FREE',
        payment_order_id: requirePayment ? razorpayOrderId : 'TEST_MODE_ORDER',
        amount_paid_paise: requirePayment ? 1000 : 0,
      })
      .eq('id', issuedToken.id)
      .select('*')
      .maybeSingle();

    return NextResponse.json({ token: updatedToken || issuedToken });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Check-in failed' }, { status: 500 });
  }
}
