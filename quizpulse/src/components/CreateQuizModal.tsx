'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { FileText, Plus, Sparkles, Wand2, X } from 'lucide-react';

export interface QuizTemplatePreset {
  slug: string;
  title: string;
  category: string;
  questionCount: number;
  description: string;
  color: string;
}

export const QUIZ_TEMPLATE_PRESETS: QuizTemplatePreset[] = [
  {
    slug: 'science-fundamentals',
    title: 'General Science & Physics Sprint',
    category: 'Science',
    questionCount: 5,
    description: 'Newtonian laws, energy, atoms, and chemistry fundamentals.',
    color: '#1368CE',
  },
  {
    slug: 'cs-programming',
    title: 'Data Structures & Web Dev Trivia',
    category: 'Technology',
    questionCount: 5,
    description: 'HTTP codes, algorithms, Big-O, and TypeScript essentials.',
    color: '#46178F',
  },
  {
    slug: 'world-geography',
    title: 'World Capitals & Landmarks',
    category: 'Geography',
    questionCount: 5,
    description: 'Countries, oceans, mountain ranges, and cultural capitals.',
    color: '#26890C',
  },
  {
    slug: 'icebreaker-trivia',
    title: 'Team Icebreaker & Fun Facts',
    category: 'Trivia',
    questionCount: 4,
    description: 'Quick-fire true/false and pop-culture team warmups.',
    color: '#D89E00',
  },
];

interface CreateQuizModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAiFlow: (mode: 'pdf' | 'topic' | 'slides') => void;
}

export function CreateQuizModal({
  isOpen,
  onClose,
  onSelectAiFlow,
}: CreateQuizModalProps) {
  const router = useRouter();

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl overflow-hidden rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-black tracking-tight text-slate-900">
            Create new QuizPulse
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3 Core Creation Options Only */}
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectAiFlow('pdf');
            }}
            className="group flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-6 text-center transition hover:border-kahoot-purple/40 hover:bg-purple-50/40 hover:shadow-md"
          >
            <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-[#46178F] to-[#1368CE] text-white shadow-md transition group-hover:scale-105">
              <FileText className="h-9 w-9" />
              <Sparkles className="absolute right-2.5 top-2.5 h-4 w-4 text-yellow-300" />
            </div>
            <h3 className="mt-4 text-base font-black text-slate-900">
              PDF to QuizPulse
            </h3>
            <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-500">
              Create or extract questions from your PDF
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onSelectAiFlow('topic');
            }}
            className="group flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-6 text-center transition hover:border-kahoot-purple/40 hover:bg-purple-50/40 hover:shadow-md"
          >
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-[#6B21A8] to-[#46178F] text-white shadow-md transition group-hover:scale-105">
              <Wand2 className="h-9 w-9" />
            </div>
            <h3 className="mt-4 text-base font-black text-slate-900">
              Topic to QuizPulse
            </h3>
            <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-500">
              Create a QuizPulse based on a topic, URL, or Wikipedia
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              router.push('/creator');
            }}
            className="group flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-6 text-center transition hover:border-slate-300 hover:bg-slate-50 hover:shadow-md"
          >
            <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-[#F3F4F6] text-slate-700 transition group-hover:scale-105 group-hover:bg-slate-200/70">
              <Plus className="h-9 w-9 stroke-[2.5]" />
            </div>
            <h3 className="mt-4 text-base font-black text-slate-900">
              Blank canvas
            </h3>
            <p className="mt-1.5 text-xs font-medium leading-relaxed text-slate-500">
              Create from scratch
            </p>
          </button>
        </div>

        <div className="mt-7 flex justify-center">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-[#F3F4F6] px-8 py-2.5 text-sm font-bold text-slate-700 transition hover:bg-slate-200"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
