import mongoose, { Schema, Document, Model } from 'mongoose';

export type SessionPhase =
  | 'lobby'
  | 'countdown'
  | 'question'
  | 'reveal'
  | 'leaderboard'
  | 'podium';

export interface ISessionPlayerSnapshot {
  playerToken: string;
  nickname: string;
  avatar: string;
  score: number;
  streak: number;
  correctCount: number;
  connected: boolean;
}

export interface IActiveSession extends Document {
  sessionId: string;
  pin: string;
  quizId: mongoose.Types.ObjectId;
  hostId: mongoose.Types.ObjectId;
  quizTitle: string;
  phase: SessionPhase;
  currentQuestionIndex: number;
  totalQuestions: number;
  questionStartedAt?: Date;
  players: ISessionPlayerSnapshot[];
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SessionPlayerSnapshotSchema = new Schema<ISessionPlayerSnapshot>(
  {
    playerToken: { type: String, required: true },
    nickname: { type: String, required: true },
    avatar: { type: String, required: true },
    score: { type: Number, default: 0 },
    streak: { type: Number, default: 0 },
    correctCount: { type: Number, default: 0 },
    connected: { type: Boolean, default: true },
  },
  { _id: false }
);

const ActiveSessionSchema = new Schema<IActiveSession>(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    pin: { type: String, required: true, unique: true, index: true },
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
    hostId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    quizTitle: { type: String, required: true },
    phase: {
      type: String,
      enum: ['lobby', 'countdown', 'question', 'reveal', 'leaderboard', 'podium'],
      default: 'lobby',
    },
    currentQuestionIndex: { type: Number, default: -1 },
    totalQuestions: { type: Number, required: true },
    questionStartedAt: { type: Date },
    players: { type: [SessionPlayerSnapshotSchema], default: [] },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 6 * 60 * 60 * 1000),
      index: { expires: 0 },
    },
  },
  { timestamps: true }
);

export const ActiveSession: Model<IActiveSession> =
  mongoose.models.ActiveSession ||
  mongoose.model<IActiveSession>('ActiveSession', ActiveSessionSchema);
