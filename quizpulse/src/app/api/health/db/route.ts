import { NextResponse } from 'next/server';
import { pingDB } from '@/lib/mongodb';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const status = await pingDB();
    return NextResponse.json({ ok: true, ...status });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to connect to MongoDB Atlas';
    return NextResponse.json(
      {
        ok: false,
        error: message,
        hint: 'Set a valid MONGODB_URI in .env and ensure your IP address is allowed in MongoDB Atlas Network Access.',
      },
      { status: 503 }
    );
  }
}
