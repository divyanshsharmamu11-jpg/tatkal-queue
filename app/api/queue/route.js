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
      .select('id, user_id, token_no, queue_type, status, checkin_time, confirmed_at, served_at, queue_date')
      .eq('station_code', station)
      .eq('queue_type', queueType)
      .eq('queue_date', today)
      .maybeSingle();

    let { data: rows, error } = await supabase
      .from('tokens')
      .select('id, user_id, token_no, queue_type, status, checkin_time, confirmed_at, served_at, queue_date')
      .eq('station_code', station)
      .eq('queue_type', queueType)
      .eq('queue_date', today)
      .order('token_no', { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!rows || rows.length === 0) {
      const { data: recentRows } = await supabase
        .from('tokens')
        .select('*')
        .eq('station_code', station)
        .eq('queue_type', queueType)
        .order('id', { ascending: false })
        .limit(50);

      if (recentRows && recentRows.length > 0) {
        const latestDate = recentRows[0].queue_date;
        rows = recentRows
          .filter((r) => r.queue_date === latestDate)
          .sort((a, b) => Number(a.token_no) - Number(b.token_no));
      }
    }

    const tokenList = rows || [];
    const userIds = [...new Set(tokenList.map((t) => t.user_id).filter(Boolean))];
    let nameMap = {};

    if (userIds.length > 0) {
      const { data: usersData } = await supabase
        .from('users')
        .select('*')
        .in('id', userIds);

      if (usersData) {
        nameMap = Object.fromEntries(
          usersData.map((u) => [u.id, u.name || u.full_name || u.phone_number || 'Passenger'])
        );
      }
    }

    const enrichedTokens = tokenList.map((t) => {
      const resolvedName = t.passenger_name || t.name || nameMap[t.user_id] || 'Passenger';
      return {
        ...t,
        name: resolvedName,
        passenger_name: resolvedName,
        users: { name: resolvedName },
      };
    });

    return NextResponse.json({
      tokens: enrichedTokens,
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
