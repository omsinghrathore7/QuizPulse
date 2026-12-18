import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/mongodb';
import { Quiz } from '@/models/Quiz';
import { requireAuth } from '@/lib/auth';
import { quizPayloadSchema } from '@/lib/validation';

interface RouteParams {
  params: Promise<{ id: string }>;
}

function isQuizOwner(
  quiz: { ownerId?: mongoose.Types.ObjectId; hostId?: mongoose.Types.ObjectId },
  userId: string,
  role: string
): boolean {
  if (role === 'admin') return true;
  const owner = quiz.ownerId?.toString() || quiz.hostId?.toString();
  return owner === userId;
}

export async function GET(_req: NextRequest, { params }: RouteParams) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid quiz ID' }, { status: 400 });
  }

  try {
    await connectDB();
    const quiz = await Quiz.findById(id).lean();
    if (!quiz) {
      return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
    }
    if (!isQuizOwner(quiz, user.userId, user.role)) {
      return NextResponse.json({ error: 'Forbidden: you do not own this quiz.' }, { status: 403 });
    }
    return NextResponse.json({ quiz });
  } catch (err) {
    console.error('GET /api/quizzes/[id] error:', err);
    return NextResponse.json({ error: 'Failed to fetch quiz' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: RouteParams) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid quiz ID' }, { status: 400 });
  }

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
    const existing = await Quiz.findById(id).select('ownerId hostId').lean();
    if (!existing) {
      return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
    }
    if (!isQuizOwner(existing, user.userId, user.role)) {
      return NextResponse.json({ error: 'Forbidden: you do not own this quiz.' }, { status: 403 });
    }

    const quiz = await Quiz.findByIdAndUpdate(
      id,
      {
        $set: {
          ...parsed.data,
          ownerId: existing.ownerId || user.userId,
        },
      },
      { new: true, runValidators: true }
    ).lean();

    return NextResponse.json({ quiz });
  } catch (err) {
    console.error('PUT /api/quizzes/[id] error:', err);
    return NextResponse.json({ error: 'Failed to update quiz' }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: RouteParams) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: 'Invalid quiz ID' }, { status: 400 });
  }

  try {
    await connectDB();
    const existing = await Quiz.findById(id).select('ownerId hostId').lean();
    if (!existing) {
      return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
    }
    if (!isQuizOwner(existing, user.userId, user.role)) {
      return NextResponse.json({ error: 'Forbidden: you do not own this quiz.' }, { status: 403 });
    }

    await Quiz.deleteOne({ _id: id });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('DELETE /api/quizzes/[id] error:', err);
    return NextResponse.json({ error: 'Failed to delete quiz' }, { status: 500 });
  }
}
