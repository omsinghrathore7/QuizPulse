'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Gamepad2, PlusCircle, Zap } from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';
import { ProfilePopover } from '@/components/ProfilePopover';

interface NavbarProps {
  onOpenCreateQuizPulse?: () => void;
}

export function Navbar({ onOpenCreateQuizPulse }: NavbarProps) {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [createMenuOpen, setCreateMenuOpen] = useState(false);

  const createRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (createRef.current && !createRef.current.contains(e.target as Node)) {
        setCreateMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white">
      <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between gap-4 px-4 sm:px-6">
        {/* Left Brand — Clean "QuizPulse" Only */}
        <Link
          href={user ? '/home' : '/'}
          className="flex shrink-0 items-center gap-2"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-kahoot-purple text-white shadow-sm">
            <Zap className="h-5 w-5 fill-current" />
          </span>
          <span className="text-2xl font-black tracking-tight text-kahoot-purple">
            QuizPulse
          </span>
        </Link>

        {/* Right Controls — Create & Profile Avatar when signed in */}
        <div className="flex items-center gap-2.5 sm:gap-3">
          {!user && (
            <Link
              href="/join"
              className="inline-flex items-center gap-1.5 rounded-lg border border-kahoot-purple/20 bg-kahoot-purple/5 px-3 py-2 text-sm font-bold text-kahoot-purple transition hover:bg-kahoot-purple/10"
            >
              <Gamepad2 className="h-4 w-4" />
              <span>Join Game with PIN</span>
            </Link>
          )}

          {!loading && user ? (
            <>
              {/* Blue Create Button + Create quiz option */}
              <div ref={createRef} className="relative">
                <button
                  type="button"
                  onClick={() => setCreateMenuOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1368CE] px-4 py-2 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#0f54a8] sm:text-sm"
                >
                  <span>Create</span>
                </button>

                {createMenuOpen && (
                  <div className="absolute right-0 top-12 z-50 w-64 overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl">
                    <button
                      type="button"
                      onClick={() => {
                        setCreateMenuOpen(false);
                        if (onOpenCreateQuizPulse) {
                          onOpenCreateQuizPulse();
                        } else {
                          router.push('/home?create=1');
                        }
                      }}
                      className="flex w-full items-start gap-3 rounded-xl p-3 text-left transition hover:bg-purple-50"
                    >
                      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-kahoot-purple text-white">
                        <PlusCircle className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="text-sm font-black text-slate-900">
                          Create quiz
                        </div>
                        <div className="text-xs font-medium text-slate-500">
                          Short trivia quizzes, AI sets, or blank canvas
                        </div>
                      </div>
                    </button>
                  </div>
                )}
              </div>

              {/* Persistent Profile Avatar + Popover */}
              <ProfilePopover />
            </>
          ) : !loading ? (
            <>
              <Link
                href="/login"
                className="rounded-lg px-3 py-2 text-sm font-bold text-slate-700 transition hover:bg-slate-100"
              >
                Host Log In
              </Link>
              <Link
                href="/register"
                className="rounded-lg bg-kahoot-purple px-4 py-2 text-sm font-bold text-white shadow-btn-3d-sm transition hover:bg-kahoot-darkPurple"
              >
                Host Sign Up
              </Link>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}
