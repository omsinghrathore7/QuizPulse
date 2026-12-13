'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Bot,
  CheckCircle2,
  Clock,
  Compass,
  FileSpreadsheet,
  Gamepad2,
  Globe,
  GraduationCap,
  Image as ImageIcon,
  Layers,
  LayoutDashboard,
  Play,
  PlusSquare,
  Presentation,
  RotateCw,
  Search,
  Sparkles,
  Trophy,
  Wand2,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';

type HeaderTab = 'discover' | 'study' | 'present' | 'make' | 'join';

interface DiscoverCard {
  id: string;
  title: string;
  category: string;
  questionCount: number;
  difficulty: string;
  imageUrl: string;
  templateSlug: string;
}

const DISCOVER_QUIZZES: DiscoverCard[] = [
  {
    id: 'science-fundamentals',
    title: 'General Science & Chemistry Lab',
    category: 'Science',
    questionCount: 10,
    difficulty: 'Medium',
    imageUrl: '/images/questions/science-lab.svg',
    templateSlug: 'science-fundamentals',
  },
  {
    id: 'cs-programming',
    title: 'Data Structures & Web Architecture',
    category: 'Technology',
    questionCount: 12,
    difficulty: 'Hard',
    imageUrl: '/images/questions/coding-screen.svg',
    templateSlug: 'cs-programming',
  },
  {
    id: 'physics-circuits',
    title: 'Physics, Circuits & Energy Laws',
    category: 'Physics',
    questionCount: 15,
    difficulty: 'Medium',
    imageUrl: '/images/questions/physics-electricity.svg',
    templateSlug: 'science-fundamentals',
  },
  {
    id: 'world-geography',
    title: 'World Geography & Capitals Challenge',
    category: 'Geography',
    questionCount: 15,
    difficulty: 'Easy',
    imageUrl: '/images/questions/world-map.svg',
    templateSlug: 'world-geography',
  },
  {
    id: 'economics-markets',
    title: 'Macroeconomics & Financial Literacy',
    category: 'Economics',
    questionCount: 10,
    difficulty: 'Medium',
    imageUrl: '/images/questions/economics-finance.svg',
    templateSlug: 'science-fundamentals',
  },
  {
    id: 'literature-classics',
    title: 'World Literature & Literary Devices',
    category: 'Literature',
    questionCount: 12,
    difficulty: 'Easy',
    imageUrl: '/images/questions/literature-books.svg',
    templateSlug: 'world-geography',
  },
];

const STUDY_FLASHCARDS = [
  {
    topic: 'Physics',
    question: "Which law states that voltage across a conductor is proportional to current (V = I × R)?",
    answer: "Ohm's Law — formulated by Georg Simon Ohm in 1827.",
  },
  {
    topic: 'Web Dev',
    question: 'Which HTTP status code confirms a new resource was created on the server?',
    answer: '201 Created — commonly returned by POST API endpoints.',
  },
  {
    topic: 'Biology',
    question: 'Which part of the brain coordinates balance, posture, and fine motor movement?',
    answer: 'The Cerebellum (located beneath the occipital lobes).',
  },
  {
    topic: 'Chemistry',
    question: 'What is the chemical symbol and atomic number of Gold?',
    answer: 'Au — atomic number 79 (from the Latin "aurum").',
  },
];

