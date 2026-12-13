'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { resetSocket } from '@/lib/socket-client';

export interface ChildProfile {
  id: string;
  name: string;
  avatarColor: string;
  createdAt?: string;
}

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  email: string;
  phone?: string;
  role: 'host' | 'admin';
  avatarColor: string;
  isVerifiedBadge: boolean;
  plan: 'free' | 'plus' | 'gold';
  childProfiles: ChildProfile[];
  completedTasks: string[];
}

interface StoredSession {
  user: AuthUser;
  token?: string;
  updatedAt: number;
}

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  setAuthSession: (user: AuthUser, token?: string) => void;
  refreshUser: () => Promise<AuthUser | null>;
  patchProfile: (payload: Record<string, unknown>) => Promise<AuthUser | null>;
  signOut: () => Promise<void>;
}

const STORAGE_KEY = 'quizpulse_auth_session';

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function readStoredSession(): StoredSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredSession;
    if (parsed && parsed.user && parsed.user.email) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredSession(user: AuthUser | null, token?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!user) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    const existing = readStoredSession();
    const next: StoredSession = {
      user,
      token: token ?? existing?.token,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const setAuthSession = useCallback((nextUser: AuthUser, nextToken?: string) => {
    setUser(nextUser);
    if (nextToken) setToken(nextToken);
    writeStoredSession(nextUser, nextToken);
    setLoading(false);
  }, []);

  const refreshUser = useCallback(async (): Promise<AuthUser | null> => {
    const stored = readStoredSession();
    const bearer = token || stored?.token || '';
    try {
      const res = await fetch('/api/auth/me', {
        cache: 'no-store',
        credentials: 'include',
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : undefined,
      });
      if (!res.ok) {
        return stored?.user || null;
      }
      const data = await res.json();
      if (data.user) {
        setUser(data.user);
        writeStoredSession(data.user, bearer || undefined);
        return data.user as AuthUser;
      }
      // Server returned null (no valid cookie or bearer); clear stale state
      setUser(null);
      setToken(null);
      writeStoredSession(null);
      return null;
    } catch {
      return stored?.user || null;
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    const stored = readStoredSession();
    if (stored?.user) {
      setUser(stored.user);
      if (stored.token) setToken(stored.token);
    }
    void refreshUser();
  }, [refreshUser]);

  const patchProfile = useCallback(
    async (payload: Record<string, unknown>): Promise<AuthUser | null> => {
      const stored = readStoredSession();
      const bearer = token || stored?.token || '';
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not update profile.');
      }
      if (data.user) {
        setUser(data.user);
        writeStoredSession(data.user, bearer || undefined);
        return data.user as AuthUser;
      }
      return null;
    },
    [token]
  );

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
    } finally {
      setUser(null);
      setToken(null);
      writeStoredSession(null);
      resetSocket();
      window.location.assign('/login');
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        setAuthSession,
        refreshUser,
        patchProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
