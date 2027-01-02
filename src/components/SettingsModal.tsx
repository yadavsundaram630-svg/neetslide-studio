'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  KeyRound,
  Cloud,
  Volume2,
  Sparkles,
  Check,
  AlertCircle,
  Loader2,
  Download,
  Upload,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '@/components/AppProvider';
import { getEnvFirebaseConfig, parseFirebaseConfigInput } from '@/lib/settings';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_FALLBACK_MODELS,
  normalizeGeminiModel,
} from '@/lib/gemini-models';
import { testAllKeysWithFallback } from '@/lib/aiClient';
import { exportAllUserDataJson, importAllUserDataJson } from '@/lib/storage';
import type { KeyTestResult } from '@/lib/aiRouter';
import type { FirebaseUserConfig, TimerMode } from '@/types/quiz';

export function SettingsModal() {
  const {
    user,
    settings,
    updateSettings,
    settingsOpen,
    setSettingsOpen,
    toast,
    canInstallPwa,
    promptInstallPwa,
    syncStatus,
    syncMessage,
    lastSyncedAt,
    forceSyncNow,
  } = useApp();

  const [geminiApiKey, setGeminiApiKey] = useState(settings.geminiApiKey);
  const [geminiApiKey2, setGeminiApiKey2] = useState(settings.geminiApiKey2 || '');
  const [groqApiKey, setGroqApiKey] = useState(settings.groqApiKey || '');
  const [openrouterApiKey, setOpenrouterApiKey] = useState(settings.openrouterApiKey || '');
  const [geminiModel, setGeminiModel] = useState(settings.geminiModel || DEFAULT_GEMINI_MODEL);
  const [soundEnabled, setSoundEnabled] = useState(settings.soundEnabled);
  const [confettiEnabled, setConfettiEnabled] = useState(settings.confettiEnabled);
  const [defaultTimerMode, setDefaultTimerMode] = useState<TimerMode>(settings.defaultTimerMode);
  const [fbJson, setFbJson] = useState('');
  const [fbError, setFbError] = useState('');

  const [testingKeys, setTestingKeys] = useState(false);
  const [keyResults, setKeyResults] = useState<KeyTestResult[]>([]);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const envFbConfigured = Boolean(getEnvFirebaseConfig());

  useEffect(() => {
    if (settingsOpen) {
      setGeminiApiKey(settings.geminiApiKey);
      setGeminiApiKey2(settings.geminiApiKey2 || '');
      setGroqApiKey(settings.groqApiKey || '');
      setOpenrouterApiKey(settings.openrouterApiKey || '');
      setGeminiModel(settings.geminiModel || DEFAULT_GEMINI_MODEL);
      setSoundEnabled(settings.soundEnabled);
      setConfettiEnabled(settings.confettiEnabled);
      setDefaultTimerMode(settings.defaultTimerMode);
      setFbJson(settings.firebaseConfig ? JSON.stringify(settings.firebaseConfig, null, 2) : '');
      setFbError('');
      setKeyResults([]);
    }
  }, [settingsOpen, settings]);

  if (!settingsOpen) return null;

  const handleTestAllKeys = async () => {
    setTestingKeys(true);
    try {
      const results = await testAllKeysWithFallback({
        geminiKey1: geminiApiKey.trim() || undefined,
        geminiKey2: geminiApiKey2.trim() || undefined,
        groqKey: groqApiKey.trim() || undefined,
        openrouterKey: openrouterApiKey.trim() || undefined,
        preferredGeminiModel: normalizeGeminiModel(geminiModel) || DEFAULT_GEMINI_MODEL,
      });
      setKeyResults(results);
      const readyCount = results.filter((r) => r.status === 'ready').length;
      toast(`Key test done: ${readyCount} slot${readyCount === 1 ? '' : 's'} ready.`, readyCount > 0 ? 'success' : 'info');
    } catch {
      toast('Could not run key test.', 'error');
    } finally {
      setTestingKeys(false);
    }
  };

  const handleBackupJson = async () => {
    if (!user) {
      toast('Open your workspace first to back up saved data.', 'error');
      return;
    }
    setExporting(true);
    try {
      const jsonStr = await exportAllUserDataJson(user);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `neetslide-studio-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('Downloaded full JSON library backup.', 'success');
    } catch {
      toast('Failed to export JSON backup.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const targetUser = user ?? {
      uid: 'local-student',
      displayName: 'Personal Workspace',
      email: 'Stored locally in this browser (IndexedDB)',
      photoURL: null,
      mode: 'local' as const,
    };

    setImporting(true);
    try {
      const raw = await file.text();
      const sum = await importAllUserDataJson(targetUser, raw);
      const cloudNote = sum.pushedToCloud ? ' & pushed to Firestore' : ' (saved locally)';
      toast(
        `Restored ${sum.quizzes} quiz${sum.quizzes === 1 ? '' : 'zes'}, ${sum.mockAttempts} test${sum.mockAttempts === 1 ? '' : 's'}, ${sum.mistakes} mistake${sum.mistakes === 1 ? '' : 's'}, ${sum.flashcards} flashcard deck${sum.flashcards === 1 ? '' : 's'}${cloudNote}!`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import backup JSON.';
      toast(msg, 'error');
    } finally {
      setImporting(false);
    }
  };

  const handleSave = () => {
    let parsedFb: FirebaseUserConfig | undefined = settings.firebaseConfig;
    const trimmed = fbJson.trim();
    if (!envFbConfigured) {
      if (!trimmed) {
        parsedFb = undefined;
      } else {
        try {
          parsedFb = parseFirebaseConfigInput(trimmed);
        } catch (err) {
          setFbError(
            err instanceof Error
              ? err.message
              : 'Invalid config. Paste the Firebase Web App config from Firebase Console.',
          );
          return;
        }
      }
    }

    updateSettings({
      ...settings,
      geminiApiKey: geminiApiKey.trim(),
      geminiApiKey2: geminiApiKey2.trim() || undefined,
      groqApiKey: groqApiKey.trim() || undefined,
      openrouterApiKey: openrouterApiKey.trim() || undefined,
      geminiModel: normalizeGeminiModel(geminiModel) || DEFAULT_GEMINI_MODEL,
      firebaseConfig: parsedFb,
      soundEnabled,
      confettiEnabled,
      defaultTimerMode,
    });
    setSettingsOpen(false);
    toast(
      parsedFb
        ? 'Settings & Firebase config saved — ready to sync across devices.'
        : 'Settings saved locally in this browser.',
      'success',
    );
  };

  const resultBySlot = (slot: 1 | 2 | 3 | 4) => keyResults.find((r) => r.slotIndex === slot);

  const renderStatusPill = (slot: 1 | 2 | 3 | 4) => {
    const r = resultBySlot(slot);
    if (!r) return null;
    if (r.status === 'unconfigured') {
      return (
        <span className="rounded border border-line bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
          Empty
        </span>
      );
    }
    if (r.status === 'ready') {
      return (
        <span className="rounded border border-correct-border bg-correct-bg px-1.5 py-0.5 text-[10px] font-semibold text-correct-text">
          Ready
        </span>
      );
    }
    if (r.status === 'rate_limited') {
      return (
        <span className="rounded border border-pyq-border bg-pyq-bg px-1.5 py-0.5 text-[10px] font-semibold text-pyq-text">
          Rate Limited
        </span>
      );
    }
    return (
      <span
        className="rounded border border-wrong-border bg-wrong-bg px-1.5 py-0.5 text-[10px] font-semibold text-wrong-text"
        title={r.message}
      >
        Invalid
      </span>
    );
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
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-line bg-surface px-5 pt-5 pb-28 sm:px-6 sm:pt-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-center justify-between border-b border-line pb-3.5">
          <div>
            <h2 id="settings-title" className="font-display text-lg font-semibold text-ink">
              Studio Settings
            </h2>
            <p className="text-xs text-ink-secondary">
              Keys stay private in browser localStorage and are never shared with third parties.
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
          {/* 4-Slot AI Failover Pool */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-medium text-ink">
                <KeyRound className="h-4 w-4 text-accent" />
                4-Slot AI Auto-Failover Pool
              </span>
              <button
                type="button"
                disabled={testingKeys}
                onClick={handleTestAllKeys}
                className="inline-flex items-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent transition hover:opacity-90 disabled:opacity-60"
              >
                {testingKeys ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3 w-3" />
                )}
                Test All Keys
              </button>
            </div>

            <p className="text-xs text-ink-secondary">
              Vision/PDF uses <strong>Slot 1 → Slot 2</strong>. Text (Hinglish, Flashcards, Cheat
              Sheets) fails over across <strong>Slot 1 → 2 → 3 → 4</strong> automatically.
            </p>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="gemini-key-1" className="text-[11px] font-medium text-ink-secondary">
                    Slot 1 · Gemini Primary
                  </label>
                  {renderStatusPill(1)}
                </div>
                <input
                  id="gemini-key-1"
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder="AIzaSy... (Vision + Text)"
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="gemini-key-2" className="text-[11px] font-medium text-ink-secondary">
                    Slot 2 · Gemini Backup #2
                  </label>
                  {renderStatusPill(2)}
                </div>
                <input
                  id="gemini-key-2"
                  type="password"
                  value={geminiApiKey2}
                  onChange={(e) => setGeminiApiKey2(e.target.value)}
                  placeholder="AIzaSy... (Optional backup)"
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="groq-key-3" className="text-[11px] font-medium text-ink-secondary">
                    Slot 3 · Groq Fast Backup
                  </label>
                  {renderStatusPill(3)}
                </div>
                <input
                  id="groq-key-3"
                  type="password"
                  value={groqApiKey}
                  onChange={(e) => setGroqApiKey(e.target.value)}
                  placeholder="gsk_... (Llama 3.3 70B Text)"
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="openrouter-key-4" className="text-[11px] font-medium text-ink-secondary">
                    Slot 4 · OpenRouter Free
                  </label>
                  {renderStatusPill(4)}
                </div>
                <input
                  id="openrouter-key-4"
                  type="password"
                  value={openrouterApiKey}
                  onChange={(e) => setOpenrouterApiKey(e.target.value)}
                  placeholder="sk-or-... (Final Text backup)"
                  className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1 pt-0.5">
              <label
                htmlFor="gemini-model-input"
                className="block text-[11px] font-medium text-ink-secondary"
              >
                Preferred Gemini Model (pick or type any model ID)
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

          {/* Data Backup & Restore */}
          <section className="space-y-3 border-t border-line pt-4">
            <div>
              <h3 className="text-sm font-medium text-ink">Full Library Backup & Restore</h3>
              <p className="text-xs text-ink-secondary">
                Export or restore all quizzes, test history, mistakes, flashcards & progress as JSON.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canInstallPwa ? (
                <button
                  type="button"
                  onClick={promptInstallPwa}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
                >
                  <Download className="h-3.5 w-3.5" />
                  Install App
                </button>
              ) : null}
              <button
                type="button"
                disabled={exporting || importing}
                onClick={handleBackupJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-subtle disabled:opacity-60"
              >
                <Download className="h-3.5 w-3.5 text-accent" />
                {exporting ? 'Exporting...' : 'Backup All Data (.json)'}
              </button>

              <button
                type="button"
                disabled={importing || exporting}
                onClick={() => importInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent transition hover:opacity-90 disabled:opacity-60"
              >
                {importing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {importing ? 'Restoring...' : 'Restore / Import Backup (.json)'}
              </button>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportJson}
                className="sr-only"
              />
            </div>
          </section>

          {/* Optional Firebase Config & Live Sync Control */}
          <section className="space-y-3 border-t border-line pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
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
                  rows={4}
                  value={fbJson}
                  onChange={(e) => {
                    setFbJson(e.target.value);
                    setFbError('');
                  }}
                  placeholder={`{\n  "apiKey": "...",\n  "authDomain": "your-app.firebaseapp.com",\n  "projectId": "your-app",\n  "appId": "..."\n}`}
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-[11px] text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
                <p className="text-[11px] text-ink-muted">
                  Paste either JSON or the raw <span className="font-mono">firebaseConfig</span>{' '}
                  snippet from Firebase Console. Saved locally and re-initialized on reload.
                </p>
                {fbError && (
                  <p className="flex items-center gap-1.5 text-xs text-wrong-text">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    {fbError}
                  </p>
                )}
              </>
            ) : (
              <p className="text-xs text-ink-secondary">
                Firebase environment variables are configured for this deployment.
              </p>
            )}

            {/* Force Sync Now + Clear Status Badge */}
            <div className="space-y-2 rounded-xl border border-line bg-canvas p-3">
              <button
                type="button"
                disabled={syncStatus === 'syncing'}
                onClick={forceSyncNow}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg border border-accent/35 bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition hover:opacity-90 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncStatus === 'syncing' ? 'animate-spin' : ''}`}
                />
                {syncStatus === 'syncing'
                  ? 'Syncing...'
                  : 'Force Sync Now (Upload & Pull)'}
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-semibold ${
                    syncStatus === 'synced'
                      ? 'border-correct-border bg-correct-bg text-correct-text'
                      : syncStatus === 'syncing'
                        ? 'border-pyq-border bg-pyq-bg text-pyq-text'
                        : syncStatus === 'error'
                          ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                          : 'border-line bg-surface text-ink-secondary'
                  }`}
                >
                  {syncStatus === 'synced' ? (
                    <Check className="h-3 w-3" />
                  ) : syncStatus === 'syncing' ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : syncStatus === 'error' ? (
                    <AlertCircle className="h-3 w-3" />
                  ) : null}
                  {syncMessage || (user?.mode === 'firebase' ? 'Synced ✓' : 'Not Signed In')}
                </span>

                {lastSyncedAt ? (
                  <span className="font-mono text-[10px] text-ink-muted">
                    Last: {new Date(lastSyncedAt).toLocaleTimeString()}
                  </span>
                ) : null}
              </div>
            </div>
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
