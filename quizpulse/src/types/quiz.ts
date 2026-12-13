export type QuestionType = 'multiple_choice' | 'true_false';
export type QuestionTimeLimit = 10 | 20 | 30 | 60;
export type PointMultiplier = 1 | 2;
export type OptionColor = 'red' | 'blue' | 'yellow' | 'green';

export type GamePhase =
  | 'lobby'
  | 'countdown'
  | 'question'
  | 'reveal'
  | 'leaderboard'
  | 'podium';

export interface QuizOptionDTO {
  id: string;
  text: string;
  color: OptionColor;
  isCorrect: boolean;
}

export interface QuizQuestionDTO {
  id: string;
  type: QuestionType;
  prompt: string;
  timeLimit: QuestionTimeLimit;
  pointsMultiplier: PointMultiplier;
  options: QuizOptionDTO[];
  explanation?: string;
  imageUrl?: string;
  documentName?: string;
  documentExcerpt?: string;
  multiSelect?: boolean;
  generatedBy?: string;
}

export interface QuizDTO {
  _id: string;
  title: string;
  description: string;
  category: string;
  coverColor: string;
  themeId?: string;
  customThemeUrl?: string;
  isStarred?: boolean;
  questions: QuizQuestionDTO[];
  playCount: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface PublicPlayer {
  playerToken: string;
  nickname: string;
  avatar: string;
  score: number;
  previousScore: number;
  rank: number;
  streak: number;
  connected: boolean;
}

export interface QuestionClientPayload {
  index: number;
  totalQuestions: number;
  prompt: string;
  type: QuestionType;
  timeLimit: QuestionTimeLimit;
  effectiveTimeLimit?: number;
  pointsMultiplier: PointMultiplier;
  startedAtMs: number;
  endsAtMs?: number;
  remainingMs: number;
  isPaused?: boolean;
  imageUrl?: string;
  documentName?: string;
  documentExcerpt?: string;
  options: Array<{
    id: string;
    text: string;
    color: OptionColor;
  }>;
}

export interface QuestionRevealPayload {
  questionIndex: number;
  correctOptionIds: string[];
  optionCounts: Record<string, number>;
  totalAnswered: number;
  explanation?: string;
}

export interface PlayerFeedbackPayload {
  questionIndex: number;
  isCorrect: boolean;
  timedOut: boolean;
  pointsEarned: number;
  totalScore: number;
  streak: number;
  rank: number;
  totalPlayers: number;
  pointsBehindNext: number;
  nextPlayerName?: string;
}

export interface WrongAnswerEntry {
  questionIndex: number;
  questionNumber: number;
  questionPrompt: string;
  playerToken: string;
  playerName: string;
  playerAvatar: string;
  selectedOptionId: string;
  selectedOptionText: string;
  selectedOptionColor?: OptionColor;
  correctOptionTexts: string[];
  timedOut: boolean;
}

export interface HostSyncPayload {
  sessionId: string;
  pin: string;
  quizTitle: string;
  themeId?: string;
  customThemeUrl?: string;
  phase: GamePhase;
  players: PublicPlayer[];
  currentQuestionIndex: number;
  totalQuestions: number;
  answeredCount: number;
  question: QuestionClientPayload | null;
  reveal: QuestionRevealPayload | null;
  leaderboard: PublicPlayer[];
  wrongAnswers?: WrongAnswerEntry[];
  reportId?: string;
}

export interface PlayerSyncPayload {
  sessionId: string;
  pin: string;
  quizTitle: string;
  themeId?: string;
  customThemeUrl?: string;
  phase: GamePhase;
  player: PublicPlayer;
  totalPlayers: number;
  question: QuestionClientPayload | null;
  hasAnsweredCurrent: boolean;
  selectedOptionId?: string;
  feedback: PlayerFeedbackPayload | null;
}

export interface StageThemePreset {
  id: string;
  name: string;
  badge: string;
  gradient: string;
  accent: string;
}

export const STAGE_THEMES: StageThemePreset[] = [
  {
    id: 'royal-3d',
    name: 'Classroom Default',
    badge: 'Default Classroom',
    gradient: 'linear-gradient(135deg, #351C75 0%, #4A238F 55%, #1E3F35 100%)',
    accent: '#D89E00',
  },
  {
    id: 'classroom-3d',
    name: 'Royal Lecture Hall',
    badge: 'Classroom',
    gradient: 'linear-gradient(135deg, #3B137D 0%, #6A2BBF 55%, #8E44AD 100%)',
    accent: '#26890C',
  },
  {
    id: 'cyber-3d',
    name: 'Electric Studio',
    badge: 'Modern',
    gradient: 'linear-gradient(135deg, #071952 0%, #1368CE 55%, #00B4D8 100%)',
    accent: '#00F5D4',
  },
  {
    id: 'aurora-3d',
    name: 'Emerald Campus',
    badge: 'Calm',
    gradient: 'linear-gradient(135deg, #0B3B24 0%, #1B7D4F 50%, #1368CE 100%)',
    accent: '#FACC15',
  },
  {
    id: 'sunset-3d',
    name: 'Crimson Auditorium',
    badge: 'High Energy',
    gradient: 'linear-gradient(135deg, #7F1D1D 0%, #E21B3C 50%, #D89E00 100%)',
    accent: '#FFFFFF',
  },
];

export const AVATAR_OPTIONS = [
  '🦊',
  '🐼',
  '🦁',
  '🐸',
  '🐙',
  '🦄',
  '🐯',
  '🐨',
  '🐲',
  '🦉',
  '🐧',
  '🐝',
] as const;

export const OPTION_STYLE_MAP: Record<
  OptionColor,
  {
    bg: string;
    bgHover: string;
    border: string;
    label: string;
  }
> = {
  red: {
    bg: 'bg-[#E21B3C]',
    bgHover: 'hover:bg-[#c81634]',
    border: 'border-[#B0102A]',
    label: 'Triangle',
  },
  blue: {
    bg: 'bg-[#1368CE]',
    bgHover: 'hover:bg-[#1058b0]',
    border: 'border-[#0D4B96]',
    label: 'Diamond',
  },
  yellow: {
    bg: 'bg-[#D89E00]',
    bgHover: 'hover:bg-[#bd8a00]',
    border: 'border-[#A37700]',
    label: 'Circle',
  },
  green: {
    bg: 'bg-[#26890C]',
    bgHover: 'hover:bg-[#1f7209]',
    border: 'border-[#1A6107]',
    label: 'Square',
  },
};
