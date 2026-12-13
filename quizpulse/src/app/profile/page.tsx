'use client';

import React, { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Loader2,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { Navbar } from '@/components/Navbar';
import { useAuth } from '@/components/AuthProvider';

const AVATAR_SWATCHES = ['#0F9D8A', '#46178F', '#1368CE', '#E21B3C', '#26890C', '#D89E00'];

function ProfilePageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tab = searchParams.get('tab') || 'profile';
  const { user, loading, patchProfile } = useAuth();

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarColor, setAvatarColor] = useState('#0F9D8A');
  const [childName, setChildName] = useState('');
  const [childColor, setChildColor] = useState('#1368CE');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login?next=/profile');
    }
    if (user) {
      setName(user.name || '');
      setUsername(user.username || '');
      setPhone(user.phone || '');
      setAvatarColor(user.avatarColor || '#0F9D8A');
    }
  }, [loading, user, router]);

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await patchProfile({
        name: name.trim(),
        username: username.trim(),
        phone: phone.trim(),
        avatarColor,
        completeTaskId: 'update-profile',
      });
      setMessage('Profile updated and saved cleanly!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddChild(e: React.FormEvent) {
    e.preventDefault();
    if (!childName.trim()) return;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      await patchProfile({
        addChildProfile: { name: childName.trim(), avatarColor: childColor },
      });
      setChildName('');
      setMessage('Child profile added!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add child profile.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveChild(id: string) {
    setSaving(true);
    try {
      await patchProfile({ removeChildProfileId: id });
    } finally {
      setSaving(false);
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

      <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex items-center justify-between">
          <Link
            href="/home"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-kahoot-purple"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Home</span>
          </Link>

          <button
            type="button"
            onClick={() =>
              void patchProfile({ isVerifiedBadge: !user.isVerifiedBadge })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              user.isVerifiedBadge
                ? 'bg-emerald-600 text-white'
                : 'bg-[#1368CE] text-white hover:bg-[#0f54a8]'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>
              {user.isVerifiedBadge ? 'Verified Host ✓' : 'Become verified'}
            </span>
          </button>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center gap-4 border-b border-slate-100 pb-6">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-black text-white shadow-inner"
              style={{ backgroundColor: avatarColor }}
            >
              {(username || user.email)[0]?.toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="text-2xl font-black text-slate-900">
                  {username || user.name}
                </h1>
                {user.isVerifiedBadge && (
                  <BadgeCheck className="h-5 w-5 text-[#1368CE]" />
                )}
              </div>
              <p className="text-sm font-medium text-slate-500">{user.email}</p>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-500">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold focus:border-kahoot-purple focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-500">
                  Display Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold focus:border-kahoot-purple focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-extrabold uppercase text-slate-500">
                Phone Number (Optional)
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 555 000 0000"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold focus:border-kahoot-purple focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-extrabold uppercase text-slate-500">
                Avatar Color
              </label>
              <div className="flex flex-wrap gap-2.5">
                {AVATAR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setAvatarColor(swatch)}
                    className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
                      avatarColor === swatch ? 'ring-4 ring-slate-900/20 scale-110' : ''
                    }`}
                    style={{ backgroundColor: swatch }}
                  >
                    {avatarColor === swatch && (
                      <Check className="h-4 w-4 text-white" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            {message && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-bold text-emerald-800">
                {message}
              </div>
            )}
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-bold text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-kahoot-purple px-5 py-2.5 text-sm font-extrabold text-white shadow-btn-3d-sm transition hover:bg-kahoot-darkPurple disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Save Profile</span>
            </button>
          </form>
        </div>

        {/* Child Profiles Section */}
        <div
          id="children"
          className={`mt-6 rounded-3xl border bg-white p-6 shadow-sm sm:p-8 ${
            tab === 'children' ? 'border-[#1368CE] ring-2 ring-[#1368CE]/15' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-[#1368CE]" />
            <h2 className="text-lg font-black text-slate-900">Child Profiles</h2>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-500">
            Create separate practice profiles for family or classroom learners under your verified account.
          </p>

          <form onSubmit={handleAddChild} className="mt-4 flex flex-wrap gap-2.5">
            <input
              type="text"
              value={childName}
              onChange={(e) => setChildName(e.target.value)}
              placeholder="Child profile name..."
              className="min-w-[200px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm font-semibold focus:border-[#1368CE] focus:outline-none"
            />
            <select
              value={childColor}
              onChange={(e) => setChildColor(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
            >
              <option value="#1368CE">Blue</option>
              <option value="#26890C">Green</option>
              <option value="#D89E00">Amber</option>
              <option value="#E21B3C">Red</option>
              <option value="#46178F">Purple</option>
            </select>
            <button
              type="submit"
              disabled={saving || !childName.trim()}
              className="rounded-xl bg-[#1368CE] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#0f54a8] disabled:opacity-60"
            >
              Add Profile
            </button>
          </form>

          {user.childProfiles && user.childProfiles.length > 0 && (
            <div className="mt-4 space-y-2">
              {user.childProfiles.map((cp) => (
                <div
                  key={cp.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-4 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-black text-white"
                      style={{ backgroundColor: cp.avatarColor }}
                    >
                      {cp.name[0]?.toUpperCase()}
                    </span>
                    <span className="text-sm font-bold text-slate-900">{cp.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveChild(cp.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    title="Remove child profile"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7]">
          <Loader2 className="h-8 w-8 animate-spin text-kahoot-purple" />
        </div>
      }
    >
      <ProfilePageContent />
    </Suspense>
  );
}
