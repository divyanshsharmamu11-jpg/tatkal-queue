import { NextResponse } from 'next/server';
import { getSupabaseAdmin, getIstDateString, normalizeQueueType } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const station = (searchParams.get('station') || 'KOTA').toUpperCase().trim();
  const queueType = normalizeQueueType(searchParams.get('type'));
  const today = getIstDateString();
  const supabase = getSupabaseAdmin();

  const [{ data: tokens, error }, { data: session }] = await Promise.all([
    supabase
      .from('tokens')
      .select('id, token_no, queue_type, station_code, queue_date, checkin_time, status, confirmed_at, users ( name )')
      .eq('station_code', station)
      .eq('queue_type', queueType)
      .eq('queue_date', today)
      .order('token_no', { ascending: true }),
    supabase
      .from('queue_sessions')
      .select('*')
      .eq('station_code', station)
      .eq('queue_type', queueType)
      .eq('queue_date', today)
      .maybeSingle(),
  ]);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const formattedTokens = (tokens || []).map((t) => ({
    id: t.id,
    token_no: t.token_no,
    queue_type: t.queue_type,
    station_code: t.station_code,
    queue_date: t.queue_date,
    checkin_time: t.checkin_time,
    status: t.status,
    confirmed_at: t.confirmed_at,
    passenger_name: (t.users && t.users.name) || 'Passenger',
  }));

  return NextResponse.json({
    serverNow: new Date().toISOString(),
    station,
    queue_type: queueType,
    queue_date: today,
    session: session || {
      station_code: station,
      queue_type: queueType,
      queue_date: today,
      confirm_window_open: false,
      window_opened_at: null,
    },
    tokens: formattedTokens,
  });
}
