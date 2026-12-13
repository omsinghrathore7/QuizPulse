'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import {
  Users,
  Play,
  Copy,
  Check,
  SkipForward,
  ArrowRight,
  X,
  Loader2,
  Zap,
  LayoutDashboard,
  FlagOff,
  Trophy,
  Pause,
  Clock,
} from 'lucide-react';
import { getSocket } from '@/lib/socket-client';
import { soundEngine, type SoundCueType } from '@/lib/soundEngine';
import { ShapeIcon } from '@/components/ShapeIcon';
import { LobbyMusicToggle } from '@/components/LobbyMusicToggle';
import { SoundControls } from '@/components/SoundControls';
import { QuestionBarChart } from '@/components/QuestionBarChart';
import { LeaderboardView } from '@/components/LeaderboardView';
import { PodiumView } from '@/components/PodiumView';
import { StageBackground3D } from '@/components/StageBackground3D';
import {
  OPTION_STYLE_MAP,
  type GamePhase,
  type HostSyncPayload,
  type PublicPlayer,
  type QuestionClientPayload,
  type QuestionRevealPayload,
  type WrongAnswerEntry,
} from '@/types/quiz';

export default function HostLivePage() {
  const params = useParams<{ sessionId: string }>();
  const router = useRouter();
  const sessionId = params.sessionId;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pin, setPin] = useState('');
  const [quizTitle, setQuizTitle] = useState('');
  const [themeId, setThemeId] = useState('royal-3d');
  const [customThemeUrl, setCustomThemeUrl] = useState<string | undefined>();
  const [phase, setPhase] = useState<GamePhase>('lobby');
  const [players, setPlayers] = useState<PublicPlayer[]>([]);
  const [question, setQuestion] = useState<QuestionClientPayload | null>(null);
  const [reveal, setReveal] = useState<QuestionRevealPayload | null>(null);
  const [leaderboard, setLeaderboard] = useState<PublicPlayer[]>([]);
  const [podium, setPodium] = useState<PublicPlayer[]>([]);
  const [wrongAnswers, setWrongAnswers] = useState<WrongAnswerEntry[]>([]);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [countdownNum, setCountdownNum] = useState(3);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [timerPaused, setTimerPaused] = useState(false);
  const [copied, setCopied] = useState(false);
  const [joinOrigin, setJoinOrigin] = useState('');
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const lastTickSecRef = React.useRef<number>(-1);

  useEffect(() => {
    setJoinOrigin(window.location.origin);
    let cancelled = false;
    let activeSocket: ReturnType<typeof getSocket> | null = null;

    function applySync(sync: HostSyncPayload) {
      setPin(sync.pin);
      setQuizTitle(sync.quizTitle);
      if (sync.themeId) setThemeId(sync.themeId);
      setCustomThemeUrl(sync.customThemeUrl);
      setPhase(sync.phase);
      setPlayers(sync.players);
      setQuestion(sync.question);
      setReveal(sync.reveal);
      setLeaderboard(sync.leaderboard);
      setAnsweredCount(sync.answeredCount);
      if (sync.phase === 'podium') {
        setPodium(sync.players.slice(0, 3));
        setWrongAnswers(sync.wrongAnswers || []);
      }
      if (sync.question && sync.phase === 'question') {
        setTimerPaused(Boolean(sync.question.isPaused));
        setSecondsLeft(Math.ceil(sync.question.remainingMs / 1000));
      } else {
        setTimerPaused(false);
      }
      setLoading(false);
    }

    const onHostSync = (sync: HostSyncPayload) => applySync(sync);
    const onLobbyUpdate = (data: { players: PublicPlayer[] }) => {
      setPlayers(data.players);
    };
    const onCountdown = (data: { countdownSeconds: number }) => {
      setPhase('countdown');
      setCountdownNum(data.countdownSeconds || 3);
      setReveal(null);
      setAnsweredCount(0);
      setTimerPaused(false);
    };
    const onQuestionStarted = (q: QuestionClientPayload) => {
      setPhase('question');
      setQuestion(q);
      setReveal(null);
      setAnsweredCount(0);
      setTimerPaused(Boolean(q.isPaused));
      setSecondsLeft(q.effectiveTimeLimit || q.timeLimit);
    };
    const onTimerUpdate = (data: {
      isPaused: boolean;
      remainingMs: number;
      endsAtMs: number;
      startedAtMs: number;
      effectiveTimeLimit: number;
    }) => {
      setTimerPaused(data.isPaused);
      setSecondsLeft(Math.max(0, Math.ceil(data.remainingMs / 1000)));
      setQuestion((prev) =>
        prev
          ? {
              ...prev,
              isPaused: data.isPaused,
              remainingMs: data.remainingMs,
              endsAtMs: data.endsAtMs,
              startedAtMs: data.startedAtMs,
              effectiveTimeLimit: data.effectiveTimeLimit,
            }
          : prev
      );
    };
    const onAnswerCount = (data: { answeredCount: number }) => {
      setAnsweredCount(data.answeredCount);
    };
    const onTimeUp = (data: {
      reveal: QuestionRevealPayload;
      leaderboard: PublicPlayer[];
    }) => {
      setPhase('reveal');
      setReveal(data.reveal);
      setTimerPaused(false);
      if (data.leaderboard) setLeaderboard(data.leaderboard);
      setSecondsLeft(0);
    };
    const onLeaderboardUpdate = (data: { leaderboard: PublicPlayer[] }) => {
      setPhase('leaderboard');
      setLeaderboard(data.leaderboard);
    };
    const onGameOver = (data: {
      podium: PublicPlayer[];
      leaderboard: PublicPlayer[];
      wrongAnswers?: WrongAnswerEntry[];
    }) => {
      setPhase('podium');
      setPodium(data.podium);
      setPlayers(data.leaderboard);
      setWrongAnswers(data.wrongAnswers || []);
    };

    async function connectHost() {
      let authToken = '';
      try {
        const tokRes = await fetch('/api/auth/socket-token', {
          cache: 'no-store',
          credentials: 'include',
        });
        if (tokRes.status === 401) {
          if (!cancelled) {
            router.replace(`/login?next=${encodeURIComponent(`/host/${sessionId}`)}`);
          }
          return;
        }
        if (tokRes.ok) {
          const tokData = await tokRes.json();
          authToken = tokData.token || '';
        }
      } catch {
        // Proceed with cookie handshake fallback
      }

      if (cancelled) return;

      const socket = getSocket(true);
      activeSocket = socket;

      const emitHostJoin = () => {
        socket.emit(
          'host_join',
          { sessionId, authToken },
          (res: { ok: boolean; error?: string; data?: HostSyncPayload }) => {
            if (cancelled) return;
            if (!res.ok) {
              setError(res.error || 'Unable to connect to session.');
              setLoading(false);
              if (res.error?.toLowerCase().includes('authentication')) {
                router.replace(
                  `/login?next=${encodeURIComponent(`/host/${sessionId}`)}`
                );
              }
              return;
            }
            if (res.data) applySync(res.data);
          }
        );
      };

      socket.on('host_sync', onHostSync);
      socket.on('lobby_update', onLobbyUpdate);
      socket.on('question_countdown', onCountdown);
      socket.on('question_started', onQuestionStarted);
      socket.on('timer_update', onTimerUpdate);
      socket.on('answer_count_update', onAnswerCount);
      socket.on('time_up', onTimeUp);
      socket.on('leaderboard_update', onLeaderboardUpdate);
      socket.on('game_over', onGameOver);
      const onSoundCue = (data: { type: SoundCueType; key?: string }) => {
        soundEngine.playCue(data.type, data.key);
      };
      socket.on('sound_cue', onSoundCue);
      socket.on('connect', emitHostJoin);

      soundEngine.bindAutoUnlock();
      emitHostJoin();
    }

    void connectHost();

    return () => {
      cancelled = true;
      if (activeSocket) {
        activeSocket.off('host_sync', onHostSync);
        activeSocket.off('lobby_update', onLobbyUpdate);
        activeSocket.off('question_countdown', onCountdown);
        activeSocket.off('question_started', onQuestionStarted);
        activeSocket.off('timer_update', onTimerUpdate);
        activeSocket.off('answer_count_update', onAnswerCount);
        activeSocket.off('time_up', onTimeUp);
        activeSocket.off('leaderboard_update', onLeaderboardUpdate);
        activeSocket.off('game_over', onGameOver);
        activeSocket.off('sound_cue');
      }
    };
  }, [sessionId, router]);

  // Visual countdown interval during countdown phase
  useEffect(() => {
    if (phase !== 'countdown') return;
    const timer = setInterval(() => {
      setCountdownNum((n) => Math.max(1, n - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [phase]);

  // Visual clock + Web Audio "tik-tik" countdown sound effect synced to server timer
  useEffect(() => {
    if (phase !== 'question' || !question) {
      lastTickSecRef.current = -1;
      return;
    }

    if (timerPaused) {
      return;
    }

    const updateClock = () => {
      const totalSec = question.effectiveTimeLimit || question.timeLimit;
      const remMs =
        question.endsAtMs && question.endsAtMs > 0
          ? Math.max(0, question.endsAtMs - Date.now())
          : Math.max(0, totalSec * 1000 - Math.max(0, Date.now() - question.startedAtMs));
      const rem = Math.max(0, Math.ceil(remMs / 1000));
      setSecondsLeft(rem);
      if (rem > 0 && rem !== lastTickSecRef.current) {
        lastTickSecRef.current = rem;
        soundEngine.playTikTick(rem, question.index);
      }
    };

    updateClock();
    const timer = setInterval(updateClock, 200);
    return () => clearInterval(timer);
  }, [phase, question, timerPaused]);

  function handleTogglePauseTimer() {
    getSocket().emit('toggle_pause_timer', { sessionId });
  }

  function handleAddTime(extraSeconds: number) {
    getSocket().emit('add_time', { sessionId, extraSeconds });
  }

  function handleConfirmEndQuiz() {
    setConfirmEndOpen(false);
    getSocket().emit('end_game_early', { sessionId });
  }

  const joinUrl = `${joinOrigin}/join?pin=${pin}`;

  function handleCopyLink() {
    void navigator.clipboard.writeText(joinUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  function handleStartGame() {
    getSocket().emit('start_game', { sessionId });
  }

  function handleEndQuestionEarly() {
    getSocket().emit('time_up', { sessionId });
  }

  function handleNext() {
    getSocket().emit('next_question', { sessionId });
  }

  function handleShowLeaderboard() {
    getSocket().emit('show_leaderboard', { sessionId });
  }

  function handleKick(playerToken: string) {
    getSocket().emit('kick_player', { sessionId, playerToken });
  }

  if (loading) {
    return (
      <div className="kahoot-bg-pattern flex min-h-screen items-center justify-center text-white">
        <Loader2 className="h-10 w-10 animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="kahoot-bg-pattern flex min-h-screen flex-col items-center justify-center px-4 text-center text-white">
        <div className="max-w-md rounded-3xl bg-white p-8 text-slate-900 shadow-2xl">
          <h1 className="text-xl font-black">Session Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
          <Link
            href="/dashboard"
            className="mt-6 inline-flex items-center gap-2 rounded-xl bg-kahoot-purple px-5 py-2.5 text-sm font-extrabold text-white"
          >
            Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F2F2F2]">
      {/* LOBBY PHASE */}
      {phase === 'lobby' && (
        <StageBackground3D
          themeId={themeId}
          customThemeUrl={customThemeUrl}
          phase="lobby"
          className="flex min-h-screen flex-col justify-between p-4 text-white sm:p-8"
        >
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="rounded-xl bg-white/15 px-3.5 py-1.5 text-sm font-extrabold backdrop-blur">
                {quizTitle}
              </span>
              <LobbyMusicToggle />
              <SoundControls showPreviewMenu tone="dark" />
            </div>

            <div className="flex items-center gap-3">
              <div className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2 text-sm font-extrabold backdrop-blur">
                <Users className="h-4 w-4" />
                <span>{players.length} Players</span>
              </div>
              <button
                onClick={handleStartGame}
                disabled={players.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-2.5 text-base font-black text-kahoot-purple shadow-btn-3d transition hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>Start Game</span>
              </button>
            </div>
          </div>

          <div className="mx-auto my-8 grid w-full max-w-5xl items-center gap-8 rounded-3xl bg-white p-6 text-slate-900 shadow-2xl md:grid-cols-12 sm:p-8">
            <div className="space-y-3 text-center md:col-span-7 md:text-left">
              <p className="text-xs font-extrabold uppercase tracking-widest text-slate-400">
                Join at <span className="text-kahoot-purple">{joinOrigin}/join</span>
              </p>
              <div className="text-sm font-bold text-slate-500">Game PIN:</div>
              <div className="text-5xl font-black tracking-[0.18em] text-slate-950 sm:text-7xl">
                {pin}
              </div>
              <div className="pt-2">
                <button
                  onClick={handleCopyLink}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2 text-xs font-extrabold text-slate-700 transition hover:bg-slate-200"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" />
                      <span>Copied Join Link!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Copy Direct Join Link</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="flex flex-col items-center justify-center rounded-2xl bg-slate-50 p-5 md:col-span-5">
              {joinOrigin && (
                <QRCodeSVG value={joinUrl} size={164} level="M" includeMargin />
              )}
              <span className="mt-2 text-xs font-bold text-slate-500">
                Scan with phone camera
              </span>
            </div>
          </div>

          <div className="mx-auto w-full max-w-6xl">
            {players.length === 0 ? (
              <div className="rounded-2xl bg-white/10 py-10 text-center text-lg font-bold text-purple-100 backdrop-blur">
                Waiting for players to join...
              </div>
            ) : (
              <div className="flex flex-wrap justify-center gap-3">
                <AnimatePresence>
                  {players.map((p) => (
                    <motion.div
                      key={p.playerToken}
                      initial={{ scale: 0.6, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.6, opacity: 0 }}
                      className="group flex items-center gap-2.5 rounded-2xl bg-white px-4 py-2.5 text-slate-900 shadow-lg"
                    >
                      <span className="text-2xl">{p.avatar}</span>
                      <span className="text-base font-extrabold">{p.nickname}</span>
                      <button
                        onClick={() => handleKick(p.playerToken)}
                        title="Remove player"
                        className="ml-1 rounded-full p-0.5 text-slate-400 opacity-0 transition hover:bg-red-100 hover:text-red-600 group-hover:opacity-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        </StageBackground3D>
      )}

      {/* COUNTDOWN PHASE */}
      {phase === 'countdown' && (
        <StageBackground3D
          themeId={themeId}
          customThemeUrl={customThemeUrl}
          phase="countdown"
          className="flex min-h-screen flex-col items-center justify-center p-6 text-center text-white"
        >
          <p className="text-sm font-extrabold uppercase tracking-widest text-purple-200">
            Get Ready
          </p>
          <motion.div
            key={countdownNum}
            initial={{ scale: 0.4, opacity: 0 }}
            animate={{ scale: 1.15, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 220 }}
            className="mt-6 flex h-36 w-36 items-center justify-center rounded-full bg-white text-6xl font-black text-kahoot-purple shadow-2xl"
          >
            {countdownNum}
          </motion.div>
        </StageBackground3D>
      )}

      {/* ACTIVE QUESTION & REVEAL PHASES */}
      {(phase === 'question' || phase === 'reveal') && question && (
        <StageBackground3D
          themeId={themeId}
          customThemeUrl={customThemeUrl}
          phase={phase}
          className="flex min-h-screen flex-col justify-between p-4 sm:p-8"
        >
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="rounded-xl bg-white px-4 py-2 text-sm font-extrabold text-slate-700 shadow-sm">
                Question {question.index + 1} / {question.totalQuestions}
              </span>
              {phase === 'question' && (
                <span className="rounded-xl bg-white/95 px-3.5 py-2 text-sm font-extrabold text-slate-800 shadow-sm">
                  {answeredCount} / {players.length} Answers
                </span>
              )}
              {question.pointsMultiplier === 2 && (
                <span className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-2 text-xs font-black uppercase text-slate-950 shadow-sm">
                  <Zap className="h-3.5 w-3.5 fill-current" />
                  Double Points
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <SoundControls showPreviewMenu />

              {phase === 'question' ? (
                <>
                  <button
                    type="button"
                    onClick={handleTogglePauseTimer}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-extrabold shadow-sm transition ${
                      timerPaused
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    }`}
                  >
                    {timerPaused ? (
                      <Play className="h-4 w-4 fill-current" />
                    ) : (
                      <Pause className="h-4 w-4 fill-current" />
                    )}
                    <span>{timerPaused ? 'Resume' : 'Pause'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddTime(10)}
                    title="Add 10 seconds"
                    className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-slate-800 shadow-sm hover:bg-slate-100"
                  >
                    <Clock className="h-3.5 w-3.5 text-kahoot-purple" />
                    <span>+10s</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleAddTime(30)}
                    title="Add 30 seconds"
                    className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-2 text-xs font-extrabold text-slate-800 shadow-sm hover:bg-slate-100"
                  >
                    <Clock className="h-3.5 w-3.5 text-kahoot-blue" />
                    <span>+30s</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleEndQuestionEarly}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-extrabold text-white shadow-sm hover:bg-slate-800"
                  >
                    <SkipForward className="h-4 w-4" />
                    <span>End Timer</span>
                  </button>
                </>
              ) : (
                <>
                  {question.index + 1 < question.totalQuestions && (
                    <button
                      type="button"
                      onClick={handleShowLeaderboard}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-extrabold text-slate-800 shadow-sm hover:bg-slate-100"
                    >
                      <Trophy className="h-4 w-4 text-amber-500" />
                      <span>Leaderboard</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-kahoot-purple px-5 py-2.5 text-sm font-extrabold text-white shadow-btn-3d-sm hover:bg-kahoot-darkPurple"
                  >
                    <span>
                      {question.index + 1 >= question.totalQuestions
                        ? 'Final Podium'
                        : 'Next Question'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setConfirmEndOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E21B3C] px-4 py-2 text-sm font-extrabold text-white shadow-btn-3d-sm transition hover:bg-[#c81634]"
              >
                <FlagOff className="h-4 w-4" />
                <span>End Quiz</span>
              </button>
            </div>
          </div>

          {phase === 'question' ? (
            <div className="mx-auto my-4 flex w-full max-w-5xl flex-1 flex-col justify-between gap-4">
              {/* Top Question Card (No overlap with timer) */}
              <div className="w-full rounded-3xl bg-white p-6 text-center shadow-lg sm:p-8">
                <h1 className="text-2xl font-black text-slate-900 sm:text-4xl">
                  {question.prompt}
                </h1>

                {(question.imageUrl || question.documentName) && (
                  <div className="mx-auto mt-5 flex max-w-3xl flex-col items-center gap-3 sm:flex-row sm:justify-center">
                    {question.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={question.imageUrl}
                        alt="Question visual"
                        className="max-h-44 rounded-2xl border border-slate-200 object-contain shadow-sm"
                      />
                    )}
                    {question.documentName && (
                      <div className="max-w-md rounded-2xl border border-indigo-200 bg-indigo-50 p-3.5 text-left">
                        <div className="text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                          Reference Document: {question.documentName}
                        </div>
                        {question.documentExcerpt && (
                          <p className="mt-1.5 line-clamp-4 text-xs leading-relaxed text-indigo-950">
                            {question.documentExcerpt}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Exact Center Screen Countdown Timer */}
              <div className="flex w-full flex-1 flex-col items-center justify-center gap-2 py-2">
                <div
                  className={`flex h-24 w-24 items-center justify-center rounded-full text-4xl font-black text-white shadow-2xl transition sm:h-28 sm:w-28 sm:text-5xl ${
                    timerPaused
                      ? 'bg-amber-500 ring-4 ring-amber-200'
                      : secondsLeft <= 5
                      ? 'animate-pulse bg-[#E21B3C] ring-4 ring-red-300'
                      : 'bg-kahoot-purple ring-4 ring-white/80'
                  }`}
                >
                  {secondsLeft}
                </div>
                {timerPaused && (
                  <span className="rounded-full bg-amber-300 px-3 py-0.5 text-xs font-black uppercase tracking-widest text-slate-950 shadow">
                    Paused
                  </span>
                )}
              </div>

              {/* Bottom 2x2 Answer Choices Grid */}
              <div className="grid w-full gap-4 sm:grid-cols-2">
                {question.options.map((opt) => {
                  const style = OPTION_STYLE_MAP[opt.color];
                  return (
                    <div
                      key={opt.id}
                      className={`flex items-center gap-4 rounded-2xl p-5 text-left text-white shadow-btn-3d-sm ${style.bg}`}
                    >
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-black/20">
                        <ShapeIcon color={opt.color} className="h-7 w-7" />
                      </div>
                      <span className="text-lg font-extrabold sm:text-xl">
                        {opt.text}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="mx-auto my-4 flex w-full max-w-5xl flex-1 flex-col justify-center rounded-3xl bg-white p-6 text-center shadow-lg sm:p-10">
              <h1 className="mb-6 text-2xl font-black text-slate-900 sm:text-4xl">
                {question.prompt}
              </h1>
              {reveal && (
                <QuestionBarChart
                  options={question.options}
                  optionCounts={reveal.optionCounts}
                  correctOptionIds={reveal.correctOptionIds}
                  explanation={reveal.explanation}
                />
              )}
            </div>
          )}

          <div className="mx-auto flex w-full max-w-6xl items-center justify-between text-xs font-bold text-purple-100">
            <span>QuizPulse Live • PIN {pin}</span>
            <span>{players.length} connected players</span>
          </div>
        </StageBackground3D>
      )}

      {/* LEADERBOARD PHASE */}
      {phase === 'leaderboard' && (
        <StageBackground3D
          themeId={themeId}
          customThemeUrl={customThemeUrl}
          phase="leaderboard"
          className="flex min-h-screen flex-col justify-between p-6 sm:p-10"
        >
          <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3">
            <SoundControls showPreviewMenu tone="dark" />

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-black text-kahoot-purple shadow-btn-3d transition hover:bg-purple-50"
              >
                <span>Next Question</span>
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setConfirmEndOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E21B3C] px-5 py-3 text-sm font-black text-white shadow-btn-3d transition hover:bg-[#c81634]"
              >
                <FlagOff className="h-4 w-4" />
                <span>End Quiz</span>
              </button>
            </div>
          </div>

          <LeaderboardView players={leaderboard} />

          <div className="text-center text-xs font-bold text-purple-200">
            PIN {pin} • {quizTitle}
          </div>
        </StageBackground3D>
      )}

      {/* PODIUM PHASE */}
      {phase === 'podium' && (
        <StageBackground3D
          themeId={themeId}
          customThemeUrl={customThemeUrl}
          phase="podium"
          className="flex min-h-screen flex-col justify-between p-6 sm:p-10"
        >
          <div className="mx-auto flex w-full max-w-5xl items-center justify-end text-white">
            <Link
              href="/home?section=reports"
              className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-extrabold text-kahoot-purple shadow-btn-3d-sm"
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Dashboard &amp; Report</span>
            </Link>
          </div>

          <div className="my-8">
            <PodiumView
              podium={podium}
              allPlayers={players}
              quizTitle={quizTitle}
              wrongAnswers={wrongAnswers}
            />
          </div>

          <div />
        </StageBackground3D>
      )}

      {/* Confirmation Modal for End Quiz Early */}
      {confirmEndOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 text-slate-900 shadow-2xl">
            <div className="flex items-center gap-3 text-[#E21B3C]">
              <FlagOff className="h-6 w-6" />
              <h3 className="text-xl font-black text-slate-900">
                End Quiz Early?
              </h3>
            </div>
            <p className="mt-2 text-sm font-medium text-slate-600">
              This will immediately finish the live session, save completed results &amp; wrong answer analytics to MongoDB, and jump straight to the Final 3D Winners Podium.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmEndOpen(false)}
                className="rounded-xl bg-slate-100 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-200"
              >
                Continue Game
              </button>
              <button
                type="button"
                onClick={handleConfirmEndQuiz}
                className="rounded-xl bg-[#E21B3C] px-5 py-2.5 text-sm font-extrabold text-white shadow-btn-3d-sm hover:bg-[#c81634]"
              >
                Yes, End Quiz Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
