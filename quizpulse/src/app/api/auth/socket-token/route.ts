import { NextResponse } from 'next/server';
import { getAuthUser, signAuthToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * Issues a short-lived Socket.io handshake token for an already-authenticated
 * host session so launching Host Live never forces a second login even if
 * WebSocket proxies strip/delay cookies on upgrade.
 */
export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const token = await signAuthToken(user);
  return NextResponse.json(
    { token, userId: user.userId },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
