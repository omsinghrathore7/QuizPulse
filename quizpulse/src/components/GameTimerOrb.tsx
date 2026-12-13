'use client';

import React from 'react';
import { Pause } from 'lucide-react';

interface GameTimerOrbProps {
  secondsLeft: number;
  totalSeconds: number;
  isPaused: boolean;
  size?: 'lg' | 'sm';
}

export function GameTimerOrb({
  secondsLeft,
  totalSeconds,
  isPaused,
  size = 'lg',
}: GameTimerOrbProps) {
  const safeTotal = Math.max(1, totalSeconds);
  const ratio = Math.min(1, Math.max(0, secondsLeft / safeTotal));
  const isUrgent = !isPaused && secondsLeft <= 5;

  if (size === 'sm') {
    return (
      <div className="flex items-center justify-center">
        <div
          className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-black shadow-md ring-2 transition-all ${
            isPaused
              ? 'bg-amber-400 text-slate-950 ring-amber-200'
              : isUrgent
              ? 'animate-pulse bg-[#E21B3C] text-white ring-red-200'
              : 'bg-[#46178F] text-white ring-purple-300/60'
          }`}
        >
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-current opacity-85" />
          <span className="tabular-nums">{secondsLeft}s</span>
          {isPaused && (
            <span className="rounded bg-slate-950/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wider">
              Paused
            </span>
          )}
        </div>
      </div>
    );
  }

  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  const ringStroke = isPaused
    ? '#FBBF24'
    : isUrgent
    ? '#FB7185'
    : 'url(#qpTimerGrad)';

  const auraBg = isPaused
    ? 'bg-amber-400/35'
    : isUrgent
    ? 'bg-rose-500/45'
    : 'bg-purple-500/35';

  return (
    <div className="relative flex flex-col items-center justify-center select-none">
      {/* Ambient Backdrop Glow */}
      <div
        className={`pointer-events-none absolute h-36 w-36 rounded-full blur-2xl transition-colors duration-300 ${auraBg} ${
          isUrgent ? 'animate-pulse' : ''
        }`}
      />

      {/* Outer Spinning Orbital Ring */}
      <div
        className={`relative flex h-32 w-32 items-center justify-center rounded-full sm:h-36 sm:w-36 ${
          isUrgent ? 'scale-105' : ''
        } transition-transform duration-200`}
      >
        <div
          className={`pointer-events-none absolute inset-0 rounded-full border-2 border-dashed ${
            isPaused
              ? 'border-amber-300/60'
              : isUrgent
              ? 'animate-[spin_6s_linear_infinite] border-rose-300/75'
              : 'animate-[spin_14s_linear_infinite] border-cyan-300/55'
          }`}
        />

        {/* SVG Radial Progress Arc */}
        <svg
          className="h-full w-full -rotate-90 drop-shadow-[0_10px_24px_rgba(0,0,0,0.55)]"
          viewBox="0 0 120 120"
        >
          <defs>
            <linearGradient id="qpTimerGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="50%" stopColor="#A855F7" />
              <stop offset="100%" stopColor="#EC4899" />
            </linearGradient>
          </defs>
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="rgba(15, 23, 42, 0.86)"
            stroke="rgba(255, 255, 255, 0.16)"
            strokeWidth="8"
          />
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="transparent"
            stroke={ringStroke}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 220ms linear' }}
          />
        </svg>

        {/* Center Readout Core */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-white">
          <span
            className={`text-4xl font-black tabular-nums leading-none tracking-tight sm:text-5xl ${
              isUrgent ? 'text-rose-200' : isPaused ? 'text-amber-300' : 'text-white'
            }`}
          >
            {secondsLeft}
          </span>
          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-purple-100">
            {isPaused ? (
              <>
                <Pause className="h-2.5 w-2.5 fill-amber-300 text-amber-300" />
                <span className="text-amber-300">Paused</span>
              </>
            ) : (
              <span>SEC</span>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
