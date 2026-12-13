import { Server as SocketIOServer } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import { connectDB } from '../lib/mongodb';
import { Quiz, IQuestion } from '../models/Quiz';
import { ActiveSession } from '../models/ActiveSession';
import { GameReport, IPlayerResult, IQuestionStat } from '../models/GameReport';
import type {
  GamePhase,
  HostSyncPayload,
  PlayerFeedbackPayload,
  PlayerSyncPayload,
  PublicPlayer,
  QuestionClientPayload,
  QuestionRevealPayload,
  WrongAnswerEntry,
} from '../types/quiz';

interface PlayerAnswerRecord {
  optionId: string;
  isCorrect: boolean;
  pointsEarned: number;
  responseTimeSec: number;
}

interface InternalPlayer {
  playerToken: string;
  socketId: string | null;
  nickname: string;
  avatar: string;
  score: number;
  previousScore: number;
  streak: number;
  bestStreak: number;
  correctCount: number;
  totalAnswered: number;
  rank: number;
  connected: boolean;
  answers: Map<number, PlayerAnswerRecord>;
}

export interface GameRoom {
  sessionId: string;
  pin: string;
  quizId: string;
  hostId: string;
  hostSocketId: string | null;
  quizTitle: string;
  themeId?: string;
  customThemeUrl?: string;
  questions: IQuestion[];
  phase: GamePhase;
  currentQuestionIndex: number;
  questionStartedAtMs: number;
  questionEndsAtMs: number;
  effectiveTimeLimitSec: number;
  isPaused: boolean;
  pausedRemainingMs: number;
  startedAt: Date;
  players: Map<string, InternalPlayer>;
  lastReveal: QuestionRevealPayload | null;
  lastFeedbackByPlayer: Map<string, PlayerFeedbackPayload>;
  questionTimer: NodeJS.Timeout | null;
  countdownTimer: NodeJS.Timeout | null;
  wrongAnswers?: WrongAnswerEntry[];
  reportId?: string;
}

class GameManager {
  private roomsBySession = new Map<string, GameRoom>();
  private roomsByPin = new Map<string, GameRoom>();
  private io: SocketIOServer | null = null;

  public attachIO(io: SocketIOServer): void {
    this.io = io;
  }

  public getRoomByPin(pin: string): GameRoom | undefined {
    return this.roomsByPin.get(pin.trim());
  }

  public getRoomBySession(sessionId: string): GameRoom | undefined {
    return this.roomsBySession.get(sessionId);
  }

  public async ensureRoomBySession(sessionId: string): Promise<GameRoom | null> {
    const existing = this.roomsBySession.get(sessionId);
    if (existing) return existing;

    await connectDB();
    const sessionDoc = await ActiveSession.findOne({ sessionId }).lean();
    if (!sessionDoc) return null;

    const quizDoc = await Quiz.findById(sessionDoc.quizId).lean();
    if (!quizDoc) return null;

    const room: GameRoom = {
      sessionId: sessionDoc.sessionId,
      pin: sessionDoc.pin,
      quizId: sessionDoc.quizId.toString(),
      hostId: sessionDoc.hostId.toString(),
      hostSocketId: null,
      quizTitle: sessionDoc.quizTitle,
      themeId: quizDoc.themeId || 'royal-3d',
      customThemeUrl: quizDoc.customThemeUrl || undefined,
      questions: quizDoc.questions,
      phase: sessionDoc.phase === 'countdown' ? 'lobby' : sessionDoc.phase,
      currentQuestionIndex: sessionDoc.currentQuestionIndex,
      questionStartedAtMs: sessionDoc.questionStartedAt
        ? new Date(sessionDoc.questionStartedAt).getTime()
        : 0,
      questionEndsAtMs: 0,
      effectiveTimeLimitSec:
        quizDoc.questions[sessionDoc.currentQuestionIndex]?.timeLimit || 20,
      isPaused: false,
      pausedRemainingMs: 0,
      startedAt: sessionDoc.createdAt ? new Date(sessionDoc.createdAt) : new Date(),
      players: new Map(),
      lastReveal: null,
      lastFeedbackByPlayer: new Map(),
      questionTimer: null,
      countdownTimer: null,
    };

    for (const snap of sessionDoc.players) {
      room.players.set(snap.playerToken, {
        playerToken: snap.playerToken,
        socketId: null,
        nickname: snap.nickname,
        avatar: snap.avatar,
        score: snap.score,
        previousScore: snap.score,
        streak: snap.streak,
        bestStreak: snap.streak,
        correctCount: snap.correctCount,
        totalAnswered: 0,
        rank: 1,
        connected: false,
        answers: new Map(),
      });
    }

    this.recomputeRanks(room);
    this.roomsBySession.set(room.sessionId, room);
    this.roomsByPin.set(room.pin, room);
    return room;
  }

