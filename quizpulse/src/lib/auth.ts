import crypto from 'crypto';
import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import {
  AUTH_COOKIE_NAME,
  extractTokenFromCookieHeader,
  signAuthToken,
  verifyAuthToken,
  type AuthTokenPayload,
} from './jwt';

export {
  AUTH_COOKIE_NAME,
  extractTokenFromCookieHeader,
  signAuthToken,
  verifyAuthToken,
  type AuthTokenPayload,
};

export async function getAuthUser(): Promise<AuthTokenPayload | null> {
  const cookieStore = cookies();
  let token = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (!token) {
    const authHeader = headers().get('authorization') || '';
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      token = authHeader.slice(7).trim();
    }
  }
  if (!token) return null;
  return verifyAuthToken(token);
}

export async function requireAuth(): Promise<
  | { user: AuthTokenPayload; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  const user = await getAuthUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'Authentication required. Sign in with your email OTP.' },
        { status: 401 }
      ),
    };
  }
  return { user, errorResponse: null };
}

function getOtpSecret(): string {
  return process.env.JWT_SECRET || 'dev-fallback-secret-change-me-in-production';
}

export function hashOtp(email: string, otp: string): string {
  return crypto
    .createHmac('sha256', getOtpSecret())
    .update(`${email.toLowerCase()}:${otp}`)
    .digest('hex');
}

export function verifyOtpHash(email: string, otp: string, expectedHash: string): boolean {
  const actual = hashOtp(email, otp);
  const actualBuf = Buffer.from(actual, 'hex');
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}