export default function LandingPage() {
  const router = useRouter();
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<HeaderTab>('join');
  const [pin, setPin] = useState('');
  const [lang, setLang] = useState<'EN' | 'HI' | 'ES'>('EN');

  // Discover state
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverCat, setDiscoverCat] = useState('All');

  // Study interactive flashcard state
  const [cardIdx, setCardIdx] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);

  // Legal/Info modal state
  const [infoModal, setInfoModal] = useState<'terms' | 'privacy' | null>(null);

  function handleQuickJoin(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = pin.replace(/\D/g, '').slice(0, 6);
    if (cleaned) {
      router.push(`/join?pin=${cleaned}`);
    } else {
      router.push('/join');
    }
  }

  const navItems: Array<{
    id: HeaderTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeBg: string;
  }> = [
    {
      id: 'discover',
      label: 'Discover',
      icon: Compass,
      badgeBg: 'bg-emerald-500 text-white',
    },
    {
      id: 'study',
      label: 'Study',
      icon: GraduationCap,
      badgeBg: 'bg-amber-400 text-slate-950',
    },
    {
      id: 'present',
      label: 'Present',
      icon: Play,
      badgeBg: 'bg-sky-500 text-white',
    },
    {
      id: 'make',
      label: 'Make',
      icon: PlusSquare,
      badgeBg: 'bg-rose-500 text-white',
    },
    {
      id: 'join',
      label: 'Join',
      icon: Gamepad2,
      badgeBg: 'bg-teal-400 text-slate-950',
    },
  ];

  const filteredDiscover = DISCOVER_QUIZZES.filter((q) => {
    const matchesCat = discoverCat === 'All' || q.category === discoverCat;
    const matchesQuery =
      !discoverQuery.trim() ||
      q.title.toLowerCase().includes(discoverQuery.toLowerCase()) ||
      q.category.toLowerCase().includes(discoverQuery.toLowerCase());
    return matchesCat && matchesQuery;
  });

  const currentCard = STUDY_FLASHCARDS[cardIdx % STUDY_FLASHCARDS.length];

  return (
    <div className="quizpulse-arena-bg relative flex min-h-screen flex-col overflow-hidden text-white">
      {/* Original QuizPulse Architectural Glow & Pulse Rings (Unique Visual Motif) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute -left-32 top-1/4 h-[460px] w-[460px] rotate-12 rounded-[64px] border border-cyan-300/15 bg-gradient-to-br from-cyan-400/10 to-transparent"
        />
        <div className="absolute -right-24 top-12 h-[540px] w-[540px] rounded-full border border-teal-300/15 bg-gradient-to-bl from-teal-400/15 via-cyan-500/5 to-transparent" />
        <div className="absolute bottom-[-120px] left-1/3 h-80 w-80 rounded-full border border-sky-300/10 bg-sky-400/10 blur-3xl" />
      </div>

      {/* TOP HORIZONTAL NAVIGATION HEADER (Inspired by reference bar, uniquely QuizPulse) */}
      <header className="relative z-30 border-b border-white/10 bg-[#041220]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1520px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Brand Crest */}
            <button
              type="button"
              onClick={() => setActiveTab('join')}
              className="mr-2 flex items-center gap-2 rounded-xl px-1.5 py-1 text-left transition hover:opacity-90"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-emerald-400 text-slate-950 shadow-sm">
                <Activity className="h-4 w-4 stroke-[2.75]" />
              </span>
              <span className="text-xl font-black tracking-tight text-white">
                Quiz<span className="text-cyan-300">Pulse</span>
              </span>
            </button>

            {/* Top Pill Navigation */}
            <nav
              aria-label="Primary sections"
              className="flex flex-wrap items-center gap-1.5 sm:gap-2"
            >
              {navItems.map((item) => {
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-extrabold transition sm:text-sm ${
                      isActive
                        ? 'border-cyan-300/60 bg-gradient-to-r from-[#0F4C81] to-[#0D9488] text-white shadow-[0_0_18px_rgba(20,184,166,0.35)]'
                        : 'border-white/10 bg-white/[0.06] text-slate-200 hover:border-white/25 hover:bg-white/[0.12] hover:text-white'
                    }`}
                  >
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-md ${item.badgeBg}`}
                    >
                      <item.icon className="h-3.5 w-3.5" />
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right Action Strip */}
          <div className="flex items-center gap-2">
            <Link
              href={user ? '/home' : '/login?next=/home'}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-300/30 bg-white/10 px-3.5 py-1.5 text-xs font-extrabold text-white backdrop-blur transition hover:bg-white/20"
            >
              <LayoutDashboard className="h-3.5 w-3.5 text-cyan-300" />
              <span>{user ? 'Host Dashboard' : 'Host Sign In'}</span>
            </Link>

            <button
              type="button"
              onClick={() =>
                setLang((prev) =>
                  prev === 'EN' ? 'HI' : prev === 'HI' ? 'ES' : 'EN'
                )
              }
              title="Switch display language code"
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-black text-slate-900 shadow-sm transition hover:bg-cyan-50"
            >
              <Globe className="h-3.5 w-3.5 text-[#0F4C81]" />
              <span>{lang}</span>
            </button>
          </div>
        </div>
      </header>

      {/* DYNAMIC ARENA CENTER STAGE */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
        <AnimatePresence mode="wait">
          {/* JOIN STAGE (Clean Centerpiece matching uploaded visual hierarchy) */}
          {activeTab === 'join' && (
            <motion.section
              key="tab-join"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="flex w-full max-w-md flex-col items-center text-center"
            >
              <div className="mb-6 flex flex-col items-center">
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-cyan-300/30 bg-cyan-400/10 px-3.5 py-1 text-[11px] font-black uppercase tracking-widest text-cyan-200">
                  <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                  <span>Live Interactive Arena</span>
                </div>
                <h1 className="flex items-center gap-2.5 text-5xl font-black tracking-tight text-white drop-shadow-md sm:text-6xl">
                  <span>Quiz</span>
                  <span className="bg-gradient-to-r from-cyan-300 to-emerald-300 bg-clip-text text-transparent">
                    Pulse
                  </span>
                </h1>
              </div>

              <div className="w-full max-w-[360px] rounded-2xl border border-white/60 bg-white p-5 text-slate-900 shadow-[0_24px_60px_rgba(0,0,0,0.45)] sm:p-6">
                <form onSubmit={handleQuickJoin} className="space-y-3">
                  <label
                    htmlFor="home-game-pin"
                    className="block text-xs font-extrabold uppercase tracking-wider text-slate-500"
                  >
                    {lang === 'HI'
                      ? 'गेम PIN दर्ज करें'
                      : lang === 'ES'
                      ? 'Ingresa el PIN del juego'
                      : 'Enter Game PIN'}
                  </label>
                  <input
                    id="home-game-pin"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="123 456"
                    className="w-full rounded-xl border-2 border-slate-200 bg-slate-50 px-4 py-3 text-center text-xl font-black tracking-[0.22em] text-slate-900 placeholder:tracking-normal placeholder:font-extrabold placeholder:text-slate-400 focus:border-[#0D9488] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-gradient-to-r from-[#0B2447] to-[#0F4C81] py-3.5 text-sm font-black text-white shadow-btn-3d-sm transition hover:brightness-110 active:translate-y-0.5"
                  >
                    {lang === 'HI'
                      ? 'शामिल हों'
                      : lang === 'ES'
                      ? 'Unirse'
                      : 'Join Game'}
                  </button>
                </form>
              </div>
            </motion.section>
          )}

          {/* DISCOVER STAGE */}
          {activeTab === 'discover' && (
            <motion.section
              key="tab-discover"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="w-full max-w-6xl rounded-3xl border border-white/15 bg-[#041423]/75 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
            >
              <div className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="text-xs font-black uppercase tracking-widest text-emerald-300">
                    Discover Ready-to-Play Quizzes
                  </span>
                  <h2 className="mt-1 text-2xl font-black text-white sm:text-3xl">
                    Explore Curated QuizPulse Packs
                  </h2>
                </div>

                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={discoverQuery}
                    onChange={(e) => setDiscoverQuery(e.target.value)}
                    placeholder="Filter by topic or subject..."
                    className="w-full rounded-xl border border-white/15 bg-white/10 py-2 pl-9 pr-3 text-xs font-semibold text-white placeholder:text-slate-300 focus:border-cyan-300 focus:outline-none"
                  />
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {['All', 'Science', 'Technology', 'Physics', 'Geography', 'Economics', 'Literature'].map(
                  (cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setDiscoverCat(cat)}
                      className={`rounded-full px-3.5 py-1 text-xs font-extrabold transition ${
                        discoverCat === cat
                          ? 'bg-emerald-400 text-slate-950'
                          : 'bg-white/10 text-slate-200 hover:bg-white/20'
                      }`}
                    >
                      {cat}
                    </button>
                  )
                )}
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredDiscover.map((item) => (
                  <div
                    key={item.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-white/15 bg-white/[0.06] transition hover:border-cyan-300/40 hover:bg-white/[0.1]"
                  >
                    <div className="relative h-36 overflow-hidden">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                      <span className="absolute left-3 top-3 rounded-full bg-slate-950/75 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-cyan-200 backdrop-blur">
                        {item.category}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <h3 className="text-base font-black text-white">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-xs font-semibold text-slate-300">
                          {item.questionCount} Questions • {item.difficulty}
                        </p>
                      </div>

                      <div className="mt-4 flex items-center gap-2">
                        <Link
                          href={
                            user
                              ? `/creator?template=${item.templateSlug}`
                              : `/login?next=/creator?template=${item.templateSlug}`
                          }
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-400 to-emerald-400 px-3 py-2 text-xs font-black text-slate-950 transition hover:brightness-105"
                        >
                          <span>Customize &amp; Host</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => setActiveTab('study')}
                          className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
                        >
                          Study
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </motion.section>
          )}

          {/* STUDY STAGE */}
          {activeTab === 'study' && (
            <motion.section
              key="tab-study"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="grid w-full max-w-5xl gap-6 rounded-3xl border border-white/15 bg-[#041423]/75 p-6 shadow-2xl backdrop-blur-xl lg:grid-cols-12 sm:p-8"
            >
              <div className="flex flex-col justify-between space-y-4 lg:col-span-7">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-amber-300">
                    <BookOpen className="h-3.5 w-3.5" />
                    <span>Interactive Solo Study Mode</span>
                  </span>
                  <h2 className="mt-3 text-2xl font-black text-white sm:text-3xl">
                    Practice Flashcards &amp; AI Study Notes
                  </h2>
                  <p className="mt-1 text-xs font-medium text-slate-300 sm:text-sm">
                    Tap any card below to flip the answer, or upload your PDF, PowerPoint, or Excel sheet to generate personalized study quizzes.
                  </p>
                </div>

                {/* Interactive Flashcard */}
                <button
                  type="button"
                  onClick={() => setCardFlipped((f) => !f)}
                  className="group relative flex min-h-[210px] w-full flex-col justify-between rounded-2xl border border-cyan-300/35 bg-gradient-to-br from-[#0F4C81]/90 to-[#0D9488]/80 p-6 text-left shadow-xl transition hover:border-cyan-200"
                >
                  <div className="flex items-center justify-between">
                    <span className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-black uppercase tracking-wider text-cyan-200">
                      {currentCard.topic} • Card {(cardIdx % STUDY_FLASHCARDS.length) + 1}/{STUDY_FLASHCARDS.length}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-200">
                      <RotateCw className="h-3.5 w-3.5 transition group-hover:rotate-90" />
                      <span>{cardFlipped ? 'Showing Answer' : 'Click to Flip'}</span>
                    </span>
                  </div>

                  <p className="my-4 text-lg font-black leading-snug text-white sm:text-xl">
                    {cardFlipped ? currentCard.answer : currentCard.question}
                  </p>

                  <div className="text-[11px] font-bold text-cyan-100/80">
                    {cardFlipped ? 'Tap to view question' : 'Tap to reveal answer'}
                  </div>
                </button>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCardFlipped(false);
                      setCardIdx((i) => (i + 1) % STUDY_FLASHCARDS.length);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-black text-slate-900 shadow hover:bg-cyan-50"
                  >
                    <span>Next Flashcard</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                  <Link
                    href={user ? '/creator?ai=1' : '/login?next=/creator'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-4 py-2 text-xs font-black text-slate-950 shadow hover:bg-amber-300"
                  >
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>Turn Notes / PDF into Study Quiz</span>
                  </Link>
                </div>
              </div>

              <div className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.05] p-5 lg:col-span-5">
                <h3 className="text-sm font-black uppercase tracking-wider text-cyan-200">
                  Study Tools Included
                </h3>
                {[
                  {
                    icon: FileSpreadsheet,
                    title: 'Upload PDF, PPTX, XLSX, CSV & MD',
                    desc: 'Auto-extracts questions or builds study practice decks up to 1,000 items.',
                  },
                  {
                    icon: ImageIcon,
                    title: '16 Subject Diagrams + AI Images',
                    desc: 'Visual learning aids attached cleanly to study slides.',
                  },
                  {
                    icon: Bot,
                    title: 'AI Modification Chatbot',
                    desc: 'Ask QuizPulse Copilot to simplify concepts, add examples, or explain answers.',
                  },
                ].map((feat) => (
                  <div
                    key={feat.title}
                    className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-400/20 text-cyan-300">
                      <feat.icon className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-xs font-extrabold text-white">
                        {feat.title}
                      </div>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-slate-300">
                        {feat.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.section>
          )}

          {/* PRESENT STAGE */}
          {activeTab === 'present' && (
            <motion.section
              key="tab-present"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="w-full max-w-5xl rounded-3xl border border-white/15 bg-[#041423]/75 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
            >
              <div className="flex flex-col gap-4 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-400/20 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-sky-300">
                    <Presentation className="h-3.5 w-3.5" />
                    <span>Live Host Arena</span>
                  </span>
                  <h2 className="mt-2 text-2xl font-black text-white sm:text-3xl">
                    Present Live to Any Classroom or Audience
                  </h2>
                </div>

                <Link
                  href={user ? '/home' : '/login?next=/home'}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-gradient-to-r from-sky-400 to-emerald-400 px-5 py-3 text-sm font-black text-slate-950 shadow-lg transition hover:brightness-105"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>{user ? 'Open Host Dashboard' : 'Sign In & Host Live'}</span>
                </Link>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  {
                    icon: Clock,
                    title: 'Centered Orbital Timer',
                    desc: 'Live Pause/Resume plus +10s and +30s extensions synced in real time.',
                    accent: 'text-cyan-300 bg-cyan-400/15',
                  },
                  {
                    icon: Gamepad2,
                    title: '6-Digit PIN & QR Join',
                    desc: 'Students join from any mobile browser with auto-reconnection.',
                    accent: 'text-emerald-300 bg-emerald-400/15',
                  },
                  {
                    icon: Trophy,
                    title: 'Slow Hall of Fame Podium',
                    desc: 'Sequential 3rd, 2nd, 1st spotlight reveal with fanfare & voice.',
                    accent: 'text-amber-300 bg-amber-400/15',
                  },
                  {
                    icon: CheckCircle2,
                    title: 'Wrong Answer Analytics',
                    desc: 'Post-game question-by-question breakdown showing every mistake.',
                    accent: 'text-rose-300 bg-rose-400/15',
                  },
                ].map((card) => (
                  <div
                    key={card.title}
                    className="rounded-2xl border border-white/10 bg-white/[0.05] p-4"
                  >
                    <span
                      className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl ${card.accent}`}
                    >
                      <card.icon className="h-5 w-5" />
                    </span>
                    <h3 className="text-sm font-black text-white">{card.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                      {card.desc}
                    </p>
                  </div>
                ))}
              </div>
            </motion.section>
          )}

          {/* MAKE STAGE */}
          {activeTab === 'make' && (
            <motion.section
              key="tab-make"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.22 }}
              className="w-full max-w-5xl rounded-3xl border border-white/15 bg-[#041423]/75 p-6 shadow-2xl backdrop-blur-xl sm:p-8"
            >
              <div className="flex flex-col gap-3 border-b border-white/10 pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/20 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-rose-300">
                    <Wand2 className="h-3.5 w-3.5" />
                    <span>QuizPulse Creator Studio</span>
                  </span>
                  <h2 className="mt-2 text-2xl font-black text-white sm:text-3xl">
                    Make Interactive Quizzes with AI &amp; Copilot
                  </h2>
                </div>
                <Link
                  href={user ? '/creator' : '/login?next=/creator'}
                  className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-xs font-black text-slate-950 shadow transition hover:bg-cyan-50"
                >
                  <span>Open Full Studio</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-3">
                {[
                  {
                    icon: Sparkles,
                    badge: 'Up to 1,000 Qs',
                    title: 'AI Topic & Prompt Builder',
                    desc: 'Customize the prompt directly, choose Gemini, Grok, ChatGPT, or Claude, and auto-generate visuals.',
                    href: user ? '/creator?ai=1' : '/login?next=/creator',
                    cta: 'Generate with AI',
                  },
                  {
                    icon: FileSpreadsheet,
                    badge: 'PDF • PPTX • XLSX • CSV',
                    title: 'Document & Sheet Importer',
                    desc: 'Upload Excel question banks, lecture slides, or PDFs with automatic question count detection.',
                    href: user ? '/creator?ai=1' : '/login?next=/creator',
                    cta: 'Import Material',
                  },
                  {
                    icon: Layers,
                    badge: 'AI Prompt Chatbot',
                    title: 'Blank Studio + Copilot',
                    desc: 'Build manually with 16 classroom images or refine questions anytime using the right-side AI chat.',
                    href: user ? '/creator' : '/login?next=/creator',
                    cta: 'Start Blank Canvas',
                  },
                ].map((path) => (
                  <Link
                    key={path.title}
                    href={path.href}
                    className="group flex flex-col justify-between rounded-2xl border border-white/15 bg-white/[0.06] p-5 transition hover:border-cyan-300/50 hover:bg-white/[0.11]"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-emerald-400 text-slate-950">
                          <path.icon className="h-5 w-5" />
                        </span>
                        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-black text-cyan-200">
                          {path.badge}
                        </span>
                      </div>
                      <h3 className="mt-4 text-base font-black text-white">
                        {path.title}
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                        {path.desc}
                      </p>
                    </div>

                    <div className="mt-5 inline-flex items-center gap-1.5 text-xs font-extrabold text-cyan-300 group-hover:text-emerald-300">
                      <span>{path.cta}</span>
                      <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                    </div>
                  </Link>
                ))}
              </div>
            </motion.section>
          )}
        </AnimatePresence>
      </main>

      {/* CLEAN BOTTOM STRIP (Matches reference visual balance) */}
      <footer className="relative z-10 px-4 py-5 text-center text-xs text-cyan-100/80">
        <p className="font-semibold">
          Create &amp; host interactive quizzes for free at{' '}
          <Link
            href={user ? '/home' : '/login?next=/home'}
            className="font-black text-white underline-offset-2 hover:text-cyan-300 hover:underline"
          >
            QuizPulse Studio
          </Link>
        </p>
        <div className="mt-1.5 flex items-center justify-center gap-2 font-bold text-slate-300">
          <button
            type="button"
            onClick={() => setInfoModal('terms')}
            className="hover:text-white"
          >
            Terms
          </button>
          <span className="opacity-40">|</span>
          <button
            type="button"
            onClick={() => setInfoModal('privacy')}
            className="hover:text-white"
          >
            Privacy
          </button>
          <span className="opacity-40">|</span>
          <Link href="/join" className="hover:text-white">
            Player Join
          </Link>
        </div>
      </footer>

      {infoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-black">
                {infoModal === 'terms'
                  ? 'QuizPulse Terms of Use'
                  : 'QuizPulse Privacy & OTP Security'}
              </h3>
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              {infoModal === 'terms'
                ? 'QuizPulse provides live interactive multiplayer rooms, AI-assisted study builders, and classroom presentation tools for educational and collaborative sessions.'
                : 'Hosts sign in via verified email OTP sessions stored with HTTP-only cookies. Live game players join rooms with a 6-digit Game PIN without needing an account.'}
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setInfoModal(null)}
                className="rounded-xl bg-[#0F4C81] px-4 py-2 text-xs font-extrabold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
