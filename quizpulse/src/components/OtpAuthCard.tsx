'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  Gamepad2,
  Loader2,
  Mail,
  RefreshCw,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { DbStatusBanner } from '@/components/DbStatusBanner';
import { useAuth } from '@/components/AuthProvider';
import { resetSocket } from '@/lib/socket-client';

interface OtpAuthCardProps {
  initialMode?: 'login' | 'signup';
}

export function OtpAuthCard({ initialMode = 'login' }: OtpAuthCardProps) {
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next') || '/home';
  const { setAuthSession, user } = useAuth();

  const [step, setStep] = useState<'contact' | 'otp'>('contact');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (user && step === 'contact') {
      const target = nextPath.startsWith('/') ? nextPath : '/home';
      window.location.replace(target);
    }
  }, [user, nextPath, step]);

  useEffect(() => {
    if (secondsLeft <= 0 && resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
      setResendCooldown((c) => Math.max(0, c - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [secondsLeft, resendCooldown]);

  async function requestOtpCode() {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not send verification code.');
      }
      setEmail(data.email || email.trim().toLowerCase());
      setSecondsLeft(data.expiresInSeconds || 300);
      setResendCooldown(30);
      setInfo(data.message || 'Check your inbox for the 6-digit code.');
      setDigits(['', '', '', '', '', '']);
      setStep('otp');
      setTimeout(() => inputRefs.current[0]?.focus(), 80);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to request verification OTP.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    await requestOtpCode();
  }

  function handleDigitChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      for (let i = 0; i < 6; i++) {
        next[i] = chars[i] || '';
      }
      setDigits(next);
      const focusIdx = Math.min(5, chars.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned;
    setDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleDigitKeyDown(
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    const code = digits.join('');
    if (code.length !== 6) {
      setError('Enter all 6 digits of your verification code.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email,
          otp: code,
          name: name.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'OTP verification failed.');
      }

      if (data.user) {
        setAuthSession(data.user, data.token);
      }
      resetSocket();
      const target = nextPath.startsWith('/') ? nextPath : '/home';
      window.location.assign(target);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-to-br from-[#350D72] via-[#46178F] to-[#2B0A5C] text-white">
      {/* Floating Geometric Kahoot Shapes */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute left-[8%] top-[16%] h-20 w-20 rotate-12 opacity-20"
          style={{
            clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)',
            backgroundColor: '#E21B3C',
          }}
        />
        <div className="absolute right-[10%] top-[20%] h-24 w-24 rotate-45 rounded-xl bg-[#1368CE] opacity-20" />
        <div className="absolute bottom-[14%] left-[12%] h-28 w-28 rounded-full bg-[#D89E00] opacity-20" />
        <div className="absolute bottom-[18%] right-[14%] h-20 w-20 -rotate-12 rounded-2xl bg-[#26890C] opacity-25" />
      </div>

      {/* Minimal Top Header with Brand + Join Game with PIN */}
      <header className="relative z-10 mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-kahoot-purple shadow-md">
            <Zap className="h-5 w-5 fill-current" />
          </span>
          <span className="text-xl font-black tracking-tight text-white">
            QuizPulse
          </span>
        </Link>

        <Link
          href="/join"
          className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-black text-kahoot-purple shadow-btn-3d-sm transition hover:bg-purple-50"
        >
          <Gamepad2 className="h-4 w-4" />
          <span>Join Game with PIN</span>
        </Link>
      </header>

      {/* Centered Card */}
      <main className="relative z-10 mx-auto flex min-h-[calc(100vh-4rem)] max-w-md flex-col justify-center px-4 py-8">
        <DbStatusBanner />

        <div className="overflow-hidden rounded-3xl bg-white p-8 text-slate-900 shadow-2xl">
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-kahoot-purple/10 px-3 py-1 text-xs font-extrabold text-kahoot-purple">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Passwordless OTP Login</span>
          </div>

          <h1 className="text-2xl font-black text-slate-900">
            {step === 'otp'
              ? 'Verify 6-Digit Code'
              : initialMode === 'signup'
              ? 'Create QuizPulse Account'
              : 'Sign in with Email OTP'}
          </h1>
          <p className="mt-1.5 text-sm font-medium text-slate-500">
            {step === 'otp'
              ? `Enter the 6-digit verification code sent to ${email}.`
              : 'Enter your email address to receive an instant one-time verification code — no password required.'}
          </p>

          {step === 'contact' ? (
            <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  className="w-full rounded-xl border-2 border-slate-200 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-kahoot-purple focus:outline-none"
                />
              </div>

              {initialMode === 'signup' && (
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Display Name (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your name or username"
                    className="w-full rounded-xl border-2 border-slate-200 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-kahoot-purple focus:outline-none"
                  />
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-kahoot-purple py-3 text-sm font-extrabold text-white shadow-btn-3d-sm transition hover:bg-kahoot-darkPurple disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Mail className="h-4 w-4" />
                )}
                <span>Send OTP</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <button
                  type="button"
                  onClick={() => {
                    setStep('contact');
                    setError('');
                  }}
                  className="inline-flex items-center gap-1 text-kahoot-purple hover:underline"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Change email</span>
                </button>
                <span className="tabular-nums">
                  {secondsLeft > 0 ? `Expires in ${mm}:${ss}` : 'Code expired'}
                </span>
              </div>

              {info && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800">
                  {info}
                </div>
              )}

              <div className="grid grid-cols-6 gap-2">
                {digits.map((d, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      inputRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={d}
                    onChange={(e) => handleDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => handleDigitKeyDown(idx, e)}
                    aria-label={`OTP digit ${idx + 1}`}
                    className="h-12 w-full rounded-xl border-2 border-slate-300 text-center text-xl font-black text-slate-900 focus:border-kahoot-purple focus:outline-none"
                  />
                ))}
              </div>

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-kahoot-green py-3 text-sm font-extrabold text-white shadow-btn-3d-sm transition hover:bg-[#1f7209] disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
                <span>Verify &amp; Sign In</span>
              </button>

              <div className="flex items-center justify-center">
                <button
                  type="button"
                  disabled={loading || resendCooldown > 0}
                  onClick={requestOtpCode}
                  className="inline-flex items-center gap-1.5 text-xs font-extrabold text-kahoot-purple hover:underline disabled:cursor-not-allowed disabled:text-slate-400"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>
                    {resendCooldown > 0
                      ? `Resend OTP in ${resendCooldown}s`
                      : 'Resend OTP'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
