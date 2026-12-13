'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { ShapeIcon } from './ShapeIcon';
import { OPTION_STYLE_MAP, type OptionColor } from '@/types/quiz';

interface OptionItem {
  id: string;
  text: string;
  color: OptionColor;
}

interface QuestionBarChartProps {
  options: OptionItem[];
  optionCounts: Record<string, number>;
  correctOptionIds: string[];
  explanation?: string;
}

export function QuestionBarChart({
  options,
  optionCounts,
  correctOptionIds,
  explanation,
}: QuestionBarChartProps) {
  const maxCount = Math.max(1, ...options.map((o) => optionCounts[o.id] || 0));

  return (
    <div className="space-y-6">
      <div
        className={`mx-auto grid max-w-4xl items-end gap-4 pt-6 ${
          options.length === 2 ? 'grid-cols-2 max-w-xl' : 'grid-cols-4'
        }`}
      >
        {options.map((opt) => {
          const count = optionCounts[opt.id] || 0;
          const heightPct = Math.max(10, Math.round((count / maxCount) * 100));
          const isCorrect = correctOptionIds.includes(opt.id);
          const style = OPTION_STYLE_MAP[opt.color];

          return (
            <div key={opt.id} className="flex flex-col items-center">
              <div className="mb-2 flex items-center gap-1.5 text-lg font-extrabold text-slate-800">
                <span>{count}</span>
                {isCorrect && (
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                    <Check className="h-4 w-4 stroke-[3]" />
                  </span>
                )}
              </div>

              <div className="flex h-44 w-full items-end justify-center rounded-xl bg-slate-100 p-2">
                <motion.div
                  initial={{ height: 0 }}
                  animate={{ height: `${heightPct}%` }}
                  transition={{ type: 'spring', stiffness: 120, damping: 16 }}
                  className={`w-full rounded-lg ${style.bg} ${
                    isCorrect ? 'ring-4 ring-emerald-400' : 'opacity-75'
                  }`}
                />
              </div>

              <div
                className={`mt-3 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-white shadow-sm ${
                  style.bg
                } ${!isCorrect ? 'opacity-60' : ''}`}
              >
                <ShapeIcon color={opt.color} className="h-4 w-4 shrink-0" />
                <span className="truncate text-xs font-bold sm:text-sm">
                  {opt.text}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {explanation && (
        <div className="mx-auto max-w-3xl rounded-2xl border border-indigo-200 bg-indigo-50 px-5 py-3.5 text-center text-sm font-semibold text-indigo-950">
          <span className="mr-1.5 font-extrabold uppercase tracking-wide text-indigo-700">
            Explanation:
          </span>
          {explanation}
        </div>
      )}
    </div>
  );
}
