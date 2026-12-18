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

  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [step, setStep] = useState<'contact' | 'otp'>('contact');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [notRegisteredHint, setNotRegisteredHint] = useState(false);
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
    setNotRegisteredHint(false);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/otp/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'EMAIL_NOT_REGISTERED') {
          setNotRegisteredHint(true);
        }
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
    setError('');
    setNotRegisteredHint(false);

    if (mode === 'signup') {
      if (name.trim().length < 2) {
        setError('Please enter your full name (at least 2 characters) to register.');
        return;
      }
      setLoading(true);
      try {
        const regRes = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, name: name.trim() }),
        });
        const regData = await regRes.json();
        if (!regRes.ok) {
          throw new Error(regData.error || 'Registration failed.');
        }
      } catch (err) {
        setLoading(false);
        setError(err instanceof Error ? err.message : 'Registration failed.');
        return;
      }
      setLoading(false);
    }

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
    <div className="quizpulse-arena-bg relative min-h-screen overflow-hidden text-white">
      {/* QuizPulse Concentric Pulse & Geometric Light Accents */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-24 top-12 h-80 w-80 rounded-full border border-cyan-300/15 bg-cyan-400/10 blur-sm" />
        <div className="absolute -right-16 bottom-8 h-96 w-96 rounded-full border border-emerald-300/15 bg-emerald-400/10 blur-sm" />
        <div className="absolute left-[14%] bottom-[16%] h-24 w-24 rotate-45 rounded-2xl border border-sky-300/20 bg-sky-400/10" />
        <div className="absolute right-[16%] top-[20%] h-20 w-20 rotate-12 rounded-2xl border border-teal-300/20 bg-teal-400/10" />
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
            <span>Registered Host OTP Access</span>
          </div>

          {step === 'contact' && (
            <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 p-1 text-xs font-extrabold">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setNotRegisteredHint(false);
                }}
                className={`rounded-lg py-2 transition ${
                  mode === 'login'
                    ? 'bg-white text-kahoot-purple shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Host Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('signup');
                  setError('');
                  setNotRegisteredHint(false);
                }}
                className={`rounded-lg py-2 transition ${
                  mode === 'signup'
                    ? 'bg-white text-kahoot-purple shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Register Host
              </button>
            </div>
          )}

          <h1 className="text-2xl font-black text-slate-900">
            {step === 'otp'
              ? 'Verify 6-Digit Code'
              : mode === 'signup'
              ? 'Create Host Account'
              : 'Host Sign In'}
          </h1>
          <p className="mt-1.5 text-sm font-medium text-slate-500">
            {step === 'otp'
              ? `Enter the 6-digit verification code sent to ${email}.`
              : mode === 'signup'
              ? 'Register your name and verified email address first, then confirm with a 6-digit OTP.'
              : 'Only registered host emails can receive a 6-digit sign-in code.'}
          </p>

          {step === 'contact' ? (
            <form onSubmit={handleRequestOtp} className="mt-6 space-y-4">
              {mode === 'signup' && (
                <div>
                  <label className="mb-1.5 block text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full rounded-xl border-2 border-slate-200 px-3.5 py-2.5 text-sm font-semibold text-slate-900 focus:border-kahoot-purple focus:outline-none"
                  />
                </div>
              )}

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

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  <p>{error}</p>
                  {notRegisteredHint && mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup');
                        setError('');
                        setNotRegisteredHint(false);
                      }}
                      className="mt-1.5 inline-block font-black text-kahoot-purple underline"
                    >
                      Register this email now &rarr;
                    </button>
                  )}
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
                <span>
                  {mode === 'signup' ? 'Register & Send OTP' : 'Send Sign-In OTP'}
                </span>
              </button>

              <div className="pt-1 text-center text-xs font-semibold text-slate-500">
                {mode === 'login' ? (
                  <>
                    New host?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup');
                        setError('');
                        setNotRegisteredHint(false);
                      }}
                      className="font-extrabold text-kahoot-purple hover:underline"
                    >
                      Register an account
                    </button>
                  </>
                ) : (
                  <>
                    Already registered?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError('');
                        setNotRegisteredHint(false);
                      }}
                      className="font-extrabold text-kahoot-purple hover:underline"
                    >
                      Sign in with OTP
                    </button>
                  </>
                )}
              </div>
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
