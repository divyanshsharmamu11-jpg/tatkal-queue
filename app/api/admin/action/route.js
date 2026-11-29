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

      const { data: removedToken, error: remErr } = await supabase
        .from('tokens')
        .update({ status: 'EXPIRED' })
        .eq('id', tokenId)
        .eq('station_code', station)
        .select('id, token_no, queue_type, users(name)')
        .single();

      if (remErr) return NextResponse.json({ error: remErr.message }, { status: 500 });
      await compactAndRenumberQueue(supabase, removedToken.station_code, removedToken.queue_type, removedToken.queue_date);

      // 1. Delete the removed token and any previously EXPIRED tokens so they vanish from the list
      await supabase
        .from('tokens')
        .delete()
        .eq('station_code', removedToken.station_code)
        .eq('queue_type', removedToken.queue_type)
        .eq('queue_date', removedToken.queue_date)
        .or('id.eq.' + removedToken.id + ',status.eq.EXPIRED');

      // 2. Fetch remaining active tokens in order and renumber 1, 2, 3... (SL-#2 -> SL-#1)
      const { data: remaining } = await supabase
        .from('tokens')
        .select('id, token_no')
        .eq('station_code', removedToken.station_code)
        .eq('queue_type', removedToken.queue_type)
        .eq('queue_date', removedToken.queue_date)
        .order('token_no', { ascending: true });

      if (remaining && remaining.length > 0) {
        // Two-pass update avoids unique constraint collisions on (station_code, queue_type, queue_date, token_no)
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

      return NextResponse.json({
        removed: {
          ...removedToken,
          passenger_name: (removedToken.users && removedToken.users.name) || 'Passenger',
        },
      });
    }

    return NextResponse.json({ error: 'Unknown admin action' }, { status: 400 });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Admin action failed' }, { status: 500 });
  }
}
