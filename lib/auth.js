import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';

const COOKIE_NAME = 'tatkal_session';

function getSecretKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_SECRET must be set and at least 16 characters long');
  }
  return new TextEncoder().encode(secret);
}

export async function setSessionCookie(user) {
  const token = await new SignJWT({
    userId: user.id,
    name: user.name,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('24h')
    .sign(getSecretKey());

  cookies().set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24,
  });
}

export async function getSessionUser() {
  const cookieStore = cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    return {
      userId: payload.userId,
      name: payload.name,
    };
  } catch {
    return null;
  }
}

export function clearSessionCookie() {
  cookies().delete(COOKIE_NAME);
}

export function isValidDescriptor(desc) {
  return (
    Array.isArray(desc) &&
    desc.length === 128 &&
    desc.every((val) => typeof val === 'number' && Number.isFinite(val))
  );
}

export function computeEuclideanDistance(descA, descB) {
  if (!isValidDescriptor(descA) || !isValidDescriptor(descB)) {
    throw new Error('Invalid 128-float face descriptors');
  }
  let sum = 0;
  for (let i = 0; i < 128; i++) {
    const diff = descA[i] - descB[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}