  public async ensureRoomByPin(pin: string): Promise<GameRoom | null> {
    const normalizedPin = pin.trim();
    const existing = this.roomsByPin.get(normalizedPin);
    if (existing) return existing;

    await connectDB();
    const sessionDoc = await ActiveSession.findOne({ pin: normalizedPin }).lean();
    if (!sessionDoc) return null;
    return this.ensureRoomBySession(sessionDoc.sessionId);
  }

  public joinOrReconnectPlayer(
    room: GameRoom,
    socketId: string,
    opts: { nickname?: string; avatar?: string; playerToken?: string }
  ): { player?: InternalPlayer; error?: string; reconnected: boolean } {
    // 1. Reconnection by playerToken
    if (opts.playerToken) {
      const existing = room.players.get(opts.playerToken);
      if (existing) {
        existing.socketId = socketId;
        existing.connected = true;
        return { player: existing, reconnected: true };
      }
    }

    // 2. New player joining
    if (room.phase !== 'lobby') {
      return {
        error: 'This game has already started. Reconnect with your original browser if you dropped.',
        reconnected: false,
      };
    }

    const cleanNick = (opts.nickname || '').trim().slice(0, 20);
    if (cleanNick.length < 1) {
      return { error: 'Please enter a nickname.', reconnected: false };
    }

    const nickTaken = Array.from(room.players.values()).some(
      (p) => p.nickname.toLowerCase() === cleanNick.toLowerCase()
    );
    if (nickTaken) {
      return {
        error: 'That nickname is already taken in this game. Try another!',
        reconnected: false,
      };
    }

    const token = uuidv4();
    const newPlayer: InternalPlayer = {
      playerToken: token,
      socketId,
      nickname: cleanNick,
      avatar: opts.avatar || '🦊',
      score: 0,
      previousScore: 0,
      streak: 0,
      bestStreak: 0,
      correctCount: 0,
      totalAnswered: 0,
      rank: room.players.size + 1,
      connected: true,
      answers: new Map(),
    };

    room.players.set(token, newPlayer);
    this.recomputeRanks(room);
    void this.persistSessionSnapshot(room);

    return { player: newPlayer, reconnected: false };
  }

  public kickPlayer(room: GameRoom, playerToken: string): string | null {
    const target = room.players.get(playerToken);
    if (!target) return null;
    const sockId = target.socketId;
    room.players.delete(playerToken);
    this.recomputeRanks(room);
    void this.persistSessionSnapshot(room);
    return sockId;
  }

  public markSocketDisconnected(socketId: string): GameRoom | null {
    for (const room of Array.from(this.roomsBySession.values())) {
      if (room.hostSocketId === socketId) {
        room.hostSocketId = null;
      }
      for (const player of Array.from(room.players.values())) {
        if (player.socketId === socketId) {
          player.connected = false;
          player.socketId = null;
          return room;
        }
      }
    }
    return null;
  }

  public startGame(room: GameRoom): { ok: boolean; error?: string } {
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Game already started.' };
    }
    if (room.questions.length === 0) {
      return { ok: false, error: 'Quiz has no questions.' };
    }

