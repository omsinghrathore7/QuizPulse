'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Sparkles,
  Users,
  Trophy,
  Zap,
  ArrowRight,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { ShapeIcon } from '@/components/ShapeIcon';

export default function LandingPage() {
  const router = useRouter();
  const [pin, setPin] = useState('');

  function handleQuickJoin(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = pin.replace(/\D/g, '').slice(0, 6);
    if (cleaned) {
      router.push(`/join?pin=${cleaned}`);
    } else {
      router.push('/join');
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F6FA]">
      <Navbar />

      <section className="kahoot-bg-pattern relative overflow-hidden px-4 py-16 text-white sm:py-24">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-1.5 text-xs font-extrabold uppercase tracking-wider text-yellow-300 backdrop-blur">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Real-Time Multiplayer + AI Quiz Builder</span>
            </div>

            <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl lg:text-6xl">
              Make every room{' '}
              <span className="text-yellow-300">electric</span> with live
              quizzes.
            </h1>

            <p className="max-w-xl text-base font-medium text-purple-100 sm:text-lg">
              Generate interactive quizzes from any topic or notes in seconds,
              host a live 6-digit PIN room with instant leaderboards, and play
              on any mobile browser.
            </p>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                href="/create"
                prefetch={false}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3.5 text-base font-extrabold text-kahoot-purple shadow-btn-3d transition hover:bg-purple-50 active:translate-y-0.5"
              >
                <span>Create a Quiz</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/dashboard"
                prefetch={false}
                className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-6 py-3.5 text-base font-extrabold text-white backdrop-blur transition hover:bg-white/25"
              >
                <span>Host Dashboard</span>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white p-6 text-slate-900 shadow-2xl sm:p-8">
              <div className="mb-4 flex items-center justify-between">
                <span className="text-xs font-extrabold uppercase tracking-widest text-kahoot-purple">
                  Player Entry
                </span>
                <div className="flex gap-1.5">
                  <span className="rounded-md bg-[#E21B3C] p-1 text-white">
                    <ShapeIcon color="red" className="h-3.5 w-3.5" />
                  </span>
                  <span className="rounded-md bg-[#1368CE] p-1 text-white">
                    <ShapeIcon color="blue" className="h-3.5 w-3.5" />
                  </span>
                  <span className="rounded-md bg-[#D89E00] p-1 text-white">
                    <ShapeIcon color="yellow" className="h-3.5 w-3.5" />
                  </span>
                  <span className="rounded-md bg-[#26890C] p-1 text-white">
                    <ShapeIcon color="green" className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>

              <h2 className="text-2xl font-black text-slate-900">
                Join a Live Game
              </h2>
              <p className="mt-1 text-sm font-medium text-slate-500">
                Enter the 6-digit Game PIN shown on your host&apos;s screen.
              </p>

              <form onSubmit={handleQuickJoin} className="mt-5 space-y-3">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="Game PIN"
                  className="w-full rounded-xl border-2 border-slate-200 px-4 py-3.5 text-center text-2xl font-black tracking-[0.25em] text-slate-900 placeholder:tracking-normal placeholder:font-bold placeholder:text-slate-400 focus:border-kahoot-purple focus:outline-none"
                />
                <button
                  type="submit"
                  className="w-full rounded-xl bg-slate-900 py-3.5 text-base font-extrabold text-white shadow-btn-3d-sm transition hover:bg-slate-800 active:translate-y-0.5"
                >
                  Enter Game
                </button>
              </form>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[
            {
              icon: Sparkles,
              title: 'AI Quiz Generator',
              desc: 'Paste lecture notes, upload a .txt/.md file, or type a topic to generate structured multiple-choice & True/False questions.',
              color: 'bg-purple-100 text-kahoot-purple',
            },
            {
              icon: Zap,
              title: 'Sub-Second Socket.io Sync',
              desc: 'Server-authoritative countdowns, instant answer distribution bar charts, and speed-weighted scoring.',
              color: 'bg-blue-100 text-kahoot-blue',
            },
            {
              icon: ShieldCheck,
              title: 'Reconnect-Safe Mobile Controller',
              desc: 'Players tap large shape buttons on mobile and seamlessly recover their session and score if they refresh.',
              color: 'bg-emerald-100 text-kahoot-green',
            },
            {
              icon: Users,
              title: 'Live Lobby & QR Code Join',
              desc: 'Auto-generated 6-digit PIN, scannable QR code, fun player avatars, and built-in synth lobby music.',
              color: 'bg-amber-100 text-amber-700',
            },
            {
              icon: Clock,
              title: 'Flexible Question Rules',
              desc: 'Configure 10s–60s timers, Standard 1000-pt or Double Points bonus rounds, and post-question explanations.',
              color: 'bg-rose-100 text-kahoot-red',
            },
            {
              icon: Trophy,
              title: 'Animated Podium & Reports',
              desc: 'Celebrate winners on a 1st/2nd/3rd place podium while saving full accuracy & player reports to MongoDB.',
              color: 'bg-indigo-100 text-indigo-700',
            },
          ].map((feat) => (
            <div
              key={feat.title}
              className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm transition hover:shadow-md"
            >
              <div
                className={`mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl ${feat.color}`}
              >
                <feat.icon className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-900">
                {feat.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {feat.desc}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
