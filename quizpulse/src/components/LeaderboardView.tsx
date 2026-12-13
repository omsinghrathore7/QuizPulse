'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { Flame, Trophy } from 'lucide-react';
import type { PublicPlayer } from '@/types/quiz';

interface LeaderboardViewProps {
  players: PublicPlayer[];
}

export function LeaderboardView({ players }: LeaderboardViewProps) {
  const top5 = players.slice(0, 5);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-3">
      <div className="mb-6 flex items-center justify-center gap-2.5 text-white">
        <Trophy className="h-7 w-7 text-yellow-300" />
        <h2 className="text-3xl font-extrabold tracking-tight">Scoreboard</h2>
      </div>

      {top5.length === 0 ? (
        <div className="rounded-2xl bg-white/10 p-8 text-center text-lg font-bold text-white">
          No players scored yet.
        </div>
      ) : (
        top5.map((player, index) => {
          const delta = Math.max(0, player.score - player.previousScore);
          return (
            <motion.div
              key={player.playerToken}
              layout
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.08, type: 'spring', stiffness: 160 }}
              className={`flex items-center justify-between rounded-2xl px-5 py-4 shadow-lg ${
                index === 0
                  ? 'bg-white text-slate-900 ring-4 ring-yellow-400'
                  : 'bg-white/95 text-slate-900'
              }`}
            >
              <div className="flex items-center gap-4">
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-xl text-base font-extrabold ${
                    index === 0
                      ? 'bg-yellow-400 text-slate-900'
                      : index === 1
                      ? 'bg-slate-200 text-slate-800'
                      : index === 2
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {index + 1}
                </span>
                <span className="text-2xl">{player.avatar}</span>
                <div>
                  <div className="text-lg font-extrabold">{player.nickname}</div>
                  {player.streak >= 2 && (
                    <div className="inline-flex items-center gap-1 text-xs font-bold text-orange-600">
                      <Flame className="h-3.5 w-3.5 fill-orange-500" />
                      <span>{player.streak} streak</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="text-right">
                <div className="text-xl font-black tabular-nums text-kahoot-purple">
                  {player.score.toLocaleString()}
                </div>
                {delta > 0 && (
                  <motion.div
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="text-xs font-extrabold text-emerald-600"
                  >
                    +{delta.toLocaleString()}
                  </motion.div>
                )}
              </div>
            </motion.div>
          );
        })
      )}
    </div>
  );
}
