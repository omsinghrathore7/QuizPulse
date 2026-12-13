import { NextRequest, NextResponse } from 'next/server';
import { connectDB } from '@/lib/mongodb';
import { Quiz } from '@/models/Quiz';
import { requireAuth } from '@/lib/auth';
import { quizPayloadSchema } from '@/lib/validation';

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    await connectDB();
    const quizzes = await Quiz.find({
      $or: [{ ownerId: user.userId }, { hostId: user.userId }],
    })
      .sort({ updatedAt: -1 })
      .lean();
    return NextResponse.json({ quizzes });
  } catch (err) {
    console.error('GET /api/quizzes error:', err);
    return NextResponse.json({ error: 'Failed to load quizzes' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const parsed = quizPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid quiz payload' },
        { status: 400 }
      );
    }

    await connectDB();
    const quiz = await Quiz.create({
      ownerId: user.userId,
      hostId: user.userId,
      ...parsed.data,
    });

    return NextResponse.json({ quiz }, { status: 201 });
  } catch (err) {
    console.error('POST /api/quizzes error:', err);
    return NextResponse.json({ error: 'Failed to create quiz' }, { status: 500 });
  }
}
