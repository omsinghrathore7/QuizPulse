import mongoose, { Schema, Document, Model } from 'mongoose';

export interface IPlayerResult {
  playerToken: string;
  nickname: string;
  avatar: string;
  finalScore: number;
  correctCount: number;
  totalAnswered: number;
  bestStreak: number;
  rank: number;
}

export interface IQuestionStat {
  questionId: string;
  prompt: string;
  correctOptionIds: string[];
  optionCounts: Record<string, number>;
  correctRate: number;
  averageResponseTimeSec: number;
}

export interface IWrongAnswerEntry {
  questionIndex: number;
  questionNumber: number;
  questionPrompt: string;
  playerToken: string;
  playerName: string;
  playerAvatar: string;
  selectedOptionId: string;
  selectedOptionText: string;
  selectedOptionColor?: string;
  correctOptionTexts: string[];
  timedOut: boolean;
}

export interface IGameReport extends Document {
  _id: mongoose.Types.ObjectId;
  sessionId: string;
  pin: string;
  quizId: mongoose.Types.ObjectId;
  hostId: mongoose.Types.ObjectId;
  quizTitle: string;
  totalPlayers: number;
  totalQuestions: number;
  startedAt: Date;
  endedAt: Date;
  players: IPlayerResult[];
  questionStats: IQuestionStat[];
  wrongAnswers: IWrongAnswerEntry[];
  createdAt: Date;
}

const PlayerResultSchema = new Schema<IPlayerResult>(
  {
    playerToken: { type: String, required: true },
    nickname: { type: String, required: true },
    avatar: { type: String, required: true },
    finalScore: { type: Number, required: true },
    correctCount: { type: Number, required: true },
    totalAnswered: { type: Number, required: true },
    bestStreak: { type: Number, required: true },
    rank: { type: Number, required: true },
  },
  { _id: false }
);

const QuestionStatSchema = new Schema<IQuestionStat>(
  {
    questionId: { type: String, required: true },
    prompt: { type: String, required: true },
    correctOptionIds: { type: [String], required: true },
    optionCounts: { type: Schema.Types.Mixed, default: {} },
    correctRate: { type: Number, required: true },
    averageResponseTimeSec: { type: Number, required: true },
  },
  { _id: false }
);

const WrongAnswerSchema = new Schema<IWrongAnswerEntry>(
  {
    questionIndex: { type: Number, required: true },
    questionNumber: { type: Number, required: true },
    questionPrompt: { type: String, required: true },
    playerToken: { type: String, required: true },
    playerName: { type: String, required: true },
    playerAvatar: { type: String, required: true },
    selectedOptionId: { type: String, default: '' },
    selectedOptionText: { type: String, required: true },
    selectedOptionColor: { type: String, required: false },
    correctOptionTexts: { type: [String], default: [] },
    timedOut: { type: Boolean, default: false },
  },
  { _id: false }
);

const GameReportSchema = new Schema<IGameReport>(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    pin: { type: String, required: true },
    quizId: { type: Schema.Types.ObjectId, ref: 'Quiz', required: true },
    hostId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    quizTitle: { type: String, required: true },
    totalPlayers: { type: Number, required: true },
    totalQuestions: { type: Number, required: true },
    startedAt: { type: Date, required: true },
    endedAt: { type: Date, required: true },
    players: { type: [PlayerResultSchema], default: [] },
    questionStats: { type: [QuestionStatSchema], default: [] },
    wrongAnswers: { type: [WrongAnswerSchema], default: [] },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

export const GameReport: Model<IGameReport> =
  mongoose.models.GameReport ||
  mongoose.model<IGameReport>('GameReport', GameReportSchema);
