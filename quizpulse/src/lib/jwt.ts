import { SignJWT, jwtVerify } from 'jose';

export const AUTH_COOKIE_NAME = 'quizpulse_token';

export interface AuthTokenPayload {
  userId: string;
  email: string;
  name: string;
  role: 'host' | 'admin';
}

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.JWT_SECRET || 'dev-fallback-secret-change-me-in-production';
  return new TextEncoder().encode(secret);
}

export async function signAuthToken(payload: AuthTokenPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

export async function verifyAuthToken(
  token: string
): Promise<AuthTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (
      typeof payload.userId === 'string' &&
      typeof payload.email === 'string' &&
      typeof payload.name === 'string'
    ) {
      return {
        userId: payload.userId,
        email: payload.email,
        name: payload.name,
        role: payload.role === 'admin' ? 'admin' : 'host',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function extractTokenFromCookieHeader(
  cookieHeader?: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === AUTH_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}
