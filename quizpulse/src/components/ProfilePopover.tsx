'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  ChevronDown,
  ChevronUp,
  CreditCard,
  HelpCircle,
  LogOut,
  Settings,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/components/AuthProvider';

export function ProfilePopover() {
  const { user, patchProfile, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const [resourcesOpen, setResourcesOpen] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  if (!user) return null;

  const displayHandle = user.username || user.email.split('@')[0] || user.name;
  const contactText = user.email || user.phone || '';

  async function handleBecomeVerified() {
    if (verifying) return;
    setVerifying(true);
    try {
      await patchProfile({
        isVerifiedBadge: !user?.isVerifiedBadge,
        completeTaskId: 'update-profile',
      });
    } catch {
      // Ignore error toast cleanly
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open profile menu"
        className="relative flex h-9 w-9 items-center justify-center rounded-full text-sm font-extrabold text-white ring-2 ring-slate-200 transition hover:ring-kahoot-purple"
        style={{ backgroundColor: user.avatarColor || '#0F9D8A' }}
      >
        {(displayHandle[0] || 'Q').toUpperCase()}
        {user.isVerifiedBadge && (
          <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-kahoot-blue text-white ring-2 ring-white">
            <BadgeCheck className="h-3 w-3" />
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-12 z-50 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          {/* Avatar + Identity */}
          <div className="flex flex-col items-center px-5 pb-4 pt-6 text-center">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-full text-white shadow-inner ring-4 ring-slate-100"
              style={{ backgroundColor: user.avatarColor || '#0F9D8A' }}
            >
              <User className="h-8 w-8" />
            </div>

            <div className="mt-3 flex items-center gap-1.5">
              <span className="max-w-[190px] truncate text-base font-black text-slate-900">
                {displayHandle}
              </span>
              {user.isVerifiedBadge && (
                <BadgeCheck className="h-4 w-4 shrink-0 text-kahoot-blue" />
              )}
            </div>
            <p className="max-w-[230px] truncate text-xs font-medium text-slate-500">
              {contactText}
            </p>

            {/* Primary Actions */}
            <div className="mt-4 w-full space-y-2">
              <button
                type="button"
                disabled={verifying}
                onClick={handleBecomeVerified}
                className={`flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-extrabold transition ${
                  user.isVerifiedBadge
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-[#1368CE] text-white hover:bg-[#1058b0]'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {user.isVerifiedBadge ? 'Verified Host ✓' : 'Become verified'}
                </span>
              </button>

              <Link
                href="/profile"
                onClick={() => setOpen(false)}
                className="flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
              >
                Edit profile
              </Link>

              <Link
                href="/profile?tab=children"
                onClick={() => setOpen(false)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 transition hover:bg-slate-50"
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Add child profile</span>
              </Link>
            </div>
          </div>

          <div className="border-t border-slate-100 py-1.5 text-sm">
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 px-5 py-2.5 font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Settings className="h-4 w-4 text-slate-500" />
              <span>Settings</span>
            </Link>

            <Link
              href="/settings?tab=billing"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 px-5 py-2.5 font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <CreditCard className="h-4 w-4 text-slate-500" />
              <span>Billing</span>
            </Link>

            <Link
              href="/settings?tab=upgrade"
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 px-5 py-2.5 font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Sparkles className="h-4 w-4 text-emerald-600" />
              <span>Upgrade</span>
              {user.plan !== 'free' && (
                <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-emerald-700">
                  {user.plan}
                </span>
              )}
            </Link>

            <button
              type="button"
              onClick={() => setResourcesOpen((v) => !v)}
              className="flex w-full items-center justify-between px-5 py-2.5 font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <span className="flex items-center gap-3">
                <HelpCircle className="h-4 w-4 text-slate-500" />
                <span>Resources</span>
              </span>
              {resourcesOpen ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>

            {resourcesOpen && (
              <div className="space-y-1 bg-slate-50 px-8 py-2 text-xs font-semibold text-slate-600">
                <Link
                  href="/home?section=features"
                  onClick={() => setOpen(false)}
                  className="block py-1 hover:text-kahoot-purple"
                >
                  Host Quick-Start Guide
                </Link>
                <Link
                  href="/creator"
                  onClick={() => setOpen(false)}
                  className="block py-1 hover:text-kahoot-purple"
                >
                  AI &amp; File Upload Tips
                </Link>
                <Link
                  href="/home?section=help"
                  onClick={() => setOpen(false)}
                  className="block py-1 hover:text-kahoot-purple"
                >
                  Help Center &amp; FAQ
                </Link>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 p-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                void signOut();
              }}
              className="flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-bold text-[#E21B3C] transition hover:bg-red-50"
            >
              <LogOut className="h-4 w-4" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
