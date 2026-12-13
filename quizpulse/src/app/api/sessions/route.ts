import { NextRequest, NextResponse } from 'next/server';
import { v4 as uuidv4 } from 'uuid';
import mongoose from 'mongoose';
import { connectDB } from '@/lib/mongodb';
import { Quiz } from '@/models/Quiz';
import { ActiveSession } from '@/models/ActiveSession';
import { requireAuth } from '@/lib/auth';

async function generateUniquePin(): Promise<string> {
  for (let attempt = 0; attempt < 15; attempt++) {
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    const exists = await ActiveSession.exists({ pin });
    if (!exists) return pin;
  }
  throw new Error('Could not allocate unique game PIN');
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const quizId = body?.quizId;

    if (!quizId || !mongoose.Types.ObjectId.isValid(quizId)) {
      return NextResponse.json({ error: 'Valid quizId is required' }, { status: 400 });
    }

    await connectDB();
    const quiz = await Quiz.findById(quizId).lean();
    if (!quiz) {
      return NextResponse.json({ error: 'Quiz not found' }, { status: 404 });
    }

    const owner = quiz.ownerId?.toString() || quiz.hostId?.toString();
    if (user.role !== 'admin' && owner !== user.userId) {
      return NextResponse.json(
        { error: 'Forbidden: you do not own this quiz.' },
        { status: 403 }
      );
    }

    if (!quiz.questions || quiz.questions.length === 0) {
      return NextResponse.json(
        { error: 'Quiz has no questions to host' },
        { status: 400 }
      );
    }

    const sessionId = uuidv4();
    const pin = await generateUniquePin();

    await ActiveSession.create({
      sessionId,
      pin,
      quizId: quiz._id,
      hostId: user.userId,
      quizTitle: quiz.title,
      phase: 'lobby',
      currentQuestionIndex: -1,
      totalQuestions: quiz.questions.length,
      players: [],
    });

    await Quiz.updateOne({ _id: quiz._id }, { $inc: { playCount: 1 } });

    return NextResponse.json({ sessionId, pin }, { status: 201 });
  } catch (err) {
    console.error('POST /api/sessions error:', err);
    return NextResponse.json({ error: 'Failed to launch live session' }, { status: 500 });
  }
}
