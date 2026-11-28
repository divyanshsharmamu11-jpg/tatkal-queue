import { NextResponse } from 'next/server';
import { getSupabaseAdmin, getIstDateString, normalizeQueueType } from '@/lib/supabase';
import { getSessionUser, clearSessionCookie } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const station = (searchParams.get('station') || 'KOTA').toUpperCase().trim();
  const requestedType = normalizeQueueType(searchParams.get('type'));
  const today = getIstDateString();
  const supabase = getSupabaseAdmin();

  const sessionUser = await getSessionUser();
  let dbUser = null;
  let token = null;

  if (sessionUser) {
    const { data } = await supabase
      .from('users')
      .select('id, name, phone_number, face_descriptor')
      .eq('id', sessionUser.userId)
      .maybeSingle();

    if (!data) {
      clearSessionCookie();
    } else {
      dbUser = data;
      const { data: tokenRow } = await supabase
        .from('tokens')
        .select('*')
        .eq('user_id', dbUser.id)
        .eq('station_code', station)
        .eq('queue_date', today)
        .maybeSingle();
      token = tokenRow || null;
    }
  }

  const activeQueueType = (token && token.queue_type) || requestedType;

  const { data: sessionData } = await supabase
    .from('queue_sessions')
    .select('*')
    .eq('station_code', station)
    .eq('queue_type', activeQueueType)
    .eq('queue_date', today)
    .maybeSingle();

  return NextResponse.json({
    serverNow: new Date().toISOString(),
    user: dbUser
      ? {
          id: dbUser.id,
          name: dbUser.name,
          phone_number: dbUser.phone_number,
          hasDescriptor: Array.isArray(dbUser.face_descriptor),
        }
      : null,
    token,
    session: sessionData || {
      station_code: station,
      queue_type: activeQueueType,
      queue_date: today,
      confirm_window_open: false,
      window_opened_at: null,
    },
  });
}

export async function DELETE() {
  clearSessionCookie();
  return NextResponse.json({ ok: true });
}
