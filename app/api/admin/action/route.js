import { NextResponse } from 'next/server';
import { getSupabaseAdmin, getIstDateString, normalizeQueueType } from '@/lib/supabase';

async function compactAndRenumberQueue(supabase, station, queueType, queueDate) {
  await supabase
    .from("tokens")
    .delete()
    .eq("station_code", station)
    .eq("queue_type", queueType)
    .eq("queue_date", queueDate)
    .eq("status", "EXPIRED");

  const { data: remaining } = await supabase
    .from("tokens")
    .select("id, token_no")
    .eq("station_code", station)
    .eq("queue_type", queueType)
    .eq("queue_date", queueDate)
    .order("token_no", { ascending: true });

  if (!remaining || remaining.length === 0) return;

  for (let i = 0; i < remaining.length; i++) {
    await supabase.from("tokens").update({ token_no: -(i + 1) }).eq("id", remaining[i].id);
  }
  for (let i = 0; i < remaining.length; i++) {
    await supabase.from("tokens").update({ token_no: i + 1 }).eq("id", remaining[i].id);
  }
}

export async function POST(request) {
  try {
    const adminPinHeader = request.headers.get('x-admin-pin') || '';
    const expectedPin = process.env.ADMIN_PIN;

    if (!expectedPin || adminPinHeader !== expectedPin) {
      return NextResponse.json({ error: 'Invalid Staff Admin PIN.' }, { status: 401 });
    }

    const body = await request.json();
    const action = body.action;
    const station = (body.station || 'KOTA').toUpperCase().trim();
    const queueType = normalizeQueueType(body.queueType);
    const today = getIstDateString();
    const supabase = getSupabaseAdmin();

    if (action === 'VERIFY_PIN') {
      return NextResponse.json({ ok: true });
    }

    if (action === 'OPEN_WINDOW') {
      const { data, error } = await supabase
        .from('queue_sessions')
        .upsert(
          {
            station_code: station,
            queue_type: queueType,
            queue_date: today,
            confirm_window_open: true,
            window_opened_at: new Date().toISOString(),
          },
          { onConflict: 'station_code,queue_type,queue_date' }
        )
        .select('*')
        .single();

      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
      return NextResponse.json({ session: data });
    }

    if (action === 'CLOSE_AND_EXPIRE') {
      const { data: session, error: sessErr } = await supabase
        .from('queue_sessions')
        .upsert(
          {
            station_code: station,
            queue_type: queueType,
            queue_date: today,
            confirm_window_open: false,
          },
          { onConflict: 'station_code,queue_type,queue_date' }
        )
        .select('*')
        .single();

      if (sessErr) return NextResponse.json({ error: sessErr.message }, { status: 500 });

      const { data: expiredRows, error: expErr } = await supabase
        .from('tokens')
        .update({ status: 'EXPIRED' })
        .eq('station_code', station)
        .eq('queue_type', queueType)
        .eq('queue_date', today)
        .eq('status', 'RESERVED')
        .select('id');

      if (expErr) return NextResponse.json({ error: expErr.message }, { status: 500 });
      return NextResponse.json({ session, expiredCount: (expiredRows && expiredRows.length) || 0 });
    }

    if (action === 'CALL_NEXT') {
      const { data: nextToken, error: findErr } = await supabase
        .from('tokens')
        .select('id, token_no, users(name)')
        .eq('station_code', station)
        .eq('queue_type', queueType)
        .eq('queue_date', today)
        .eq('status', 'CONFIRMED')
        .order('token_no', { ascending: true })
        .limit(1)
        .maybeSingle();

      if (findErr) return NextResponse.json({ error: findErr.message }, { status: 500 });
      if (!nextToken) {
        return NextResponse.json({ error: 'No CONFIRMED tokens waiting in this queue.' }, { status: 404 });
      }

      const { data: servedToken, error: updateErr } = await supabase
        .from('tokens')
        .update({ status: 'SERVED' })
        .eq('id', nextToken.id)
        .select('*')
        .single();

      if (updateErr) return NextResponse.json({ error: updateErr.message }, { status: 500 });
      return NextResponse.json({
        served: { ...servedToken, passenger_name: (nextToken.users && nextToken.users.name) || 'Passenger' },
      });
    }

    if (action === 'REMOVE_TOKEN') {
      const tokenId = body.tokenId;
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

      const removedNo = Number(targetToken.token_no);

      // 1. Delete the removed token row so it disappears from both admin & user boards
      const { error: delErr } = await supabase
        .from('tokens')
        .delete()
        .eq('id', tokenId);

      if (delErr) {
        return NextResponse.json({ error: delErr.message }, { status: 500 });
      }

      // 2. Shift all tokens below removedNo up by 1 (e.g., SL-#5 -> SL-#4, SL-#6 -> SL-#5)
      const { data: following } = await supabase
        .from('tokens')
        .select('id, token_no')
        .eq('station_code', targetToken.station_code)
        .eq('queue_type', targetToken.queue_type)
        .eq('queue_date', targetToken.queue_date)
        .gt('token_no', removedNo)
        .order('token_no', { ascending: true });

      if (following && following.length > 0) {
        for (const row of following) {
          await supabase
            .from('tokens')
            .update({ token_no: Number(row.token_no) - 1 })
            .eq('id', row.id);
        }
      }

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
