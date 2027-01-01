'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  firebaseSignInWithGoogle,
  firebaseSignOut,
  isFirebaseConfigured,
  subscribeFirebaseAuth,
} from '@/lib/firebase';
import {
  DEFAULT_SETTINGS,
  hasLocalSession,
  loadSettings,
  loadTheme,
  saveSettings,
  saveTheme,
  setLocalSession,
} from '@/lib/settings';
import type { AppSettings, AuthUser } from '@/types/quiz';

interface ToastItem {
  id: string;
  message: string;
  kind: 'info' | 'success' | 'error';
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface AppContextValue {
  user: AuthUser | null;
  authLoading: boolean;
  authErrorCode: string | null;
  clearAuthError: () => void;
  firebaseReady: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  settings: AppSettings;
  updateSettings: (next: AppSettings) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
  signInGoogle: () => Promise<void>;
  enterLocalMode: () => void;
  signOut: () => Promise<void>;
  toast: (message: string, kind?: ToastItem['kind']) => void;
  canInstallPwa: boolean;
  promptInstallPwa: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const LOCAL_USER: AuthUser = {
  uid: 'local-student',
  displayName: 'Personal Workspace',
  email: 'Stored locally in this browser (IndexedDB)',
  photoURL: null,
  mode: 'local',
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authErrorCode, setAuthErrorCode] = useState<string | null>(null);
  const [firebaseReady, setFirebaseReady] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  const clearAuthError = useCallback(() => setAuthErrorCode(null), []);

  const toast = useCallback((message: string, kind: ToastItem['kind'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  // Listen for Android Chrome / Desktop beforeinstallprompt
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      toast('NEETSlide Studio installed!', 'success');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, [toast]);

  const promptInstallPwa = useCallback(async () => {
    if (!installEvent) return;
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallEvent(null);
      }
    } catch {
      setInstallEvent(null);
    }
  }, [installEvent]);

  // Initialize theme and settings on client mount
  useEffect(() => {
    const initialTheme = loadTheme();
    setTheme(initialTheme);
    document.documentElement.classList.toggle('dark', initialTheme === 'dark');
    setSettings(loadSettings());
    setFirebaseReady(isFirebaseConfigured());
  }, []);

  // Subscribe to Firebase auth or restore Local Studio session
  useEffect(() => {
    const ready = isFirebaseConfigured();
    setFirebaseReady(ready);

    if (!ready) {
      if (hasLocalSession()) {
        setUser(LOCAL_USER);
      } else {
        setUser(null);
      }
      setAuthLoading(false);
      return;
    }

    const unsub = subscribeFirebaseAuth((fbUser) => {
      if (fbUser) {
        setLocalSession(false);
        setAuthErrorCode(null);
        setUser({
          uid: fbUser.uid,
          displayName: fbUser.displayName,
          email: fbUser.email,
          photoURL: fbUser.photoURL,
          mode: 'firebase',
        });
      } else if (hasLocalSession()) {
        setUser(LOCAL_USER);
      } else {
        setUser(null);
      }
      setAuthLoading(false);
    });

    return () => unsub();
  }, [settings.firebaseConfig]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      saveTheme(next);
      document.documentElement.classList.toggle('dark', next === 'dark');
      return next;
    });
  }, []);

  const updateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
    setFirebaseReady(isFirebaseConfigured());
  }, []);

  const signInGoogle = useCallback(async () => {
    setAuthErrorCode(null);
    try {
      const fbUser = await firebaseSignInWithGoogle();
      setLocalSession(false);
      setUser({
        uid: fbUser.uid,
        displayName: fbUser.displayName,
        email: fbUser.email,
        photoURL: fbUser.photoURL,
        mode: 'firebase',
      });
      toast('Signed in with Google — Firestore sync active.', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? null;
      if (code === 'auth/unauthorized-domain') {
        setAuthErrorCode('auth/unauthorized-domain');
        toast('Add this domain to Firebase Authorized Domains.', 'error');
      } else {
        setAuthErrorCode(code);
        const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
        toast(msg, 'error');
      }
      throw err;
    }
  }, [toast]);

  const enterLocalMode = useCallback(() => {
    setLocalSession(true);
    setAuthErrorCode(null);
    setUser(LOCAL_USER);
    toast('Opened Personal Local Workspace (IndexedDB).', 'success');
  }, [toast]);

  const signOut = useCallback(async () => {
    setLocalSession(false);
    if (user?.mode === 'firebase') {
      await firebaseSignOut();
    }
    setUser(null);
    toast('Signed out.');
  }, [user, toast]);

  return (
    <AppContext.Provider
      value={{
        user,
        authLoading,
        authErrorCode,
        clearAuthError,
        firebaseReady,
        theme,
        toggleTheme,
        settings,
        updateSettings,
        settingsOpen,
        setSettingsOpen,
        signInGoogle,
        enterLocalMode,
        signOut,
        toast,
        canInstallPwa: Boolean(installEvent),
        promptInstallPwa,
      }}
    >
      {children}

      {/* Minimal Toast Stack */}
      <div
        className="pointer-events-none fixed bottom-4 right-4 z-[80] flex max-w-sm flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-lg border px-3.5 py-2.5 text-sm font-medium transition-all ${
              t.kind === 'success'
                ? 'border-correct-border bg-correct-bg text-correct-text'
                : t.kind === 'error'
                  ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                  : 'border-line bg-surface text-ink'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
