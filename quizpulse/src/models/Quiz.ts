import mongoose, { Schema, Document, Model } from 'mongoose';

export type QuestionType = 'multiple_choice' | 'true_false';
export type QuestionTimeLimit = 10 | 20 | 30 | 60;
export type PointMultiplier = 1 | 2;
export type OptionColor = 'red' | 'blue' | 'yellow' | 'green';

export interface IQuestionOption {
  id: string;
  text: string;
  color: OptionColor;
  isCorrect: boolean;
}

export interface IQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  timeLimit: QuestionTimeLimit;
  pointsMultiplier: PointMultiplier;
  options: IQuestionOption[];
  explanation?: string;
  imageUrl?: string;
  documentName?: string;
  documentExcerpt?: string;
  multiSelect?: boolean;
  generatedBy?: string;
}

export interface IQuiz extends Document {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  hostId?: mongoose.Types.ObjectId;
  title: string;
  description: string;
  category: string;
  coverColor: string;
  themeId?: string;
  customThemeUrl?: string;
  isStarred?: boolean;
  questions: IQuestion[];
  playCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const OptionSchema = new Schema<IQuestionOption>(
  {
    id: { type: String, required: true },
    text: { type: String, required: true, trim: true, maxlength: 220 },
    color: {
      type: String,
      enum: ['red', 'blue', 'yellow', 'green'],
      required: true,
    },
    isCorrect: { type: Boolean, required: true, default: false },
  },
  { _id: false }
);

const QuestionSchema = new Schema<IQuestion>(
  {
    id: { type: String, required: true },
    type: {
      type: String,
      enum: ['multiple_choice', 'true_false'],
      default: 'multiple_choice',
    },
    prompt: { type: String, required: true, trim: true, maxlength: 400 },
    timeLimit: {
      type: Number,
      enum: [10, 20, 30, 60],
      default: 20,
    },
    pointsMultiplier: {
      type: Number,
      enum: [1, 2],
      default: 1,
    },
    options: {
      type: [OptionSchema],
      validate: {
        validator: (opts: IQuestionOption[]) =>
          opts.length >= 2 && opts.length <= 4 && opts.some((o) => o.isCorrect),
        message: 'Each question needs 2-4 options and at least one correct answer.',
      },
    },
    explanation: { type: String, trim: true, maxlength: 600, default: '' },
    imageUrl: { type: String, trim: true, maxlength: 750000, default: '' },
    documentName: { type: String, trim: true, maxlength: 200, default: '' },
    documentExcerpt: { type: String, trim: true, maxlength: 4000, default: '' },
    multiSelect: { type: Boolean, default: false },
    generatedBy: { type: String, trim: true, maxlength: 60, default: '' },
  },
  { _id: false }
);

const QuizSchema = new Schema<IQuiz>(
  {
    ownerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    hostId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
    category: {
      type: String,
      trim: true,
      default: 'General',
    },
    coverColor: {
      type: String,
      default: '#46178F',
    },
    themeId: {
      type: String,
      default: 'royal-3d',
    },
    customThemeUrl: {
      type: String,
      trim: true,
      maxlength: 850000,
      default: '',
    },
    isStarred: {
      type: Boolean,
      default: false,
    },
    questions: {
      type: [QuestionSchema],
      validate: {
        validator: (qs: IQuestion[]) => qs.length >= 1 && qs.length <= 1000,
        message: 'A quiz must contain between 1 and 1,000 questions.',
      },
    },
    playCount: {
      type: Number,
      default: 0,
    },
  },
  {
    timestamps: true,
  }
);

export const Quiz: Model<IQuiz> =
  mongoose.models.Quiz || mongoose.model<IQuiz>('Quiz', QuizSchema);
