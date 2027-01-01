'use client';

import React, { useEffect, useState } from 'react';
import { X, KeyRound, Cloud, Volume2, Sparkles, Check, AlertCircle } from 'lucide-react';
import { useApp } from '@/components/AppProvider';
import { getEnvFirebaseConfig } from '@/lib/settings';
import { DEFAULT_GEMINI_MODEL, GEMINI_FALLBACK_MODELS, normalizeGeminiModel } from '@/lib/gemini-models';
import type { FirebaseUserConfig, TimerMode } from '@/types/quiz';

export function SettingsModal() {
  const { settings, updateSettings, settingsOpen, setSettingsOpen, toast } = useApp();

  const [geminiApiKey, setGeminiApiKey] = useState(settings.geminiApiKey);
  const [geminiModel, setGeminiModel] = useState(settings.geminiModel || DEFAULT_GEMINI_MODEL);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [confettiEnabled, setConfettiEnabled] = useState(settings.confettiEnabled);
  const [defaultTimerMode, setDefaultTimerMode] = useState<TimerMode>(settings.defaultTimerMode);
  const [fbJson, setFbJson] = useState('');
  const [fbError, setFbError] = useState('');

  const envFbConfigured = Boolean(getEnvFirebaseConfig());

  useEffect(() => {
    if (settingsOpen) {
      setGeminiApiKey(settings.geminiApiKey);
      setGeminiModel(settings.geminiModel || DEFAULT_GEMINI_MODEL);
      setSoundEnabled(settings.soundEnabled);
      setConfettiEnabled(settings.confettiEnabled);
      setDefaultTimerMode(settings.defaultTimerMode);
      setFbJson(settings.firebaseConfig ? JSON.stringify(settings.firebaseConfig, null, 2) : '');
      setFbError('');
    }
  }, [settingsOpen, settings]);

  if (!settingsOpen) return null;

  const handleSave = () => {
    let parsedFb: FirebaseUserConfig | undefined = settings.firebaseConfig;
    const trimmed = fbJson.trim();
    if (!envFbConfigured) {
      if (!trimmed) {
        parsedFb = undefined;
      } else {
        try {
          const obj = JSON.parse(trimmed) as Partial<FirebaseUserConfig>;
          if (!obj.apiKey || !obj.authDomain || !obj.projectId || !obj.appId) {
            setFbError('JSON must include apiKey, authDomain, projectId, and appId.');
            return;
          }
          parsedFb = {
            apiKey: obj.apiKey.trim(),
            authDomain: obj.authDomain.trim(),
            projectId: obj.projectId.trim(),
            storageBucket: obj.storageBucket?.trim(),
            messagingSenderId: obj.messagingSenderId?.trim(),
            appId: obj.appId.trim(),
          };
        } catch {
          setFbError('Invalid JSON. Paste the Firebase config object from Firebase Console.');
          return;
        }
      }
    }

    updateSettings({
      geminiApiKey: geminiApiKey.trim(),
      geminiModel: normalizeGeminiModel(geminiModel) || DEFAULT_GEMINI_MODEL,
      firebaseConfig: parsedFb,
      soundEnabled,
      confettiEnabled,
      defaultTimerMode,
    });
    setSettingsOpen(false);
    toast('Settings saved locally in this browser.', 'success');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      onClick={() => setSettingsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-line bg-surface p-5 sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between border-b border-line pb-3.5">
          <div>
            <h2 id="settings-title" className="font-display text-lg font-semibold text-ink">
              Studio Settings
            </h2>
            <p className="text-xs text-ink-secondary">
              Stored privately in browser localStorage. Never sent to any third party.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg border border-line p-1.5 text-ink-secondary transition hover:bg-subtle hover:text-ink"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5">
          {/* Gemini API Key */}
          <section className="space-y-2">
            <label
              htmlFor="gemini-key-input"
              className="flex items-center gap-2 text-sm font-medium text-ink"
            >
              <KeyRound className="h-4 w-4 text-accent" />
              Free Gemini API Key (BYO)
            </label>
            <input
              id="gemini-key-input"
              type="password"
              value={geminiApiKey}
              onChange={(e) => setGeminiApiKey(e.target.value)}
              placeholder="AIzaSy... (from aistudio.google.com/apikey)"
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
            <p className="text-xs text-ink-secondary">
              Used for smart PDF question extraction. Required on static hosting (GitHub Pages /
              Netlify); optional locally if{' '}
              <span className="font-mono text-[11px]">GEMINI_API_KEY</span> is set in{' '}
              <span className="font-mono text-[11px]">.env.local</span>.
            </p>
            <div className="space-y-1.5 pt-1">
              <label
                htmlFor="gemini-model-input"
                className="block text-xs font-medium text-ink-secondary"
              >
                Gemini Model (pick or type any model ID)
              </label>
              <input
                id="gemini-model-input"
                type="text"
                list="gemini-model-options"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                placeholder={DEFAULT_GEMINI_MODEL}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
              <datalist id="gemini-model-options">
                {GEMINI_FALLBACK_MODELS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <p className="text-[11px] text-ink-muted">
                Default: <span className="font-mono">{DEFAULT_GEMINI_MODEL}</span>. Automatically
                falls back to <span className="font-mono">gemini-2.5-flash-lite</span> /{' '}
                <span className="font-mono">gemini-2.0-flash</span> on 404 model-not-found errors.
              </p>
            </div>
          </section>

          {/* Preferences */}
          <section className="space-y-3 border-t border-line pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Quiz Feedback & Timer
            </h3>
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 text-sm text-ink">
                <Volume2 className="h-4 w-4 text-ink-secondary" />
                Web Audio Chimes (+4 / -1)
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                onClick={() => setSoundEnabled((v) => !v)}
                className={`relative h-6 w-11 rounded-full border transition ${
                  soundEnabled ? 'border-accent bg-accent' : 'border-line-strong bg-subtle'
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                    soundEnabled ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 text-sm text-ink">
                <Sparkles className="h-4 w-4 text-ink-secondary" />
                Confetti Burst on Correct Answer
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={confettiEnabled}
                onClick={() => setConfettiEnabled((v) => !v)}
                className={`relative h-6 w-11 rounded-full border transition ${
                  confettiEnabled ? 'border-accent bg-accent' : 'border-line-strong bg-subtle'
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full bg-white transition-transform ${
                    confettiEnabled ? 'translate-x-5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <label htmlFor="default-timer-select" className="text-sm text-ink">
                Default Timer Mode
              </label>
              <select
                id="default-timer-select"
                value={defaultTimerMode}
                onChange={(e) => setDefaultTimerMode(e.target.value as TimerMode)}
                className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink focus:border-accent focus:outline-none"
              >
                <option value="practice">Practice (No Timer)</option>
                <option value="45s">45s / Question</option>
                <option value="60s">60s / Question</option>
                <option value="full">Full Test Timer</option>
              </select>
            </div>
          </section>

          {/* Optional Firebase Config */}
          <section className="space-y-2 border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <label
                htmlFor="firebase-config-json"
                className="flex items-center gap-2 text-sm font-medium text-ink"
              >
                <Cloud className="h-4 w-4 text-accent" />
                Firebase Cloud Sync (Optional)
              </label>
              {envFbConfigured && (
                <span className="inline-flex items-center gap-1 rounded border border-correct-border bg-correct-bg px-2 py-0.5 text-[11px] font-medium text-correct-text">
                  <Check className="h-3 w-3" /> Loaded from env
                </span>
              )}
            </div>
            {!envFbConfigured ? (
              <>
                <textarea
                  id="firebase-config-json"
                  rows={5}
                  value={fbJson}
                  onChange={(e) => {
                    setFbJson(e.target.value);
                    setFbError('');
                  }}
                  placeholder={`{\n  "apiKey": "...",\n  "authDomain": "your-app.firebaseapp.com",\n  "projectId": "your-app",\n  "appId": "..."\n}`}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-[11px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
                {fbError && (
                  <p className="flex items-center gap-1.5 text-xs text-wrong-text">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    {fbError}
                  </p>
                )}
                <p className="text-xs text-ink-secondary">
                  Leave blank to use instant Local Workspace (IndexedDB). Paste your Free Spark Plan
                  Firebase Web App JSON to enable Google Sign-In & cross-device Firestore sync.
                </p>
              </>
            ) : (
              <p className="text-xs text-ink-secondary">
                Firebase environment variables are configured for this deployment.
              </p>
            )}
          </section>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-line pt-4">
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg border border-line px-3.5 py-2 text-sm font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white transition hover:bg-accent-hover"
          >
            Save Settings
          </button>
        </div>
      </div>
    </div>
  );
}
