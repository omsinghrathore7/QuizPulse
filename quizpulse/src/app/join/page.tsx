'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  XCircle,
  Flame,
  Loader2,
  Trophy,
  Clock,
  Sparkles,
} from 'lucide-react';
import { getSocket } from '@/lib/socket-client';
import { soundEngine, type SoundCueType } from '@/lib/soundEngine';
import { ShapeIcon } from '@/components/ShapeIcon';
import { GameTimerOrb } from '@/components/GameTimerOrb';
import { SoundControls } from '@/components/SoundControls';
import { StageBackground3D } from '@/components/StageBackground3D';
import {
  AVATAR_OPTIONS,
  OPTION_STYLE_MAP,
  type GamePhase,
  type PlayerFeedbackPayload,
  type PlayerSyncPayload,
  type PublicPlayer,
  type QuestionClientPayload,
} from '@/types/quiz';

const STORAGE_KEY = 'quizpulse_player_session';

interface SavedPlayerSession {
  pin: string;
  playerToken: string;
  nickname: string;
  avatar: string;
}

function PlayerControllerContent() {
  const searchParams = useSearchParams();
  const initialPin = (searchParams.get('pin') || '').replace(/\D/g, '').slice(0, 6);

  const [step, setStep] = useState<'pin' | 'nickname' | 'game'>('pin');
  const [pin, setPin] = useState(initialPin);
  const [nickname, setNickname] = useState('');
  const [avatar, setAvatar] = useState<string>(AVATAR_OPTIONS[0]);
  const [error, setError] = useState('');
  const [joining, setJoining] = useState(false);

  const [player, setPlayer] = useState<PublicPlayer | null>(null);
  const [quizTitle, setQuizTitle] = useState('');
  const [themeId, setThemeId] = useState('royal-3d');
  const [customThemeUrl, setCustomThemeUrl] = useState<string | undefined>();
  const [phase, setPhase] = useState<GamePhase>('lobby');
  const [question, setQuestion] = useState<QuestionClientPayload | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [hasAnswered, setHasAnswered] = useState(false);
  const [selectedOptionId, setSelectedOptionId] = useState<string | undefined>();
  const [feedback, setFeedback] = useState<PlayerFeedbackPayload | null>(null);
  const lastPlayerTickRef = React.useRef<number>(-1);

  // Attempt automatic reconnection if player refreshed mid-game
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;

    try {
      const saved: SavedPlayerSession = JSON.parse(raw);
      if (!saved.pin || !saved.playerToken) return;
      if (initialPin && initialPin !== saved.pin) return;

      const socket = getSocket();
      socket.emit(
        'join_room',
        { pin: saved.pin, playerToken: saved.playerToken },
        (res: { ok: boolean; data?: PlayerSyncPayload }) => {
          if (res.ok && res.data) {
            applyPlayerSync(res.data);
            setStep('game');
          } else {
            localStorage.removeItem(STORAGE_KEY);
          }
        }
      );
    } catch {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [initialPin]);

  function applyPlayerSync(sync: PlayerSyncPayload) {
    setPin(sync.pin);
    setQuizTitle(sync.quizTitle);
    if (sync.themeId) setThemeId(sync.themeId);
    setCustomThemeUrl(sync.customThemeUrl);
    setPhase(sync.phase);
    setPlayer(sync.player);
    setQuestion(sync.question);
    setHasAnswered(sync.hasAnsweredCurrent);
    setSelectedOptionId(sync.selectedOptionId);
    setFeedback(sync.feedback);
  }

  // Subscribe to real-time room events
  useEffect(() => {
    const socket = getSocket();

    const onSync = (sync: PlayerSyncPayload) => applyPlayerSync(sync);
    const onCountdown = () => {
      setPhase('countdown');
      setHasAnswered(false);
      setSelectedOptionId(undefined);
      setFeedback(null);
    };
    const onQuestionStarted = (q: QuestionClientPayload) => {
      setPhase('question');
      setQuestion(q);
      setHasAnswered(false);
      setSelectedOptionId(undefined);
      setFeedback(null);
    };
    const onTimerUpdate = (data: {
      isPaused: boolean;
      remainingMs: number;
      endsAtMs: number;
      startedAtMs: number;
      effectiveTimeLimit: number;
    }) => {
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
    const onAnswerReceived = (data: { optionId: string }) => {
      setHasAnswered(true);
      setSelectedOptionId(data.optionId);
    };
    const onTimeUp = (data: { feedback?: PlayerFeedbackPayload }) => {
      setPhase('reveal');
      if (data.feedback) {
        setFeedback(data.feedback);
        // Trigger correct/wrong sound strictly after server-side validation feedback arrives
        if (data.feedback.isCorrect) {
          soundEngine.playCorrectChime(`res:${data.feedback.questionIndex}`);
        } else {
          soundEngine.playWrongBuzzer(`res:${data.feedback.questionIndex}`);
        }
        setPlayer((prev) =>
          prev
            ? {
                ...prev,
                score: data.feedback!.totalScore,
                streak: data.feedback!.streak,
                rank: data.feedback!.rank,
              }
            : prev
        );
      }
    };
    const onLeaderboard = () => {
      setPhase('leaderboard');
    };
    const onGameOver = (data: { leaderboard: PublicPlayer[] }) => {
      setPhase('podium');
      setPlayer((prev) => {
        if (!prev) return prev;
        const found = data.leaderboard.find(
          (p) => p.playerToken === prev.playerToken
        );
        return found || prev;
      });
    };
    const onKicked = (data: { reason: string }) => {
      localStorage.removeItem(STORAGE_KEY);
      setStep('pin');
      setError(data.reason || 'Removed from game.');
    };

    const onSoundCue = (data: { type: SoundCueType; key?: string }) => {
      if (data.type === 'time_up') return;
      soundEngine.playCue(data.type, data.key);
    };

    soundEngine.bindAutoUnlock();
    socket.on('player_sync', onSync);
    socket.on('question_countdown', onCountdown);
    socket.on('question_started', onQuestionStarted);
    socket.on('timer_update', onTimerUpdate);
    socket.on('answer_received', onAnswerReceived);
    socket.on('time_up', onTimeUp);
    socket.on('leaderboard_update', onLeaderboard);
    socket.on('game_over', onGameOver);
    socket.on('kicked_from_game', onKicked);
    socket.on('sound_cue', onSoundCue);

    return () => {
      socket.off('player_sync', onSync);
      socket.off('question_countdown', onCountdown);
      socket.off('question_started', onQuestionStarted);
      socket.off('timer_update', onTimerUpdate);
      socket.off('answer_received', onAnswerReceived);
      socket.off('time_up', onTimeUp);
      socket.off('leaderboard_update', onLeaderboard);
      socket.off('game_over', onGameOver);
      socket.off('kicked_from_game', onKicked);
      socket.off('sound_cue', onSoundCue);
    };
  }, []);

  // Countdown & visual timer sync on participant screen
  useEffect(() => {
    if (phase !== 'question' || !question) {
      lastPlayerTickRef.current = -1;
      setSecondsLeft(0);
      return;
    }

    const computeRemaining = () => {
      if (question.isPaused) {
        return Math.max(0, Math.ceil((question.remainingMs || 0) / 1000));
      }
      const totalSec = question.effectiveTimeLimit || question.timeLimit;
      const remMs =
        question.endsAtMs && question.endsAtMs > 0
          ? Math.max(0, question.endsAtMs - Date.now())
          : Math.max(0, totalSec * 1000 - Math.max(0, Date.now() - question.startedAtMs));
      return Math.max(0, Math.ceil(remMs / 1000));
    };

    setSecondsLeft(computeRemaining());
    if (question.isPaused) {
      lastPlayerTickRef.current = -1;
      return;
    }

    const timer = setInterval(() => {
      const rem = computeRemaining();
      setSecondsLeft(rem);
      if (rem > 0 && rem <= 5 && rem !== lastPlayerTickRef.current) {
        lastPlayerTickRef.current = rem;
        soundEngine.playCue('countdown', `p-tick:${question.index}:${rem}`);
      }
    }, 200);
    return () => clearInterval(timer);
  }, [phase, question]);

  function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const cleaned = pin.replace(/\D/g, '');
    if (cleaned.length !== 6) {
      setError('Enter a valid 6-digit Game PIN.');
      return;
    }
    setPin(cleaned);
    setStep('nickname');
  }

  function handleJoinGame(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!nickname.trim()) {
      setError('Please pick a nickname!');
      return;
    }

    setJoining(true);
    const socket = getSocket();
    socket.emit(
      'join_room',
      { pin, nickname: nickname.trim(), avatar },
      (res: { ok: boolean; error?: string; data?: PlayerSyncPayload }) => {
        setJoining(false);
        if (!res.ok || !res.data) {
          setError(res.error || 'Could not join game.');
          if (res.error?.toLowerCase().includes('no active game')) {
            setStep('pin');
          }
          return;
        }

        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            pin: res.data.pin,
            playerToken: res.data.player.playerToken,
            nickname: res.data.player.nickname,
            avatar: res.data.player.avatar,
          })
        );
        applyPlayerSync(res.data);
        setStep('game');
      }
    );
  }

  function handleAnswerTap(optionId: string) {
    if (!question || !player || hasAnswered || phase !== 'question') return;
    setHasAnswered(true);
    setSelectedOptionId(optionId);

    getSocket().emit('submit_answer', {
      pin,
      playerToken: player.playerToken,
      questionIndex: question.index,
      optionId,
    });
  }

  function handleLeaveGame() {
    localStorage.removeItem(STORAGE_KEY);
    setStep('pin');
    setPlayer(null);
    setPin('');
    setNickname('');
  }

  // ENTRY SCREEN (PIN or NICKNAME)
  if (step === 'pin' || step === 'nickname') {
    return (
      <div className="kahoot-bg-pattern flex min-h-screen flex-col items-center justify-center p-4 text-white">
        <Link href="/" className="mb-8 text-3xl font-black tracking-tight">
          QuizPulse!
        </Link>

        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="w-full max-w-sm rounded-2xl bg-white p-6 text-slate-900 shadow-2xl"
        >
          {step === 'pin' ? (
            <form onSubmit={handlePinSubmit} className="space-y-4">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Game PIN"
                className="w-full rounded-xl border-2 border-slate-200 px-4 py-4 text-center text-2xl font-black tracking-[0.22em] text-slate-900 placeholder:tracking-normal placeholder:font-bold placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
              />
              {error && (
                <p className="text-center text-xs font-bold text-red-600">{error}</p>
              )}
              <button
                type="submit"
                className="w-full rounded-xl bg-slate-900 py-3.5 text-base font-extrabold text-white shadow-btn-3d-sm transition hover:bg-slate-800 active:translate-y-0.5"
              >
                Enter
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoinGame} className="space-y-4">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span>PIN: {pin}</span>
                <button
                  type="button"
                  onClick={() => setStep('pin')}
                  className="text-kahoot-purple hover:underline"
                >
                  Change PIN
                </button>
              </div>

              <input
                type="text"
                maxLength={20}
                autoFocus
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="Nickname"
                className="w-full rounded-xl border-2 border-slate-200 px-4 py-3.5 text-center text-xl font-black text-slate-900 placeholder:text-slate-400 focus:border-kahoot-purple focus:outline-none"
              />

              <div>
                <p className="mb-2 text-center text-xs font-bold uppercase tracking-wider text-slate-400">
                  Pick your avatar
                </p>
                <div className="grid grid-cols-6 gap-2">
                  {AVATAR_OPTIONS.map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      onClick={() => setAvatar(emo)}
                      className={`rounded-xl py-2 text-xl transition ${
                        avatar === emo
                          ? 'bg-kahoot-purple/15 ring-2 ring-kahoot-purple scale-105'
                          : 'bg-slate-100 hover:bg-slate-200'
                      }`}
                    >
                      {emo}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <p className="text-center text-xs font-bold text-red-600">{error}</p>
              )}

              <button
                type="submit"
                disabled={joining}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-kahoot-green py-3.5 text-base font-extrabold text-white shadow-btn-3d-sm transition hover:bg-[#1f7209] disabled:opacity-60"
              >
                {joining && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>OK, go!</span>
              </button>
            </form>
          )}
        </motion.div>
      </div>
    );
  }

  // IN-GAME HEADER BAR
  const topBar = (
    <div className="flex items-center justify-between bg-white px-4 py-3 text-slate-900 shadow-sm">
      <div className="flex items-center gap-2 font-extrabold">
        <span className="text-xl">{player?.avatar}</span>
        <span className="max-w-[140px] truncate text-sm sm:text-base">
          {player?.nickname}
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <SoundControls compact />
        <span className="rounded-lg bg-slate-900 px-3 py-1 text-sm font-black tabular-nums text-white">
          {(player?.score || 0).toLocaleString()}
        </span>
      </div>
    </div>
  );

  // LOBBY WAITING
  if (phase === 'lobby') {
    return (
      <div className="kahoot-bg-pattern flex min-h-screen flex-col text-white">
        {topBar}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <div className="mb-4 text-6xl">{player?.avatar}</div>
          <h1 className="text-3xl font-black">You&apos;re in!</h1>
          <p className="mt-2 text-base font-semibold text-purple-200">
            See your nickname on the host screen?
          </p>
          <div className="mt-6 rounded-2xl bg-white/10 px-5 py-3 text-xs font-bold text-purple-100 backdrop-blur">
            {quizTitle} • PIN {pin}
          </div>
          <button
            onClick={handleLeaveGame}
            className="mt-10 text-xs font-bold text-purple-200 underline opacity-75 hover:opacity-100"
          >
            Leave game
          </button>
        </div>
      </div>
    );
  }

  // COUNTDOWN / LEADERBOARD WAITING
  if (phase === 'countdown' || phase === 'leaderboard') {
    return (
      <div className="kahoot-bg-pattern flex min-h-screen flex-col text-white">
        {topBar}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <Sparkles className="mb-4 h-12 w-12 animate-pulse text-yellow-300" />
          <h1 className="text-2xl font-black sm:text-3xl">
            {phase === 'countdown' ? 'Get Ready!' : 'Eyes on the host screen!'}
          </h1>
          <p className="mt-2 text-sm font-semibold text-purple-200">
            {phase === 'leaderboard' && player
              ? `Current Rank: #${player.rank}`
              : 'Next question starting...'}
          </p>
        </div>
      </div>
    );
  }

  // ACTIVE QUESTION GAMEPAD
  if (phase === 'question' && question) {
    if (hasAnswered) {
      return (
        <div className="kahoot-bg-pattern flex min-h-screen flex-col text-white">
          {topBar}
          <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="flex flex-col items-center"
            >
              <Clock className="mb-4 h-14 w-14 animate-pulse text-purple-200" />
              <h1 className="text-2xl font-black">Answer locked in!</h1>
              <p className="mt-2 text-sm font-semibold text-purple-200">
                Waiting for the timer or other players...
              </p>
            </motion.div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex min-h-screen flex-col bg-[#F2F2F2]">
        {topBar}
        <div className="flex flex-col items-center gap-2 px-4 pt-3 text-center">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Question {question.index + 1} of {question.totalQuestions}
          </div>
          <GameTimerOrb
            size="sm"
            secondsLeft={secondsLeft}
            totalSeconds={question.effectiveTimeLimit || question.timeLimit}
            isPaused={Boolean(question.isPaused)}
          />
        </div>
        <div
          className={`grid flex-1 gap-3 p-3 sm:gap-4 sm:p-5 ${
            question.options.length === 2
              ? 'grid-cols-1 sm:grid-cols-2'
              : 'grid-cols-2'
          }`}
        >
          {question.options.map((opt) => {
            const style = OPTION_STYLE_MAP[opt.color];
            return (
              <motion.button
                key={opt.id}
                whileTap={{ scale: 0.96 }}
                onClick={() => handleAnswerTap(opt.id)}
                aria-label={opt.text}
                className={`flex flex-col items-center justify-center gap-3 rounded-2xl p-4 text-white shadow-btn-3d transition ${style.bg} ${style.bgHover} ${
                  selectedOptionId === opt.id ? 'ring-4 ring-white' : ''
                }`}
              >
                <ShapeIcon color={opt.color} className="h-14 w-14 sm:h-20 sm:w-20" />
              </motion.button>
            );
          })}
        </div>
      </div>
    );
  }

  // INSTANT FEEDBACK SCREEN
  if (phase === 'reveal' && feedback) {
    const bgClass = feedback.isCorrect ? 'bg-[#26890C]' : 'bg-[#E21B3C]';
    return (
      <div className={`flex min-h-screen flex-col text-white ${bgClass}`}>
        {topBar}
        <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
          <motion.div
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="flex flex-col items-center"
          >
            {feedback.isCorrect ? (
              <CheckCircle2 className="mb-4 h-20 w-20" />
            ) : (
              <XCircle className="mb-4 h-20 w-20" />
            )}

            <h1 className="text-4xl font-black">
              {feedback.isCorrect
                ? 'Correct!'
                : feedback.timedOut
                ? "Time's Up!"
                : 'Incorrect'}
            </h1>

            <div className="mt-4 rounded-2xl bg-black/25 px-6 py-3 text-2xl font-black tabular-nums">
              +{feedback.pointsEarned.toLocaleString()} pts
            </div>

            {feedback.streak >= 2 && (
              <div className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-white/20 px-4 py-1.5 text-sm font-extrabold">
                <Flame className="h-4 w-4 fill-orange-300 text-orange-300" />
                <span>Answer Streak: {feedback.streak}</span>
              </div>
            )}

            <div className="mt-8 space-y-1 text-sm font-bold text-white/90">
              <p>
                You&apos;re in <span className="font-black">#{feedback.rank}</span>{' '}
                place out of {feedback.totalPlayers}
              </p>
              {feedback.rank > 1 && feedback.nextPlayerName && (
                <p className="text-xs text-white/80">
                  {feedback.pointsBehindNext.toLocaleString()} pts behind{' '}
                  {feedback.nextPlayerName}
                </p>
              )}
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  // FINAL PODIUM SCREEN
  return (
    <StageBackground3D
      themeId={themeId}
      customThemeUrl={customThemeUrl}
      phase="podium"
      className="flex min-h-screen flex-col text-white"
    >
      {topBar}
      <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
        <Trophy className="mb-4 h-16 w-16 text-yellow-300" />
        <p className="text-xs font-extrabold uppercase tracking-widest text-purple-200">
          Game Complete
        </p>
        <h1 className="mt-2 text-4xl font-black">
          Final Rank: #{player?.rank || 1}
        </h1>
        <p className="mt-2 text-lg font-bold text-purple-100">
          {(player?.score || 0).toLocaleString()} total points
        </p>

        <button
          onClick={handleLeaveGame}
          className="mt-10 rounded-xl bg-white px-6 py-3 text-sm font-black text-kahoot-purple shadow-btn-3d-sm"
        >
          Play Another Game
        </button>
      </div>
    </StageBackground3D>
  );
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <div className="kahoot-bg-pattern flex min-h-screen items-center justify-center text-white">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <PlayerControllerContent />
    </Suspense>
  );
}
