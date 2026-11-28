import { NextResponse } from 'next/server';
import Razorpay from 'razorpay';
import { getSupabaseAdmin, getIstDateString, normalizeQueueType } from '@/lib/supabase';
import { getSessionUser, isValidDescriptor } from '@/lib/auth';
import { verifyWithinGeofence } from '@/lib/stations';

const FEE_PAISE = 1000; // ₹10.00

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
    const bypassGeo = Boolean(body.testerMode && isValidTesterKey(body.testerKey));

    if (!station) {
      return NextResponse.json({ error: 'Station code is required.' }, { status: 400 });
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
      return NextResponse.json({ error: 'Valid live face scan is required before payment.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const today = getIstDateString();
    const { data: existingToken } = await supabase
      .from('tokens')
      .select('id, token_no, queue_type')
      .eq('user_id', sessionUser.userId)
      .eq('station_code', station)
      .eq('queue_date', today)
      .maybeSingle();

    if (existingToken) {
      return NextResponse.json(
        { error: 'You already have Token #' + existingToken.token_no + ' for today.' },
        { status: 400 }
      );
    }

    const keyId = (process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID || '').trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
    if (!keyId || !keySecret) {
      return NextResponse.json({ error: 'Payment gateway keys not configured on server.' }, { status: 500 });
    }

    const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
    const order = await razorpay.orders.create({
      amount: FEE_PAISE,
      currency: 'INR',
      receipt: 'tk_' + station + '_' + Date.now(),
      notes: {
        user_id: sessionUser.userId,
        station_code: station,
        queue_type: queueType,
      },
    });

    return NextResponse.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      keyId,
    });
  } catch (err) {
    const detail =
      (err && err.error && err.error.description) ||
      (err && err.description) ||
      (err && err.message) ||
      'Could not initiate ₹10 payment.';
    return NextResponse.json({ error: detail }, { status: 500 });
  }
}
