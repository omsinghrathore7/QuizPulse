import { SignJWT, jwtVerify } from 'jose';

export const AUTH_COOKIE_NAME = 'quizpulse_token';

export interface AuthTokenPayload {
  userId: string;
  email: string;
  name: string;
  role: 'host' | 'admin';
}

declare global {
  // eslint-disable-next-line no-var
  var _qpEphemeralJwtSecret: string | undefined;
}

export function getJwtSecretString(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET must be set to a strong >=16-char secret in production.');
  }
  if (!global._qpEphemeralJwtSecret) {
    const bytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(bytes);
    global._qpEphemeralJwtSecret = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, '0')
    ).join('');
  }
  return global._qpEphemeralJwtSecret;
}

function getJwtSecret(): Uint8Array {
  return new TextEncoder().encode(getJwtSecretString());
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