    room.startedAt = new Date();
    room.currentQuestionIndex = 0;
    this.io?.to(`room:${room.pin}`).emit('sound_cue', {
      type: 'quiz_started',
      key: `start:${room.sessionId}`,
    });
    this.beginQuestionCountdown(room);
    return { ok: true };
  }

  public beginQuestionCountdown(room: GameRoom): void {
    this.clearTimers(room);
    room.phase = 'countdown';
    room.lastReveal = null;

    const q = room.questions[room.currentQuestionIndex];
    this.io?.to(`room:${room.pin}`).emit('question_countdown', {
      questionIndex: room.currentQuestionIndex,
      totalQuestions: room.questions.length,
      questionType: q.type,
      pointsMultiplier: q.pointsMultiplier,
      countdownSeconds: 3,
    });

    void this.persistSessionSnapshot(room);

    room.countdownTimer = setTimeout(() => {
      this.startQuestion(room);
    }, 3000);
  }

  private startQuestion(room: GameRoom): void {
    this.clearTimers(room);
    const question = room.questions[room.currentQuestionIndex];
    if (!question) {
      void this.finishGame(room);
      return;
    }

    // Snapshot previous scores before this round
    for (const p of Array.from(room.players.values())) {
      p.previousScore = p.score;
    }

    room.phase = 'question';
    room.isPaused = false;
    room.pausedRemainingMs = 0;
    room.effectiveTimeLimitSec = question.timeLimit;
    room.questionStartedAtMs = Date.now();
    room.questionEndsAtMs = room.questionStartedAtMs + question.timeLimit * 1000;

    const payload = this.buildQuestionClientPayload(room);
    this.io?.to(`room:${room.pin}`).emit('question_started', payload);
    this.io?.to(`room:${room.pin}`).emit('sound_cue', {
      type: 'new_question',
      key: `q:${room.currentQuestionIndex}`,
    });
    void this.persistSessionSnapshot(room);

    room.questionTimer = setTimeout(() => {
      this.endQuestion(room);
    }, question.timeLimit * 1000);
  }

  public togglePauseTimer(room: GameRoom): void {
    if (room.phase !== 'question') return;
    if (!room.isPaused) {
      room.pausedRemainingMs = Math.max(1000, room.questionEndsAtMs - Date.now());
      room.isPaused = true;
      this.clearTimers(room);
      this.io?.to(`room:${room.pin}`).emit('timer_update', {
        isPaused: true,
        remainingMs: room.pausedRemainingMs,
        endsAtMs: 0,
        startedAtMs: room.questionStartedAtMs,
        effectiveTimeLimit: room.effectiveTimeLimitSec,
      });
    } else {
      room.isPaused = false;
      const rem = Math.max(1000, room.pausedRemainingMs);
      room.questionEndsAtMs = Date.now() + rem;
      room.questionStartedAtMs =
        room.questionEndsAtMs - room.effectiveTimeLimitSec * 1000;
      this.clearTimers(room);
      room.questionTimer = setTimeout(() => {
        this.endQuestion(room);
      }, rem);
      this.io?.to(`room:${room.pin}`).emit('timer_update', {
        isPaused: false,
        remainingMs: rem,
        endsAtMs: room.questionEndsAtMs,
        startedAtMs: room.questionStartedAtMs,
        effectiveTimeLimit: room.effectiveTimeLimitSec,
      });
    }
  }

  public addQuestionTime(room: GameRoom, extraSeconds: number): void {
    if (room.phase !== 'question') return;
    const safeExtra = Math.min(60, Math.max(5, Math.round(extraSeconds || 10)));
    room.effectiveTimeLimitSec += safeExtra;

    if (room.isPaused) {
      room.pausedRemainingMs += safeExtra * 1000;
      this.io?.to(`room:${room.pin}`).emit('timer_update', {
        isPaused: true,
        remainingMs: room.pausedRemainingMs,
        endsAtMs: 0,
        startedAtMs: room.questionStartedAtMs,
        effectiveTimeLimit: room.effectiveTimeLimitSec,
      });
    } else {
      const nextRemMs = Math.max(
        1000,
        room.questionEndsAtMs - Date.now() + safeExtra * 1000
      );
      room.questionEndsAtMs = Date.now() + nextRemMs;
      room.questionStartedAtMs =
        room.questionEndsAtMs - room.effectiveTimeLimitSec * 1000;
      this.clearTimers(room);
      room.questionTimer = setTimeout(() => {
        this.endQuestion(room);
      }, nextRemMs);
      this.io?.to(`room:${room.pin}`).emit('timer_update', {
        isPaused: false,
        remainingMs: nextRemMs,
        endsAtMs: room.questionEndsAtMs,
        startedAtMs: room.questionStartedAtMs,
        effectiveTimeLimit: room.effectiveTimeLimitSec,
      });
    }
  }

  public submitAnswer(
    room: GameRoom,
    playerToken: string,
    questionIndex: number,
    optionId: string
  ): { ok: boolean; error?: string } {
    if (room.phase !== 'question') {
      return { ok: false, error: 'Answers are closed for this question.' };
    }
    if (questionIndex !== room.currentQuestionIndex) {
      return { ok: false, error: 'Question index mismatch.' };
    }

    const player = room.players.get(playerToken);
    if (!player) {
      return { ok: false, error: 'Player not found in room.' };
    }
    if (player.answers.has(questionIndex)) {
      return { ok: false, error: 'Answer already submitted.' };
    }

    const question = room.questions[questionIndex];
    const selectedOption = question.options.find((o) => o.id === optionId);
    if (!selectedOption) {
      return { ok: false, error: 'Invalid option selected.' };
    }

    const nowMs = Date.now();
    const totalTimeSec = Math.max(
      1,
      room.effectiveTimeLimitSec || question.timeLimit
    );
    const remainingMs = room.isPaused
      ? room.pausedRemainingMs
      : room.questionEndsAtMs > 0
      ? Math.max(0, room.questionEndsAtMs - nowMs)
      : Math.max(0, totalTimeSec * 1000 - (nowMs - room.questionStartedAtMs));
    const responseTimeSec = Math.min(
      totalTimeSec,
      Math.max(0, totalTimeSec - remainingMs / 1000)
    );

    const isCorrect = selectedOption.isCorrect;
    const basePoints = 1000 * question.pointsMultiplier;
    const pointsEarned = isCorrect
      ? Math.max(100, Math.round(basePoints * (1 - responseTimeSec / totalTimeSec / 2)))
      : 0;

    player.totalAnswered += 1;
    if (isCorrect) {
      player.score += pointsEarned;
      player.streak += 1;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      player.correctCount += 1;
    } else {
      player.streak = 0;
    }

    player.answers.set(questionIndex, {
      optionId,
      isCorrect,
      pointsEarned,
      responseTimeSec,
    });

    const answeredCount = this.countAnsweredForCurrentQuestion(room);
    const totalPlayers = room.players.size;

    if (room.hostSocketId) {
      this.io?.to(room.hostSocketId).emit('answer_count_update', {
        answeredCount,
        totalPlayers,
      });
    }

    // If every connected player has answered, end the question promptly
    const connectedPlayers = Array.from(room.players.values()).filter((p) => p.connected);
    if (
      connectedPlayers.length > 0 &&
      connectedPlayers.every((p) => p.answers.has(questionIndex))
    ) {
      this.clearTimers(room);
      setTimeout(() => {
        if (room.phase === 'question' && room.currentQuestionIndex === questionIndex) {
          this.endQuestion(room);
        }
      }, 350);
    }

    return { ok: true };
  }

  public endQuestion(room: GameRoom): void {
    if (room.phase !== 'question') return;
    this.clearTimers(room);

    room.phase = 'reveal';
    const qIdx = room.currentQuestionIndex;
    const question = room.questions[qIdx];

    const optionCounts: Record<string, number> = {};
    for (const opt of question.options) {
      optionCounts[opt.id] = 0;
    }

    let totalAnswered = 0;
    for (const player of Array.from(room.players.values())) {
      const ans = player.answers.get(qIdx);
      if (ans) {
        totalAnswered += 1;
        optionCounts[ans.optionId] = (optionCounts[ans.optionId] || 0) + 1;
      } else {
        // Timed out -> reset streak
        player.streak = 0;
      }
    }

    this.recomputeRanks(room);
    const ranked = this.getRankedPlayers(room);

    const revealPayload: QuestionRevealPayload = {
      questionIndex: qIdx,
      correctOptionIds: question.options.filter((o) => o.isCorrect).map((o) => o.id),
      optionCounts,
      totalAnswered,
      explanation: question.explanation || undefined,
    };
    room.lastReveal = revealPayload;

    // Emit host reveal
    if (room.hostSocketId) {
      this.io?.to(room.hostSocketId).emit('time_up', {
        reveal: revealPayload,
        leaderboard: ranked.slice(0, 5),
      });
      this.io?.to(room.hostSocketId).emit('sound_cue', {
        type: 'time_up',
        key: `timeup:${qIdx}`,
      });
    }

    // Emit personalized feedback to each player
    for (let i = 0; i < ranked.length; i++) {
      const pub = ranked[i];
      const internal = room.players.get(pub.playerToken);
      if (!internal) continue;

      const ans = internal.answers.get(qIdx);
      const nextAbove = i > 0 ? ranked[i - 1] : undefined;
      const feedback: PlayerFeedbackPayload = {
        questionIndex: qIdx,
        isCorrect: ans ? ans.isCorrect : false,
        timedOut: !ans,
        pointsEarned: ans ? ans.pointsEarned : 0,
        totalScore: internal.score,
        streak: internal.streak,
        rank: pub.rank,
        totalPlayers: ranked.length,
        pointsBehindNext: nextAbove ? Math.max(0, nextAbove.score - internal.score) : 0,
        nextPlayerName: nextAbove?.nickname,
      };

      room.lastFeedbackByPlayer.set(internal.playerToken, feedback);

      if (internal.socketId) {
        this.io?.to(internal.socketId).emit('time_up', {
          feedback,
          reveal: revealPayload,
        });
      }
    }

    void this.persistSessionSnapshot(room);
  }

  public showLeaderboard(room: GameRoom): void {
    if (room.phase === 'reveal') {
      room.phase = 'leaderboard';
      const ranked = this.getRankedPlayers(room);
      this.io?.to(`room:${room.pin}`).emit('leaderboard_update', {
        leaderboard: ranked.slice(0, 5),
        questionIndex: room.currentQuestionIndex,
        totalQuestions: room.questions.length,
      });
      this.io?.to(`room:${room.pin}`).emit('sound_cue', {
        type: 'leaderboard',
        key: `lb:${room.currentQuestionIndex}`,
      });
      void this.persistSessionSnapshot(room);
    }
  }

  public async advanceHostFlow(room: GameRoom): Promise<void> {
    if (room.phase === 'question') {
      this.endQuestion(room);
      return;
    }

    const isLastQuestion = room.currentQuestionIndex >= room.questions.length - 1;

    if (room.phase === 'reveal') {
      if (isLastQuestion) {
        await this.finishGame(room);
      } else {
        room.phase = 'leaderboard';
        const ranked = this.getRankedPlayers(room);
        this.io?.to(`room:${room.pin}`).emit('leaderboard_update', {
          leaderboard: ranked.slice(0, 5),
          questionIndex: room.currentQuestionIndex,
          totalQuestions: room.questions.length,
        });
        this.io?.to(`room:${room.pin}`).emit('sound_cue', {
          type: 'leaderboard',
          key: `lb:${room.currentQuestionIndex}`,
        });
        void this.persistSessionSnapshot(room);
      }
      return;
    }

    if (room.phase === 'leaderboard') {
      if (isLastQuestion) {
        await this.finishGame(room);
      } else {
        room.currentQuestionIndex += 1;
        this.beginQuestionCountdown(room);
      }
    }
  }

  public async finishGame(room: GameRoom): Promise<void> {
    this.clearTimers(room);
    if (room.phase === 'podium') return;

    room.phase = 'podium';
    this.recomputeRanks(room);
    const ranked = this.getRankedPlayers(room);
    const wrongAnswers = this.getWrongAnswers(room);
    room.wrongAnswers = wrongAnswers;

    let savedReportId: string | undefined = room.reportId;

    try {
      await connectDB();

      const playerResults: IPlayerResult[] = ranked.map((pub) => {
        const internal = room.players.get(pub.playerToken)!;
        return {
          playerToken: pub.playerToken,
          nickname: pub.nickname,
          avatar: pub.avatar,
          finalScore: pub.score,
          correctCount: internal.correctCount,
          totalAnswered: internal.totalAnswered,
          bestStreak: internal.bestStreak,
          rank: pub.rank,
        };
      });

      const questionStats: IQuestionStat[] = room.questions.map((q, qIdx) => {
        const optionCounts: Record<string, number> = {};
        for (const opt of q.options) optionCounts[opt.id] = 0;

        let answered = 0;
        let correct = 0;
        let totalTime = 0;

        for (const player of Array.from(room.players.values())) {
          const ans = player.answers.get(qIdx);
          if (ans) {
            answered += 1;
            totalTime += ans.responseTimeSec;
            optionCounts[ans.optionId] = (optionCounts[ans.optionId] || 0) + 1;
            if (ans.isCorrect) correct += 1;
          }
        }

        return {
          questionId: q.id,
          prompt: q.prompt,
          correctOptionIds: q.options.filter((o) => o.isCorrect).map((o) => o.id),
          optionCounts,
          correctRate: answered > 0 ? Math.round((correct / answered) * 100) : 0,
          averageResponseTimeSec:
            answered > 0 ? Number((totalTime / answered).toFixed(2)) : 0,
        };
      });

      const report = await GameReport.findOneAndUpdate(
        { sessionId: room.sessionId },
        {
          $setOnInsert: {
            sessionId: room.sessionId,
            pin: room.pin,
            quizId: room.quizId,
            hostId: room.hostId,
            quizTitle: room.quizTitle,
            totalPlayers: ranked.length,
            totalQuestions: room.questions.length,
            startedAt: room.startedAt,
            endedAt: new Date(),
            players: playerResults,
            questionStats,
            wrongAnswers,
          },
        },
        { upsert: true, new: true }
      );

      savedReportId = report._id.toString();
      room.reportId = savedReportId;

      await ActiveSession.deleteOne({ sessionId: room.sessionId });
    } catch (err) {
      console.error('Failed to persist GameReport:', err);
    }

    this.io?.to(`room:${room.pin}`).emit('game_over', {
      podium: ranked.slice(0, 3),
      leaderboard: ranked,
      wrongAnswers,
      reportId: savedReportId,
    });
    this.io?.to(`room:${room.pin}`).emit('sound_cue', {
      type: 'winner',
      key: `winner:${room.sessionId}`,
    });
  }

  public getWrongAnswers(room: GameRoom): WrongAnswerEntry[] {
    const wrongEntries: WrongAnswerEntry[] = [];
    const playersList = Array.from(room.players.values());

    room.questions.forEach((q, qIdx) => {
      const correctTexts = q.options
        .filter((o) => o.isCorrect)
        .map((o) => o.text);

      for (const player of playersList) {
        const ans = player.answers.get(qIdx);
        if (ans && !ans.isCorrect) {
          const selectedOpt = q.options.find((o) => o.id === ans.optionId);
          wrongEntries.push({
            questionIndex: qIdx,
            questionNumber: qIdx + 1,
            questionPrompt: q.prompt,
            playerToken: player.playerToken,
            playerName: player.nickname,
            playerAvatar: player.avatar,
            selectedOptionId: ans.optionId,
            selectedOptionText: selectedOpt?.text || 'Wrong option',
            selectedOptionColor: selectedOpt?.color,
            correctOptionTexts: correctTexts,
            timedOut: false,
          });
        } else if (!ans && qIdx <= room.currentQuestionIndex) {
          wrongEntries.push({
            questionIndex: qIdx,
            questionNumber: qIdx + 1,
            questionPrompt: q.prompt,
            playerToken: player.playerToken,
            playerName: player.nickname,
            playerAvatar: player.avatar,
            selectedOptionId: '',
            selectedOptionText: 'No answer (Timed out)',
            correctOptionTexts: correctTexts,
            timedOut: true,
          });
        }
      }
    });

    return wrongEntries.sort(
      (a, b) =>
        a.questionNumber - b.questionNumber ||
        Number(a.timedOut) - Number(b.timedOut) ||
        a.playerName.localeCompare(b.playerName)
    );
  }

  public buildHostSyncPayload(room: GameRoom): HostSyncPayload {
    this.recomputeRanks(room);
    const ranked = this.getRankedPlayers(room);
    return {
      sessionId: room.sessionId,
      pin: room.pin,
      quizTitle: room.quizTitle,
      themeId: room.themeId,
      customThemeUrl: room.customThemeUrl,
      phase: room.phase,
      players: ranked,
      currentQuestionIndex: room.currentQuestionIndex,
      totalQuestions: room.questions.length,
      answeredCount: this.countAnsweredForCurrentQuestion(room),
      question:
        room.phase === 'question' || room.phase === 'reveal'
          ? this.buildQuestionClientPayload(room)
          : null,
      reveal: room.phase === 'reveal' ? room.lastReveal : null,
      leaderboard: ranked.slice(0, 5),
      wrongAnswers:
        room.phase === 'podium'
          ? room.wrongAnswers || this.getWrongAnswers(room)
          : undefined,
      reportId: room.reportId,
    };
  }

  public buildPlayerSyncPayload(
    room: GameRoom,
    player: InternalPlayer
  ): PlayerSyncPayload {
    this.recomputeRanks(room);
    const currentAns = player.answers.get(room.currentQuestionIndex);
    return {
      sessionId: room.sessionId,
      pin: room.pin,
      quizTitle: room.quizTitle,
      themeId: room.themeId,
      customThemeUrl: room.customThemeUrl,
      phase: room.phase,
      player: this.toPublicPlayer(player),
      totalPlayers: room.players.size,
      question:
        room.phase === 'question' ? this.buildQuestionClientPayload(room) : null,
      hasAnsweredCurrent: Boolean(currentAns),
      selectedOptionId: currentAns?.optionId,
      feedback: room.lastFeedbackByPlayer.get(player.playerToken) || null,
    };
  }

  public getRankedPlayers(room: GameRoom): PublicPlayer[] {
    return Array.from(room.players.values())
      .sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname))
      .map((p) => this.toPublicPlayer(p));
  }

  private toPublicPlayer(p: InternalPlayer): PublicPlayer {
    return {
      playerToken: p.playerToken,
      nickname: p.nickname,
      avatar: p.avatar,
      score: p.score,
      previousScore: p.previousScore,
      rank: p.rank,
      streak: p.streak,
      connected: p.connected,
    };
  }

  private recomputeRanks(room: GameRoom): void {
    const sorted = Array.from(room.players.values()).sort(
      (a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname)
    );
    sorted.forEach((p, index) => {
      p.rank = index + 1;
    });
  }

  private countAnsweredForCurrentQuestion(room: GameRoom): number {
    if (room.currentQuestionIndex < 0) return 0;
    let count = 0;
    for (const p of Array.from(room.players.values())) {
      if (p.answers.has(room.currentQuestionIndex)) count += 1;
    }
    return count;
  }

  private buildQuestionClientPayload(room: GameRoom): QuestionClientPayload | null {
    const q = room.questions[room.currentQuestionIndex];
    if (!q) return null;
    const totalSec = room.effectiveTimeLimitSec || q.timeLimit;
    const remainingMs = room.isPaused
      ? Math.max(0, room.pausedRemainingMs)
      : room.questionEndsAtMs > 0
      ? Math.max(0, room.questionEndsAtMs - Date.now())
      : Math.max(0, totalSec * 1000 - Math.max(0, Date.now() - room.questionStartedAtMs));

    return {
      index: room.currentQuestionIndex,
      totalQuestions: room.questions.length,
      prompt: q.prompt,
      type: q.type,
      timeLimit: q.timeLimit,
      effectiveTimeLimit: totalSec,
      pointsMultiplier: q.pointsMultiplier,
      startedAtMs: room.questionStartedAtMs,
      endsAtMs: room.isPaused ? 0 : room.questionEndsAtMs,
      remainingMs,
      isPaused: room.isPaused,
      imageUrl: q.imageUrl || undefined,
      documentName: q.documentName || undefined,
      documentExcerpt: q.documentExcerpt || undefined,
      options: q.options.map((o) => ({
        id: o.id,
        text: o.text,
        color: o.color,
      })),
    };
  }

  private clearTimers(room: GameRoom): void {
    if (room.questionTimer) {
      clearTimeout(room.questionTimer);
      room.questionTimer = null;
    }
    if (room.countdownTimer) {
      clearTimeout(room.countdownTimer);
      room.countdownTimer = null;
    }
  }

  private async persistSessionSnapshot(room: GameRoom): Promise<void> {
    try {
      await connectDB();
      await ActiveSession.updateOne(
        { sessionId: room.sessionId },
        {
          $set: {
            phase: room.phase,
            currentQuestionIndex: room.currentQuestionIndex,
            questionStartedAt: room.questionStartedAtMs
              ? new Date(room.questionStartedAtMs)
              : undefined,
            players: Array.from(room.players.values()).map((p) => ({
              playerToken: p.playerToken,
              nickname: p.nickname,
              avatar: p.avatar,
              score: p.score,
              streak: p.streak,
              correctCount: p.correctCount,
              connected: p.connected,
            })),
          },
        }
      );
    } catch (err) {
      console.error('Snapshot persist warning:', err);
    }
  }
}

export const gameManager = new GameManager();
