import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { getSupabaseAdmin } from '@/lib/supabase';
import { setSessionCookie } from '@/lib/auth';

function isValidIndianMobile(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!/^[6-9]\d{9}$/.test(digits)) return false;
  if (/^(\d)\1{9}$/.test(digits)) return false;
  const blocked = new Set([
    "9876543210",
    "9876543211",
    "9999999999",
    "8888888888",
    "7777777777",
    "6666666666",
    "9000000000",
    "8000000000",
    "7000000000",
    "6000000000",
  ]);
  return !blocked.has(digits);
}


export async function POST(request) {
  try {
    const body = await request.json();
    const name = (body.name || '').trim();
    const phone = (body.phone || '').replace(/\D/g, '').slice(-10);
    const pin = String(body.pin || '').trim();

    if (phone.length !== 10) {
      return NextResponse.json({ error: 'Enter a valid 10-digit mobile number.' }, { status: 400 });
    }
    if (!/^\d{4}$/.test(pin)) {
      return NextResponse.json({ error: 'PIN must be exactly 4 digits.' }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data: existingUser, error: fetchError } = await supabase
      .from('users')
      .select('id, name, phone_number, pin_hash')
      .eq('phone_number', phone)
      .maybeSingle();

    if (fetchError) {
      return NextResponse.json({ error: fetchError.message }, { status: 500 });
    }

    if (existingUser) {
      if (!existingUser.pin_hash) {
        return NextResponse.json(
          { error: 'This number is linked to Google Sign-In. Please continue with Google.' },
          { status: 400 }
        );
      }
      const isMatch = await bcrypt.compare(pin, existingUser.pin_hash);
      if (!isMatch) {
        return NextResponse.json({ error: 'Incorrect 4-digit PIN for this phone number.' }, { status: 401 });
      }
      await setSessionCookie(existingUser);
      return NextResponse.json({ user: { id: existingUser.id, name: existingUser.name }, isNew: false });
    }

    if (name.length < 2) {
      return NextResponse.json({ error: 'Enter your full name (as on railway ID) to register.' }, { status: 400 });
    }

    const pinHash = await bcrypt.hash(pin, 10);
    const { data: newUser, error: insertError } = await supabase
      .from('users')
      .insert({ name, phone_number: phone, pin_hash: pinHash })
      .select('id, name')
      .single();

    if (insertError) {
      return NextResponse.json({ error: insertError.message }, { status: 500 });
    }

    await setSessionCookie(newUser);
    return NextResponse.json({ user: { id: newUser.id, name: newUser.name }, isNew: true });
  } catch (err) {
    return NextResponse.json({ error: err.message || 'Authentication failed' }, { status: 500 });
  }
}
