import { NextResponse } from 'next/server';
import { getSupabaseAdmin, getIstDateString, normalizeQueueType } from '@/lib/supabase';

async function compactAndRenumberQueue(supabase, station, queueType, queueDate) {
  // 1. Delete any EXPIRED tokens so they vanish from the list
  await supabase
    .from('tokens')
    .delete()
    .eq('station_code', station)
    .eq('queue_type', queueType)
    .eq('queue_date', queueDate)
    .eq('status', 'EXPIRED');

  // 2. Fetch all remaining active tokens in ascending token_no order
  const { data: remaining } = await supabase
    .from('tokens')
    .select('id, token_no')
    .eq('station_code', station)
    .eq('queue_type', queueType)
    .eq('queue_date', queueDate)
    .order('token_no', { ascending: true });

  if (!remaining || remaining.length === 0) return;

  // Two-pass renumber (-1, -2... then 1, 2...) to avoid unique constraint collisions
  for (let i = 0; i < remaining.length; i++) {
    await supabase
      .from('tokens')
      .update({ token_no: -(i + 1) })
      .eq('id', remaining[i].id);
  }
  for (let i = 0; i < remaining.length; i++) {
    await supabase
      .from('tokens')
      .update({ token_no: i + 1 })
      .eq('id', remaining[i].id);
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { action, pin, tokenId } = body;
    const station = (body.station || 'KOTA').toUpperCase().trim();
    const queueType = normalizeQueueType(body.queueType);
    const today = getIstDateString();

    const expectedPin = process.env.ADMIN_PIN;
    if (!expectedPin || String(pin || '').trim() !== String(expectedPin).trim()) {
      return NextResponse.json({ error: 'Invalid Staff PIN.' }, { status: 401 });
    }

    const supabase = getSupabaseAdmin();

    if (action === 'OPEN_WINDOW') {
      const nowIso = new Date().toISOString();
      const { data: session, error } = await supabase
        .from('queue_sessions')
        .upsert(
          {
            station_code: station,
            queue_type: queueType,
            queue_date: today,
            confirm_window_open: true,
            window_opened_at: nowIso,
          },
          { onConflict: 'station_code,queue_type,queue_date' }
        )
        .select('*')
        .single();

      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ session });
    }

    if (action === 'CLOSE_AND_EXPIRE') {
      await supabase
        .from('queue_sessions')
        .upsert(
          {
            station_code: station,
            queue_type: queueType,
            queue_date: today,
            confirm_window_open: false,
          },
          { onConflict: 'station_code,queue_type,queue_date' }
        );

      const { data: expiredRows, error: expErr } = await supabase
        .from('tokens')
        .update({ status: 'EXPIRED' })
        .eq('station_code', station)
        .eq('queue_type', queueType)
        .eq('queue_date', today)
        .eq('status', 'RESERVED')
        .select('id');

      if (expErr) return NextResponse.json({ error: expErr.message }, { status: 500 });

      await compactAndRenumberQueue(supabase, station, queueType, today);
      return NextResponse.json({ expiredCount: (expiredRows && expiredRows.length) || 0 });
    }

    if (action === 'CALL_NEXT') {
      const { data: nextToken, error: findErr } = await supabase
        .from('tokens')
        .select('*, users(name)')
        .eq('station_code', station)
        .eq('queue_type', queueType)
        .eq('queue_date', today)
        .eq('status', 'CONFIRMED')
        .order('token_no', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (findErr) return NextResponse.json({ error: findErr.message }, { status: 500 });
      if (!nextToken) {
        return NextResponse.json({ error: 'No CONFIRMED tokens waiting in queue.' }, { status: 400 });
      }

      const { data: servedToken, error: srvErr } = await supabase
        .from('tokens')
        .update({ status: 'SERVED', served_at: new Date().toISOString() })
        .eq('id', nextToken.id)
        .select('*, users(name)')
        .single();

      if (srvErr) return NextResponse.json({ error: srvErr.message }, { status: 500 });
      return NextResponse.json({
        served: {
          ...servedToken,
          passenger_name: (servedToken.users && servedToken.users.name) || 'Passenger',
        },
      });
    }

    if (action === 'REMOVE_TOKEN') {
      if (!tokenId) {
        return NextResponse.json({ error: 'Token ID is required.' }, { status: 400 });
      }

      const { data: targetToken, error: fetchErr } = await supabase
        .from('tokens')
        .select('*, users(name)')
        .eq('id', tokenId)
        .maybeSingle();

      if (fetchErr || !targetToken) {
        return NextResponse.json({ error: 'Token not found.' }, { status: 404 });
      }

      // Mark EXPIRED then delete + compact remaining tokens so numbers shift down (SL-#2 -> SL-#1)
      await supabase
        .from('tokens')
        .update({ status: 'EXPIRED' })
        .eq('id', tokenId);

      await compactAndRenumberQueue(
        supabase,
        targetToken.station_code,
        targetToken.queue_type,
        targetToken.queue_date
      );

      return NextResponse.json({
        removed: {
          ...targetToken,
          passenger_name: (targetToken.users && targetToken.users.name) || 'Passenger',
        },
      });
    }

    return NextResponse.json({ error: 'Unknown admin action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Admin action failed' }, { status: 500 });
  }
}
