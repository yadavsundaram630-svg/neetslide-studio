import { DEFAULT_GEMINI_MODEL } from '@/lib/gemini-models';
import type { AppSettings, FirebaseUserConfig } from '@/types/quiz';

const SETTINGS_KEY = 'neetslide_studio_settings_v1';
const THEME_KEY = 'neetslide_studio_theme_v1';
const LOCAL_USER_KEY = 'neetslide_studio_local_session_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  geminiApiKey: '',
  geminiModel: DEFAULT_GEMINI_MODEL,
  firebaseConfig: undefined,
  soundEnabled: true,
  confettiEnabled: true,
  defaultTimerMode: 'practice',
  dailyTarget: 100,
  highlightTraps: true,
};

export function loadSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function getEnvFirebaseConfig(): FirebaseUserConfig | undefined {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const authDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
  if (!apiKey || !authDomain || !projectId || !appId) return undefined;
  return {
    apiKey,
    authDomain,
    projectId,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId,
  };
}

export function getActiveFirebaseConfig(): FirebaseUserConfig | undefined {
  const envCfg = getEnvFirebaseConfig();
  if (envCfg) return envCfg;
  const settings = loadSettings();
  const fc = settings.firebaseConfig;
  if (fc && fc.apiKey && fc.authDomain && fc.projectId && fc.appId) {
    return fc;
  }
  return undefined;
}

export function loadTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem(THEME_KEY);
  return stored === 'dark' ? 'dark' : 'light';
}

export function saveTheme(theme: 'light' | 'dark'): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(THEME_KEY, theme);
}

export function hasLocalSession(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(LOCAL_USER_KEY) === 'true';
}

export function setLocalSession(active: boolean): void {
  if (typeof window === 'undefined') return;
  if (active) {
    window.localStorage.setItem(LOCAL_USER_KEY, 'true');
  } else {
    window.localStorage.removeItem(LOCAL_USER_KEY);
  }
}

/** Resolves public asset path respecting Next.js basePath (for GitHub Pages subpaths) */
export function publicAssetPath(relativePath: string): string {
  const rawBase = process.env.NEXT_PUBLIC_BASE_PATH || '';
  const base = rawBase && rawBase !== '/' ? rawBase.replace(/\/+$/, '') : '';
  const cleanRel = relativePath.startsWith('/') ? relativePath : `/${relativePath}`;
  return `${base}${cleanRel}`;
}
