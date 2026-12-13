'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Check,
  CreditCard,
  Loader2,
  Settings,
  Sparkles,
  Star,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { useAuth } from '@/components/AuthProvider';

function SettingsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTab =
    (searchParams.get('tab') as 'general' | 'billing' | 'upgrade') || 'general';
  const [tab, setTab] = useState<'general' | 'billing' | 'upgrade'>(initialTab);
  const { user, loading, patchProfile } = useAuth();
  const [updatingPlan, setUpdatingPlan] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login?next=/settings');
    }
  }, [loading, user, router]);

  async function handlePlanSelect(plan: 'free' | 'plus' | 'gold') {
    setUpdatingPlan(true);
    setNote('');
    try {
      await patchProfile({ plan, completeTaskId: 'holiday-offer' });
      setNote(`Switched plan to QuizPulse ${plan.toUpperCase()}!`);
    } finally {
      setUpdatingPlan(false);
    }
  }

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#F5F5F7]">
        <Navbar />
        <div className="flex items-center justify-center py-24">
          <Loader2 className="h-8 w-8 animate-spin text-kahoot-purple" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <Navbar />

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <Link
          href="/home"
          className="mb-5 inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-kahoot-purple"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Back to Home</span>
        </Link>

        <div className="mb-6 flex gap-2 border-b border-slate-200">
          {[
            { id: 'general', label: 'Settings', icon: Settings },
            { id: 'billing', label: 'Billing', icon: CreditCard },
            { id: 'upgrade', label: 'Upgrade Plans', icon: Sparkles },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as 'general' | 'billing' | 'upgrade')}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-extrabold transition ${
                tab === item.id
                  ? 'border-kahoot-purple text-kahoot-purple'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <item.icon className="h-4 w-4" />
              <span>{item.label}</span>
            </button>
          ))}
        </div>

        {note && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800">
            {note}
          </div>
        )}

        {tab === 'general' && (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <h1 className="text-xl font-black text-slate-900">Account Settings</h1>
            <p className="mt-1 text-sm text-slate-500">
              Manage OTP login preferences and session security for{' '}
              <span className="font-bold text-slate-800">{user.email}</span>.
            </p>
            <div className="mt-6 space-y-4">
              <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-4">
                <div>
                  <div className="text-sm font-extrabold text-slate-900">
                    Passwordless Email OTP Auth
                  </div>
                  <div className="text-xs text-slate-500">
                    Verified 6-digit codes keep your quizzes protected.
                  </div>
                </div>
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-extrabold text-emerald-700">
                  Active
                </span>
              </div>
              <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-4">
                <div>
                  <div className="text-sm font-extrabold text-slate-900">
                    Persistent Session Hydration
                  </div>
                  <div className="text-xs text-slate-500">
                    Stay signed in seamlessly across Creator, Profile, Settings, and Live Host screens until you click Sign out.
                  </div>
                </div>
                <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-extrabold text-kahoot-purple">
                  Enabled
                </span>
              </div>
            </div>
          </div>
        )}

        {tab === 'billing' && (
          <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <h1 className="text-xl font-black text-slate-900">Billing &amp; Subscription</h1>
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-400">
                Current Active Plan
              </div>
              <div className="mt-1 text-2xl font-black text-kahoot-purple">
                QuizPulse {user.plan.toUpperCase()}
              </div>
              <p className="mt-1 text-sm text-slate-600">
                All core features (AI Quiz Generator, 3D Stages, Live Hosting up to 1,000 Qs) are unlocked on your workspace.
              </p>
            </div>
          </div>
        )}

        {tab === 'upgrade' && (
          <div className="grid gap-5 md:grid-cols-3">
            {[
              {
                id: 'free' as const,
                title: 'Starter',
                price: '$0/mo',
                features: ['Unlimited manual quizzes', 'Live Socket.io rooms', 'AI Quiz Builder'],
              },
              {
                id: 'plus' as const,
                title: 'QuizPulse+',
                price: '$3/mo',
                features: ['Multi-Agent AI (Gemini, Grok, GPT-4o, Claude)', '3D Animated Stages', 'Custom Background Themes'],
              },
              {
                id: 'gold' as const,
                title: 'QuizPulse+ Gold',
                price: '$7/mo',
                features: ['Up to 1,000 batched AI questions', 'Excel/PDF/Slide sync', 'Full Wrong Answers Analytics'],
              },
            ].map((tier) => {
              const active = user.plan === tier.id;
              return (
                <div
                  key={tier.id}
                  className={`flex flex-col justify-between rounded-3xl border bg-white p-6 shadow-sm ${
                    active ? 'border-kahoot-purple ring-2 ring-kahoot-purple/20' : 'border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-black text-slate-900">{tier.title}</span>
                      {tier.id !== 'free' && (
                        <Star className="h-5 w-5 fill-amber-400 text-amber-400" />
                      )}
                    </div>
                    <div className="mt-2 text-3xl font-black text-kahoot-purple">
                      {tier.price}
                    </div>
                    <ul className="mt-4 space-y-2 text-xs font-semibold text-slate-600">
                      {tier.features.map((f) => (
                        <li key={f} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    disabled={updatingPlan || active}
                    onClick={() => handlePlanSelect(tier.id)}
                    className={`mt-6 w-full rounded-xl py-2.5 text-xs font-extrabold transition ${
                      active
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-kahoot-purple text-white hover:bg-kahoot-darkPurple'
                    }`}
                  >
                    {active ? 'Current Plan ✓' : `Select ${tier.title}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7]">
          <Loader2 className="h-8 w-8 animate-spin text-kahoot-purple" />
        </div>
      }
    >
      <SettingsPageContent />
    </Suspense>
  );
}
