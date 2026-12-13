'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  BarChart3,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  FileText,
  FolderOpen,
  Gamepad2,
  Globe,
  Home,
  LayoutGrid,
  Loader2,
  Pencil,
  Play,
  Plus,
  PlusCircle,
  Presentation,
  Star,
  Trash2,
  Trophy,
  Users,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { useAuth } from '@/components/AuthProvider';
import { CreateQuizModal, QUIZ_TEMPLATE_PRESETS } from '@/components/CreateQuizModal';
import { AIQuizModal } from '@/components/AIQuizModal';
import type { QuizDTO, QuizQuestionDTO, WrongAnswerEntry } from '@/types/quiz';

interface GameReportSummary {
  _id: string;
  sessionId: string;
  pin: string;
  quizTitle: string;
  totalPlayers: number;
  totalQuestions: number;
  endedAt: string;
  players: Array<{
    nickname: string;
    avatar: string;
    finalScore: number;
    correctCount: number;
    totalAnswered: number;
    rank: number;
  }>;
  questionStats: Array<{
    questionId: string;
    prompt: string;
    correctRate: number;
    averageResponseTimeSec: number;
  }>;
  wrongAnswers?: WrongAnswerEntry[];
}

type SidebarSection = 'home' | 'discover' | 'library' | 'reports';

interface ToolbarCardItem {
  id: string;
  title: string;
  description: string;
  cta: string;
  aiAssisted?: boolean;
  icon: React.ComponentType<{ className?: string }>;
  action: () => void;
}

