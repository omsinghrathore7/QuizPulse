import { NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { GameReport } from '@/models/GameReport';
import { requireAuth } from '@/lib/auth';

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    await connectDB();
    const query = user.role === 'admin' ? {} : { hostId: user.userId };
    const reports = await GameReport.find(query)
      .sort({ endedAt: -1 })
      .limit(25)
      .lean();
    return NextResponse.json({ reports });
  } catch (err) {
    console.error('GET /api/reports error:', err);
    return NextResponse.json({ error: 'Failed to load game reports' }, { status: 500 });
  }
}
