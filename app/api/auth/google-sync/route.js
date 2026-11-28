import { NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabase';
import { setSessionCookie } from '@/lib/auth';

export async function POST(request) {
  try {
    const { accessToken } = await request.json();
    if (!accessToken) {
      return NextResponse.json({ error: 'Missing OAuth access token' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: authData, error: authError } = await supabase.auth.getUser(accessToken);
    if (authError || !authData?.user) {
      return NextResponse.json({ error: 'Invalid Google session' }, { status: 401 });
    }

    const googleUser = authData.user;
    const googleId = googleUser.id;
    const displayName =
      googleUser.user_metadata?.full_name ||
      googleUser.user_metadata?.name ||
      googleUser.email?.split('@')[0] ||
      'Passenger';

    let { data: appUser } = await supabase
      .from('users')
      .select('id, name')
      .eq('google_id', googleId)
      .maybeSingle();

    if (!appUser) {
      const { data: inserted, error: insertError } = await supabase
        .from('users')
        .insert({ name: displayName, google_id: googleId })
        .select('id, name')
        .single();

      if (insertError) {
        return NextResponse.json({ error: insertError.message }, { status: 500 });
      }
      appUser = inserted;
    }

    await setSessionCookie(appUser);
    return NextResponse.json({ user: appUser });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Google sync failed' }, { status: 500 });
  }
}