export function HomeDashboardView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading: authLoading } = useAuth();

  const rawSec = searchParams.get('section');
  const initialSection: SidebarSection =
    rawSec === 'discover' || rawSec === 'library' || rawSec === 'reports'
      ? rawSec
      : 'home';

  const [section, setSection] = useState<SidebarSection>(initialSection);
  const [favouritesOnly, setFavouritesOnly] = useState(false);

  const [quizzes, setQuizzes] = useState<QuizDTO[]>([]);
  const [reports, setReports] = useState<GameReportSummary[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [selectedReport, setSelectedReport] = useState<GameReportSummary | null>(null);
  const [error, setError] = useState('');

  // Toolbar horizontal carousel state (0..maxOffset across 7 cards, 4 visible)
  const [carouselOffset, setCarouselOffset] = useState(0);

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(
    searchParams.get('create') === '1'
  );
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiFocus, setAiFocus] = useState<'topic' | 'pdf' | 'wikipedia' | 'slides'>('topic');
  const [aiTopicPrefill, setAiTopicPrefill] = useState('');

  const draftQuestionsRef = React.useRef<QuizQuestionDTO[]>([]);

  useEffect(() => {
    const secParam = searchParams.get('section');
    if (
      secParam === 'home' ||
      secParam === 'discover' ||
      secParam === 'library' ||
      secParam === 'reports'
    ) {
      setSection(secParam);
    }
  }, [searchParams]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace('/login?next=/home');
    }
  }, [authLoading, user, router]);

  async function loadDashboardData() {
    setError('');
    try {
      const [qRes, rRes] = await Promise.all([
        fetch('/api/quizzes', { cache: 'no-store', credentials: 'include' }),
        fetch('/api/reports', { cache: 'no-store', credentials: 'include' }),
      ]);
      if (qRes.status === 401 || rRes.status === 401) {
        return;
      }
      if (qRes.ok) {
        const qData = await qRes.json();
        setQuizzes(qData.quizzes || []);
      }
      if (rRes.ok) {
        const rData = await rRes.json();
        setReports(rData.reports || []);
      }
    } catch {
      setError('Could not load library or reports. Refresh to retry.');
    } finally {
      setDataLoading(false);
    }
  }

  useEffect(() => {
    if (user) {
      void loadDashboardData();
    }
  }, [user]);

  function openAiFlow(
    focus: 'topic' | 'pdf' | 'wikipedia' | 'slides',
    presetTopic = ''
  ) {
    draftQuestionsRef.current = [];
    setAiFocus(focus);
    setAiTopicPrefill(presetTopic);
    setAiModalOpen(true);
  }

  function handleDashboardAiBatch(
    questions: QuizQuestionDTO[],
    isFirstBatch: boolean,
    mode: 'append' | 'replace',
    meta?: { topic?: string; agentLabel?: string }
  ) {
    if (isFirstBatch && mode === 'replace') {
      draftQuestionsRef.current = questions;
    } else if (isFirstBatch) {
      draftQuestionsRef.current = questions;
    } else {
      draftQuestionsRef.current = [...draftQuestionsRef.current, ...questions];
    }

    try {
      window.sessionStorage.setItem(
        'quizpulse_ai_draft',
        JSON.stringify({
          title: meta?.topic || 'AI Generated Quiz',
          questions: draftQuestionsRef.current,
          agentLabel: meta?.agentLabel,
        })
      );
    } catch {
      // Ignore storage limit
    }
  }

  function handleAiModalCloseAfterGen() {
    setAiModalOpen(false);
    if (draftQuestionsRef.current.length > 0) {
      router.push('/creator?fromAi=1');
    }
  }

  async function handleHostLive(quizId: string) {
    setLaunchingId(quizId);
    setError('');
    try {
      const res = await fetch('/api/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ quizId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not launch session');
      router.push(`/host/${data.sessionId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to host quiz');
      setLaunchingId(null);
    }
  }

  async function handleToggleStar(quiz: QuizDTO) {
    const nextStar = !quiz.isStarred;
    setQuizzes((prev) =>
      prev.map((q) => (q._id === quiz._id ? { ...q, isStarred: nextStar } : q))
    );
    try {
      await fetch(`/api/quizzes/${quiz._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: quiz.title,
          description: quiz.description || '',
          category: quiz.category || 'General',
          coverColor: quiz.coverColor || '#46178F',
          themeId: quiz.themeId || 'royal-3d',
          customThemeUrl: quiz.customThemeUrl || '',
          isStarred: nextStar,
          questions: quiz.questions,
        }),
      });
    } catch {
      // Revert quietly
    }
  }

  async function handleDuplicateQuiz(quiz: QuizDTO) {
    setDuplicatingId(quiz._id);
    try {
      const res = await fetch('/api/quizzes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          title: `${quiz.title} (Copy)`.slice(0, 120),
          description: quiz.description || '',
          category: quiz.category || 'General',
          coverColor: quiz.coverColor || '#46178F',
          themeId: quiz.themeId || 'royal-3d',
          customThemeUrl: quiz.customThemeUrl || '',
          questions: quiz.questions || [],
        }),
      });
      const data = await res.json();
      if (res.ok && data.quiz) {
        setQuizzes((prev) => [data.quiz, ...prev]);
      }
    } finally {
      setDuplicatingId(null);
    }
  }

  async function handleDeleteQuiz(quizId: string) {
    setDeletingId(quizId);
    try {
      const res = await fetch(`/api/quizzes/${quizId}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setQuizzes((prev) => prev.filter((q) => q._id !== quizId));
        setConfirmDeleteId(null);
      }
    } finally {
      setDeletingId(null);
    }
  }

  // Toolbar without "New! Canva integration" and without "Language Learning"
  const toolbarCards: ToolbarCardItem[] = [
    {
      id: 'create-quizpulse',
      title: 'Create QuizPulse',
      description:
        'Create fun, interactive quizzes to engage and inspire learning',
      cta: 'Create quiz',
      icon: Plus,
      action: () => setCreateModalOpen(true),
    },
    {
      id: 'ai-generator',
      title: 'AI generator',
      description: 'Save time and create quizzes with AI generator',
      cta: 'Start creating',
      aiAssisted: true,
      icon: Wand2,
      action: () => openAiFlow('topic'),
    },
    {
      id: 'wikipedia',
      title: 'Create QuizPulse with Wikipedia',
      description: 'Select a Wikipedia article and turn it into a quiz',
      cta: 'Start creating',
      aiAssisted: true,
      icon: Globe,
      action: () => openAiFlow('wikipedia', 'Wikipedia Topic'),
    },
    {
      id: 'from-pdf',
      title: 'Create QuizPulse from PDF',
      description: 'Create a quiz from your PDF file with one click',
      cta: 'Upload PDF file',
      aiAssisted: true,
      icon: FileText,
      action: () => openAiFlow('pdf'),
    },
    {
      id: 'sync-slides',
      title: 'Sync with your existing slides',
      description: 'Sync with Google Slides, PowerPoint, Keynote or PDF',
      cta: 'Connect to Google Slides',
      icon: Presentation,
      action: () => openAiFlow('slides'),
    },
    {
      id: 'templates',
      title: 'QuizPulse templates',
      description: 'Use templates for quick and easy quiz creation',
      cta: 'Choose template',
      icon: LayoutGrid,
      action: () => router.push('/creator?template=science-fundamentals'),
    },
  ];

  const maxOffset = Math.max(0, toolbarCards.length - 4);

  const visibleQuizzes = useMemo(() => {
    if (!favouritesOnly) return quizzes;
    return quizzes.filter((q) => q.isStarred);
  }, [quizzes, favouritesOnly]);

  if (authLoading || !user) {
    return (
      <div className="min-h-screen bg-[#F5F5F7]">
        <Navbar />
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-9 w-9 animate-spin text-kahoot-purple" />
        </div>
      </div>
    );
  }

  const sidebarItems: Array<{
    id: SidebarSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'library', label: 'Library', icon: FolderOpen },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
  ];

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <Navbar onOpenCreateQuizPulse={() => setCreateModalOpen(true)} />

      <div className="mx-auto flex max-w-[1600px] items-start gap-6 px-3 py-5 sm:px-5">
        {/* LEFT NAVIGATION SIDEBAR — Enlarged medium navigation card */}
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <nav className="space-y-2">
              {sidebarItems.map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setFavouritesOnly(false);
                      setSection(item.id);
                    }}
                    className={`flex w-full items-center gap-3.5 rounded-xl px-4 py-3.5 text-base font-medium transition ${
                      active
                        ? 'bg-[#46178F] text-white shadow-sm'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-950'
                    }`}
                  >
                    <item.icon className="h-5 w-5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </aside>

        {/* CENTER + RIGHT AREA */}
        <div className="min-w-0 flex-1">
          {/* Mobile Section Strip */}
          <div className="mb-4 flex gap-2 overflow-x-auto pb-1 lg:hidden">
            {sidebarItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setFavouritesOnly(false);
                  setSection(item.id);
                }}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold ${
                  section === item.id
                    ? 'bg-[#46178F] text-white'
                    : 'bg-white text-slate-700 shadow-sm'
                }`}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {error}
            </div>
          )}

          {/* HOME SECTION (Cleaned: no promo banner, no Canva card, no To-do list) */}
          {section === 'home' && (
            <div className="space-y-6">
              {/* YOUR TOOLBAR — 4-Visible Horizontal Carousel */}
              <section>
                <h2 className="mb-3 text-sm font-black text-slate-900">
                  Your toolbar
                </h2>

                <div className="relative">
                  {carouselOffset > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setCarouselOffset((o) => Math.max(0, o - 1))
                      }
                      aria-label="Previous toolbar cards"
                      className="absolute -left-3 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-md transition hover:scale-105 hover:bg-slate-50"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  )}

                  {carouselOffset < maxOffset && (
                    <button
                      type="button"
                      onClick={() =>
                        setCarouselOffset((o) => Math.min(maxOffset, o + 1))
                      }
                      aria-label="Next toolbar cards"
                      className="absolute -right-3 top-1/2 z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-md transition hover:scale-105 hover:bg-slate-50"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  )}

                  <div className="overflow-hidden">
                    <div
                      className="flex gap-3 transition-transform duration-300 ease-out"
                      style={{
                        transform: `translateX(calc(-${carouselOffset} * (25% + 0.1875rem)))`,
                      }}
                    >
                      {toolbarCards.map((card) => (
                        <button
                          key={card.id}
                          type="button"
                          onClick={card.action}
                          className="group relative flex min-h-[126px] w-full shrink-0 flex-col justify-between rounded-xl bg-gradient-to-br from-[#46178F] to-[#5C24B8] p-4 text-left text-white shadow-sm transition hover:brightness-110 sm:w-[calc(50%-0.375rem)] xl:w-[calc(25%-0.5625rem)]"
                        >
                          {card.aiAssisted && (
                            <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-amber-300 px-2 py-0.5 text-[10px] font-black text-slate-950 shadow-sm">
                              <Zap className="h-2.5 w-2.5 fill-slate-950" />
                              <span>AI assisted</span>
                            </span>
                          )}

                          <div className="flex items-start gap-3">
                            <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/25 bg-white/10">
                              <card.icon className="h-4 w-4 text-white" />
                            </span>
                            <div className={card.aiAssisted ? 'pr-16' : ''}>
                              <div className="text-sm font-black leading-snug">
                                {card.title}
                              </div>
                              <p className="mt-1 line-clamp-2 text-[11px] font-medium leading-relaxed text-purple-100">
                                {card.description}
                              </p>
                            </div>
                          </div>

                          <span className="mt-3 text-xs font-extrabold text-white underline-offset-2 group-hover:underline">
                            {card.cta}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </section>

              {/* CLEAN LOWER WORKSPACE: QUICK RECENT QUIZZES + TEMPLATES + YOUR ACTIVITY */}
              <div className="grid items-start gap-6 xl:grid-cols-12">
                <div className="space-y-6 xl:col-span-8">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-center justify-between pb-4">
                    <h2 className="text-base font-black text-slate-900">
                      Recent Quizzes
                    </h2>
                    <button
                      type="button"
                      onClick={() => setSection('library')}
                      className="text-xs font-bold text-[#1368CE] hover:underline"
                    >
                      Open full library &rarr;
                    </button>
                  </div>

                  {dataLoading ? (
                    <div className="flex justify-center py-10">
                      <Loader2 className="h-6 w-6 animate-spin text-kahoot-purple" />
                    </div>
                  ) : quizzes.length === 0 ? (
                    <div className="rounded-xl border-2 border-dashed border-slate-200 p-8 text-center">
                      <p className="text-sm font-bold text-slate-700">
                        No quizzes created yet
                      </p>
                      <button
                        type="button"
                        onClick={() => setCreateModalOpen(true)}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-kahoot-purple px-4 py-2 text-xs font-extrabold text-white"
                      >
                        <PlusCircle className="h-4 w-4" />
                        <span>Create QuizPulse</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {quizzes.slice(0, 4).map((q) => (
                        <div
                          key={q._id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3.5 transition hover:border-kahoot-purple/40"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-sm font-extrabold text-slate-900">
                              {q.title}
                            </div>
                            <div className="mt-0.5 text-xs font-semibold text-slate-500">
                              {q.questions?.length || 0} Qs • {q.category || 'General'}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <Link
                              href={`/creator?quizId=${q._id}`}
                              className="rounded-lg bg-slate-100 p-2 text-slate-700 hover:bg-slate-200"
                              title="Edit quiz"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => handleHostLive(q._id)}
                              disabled={launchingId === q._id}
                              className="inline-flex items-center gap-1 rounded-lg bg-kahoot-green px-3 py-1.5 text-xs font-extrabold text-white hover:bg-[#1f7209] disabled:opacity-60"
                            >
                              {launchingId === q._id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Play className="h-3.5 w-3.5 fill-current" />
                              )}
                              <span>Host</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Starter Templates Preview in Home to keep workspace vibrant and balanced */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <div className="flex items-center justify-between pb-4">
                      <h2 className="text-base font-black text-slate-900">
                        Quick-Start Templates
                      </h2>
                      <button
                        type="button"
                        onClick={() => setSection('discover')}
                        className="text-xs font-bold text-[#1368CE] hover:underline"
                      >
                        Browse all &rarr;
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {QUIZ_TEMPLATE_PRESETS.map((tpl) => (
                        <button
                          key={tpl.slug}
                          type="button"
                          onClick={() => router.push(`/creator?template=${tpl.slug}`)}
                          className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 p-3.5 text-left transition hover:border-kahoot-purple/40 hover:bg-purple-50/30"
                        >
                          <div className="min-w-0">
                            <span
                              className="inline-block rounded-md px-2 py-0.5 text-[10px] font-extrabold text-white"
                              style={{ backgroundColor: tpl.color }}
                            >
                              {tpl.category}
                            </span>
                            <div className="mt-1.5 truncate text-sm font-extrabold text-slate-900">
                              {tpl.title}
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-xs font-medium text-slate-500">
                              {tpl.description}
                            </p>
                          </div>
                          <span className="shrink-0 text-xs font-extrabold text-kahoot-purple">
                            Use &rarr;
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Your activity sidebar */}
                <div className="space-y-4 xl:col-span-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                    <h2 className="text-base font-black text-slate-900">
                      Your activity
                    </h2>

                    <div className="mt-4 space-y-4">
                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                          <BookOpen className="h-5 w-5" />
                        </span>
                        <div>
                          <div className="text-sm font-extrabold text-slate-900">
                            Discover templates
                          </div>
                          <button
                            type="button"
                            onClick={() => setSection('discover')}
                            className="text-xs font-bold text-[#1368CE] hover:underline"
                          >
                            View all
                          </button>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                          <FolderOpen className="h-5 w-5" />
                        </span>
                        <div>
                          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                            <span>Your quizzes</span>
                            <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-black text-kahoot-purple">
                              {quizzes.length}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setFavouritesOnly(false);
                              setSection('library');
                            }}
                            className="text-xs font-bold text-[#1368CE] hover:underline"
                          >
                            View all
                          </button>
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                          <Star className="h-5 w-5" />
                        </span>
                        <div>
                          <div className="text-sm font-extrabold text-slate-900">
                            Favourites
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setFavouritesOnly(true);
                              setSection('library');
                            }}
                            className="text-xs font-bold text-[#1368CE] hover:underline"
                          >
                            View all
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-purple-200 bg-gradient-to-br from-[#46178F] to-[#1368CE] p-5 text-white shadow-sm">
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-yellow-300">
                      <Gamepad2 className="h-4 w-4" />
                      <span>Live Multiplayer</span>
                    </div>
                    <h3 className="mt-1.5 text-base font-black">
                      Ready to run a live room?
                    </h3>
                    <p className="mt-1 text-xs text-purple-100">
                      Host any quiz in your library or join with a 6-digit Game PIN.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setSection('library')}
                        className="rounded-lg bg-white px-3 py-1.5 text-xs font-extrabold text-kahoot-purple hover:bg-purple-50"
                      >
                        Open Library
                      </button>
                      <Link
                        href="/join"
                        className="rounded-lg bg-white/15 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-white/25"
                      >
                        Join with PIN
                      </Link>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* LIBRARY SECTION */}
          {section === 'library' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-black text-slate-900">
                    {favouritesOnly ? 'Favourite Quizzes' : 'My Quiz Library'}
                  </h1>
                  <p className="text-sm font-medium text-slate-500">
                    Launch live games, edit questions in Quiz Creator Studio, or duplicate sets.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {favouritesOnly && (
                    <button
                      type="button"
                      onClick={() => setFavouritesOnly(false)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      Show All ({quizzes.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-kahoot-purple px-4 py-2.5 text-sm font-extrabold text-white shadow-btn-3d-sm hover:bg-kahoot-darkPurple"
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>New QuizPulse</span>
                  </button>
                </div>
              </div>

              {dataLoading ? (
                <div className="flex justify-center py-20">
                  <Loader2 className="h-8 w-8 animate-spin text-kahoot-purple" />
                </div>
              ) : visibleQuizzes.length === 0 ? (
                <div className="rounded-3xl border-2 border-dashed border-slate-300 bg-white p-12 text-center">
                  <h2 className="text-xl font-extrabold text-slate-900">
                    No quizzes found
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-500">
                    Create a quiz from scratch, PDF, Excel, photo, or AI topic!
                  </p>
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-kahoot-purple px-5 py-3 text-sm font-extrabold text-white shadow-btn-3d-sm"
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>Create New QuizPulse</span>
                  </button>
                </div>
              ) : (
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleQuizzes.map((quiz) => (
                    <div
                      key={quiz._id}
                      className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:shadow-md"
                    >
                      <div>
                        <div
                          className="flex h-24 items-end justify-between p-4 text-white"
                          style={{ backgroundColor: quiz.coverColor || '#46178F' }}
                        >
                          <span className="rounded-lg bg-black/25 px-2.5 py-1 text-xs font-bold backdrop-blur-sm">
                            {quiz.category || 'General'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleStar(quiz)}
                              title="Toggle favourite"
                              className="rounded-lg bg-black/20 p-1.5 text-white hover:bg-black/35"
                            >
                              <Star
                                className={`h-3.5 w-3.5 ${
                                  quiz.isStarred ? 'fill-yellow-300 text-yellow-300' : ''
                                }`}
                              />
                            </button>
                            <span className="rounded-lg bg-white/20 px-2.5 py-1 text-xs font-extrabold">
                              {quiz.questions?.length || 0} Qs
                            </span>
                          </div>
                        </div>

                        <div className="p-5">
                          <h3 className="line-clamp-1 text-lg font-extrabold text-slate-900">
                            {quiz.title}
                          </h3>
                          <p className="mt-1 line-clamp-2 min-h-[40px] text-sm text-slate-500">
                            {quiz.description || 'Ready to host live with 3D classroom stages & sound FX.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-3">
                        {confirmDeleteId === quiz._id ? (
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="text-xs font-extrabold text-red-700">
                              Delete quiz?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg bg-slate-200 px-2.5 py-1.5 text-xs font-bold text-slate-700"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === quiz._id}
                                onClick={() => handleDeleteQuiz(quiz._id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-extrabold text-white"
                              >
                                Yes, Delete
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1">
                              <Link
                                href={`/creator?quizId=${quiz._id}`}
                                prefetch={false}
                                className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-200 hover:text-slate-900"
                                title="Edit quiz in Studio"
                              >
                                <Pencil className="h-4 w-4" />
                              </Link>
                              <button
                                type="button"
                                onClick={() => handleDuplicateQuiz(quiz)}
                                disabled={duplicatingId === quiz._id}
                                className="rounded-lg p-2 text-slate-600 transition hover:bg-slate-200 hover:text-slate-900 disabled:opacity-50"
                                title="Duplicate quiz"
                              >
                                {duplicatingId === quiz._id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Copy className="h-4 w-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(quiz._id)}
                                className="rounded-lg p-2 text-slate-500 transition hover:bg-red-100 hover:text-red-700"
                                title="Delete quiz"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleHostLive(quiz._id)}
                              disabled={launchingId === quiz._id}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-kahoot-green px-4 py-2 text-sm font-extrabold text-white shadow-btn-3d-sm transition hover:bg-[#1f7209] disabled:opacity-60"
                            >
                              {launchingId === quiz._id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Play className="h-4 w-4 fill-current" />
                              )}
                              <span>Host Live</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* REPORTS SECTION */}
          {section === 'reports' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-2xl font-black text-slate-900">
                  Game Reports &amp; Wrong Answers Analytics
                </h1>
                <p className="text-sm font-medium text-slate-500">
                  Click any completed session to inspect standings, accuracy, and per-person wrong answer breakdowns.
                </p>
              </div>

              {reports.length === 0 ? (
                <div className="rounded-3xl bg-white p-12 text-center shadow-sm">
                  <BarChart3 className="mx-auto h-10 w-10 text-slate-400" />
                  <h2 className="mt-3 text-lg font-extrabold text-slate-900">
                    No completed games yet
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Host a live quiz from your Library to generate player rankings and wrong answer reports.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {reports.map((report) => {
                    const winner = report.players?.[0];
                    return (
                      <div
                        key={report._id}
                        onClick={() => setSelectedReport(report)}
                        className="flex cursor-pointer flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-kahoot-purple/40 hover:shadow-md"
                      >
                        <div>
                          <h3 className="text-lg font-extrabold text-slate-900">
                            {report.quizTitle}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <Users className="h-3.5 w-3.5" />
                              {report.totalPlayers} players
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3.5 w-3.5" />
                              {new Date(report.endedAt).toLocaleString()}
                            </span>
                            <span>PIN {report.pin}</span>
                          </div>
                        </div>

                        {winner && (
                          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3.5 py-2 text-sm font-bold text-amber-900">
                            <Trophy className="h-4 w-4 text-amber-500" />
                            <span>
                              {winner.avatar} {winner.nickname} ({winner.finalScore.toLocaleString()} pts)
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* DISCOVER SECTION */}
          {section === 'discover' && (
            <div className="space-y-6">
              <div className="rounded-3xl bg-gradient-to-r from-[#46178F] to-[#1368CE] p-6 text-white shadow-md sm:p-8">
                <h1 className="text-2xl font-black sm:text-3xl">
                  Discover Templates &amp; AI Starters
                </h1>
                <p className="mt-2 max-w-2xl text-sm font-medium text-purple-100">
                  Start with a pre-built QuizPulse template or launch the AI Quiz Builder with your own notes, PDF, or Excel sheet.
                </p>
                <div className="mt-4 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => openAiFlow('topic')}
                    className="rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-kahoot-purple shadow-sm hover:bg-purple-50"
                  >
                    Launch AI Generator
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('home')}
                    className="rounded-xl bg-white/15 px-4 py-2 text-xs font-extrabold text-white hover:bg-white/25"
                  >
                    Back to Home
                  </button>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {QUIZ_TEMPLATE_PRESETS.map((tpl) => (
                  <button
                    key={tpl.slug}
                    type="button"
                    onClick={() => router.push(`/creator?template=${tpl.slug}`)}
                    className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-kahoot-purple hover:shadow-md"
                  >
                    <div>
                      <span
                        className="inline-block rounded-lg px-2.5 py-0.5 text-[11px] font-extrabold text-white"
                        style={{ backgroundColor: tpl.color }}
                      >
                        {tpl.category}
                      </span>
                      <h3 className="mt-3 text-base font-black text-slate-900">
                        {tpl.title}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {tpl.description}
                      </p>
                    </div>
                    <span className="mt-4 text-xs font-extrabold text-kahoot-purple">
                      Open in Quiz Creator &rarr;
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Report Detail Modal */}
      {selectedReport && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-2xl font-black text-slate-900">
                  {selectedReport.quizTitle}
                </h2>
                <p className="text-xs font-semibold text-slate-500">
                  PIN {selectedReport.pin} • {selectedReport.totalPlayers} Players •{' '}
                  {new Date(selectedReport.endedAt).toLocaleString()}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-slate-500">
                  Player Standings
                </h3>
                <div className="space-y-2">
                  {(selectedReport.players || []).map((p) => (
                    <div
                      key={`${p.rank}-${p.nickname}`}
                      className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm font-bold"
                    >
                      <div className="flex items-center gap-2">
                        <span className="w-6 text-slate-400">#{p.rank}</span>
                        <span>{p.avatar}</span>
                        <span>{p.nickname}</span>
                      </div>
                      <div className="text-right">
                        <div className="text-kahoot-purple">
                          {p.finalScore.toLocaleString()}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {p.correctCount}/{selectedReport.totalQuestions} correct
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-slate-500">
                  Question Accuracy
                </h3>
                <div className="space-y-2.5">
                  {(selectedReport.questionStats || []).map((qs, idx) => (
                    <div
                      key={qs.questionId}
                      className="rounded-xl border border-slate-200 p-3"
                    >
                      <div className="text-xs font-bold text-slate-800">
                        Q{idx + 1}. {qs.prompt}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs font-bold">
                        <span className="text-emerald-700">
                          {qs.correctRate}% correct
                        </span>
                        <span className="text-slate-500">
                          Avg {qs.averageResponseTimeSec}s
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {selectedReport.wrongAnswers && selectedReport.wrongAnswers.length > 0 && (
              <div className="mt-6 border-t border-slate-100 pt-5">
                <h3 className="mb-3 text-sm font-extrabold uppercase tracking-wider text-red-600">
                  Wrong Answers Breakdown ({selectedReport.wrongAnswers.length})
                </h3>
                <div className="max-h-72 overflow-y-auto overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] font-extrabold uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Question No.</th>
                        <th className="px-3 py-2.5">Person</th>
                        <th className="px-3 py-2.5">Wrong Attempted Option</th>
                        <th className="px-3 py-2.5">Correct Answer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedReport.wrongAnswers.map((w, idx) => (
                        <tr key={`${w.questionNumber}-${w.playerToken}-${idx}`}>
                          <td className="px-3 py-2.5 align-top">
                            <span className="rounded bg-kahoot-purple/10 px-2 py-0.5 font-black text-kahoot-purple">
                              Q{w.questionNumber}
                            </span>
                            <div className="mt-1 max-w-[220px] truncate font-semibold text-slate-700">
                              {w.questionPrompt}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 align-top font-bold text-slate-800">
                            {w.playerAvatar} {w.playerName}
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <span className="inline-block rounded-lg bg-red-50 px-2 py-1 font-bold text-red-700 ring-1 ring-red-200">
                              {w.selectedOptionText}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 align-top">
                            <span className="inline-block rounded-lg bg-emerald-50 px-2 py-1 font-bold text-emerald-700 ring-1 ring-emerald-200">
                              {w.correctOptionTexts?.join(', ') || '—'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create New QuizPulse Modal */}
      <CreateQuizModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onSelectAiFlow={(flow) => openAiFlow(flow)}
      />

      {/* AI Quiz Generator Modal */}
      <AIQuizModal
        isOpen={aiModalOpen}
        initialFocus={aiFocus}
        initialTopic={aiTopicPrefill}
        onClose={handleAiModalCloseAfterGen}
        onBatchQuestions={handleDashboardAiBatch}
      />
    </div>
  );
}
