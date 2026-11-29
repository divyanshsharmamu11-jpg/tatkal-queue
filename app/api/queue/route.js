import { NextResponse } from 'next/server';
import { getSupabaseAdmin, getIstDateString, normalizeQueueType } from '@/lib/supabase';

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const station = (searchParams.get('station') || 'KOTA').toUpperCase().trim();
    const queueType = normalizeQueueType(searchParams.get('type'));
    const today = getIstDateString();

    const supabase = getSupabaseAdmin();

    const { data: sessionData } = await supabase
      .from('queue_sessions')
      .select('*')
      .eq('station_code', station)
      .eq('queue_type', queueType)
      .eq('queue_date', today)
      .maybeSingle();

    let { data: tokens, error } = await supabase
      .from('tokens')
      .select('id, token_no, queue_type, status, checkin_time, confirmed_at, served_at, queue_date, users(name)')
      .eq('station_code', station)
      .eq('queue_type', queueType)
      .eq('queue_date', today)
      .order('token_no', { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!tokens || tokens.length === 0) {
      const { data: fallbackTokens, error: fallbackErr } = await supabase
        .from('tokens')
        .select('id, token_no, queue_type, status, checkin_time, confirmed_at, served_at, queue_date, users(name)')
        .eq('station_code', station)
        .eq('queue_type', queueType)
        .order('token_no', { ascending: true })
        .limit(50);

      if (!fallbackErr && fallbackTokens && fallbackTokens.length > 0) {
        const latestDate = fallbackTokens[fallbackTokens.length - 1].queue_date;
        tokens = fallbackTokens.filter((t) => t.queue_date === latestDate);
      }
    }

    return NextResponse.json({
      tokens: tokens || [],
      session: sessionData || {
        station_code: station,
        queue_type: queueType,
        queue_date: today,
        confirm_window_open: false,
        window_opened_at: null,
      },
      serverNow: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Failed to load queue' }, { status: 500 });
  }
}
