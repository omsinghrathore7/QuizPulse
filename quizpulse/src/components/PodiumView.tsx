'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import { AlertCircle, CheckCircle2, Crown, Medal, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { soundEngine } from '@/lib/soundEngine';
import { OPTION_STYLE_MAP, type PublicPlayer, type WrongAnswerEntry } from '@/types/quiz';

interface PodiumViewProps {
  podium: PublicPlayer[];
  allPlayers: PublicPlayer[];
  quizTitle: string;
  wrongAnswers?: WrongAnswerEntry[];
}

export function PodiumView({
  podium,
  allPlayers,
  quizTitle,
  wrongAnswers = [],
}: PodiumViewProps) {
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [playerFilter, setPlayerFilter] = useState<string>('ALL');
  const [animationRunKey, setAnimationRunKey] = useState(0);

  const first = podium[0];
  const second = podium[1];
  const third = podium[2];

  // Dynamic slow Hall of Fame timing: full suspense when 3 places exist, proportional when fewer
  const hasThird = Boolean(third);
  const hasSecond = Boolean(second);
  const thirdDelay = 0.7;
  const secondDelay = hasThird ? 2.25 : 0.7;
  const firstDelay = hasThird ? 3.75 : hasSecond ? 2.25 : 0.7;
  const celebrationMs = Math.round((firstDelay + 1.1) * 1000);
  const secondaryDelay = firstDelay + 1.9;
  const wrongAnswersDelay = firstDelay + 2.2;

  const playCelebration = useCallback(
    (forceSound = false) => {
      const settings = soundEngine.getSettings();
      if ((!settings.enabled || muted) && !forceSound) return;

      // 1. Play synchronized winner fanfare through soundEngine (preventing duplicates/overlaps)
      soundEngine.playCue('winner', forceSound ? undefined : `podium:${quizTitle}`, forceSound);

      // 2. Spoken "Congratulations" voice announcement
      try {
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const text = first
            ? `Congratulations! The quiz is complete! First place goes to ${first.nickname} with ${first.score} points!`
            : `Congratulations everyone on completing ${quizTitle}!`;
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.rate = 1.0;
          utterance.pitch = 1.08;
          utterance.volume = settings.volume;
          setTimeout(() => {
            try {
              window.speechSynthesis.speak(utterance);
            } catch {
              // Ignore speech failure
            }
          }, 550);
        }
      } catch {
        // Ignore if speech synthesis unavailable
      }
    },
    [first, muted, quizTitle]
  );

  useEffect(() => {
    const t1 = setTimeout(() => {
      confetti({
        particleCount: 140,
        spread: 95,
        origin: { y: 0.52 },
      });
      playCelebration(animationRunKey > 0);
    }, celebrationMs);

    const t2 = setTimeout(() => {
      confetti({
        particleCount: 70,
        angle: 60,
        spread: 65,
        origin: { x: 0.1, y: 0.65 },
      });
      confetti({
        particleCount: 70,
        angle: 120,
        spread: 65,
        origin: { x: 0.9, y: 0.65 },
      });
    }, celebrationMs + 550);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [animationRunKey, celebrationMs, playCelebration]);

  const slots = [
    {
      player: second,
      place: 2,
      height: 'h-40',
      bg: 'bg-slate-200 text-slate-900',
      delay: secondDelay,
      duration: 1.15,
      badge: '2nd',
    },
    {
      player: first,
      place: 1,
      height: 'h-56',
      bg: 'bg-yellow-400 text-slate-950',
      delay: firstDelay,
      duration: 1.35,
      badge: '1st',
    },
    {
      player: third,
      place: 3,
      height: 'h-32',
      bg: 'bg-amber-600 text-white',
      delay: thirdDelay,
      duration: 1.1,
      badge: '3rd',
    },
  ];

  return (
    <div className="mx-auto w-full max-w-4xl text-center text-white">
      <motion.div
        initial={{ opacity: 0, scale: 0.85, y: -12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 180 }}
        className="mb-8 flex flex-col items-center"
      >
        <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-yellow-400/20 px-4 py-1.5 text-xs font-black uppercase tracking-widest text-yellow-300 ring-1 ring-yellow-300/40 backdrop-blur">
          <Sparkles className="h-4 w-4 animate-pulse" />
          <span>Hall of Fame • Quiz Complete</span>
        </div>

        <h2 className="text-3xl font-black sm:text-4xl">{quizTitle}</h2>

        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              soundEngine.unlock();
              setMuted(false);
              setAnimationRunKey((k) => k + 1);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-extrabold text-white backdrop-blur transition hover:bg-white/25"
          >
            <Volume2 className="h-4 w-4 text-yellow-300" />
            <span>Replay Hall of Fame &amp; Voice</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const nextMuted = !muted;
              setMuted(nextMuted);
              soundEngine.setMuted(nextMuted);
              if (nextMuted && 'speechSynthesis' in window) {
                window.speechSynthesis.cancel();
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs font-bold text-purple-100 hover:bg-white/20"
            title={muted ? 'Unmute celebration audio' : 'Mute celebration audio'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            <span>{muted ? 'Muted' : 'Audio On'}</span>
          </button>
        </div>
      </motion.div>

      <div
        key={animationRunKey}
        className="relative mx-auto grid max-w-2xl grid-cols-3 items-end gap-4 px-2 pt-6"
        style={{ perspective: '950px' }}
      >
        {slots.map((slot) => (
          <div
            key={slot.place}
            className="relative flex flex-col items-center"
            style={{ transformStyle: 'preserve-3d' }}
          >
            {slot.place === 1 && slot.player && (
              <motion.div
                initial={{ opacity: 0, scaleX: 0.6 }}
                animate={{ opacity: [0, 0.85, 0.55], scaleX: [0.6, 1.05, 1] }}
                transition={{
                  delay: Math.max(0, slot.delay - 0.25),
                  duration: 1.6,
                  ease: 'easeOut',
                }}
                className="pointer-events-none absolute -top-16 bottom-0 left-1/2 w-[135%] -translate-x-1/2 rounded-t-full bg-gradient-to-b from-yellow-300/30 via-yellow-200/10 to-transparent blur-xl"
              />
            )}
            {slot.player ? (
              <>
                <motion.div
                  initial={{ opacity: 0, scale: 0.72, y: slot.place === 1 ? -68 : -44 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{
                    delay: slot.delay + 0.55,
                    duration: slot.place === 1 ? 0.95 : 0.8,
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="relative z-10 mb-3 flex flex-col items-center"
                >
                  {slot.place === 1 && (
                    <motion.div
                      initial={{ opacity: 0, y: -42, scale: 0.45, rotate: -18 }}
                      animate={{ opacity: 1, y: 0, scale: 1, rotate: 0 }}
                      transition={{
                        delay: slot.delay + 1.05,
                        duration: 0.75,
                        ease: [0.16, 1, 0.3, 1],
                      }}
                    >
                      <motion.div
                        animate={{ y: [0, -6, 0], rotate: [-2.5, 2.5, -2.5] }}
                        transition={{
                          delay: slot.delay + 1.85,
                          repeat: Infinity,
                          duration: 2.8,
                          ease: 'easeInOut',
                        }}
                      >
                        <Crown className="mb-1 h-10 w-10 fill-yellow-300 text-yellow-300 drop-shadow-[0_0_14px_rgba(253,224,71,0.85)]" />
                      </motion.div>
                    </motion.div>
                  )}
                  <span
                    className={`rounded-full p-2 text-4xl sm:text-5xl ${
                      slot.place === 1
                        ? 'bg-yellow-300/20 ring-2 ring-yellow-300/60 shadow-[0_0_28px_rgba(253,224,71,0.5)]'
                        : ''
                    }`}
                  >
                    {slot.player.avatar}
                  </span>
                  <div className="mt-2 max-w-[130px] truncate text-base font-extrabold sm:text-lg">
                    {slot.player.nickname}
                  </div>
                  <div className="text-xs font-bold text-purple-200 sm:text-sm">
                    {slot.player.score.toLocaleString()} pts
                  </div>
                </motion.div>

                <motion.div
                  initial={{ scaleY: 0, opacity: 0.4 }}
                  animate={{ scaleY: 1, opacity: 1 }}
                  transition={{
                    delay: slot.delay,
                    duration: slot.duration,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{ transformOrigin: 'bottom' }}
                  className={`relative flex w-full ${slot.height} flex-col items-center justify-start overflow-hidden rounded-t-2xl border-t-4 border-white/60 pt-4 shadow-[0_24px_45px_-12px_rgba(0,0,0,0.6)] ${slot.bg}`}
                >
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-3 bg-white/30" />
                  <Medal className="h-6 w-6 opacity-85" />
                  <span className="mt-1 text-2xl font-black">{slot.badge}</span>
                </motion.div>
              </>
            ) : (
              <div
                className={`flex w-full ${slot.height} items-center justify-center rounded-t-2xl border-t-4 border-white/15 bg-white/10 text-sm font-bold text-white/40`}
              >
                —
              </div>
            )}
          </div>
        ))}
      </div>

      {allPlayers.length > 3 && (
        <motion.div
          key={`runner-ups-${animationRunKey}`}
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: secondaryDelay, duration: 0.7, ease: 'easeOut' }}
          className="mx-auto mt-10 max-w-xl rounded-2xl bg-white/10 p-5 text-left backdrop-blur"
        >
          <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-purple-200">
            Runner-Ups
          </h3>
          <div className="space-y-2">
            {allPlayers.slice(3, 10).map((p) => (
              <div
                key={p.playerToken}
                className="flex items-center justify-between rounded-xl bg-white/10 px-4 py-2 text-sm font-bold"
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-6 text-purple-200">#{p.rank}</span>
                  <span>{p.avatar}</span>
                  <span>{p.nickname}</span>
                </div>
                <span className="tabular-nums">{p.score.toLocaleString()} pts</span>
              </div>
            ))}
          </div>
        </motion.div>
      )}

      {/* Wrong Answers & Missed Questions Breakdown */}
      <motion.div
        key={`wrong-breakdown-${animationRunKey}`}
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: wrongAnswersDelay, duration: 0.75, ease: 'easeOut' }}
        className="mx-auto mt-10 max-w-4xl rounded-3xl bg-white p-6 text-left text-slate-900 shadow-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            {wrongAnswers.length > 0 ? (
              <AlertCircle className="h-5 w-5 text-red-600" />
            ) : (
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            )}
            <div>
              <h3 className="text-lg font-black text-slate-900">
                Wrong Answers Breakdown
              </h3>
              <p className="text-xs font-semibold text-slate-500">
                Shows Question No., attempted wrong option, correct answer, and player name
              </p>
            </div>
          </div>

          {wrongAnswers.length > 0 && (
            <select
              value={playerFilter}
              onChange={(e) => setPlayerFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-extrabold text-slate-700 focus:border-kahoot-purple focus:outline-none"
            >
              <option value="ALL">All Players ({wrongAnswers.length})</option>
              {allPlayers.map((p) => (
                <option key={p.playerToken} value={p.playerToken}>
                  {p.avatar} {p.nickname}
                </option>
              ))}
            </select>
          )}
        </div>

        {wrongAnswers.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-center text-sm font-bold text-emerald-800">
            Zero wrong answers recorded! Everyone nailed every attempted question.
          </div>
        ) : (
          (() => {
            const visibleEntries =
              playerFilter === 'ALL'
                ? wrongAnswers
                : wrongAnswers.filter((w) => w.playerToken === playerFilter);

            if (visibleEntries.length === 0) {
              return (
                <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-center text-sm font-bold text-emerald-800">
                  Selected player had zero wrong answers!
                </div>
              );
            }

            return (
              <div className="mt-4 max-h-96 overflow-y-auto overflow-x-auto">
                <table className="w-full min-w-[600px] border-collapse text-left text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 pr-3">Question No.</th>
                      <th className="py-2.5 pr-3">Person (Player)</th>
                      <th className="py-2.5 pr-3">Wrong Attempted Option</th>
                      <th className="py-2.5">Correct Answer</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleEntries.map((entry, idx) => {
                      const optColorStyle = entry.selectedOptionColor
                        ? OPTION_STYLE_MAP[entry.selectedOptionColor]
                        : null;
                      return (
                        <tr
                          key={`${entry.questionIndex}-${entry.playerToken}-${idx}`}
                          className="hover:bg-slate-50/80"
                        >
                          <td className="py-3 pr-3 align-top">
                            <span className="inline-block rounded-lg bg-kahoot-purple/10 px-2.5 py-1 text-xs font-black text-kahoot-purple">
                              Q{entry.questionNumber}
                            </span>
                            <p className="mt-1 max-w-xs text-xs font-semibold text-slate-700 line-clamp-2">
                              {entry.questionPrompt}
                            </p>
                          </td>
                          <td className="py-3 pr-3 align-top">
                            <div className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-2.5 py-1 text-xs font-extrabold text-slate-800">
                              <span>{entry.playerAvatar}</span>
                              <span>{entry.playerName}</span>
                            </div>
                          </td>
                          <td className="py-3 pr-3 align-top">
                            <div className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-700">
                              {optColorStyle && !entry.timedOut && (
                                <span
                                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${optColorStyle.bg}`}
                                />
                              )}
                              <span>{entry.selectedOptionText}</span>
                            </div>
                          </td>
                          <td className="py-3 align-top">
                            <span className="inline-block rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700">
                              {entry.correctOptionTexts.join(', ') || '—'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()
        )}
      </motion.div>
    </div>
  );
}
