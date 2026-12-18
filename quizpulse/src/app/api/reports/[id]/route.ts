import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/mongodb';
import { GameReport } from '@/models/GameReport';
import { requireAuth } from '@/lib/auth';

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, { params }: RouteParams) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  const { id } = await params;

  try {
    await connectDB();
    const idFilter = mongoose.Types.ObjectId.isValid(id)
      ? { _id: id }
      : { sessionId: id };
    const query =
      user.role === 'admin' ? idFilter : { ...idFilter, hostId: user.userId };

    const report = await GameReport.findOne(query).lean();
    if (!report) {
      return NextResponse.json({ error: 'Report not found' }, { status: 404 });
    }
    return NextResponse.json({ report });
  } catch (err) {
    console.error('GET /api/reports/[id] error:', err);
    return NextResponse.json({ error: 'Failed to load report' }, { status: 500 });
  }
}
