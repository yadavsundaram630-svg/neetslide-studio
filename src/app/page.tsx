'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookOpenCheck,
  Upload,
  Play,
  RotateCcw,
  Pencil,
  Trash2,
  BarChart3,
  CheckCircle2,
  AlertCircle,
  Bookmark,
  FileText,
  Layers,
  Sparkles,
  Cloud,
  HardDrive,
  Flame,
  Target,
  ClipboardList,
  BookOpen,
  FileDown,
  ScrollText,
  Layers3,
} from 'lucide-react';
import { useApp } from '@/components/AppProvider';
import { TopNav } from '@/components/TopNav';
import { ConfirmModal } from '@/components/ConfirmModal';
import { downloadOfflineHtmlQuiz } from '@/lib/export-html';
import {
  computeDailyStreak,
  computeGlobalStats,
  computeTopicHeatmap,
  deleteQuiz,
  getAllFullQuizzes,
  listDailyLogs,
  listMistakes,
  saveMockDeck,
  saveQuiz,
} from '@/lib/storage';
import { createSampleBiologyDeck } from '@/lib/sample-deck';
import type {
  DailyLogRecord,
  FullQuizBundle,
  MistakeRecord,
  MockDeckQuestion,
  Subject,
  TopicHeatmapItem,
} from '@/types/quiz';

const SUBJECT_BADGE: Record<Subject, string> = {
  Biology:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
  Physics:
    'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-300',
  Chemistry:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
};

export default function DashboardPage() {
  const router = useRouter();
  const {
    user,
    authLoading,
    authErrorCode,
    firebaseReady,
    signInGoogle,
    enterLocalMode,
    setSettingsOpen,
    settings,
    updateSettings,
    toast,
  } = useApp();

  const [bundles, setBundles] = useState<FullQuizBundle[]>([]);
  const [dailyLogs, setDailyLogs] = useState<DailyLogRecord[]>([]);
  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [editingTarget, setEditingTarget] = useState(false);
  const [targetInput, setTargetInput] = useState('100');

  const loadLibrary = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [data, logs, ms] = await Promise.all([
        getAllFullQuizzes(user),
        listDailyLogs(user).catch(() => []),
        listMistakes(user).catch(() => []),
      ]);
      setBundles(data);
      setDailyLogs(logs);
      setMistakes(ms);
    } catch (err) {
      console.error(err);
      toast('Could not load saved quizzes.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    if (user) {
      loadLibrary();
    } else {
      setBundles([]);
      setDailyLogs([]);
      setMistakes([]);
    }
  }, [user, loadLibrary]);

  useEffect(() => {
    if (!user) return;
    const onUpdated = () => {
      loadLibrary();
    };
    window.addEventListener('neetslide-data-updated', onUpdated);
    return () => window.removeEventListener('neetslide-data-updated', onUpdated);
  }, [user, loadLibrary]);

  const globalStats = useMemo(() => computeGlobalStats(bundles), [bundles]);
  const dailyStats = useMemo(() => computeDailyStreak(dailyLogs), [dailyLogs]);
  const topicHeatmap = useMemo(() => computeTopicHeatmap(bundles), [bundles]);
  const dueMistakesCount = useMemo(() => {
    const now = Date.now();
    return mistakes.filter((m) => !m.mastered && m.nextReviewAt <= now).length;
  }, [mistakes]);

  const dailyTarget = settings.dailyTarget ?? 100;

  const filteredBundles = useMemo(() => {
    if (subjectFilter === 'All') return bundles;
    return bundles.filter((b) => b.meta.subject === subjectFilter);
  }, [bundles, subjectFilter]);

  const handleSaveTarget = () => {
    const parsed = Math.max(5, Math.min(1000, Number.parseInt(targetInput, 10) || 100));
    updateSettings({ ...settings, dailyTarget: parsed });
    setEditingTarget(false);
    toast(`Daily target updated to ${parsed} Qs.`);
  };

  const handleLaunchTopicDrill = async (item: TopicHeatmapItem) => {
    const matched: MockDeckQuestion[] = [];
    for (const b of bundles) {
      if (b.meta.subject !== item.subject) continue;
      for (const q of b.questions) {
        if ((q.topic || 'General').trim().toLowerCase() === item.topic.toLowerCase()) {
          matched.push({
            ...q,
            id: `tp-${b.meta.id}-${q.id}`,
            index: matched.length,
            qNum: matched.length + 1,
            sourceQuizId: b.meta.id,
            sourceQuestionId: q.id,
            sourceSubject: b.meta.subject,
          });
        }
      }
    }
    if (matched.length === 0) return;
    const deckId = `topic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMockDeck({
      id: deckId,
      title: `${item.topic} — Focused Drill`,
      durationMinutes: 0,
      examMode: false,
      questions: matched,
      createdAt: Date.now(),
      kind: 'topic',
    });
    router.push(`/quiz/?mockId=${encodeURIComponent(deckId)}`);
  };

  const handleLoadSample = async () => {
    if (!user) return;
    setLoadingSample(true);
    try {
      const { meta, questions } = createSampleBiologyDeck();
      await saveQuiz(user, meta, questions);
      await loadLibrary();
      toast('Loaded 12-question NEET High-Yield Biology sample deck.', 'success');
    } catch (err) {
      console.error(err);
      toast('Failed to load sample deck.', 'error');
    } finally {
      setLoadingSample(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!user || !deleteTarget) return;
    try {
      await deleteQuiz(user, deleteTarget.id);
      setBundles((prev) => prev.filter((b) => b.meta.id !== deleteTarget.id));
      toast(`Deleted "${deleteTarget.title}".`);
    } catch (err) {
      console.error(err);
      toast('Failed to delete quiz.', 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  // Auth loading state
  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2.5 text-sm text-ink-secondary">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
          Loading workspace...
        </div>
      </div>
    );
  }

  // Screen 1 (Logged-out): Minimal centered personal sign-in card
  if (!user) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopNav />
        <main className="mx-auto flex min-h-[calc(100vh-3.5rem)] max-w-md flex-col items-center justify-center px-4 py-12">
          <div className="w-full rounded-2xl border border-line bg-surface p-6 sm:p-8">
            <div className="mb-6 flex flex-col items-center text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-accent text-white">
                <BookOpenCheck className="h-6 w-6" />
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
                NEETSlide Studio
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
                Personal PDF-to-PPT quiz workspace for Biology, Physics, and Chemistry.
                Zero distractions, exact <span className="font-mono font-medium text-ink">+4 / -1</span>{' '}
                marking, and NCERT revision analytics.
              </p>
            </div>

            <div className="space-y-3">
              {authErrorCode === 'auth/unauthorized-domain' ? (
                <div className="rounded-lg border border-pyq-border bg-pyq-bg p-3 text-left text-xs leading-relaxed text-pyq-text">
                  <p className="font-semibold">Domain not authorized for Google Sign-In</p>
                  <p className="mt-1">
                    Add{' '}
                    <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink">
                      {typeof window !== 'undefined' ? window.location.hostname : 'this-domain'}
                    </code>{' '}
                    inside{' '}
                    <strong>
                      Firebase Console → Authentication → Settings → Authorized Domains
                    </strong>
                    , then click Sign in again.
                  </p>
                </div>
              ) : null}

              {firebaseReady ? (
                <button
                  type="button"
                  onClick={() => signInGoogle().catch(() => {})}
                  className="flex w-full items-center justify-center gap-2.5 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover"
                >
                  <Cloud className="h-4 w-4" />
                  Sign in with Google (Cloud Sync)
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-line bg-canvas px-4 py-2.5 text-sm font-medium text-ink transition hover:bg-subtle"
                >
                  <Cloud className="h-4 w-4 text-accent" />
                  Connect Firebase (Optional Cloud Sync)
                </button>
              )}

              <button
                type="button"
                onClick={enterLocalMode}
                className={`flex w-full items-center justify-center gap-2.5 rounded-lg px-4 py-2.5 text-sm font-semibold transition ${
                  firebaseReady
                    ? 'border border-line bg-canvas text-ink hover:bg-subtle'
                    : 'bg-accent text-white hover:bg-accent-hover'
                }`}
              >
                <HardDrive className="h-4 w-4" />
                Open Personal Workspace (Local)
              </button>
            </div>

            <div className="mt-6 border-t border-line pt-4 text-center text-xs text-ink-muted">
              Private single-user studio. Local mode persists directly in IndexedDB; add your free
              Firebase Spark config in Settings anytime to sync across phone and laptop.
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav
        rightSlot={
          <Link
            href="/upload/"
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload PDF</span>
          </Link>
        }
      />

      <main className="mx-auto max-w-6xl space-y-6 px-3 py-6 sm:px-5 sm:py-8">
        {/* Heading + Subject filter pills */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
              Personal NEET Library
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              {user.mode === 'firebase'
                ? 'Synced with Firebase Cloud Firestore across your devices.'
                : 'Stored privately in this browser (IndexedDB). Upload a PDF or resume any deck.'}
            </p>
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            role="tablist"
            aria-label="Filter quizzes by subject"
          >
            {(['All', 'Biology', 'Physics', 'Chemistry'] as const).map((subj) => {
              const active = subjectFilter === subj;
              return (
                <button
                  key={subj}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSubjectFilter(subj)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-surface text-ink-secondary hover:bg-subtle hover:text-ink'
                  }`}
                >
                  {subj}
                </button>
              );
            })}
          </div>
        </div>

        {/* v2 Today's Target & Streak + Quick Studio Actions */}
        <section className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-pyq-border bg-pyq-bg text-pyq-text">
                <Flame className="h-4 w-4" />
              </span>
              <div>
                <p className="font-mono text-sm font-bold text-ink">
                  {dailyStats.streakDays} day{dailyStats.streakDays === 1 ? '' : 's'}
                </p>
                <p className="text-[11px] text-ink-muted">Study Streak</p>
              </div>
            </div>

            <div className="hidden h-8 w-px bg-line sm:block" />

            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <Target className="h-3.5 w-3.5 text-accent" />
                  Today:{' '}
                  <span className="font-mono font-bold text-accent">
                    {dailyStats.todaySolved}
                  </span>{' '}
                  / <span className="font-mono font-semibold">{dailyTarget} Qs</span>
                </span>
                {editingTarget ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSaveTarget();
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <input
                      type="number"
                      min={5}
                      max={1000}
                      value={targetInput}
                      onChange={(e) => setTargetInput(e.target.value)}
                      className="w-16 rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                      aria-label="Daily target questions"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="rounded bg-accent px-2 py-0.5 text-[11px] font-semibold text-white"
                    >
                      Save
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTargetInput(String(dailyTarget));
                      setEditingTarget(true);
                    }}
                    className="text-[11px] font-medium text-ink-muted hover:text-accent hover:underline"
                  >
                    Edit target
                  </button>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((dailyStats.todaySolved / Math.max(1, dailyTarget)) * 100))}%`,
                  }}
                />
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              href="/tests/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-subtle"
            >
              <BookOpenCheck className="h-3.5 w-3.5 text-accent" />
              Tests
            </Link>
            <Link
              href="/mistakes/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink transition hover:bg-subtle"
            >
              <BookOpen className="h-3.5 w-3.5 text-wrong-text" />
              Mistakes
              {dueMistakesCount > 0 ? (
                <span className="rounded bg-wrong-bg px-1.5 py-0.5 font-mono text-[10px] font-bold text-wrong-text">
                  {dueMistakesCount} due
                </span>
              ) : null}
            </Link>
            <Link
              href="/mock-builder/"
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent transition hover:opacity-90"
            >
              <ClipboardList className="h-3.5 w-3.5" />
              Build Mock Test
            </Link>
          </div>
        </section>

        {/* Compact 4-KPI strip (strictly computed from real data) */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
              <span>Quizzes Saved</span>
              <Layers className="h-3.5 w-3.5 text-ink-muted" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-ink">
              {globalStats.quizzesSaved}
            </p>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
              <span>Questions Solved</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-accent" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-ink">
              {globalStats.questionsSolved}
            </p>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
              <span>Overall Accuracy</span>
              <BarChart3 className="h-3.5 w-3.5 text-ink-muted" />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight text-ink">
              {globalStats.questionsSolved > 0 ? `${globalStats.accuracyPercent}%` : '—'}
            </p>
          </div>

          <Link
            href="/revision/"
            className="group rounded-xl border border-line bg-surface p-4 transition hover:border-pyq-border hover:bg-pyq-bg/40"
          >
            <div className="flex items-center justify-between text-xs font-medium text-ink-secondary">
              <span>Wrong Bank / Doubts</span>
              <Bookmark className="h-3.5 w-3.5 text-pyq-text" />
            </div>
            <div className="mt-2 flex items-baseline gap-2.5">
              <span className="font-mono text-2xl font-bold tracking-tight text-ink">
                {globalStats.wrongCount}
                <span className="ml-1 text-xs font-normal text-ink-muted">wrong</span>
              </span>
              <span className="font-mono text-sm font-semibold text-pyq-text">
                {globalStats.bookmarkCount} saved
              </span>
            </div>
          </Link>
        </section>

        {/* Upload Dropzone Card */}
        <section className="flex flex-col gap-3 rounded-xl border border-dashed border-line-strong bg-surface p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-accent/30 bg-accent-soft text-accent">
              <Upload className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-ink">
                Upload New Coaching PDF / DPP / PYQ Sheet
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary sm:text-sm">
                Smart Gemini 3.5 Flash Lite extraction with NCERT explanations, KaTeX formulas, or
                Image/OMR mode for scanned Physics/Chemistry sheets.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {bundles.length === 0 ? (
              <button
                type="button"
                disabled={loadingSample}
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3.5 py-2 text-xs font-medium text-ink transition hover:bg-subtle disabled:opacity-60"
              >
                <Sparkles className="h-3.5 w-3.5 text-accent" />
                {loadingSample ? 'Loading...' : 'Load Sample Deck (12 Qs)'}
              </button>
            ) : null}
            <Link
              href="/upload/"
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover"
            >
              <Upload className="h-3.5 w-3.5" />
              Open Upload Studio
            </Link>
          </div>
        </section>

        {/* v2 Weak Topics Radar Heatmap */}
        {topicHeatmap.length > 0 ? (
          <section className="space-y-3 rounded-xl border border-line bg-surface p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-ink">
                  Weak Topics Radar
                </h2>
                <p className="text-xs text-ink-secondary">
                  Tap any chapter/topic to launch a focused practice session.
                </p>
              </div>
              <div className="flex items-center gap-2 text-[10px] font-medium text-ink-muted">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-rose-500" /> &lt;60%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-amber-500" /> 60–80%
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" /> &gt;80%
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {topicHeatmap.slice(0, 18).map((item) => {
                const badgeCls =
                  item.accuracy < 60
                    ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                    : item.accuracy <= 80
                      ? 'border-pyq-border bg-pyq-bg text-pyq-text'
                      : 'border-correct-border bg-correct-bg text-correct-text';
                return (
                  <button
                    key={`${item.subject}-${item.topic}`}
                    type="button"
                    onClick={() => handleLaunchTopicDrill(item)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-85 ${badgeCls}`}
                    title={`${item.subject} · ${item.correct}/${item.attempted} right`}
                  >
                    <span>{item.topic}</span>
                    <span className="font-mono text-[11px] font-bold">{item.accuracy}%</span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Quiz Library Grid */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
              Saved Decks ({filteredBundles.length})
            </h2>
            {bundles.length > 0 && globalStats.wrongCount + globalStats.bookmarkCount > 0 ? (
              <Link
                href="/revision/"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Open Cross-Quiz Revision
              </Link>
            ) : null}
          </div>

          {loading ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-48 animate-pulse rounded-xl border border-line bg-surface p-5"
                />
              ))}
            </div>
          ) : filteredBundles.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface px-5 py-12 text-center">
              <FileText className="mx-auto mb-3 h-8 w-8 text-ink-muted" />
              <p className="font-display text-base font-semibold text-ink">
                {subjectFilter === 'All'
                  ? 'No quizzes saved yet'
                  : `No ${subjectFilter} quizzes saved yet`}
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-ink-secondary sm:text-sm">
                Upload a NEET coaching module or load the curated 12-question Biology sample deck
                above to test the PPT Slide Player and analytics.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredBundles.map((bundle) => {
                const { meta, progress } = bundle;
                const { attempted, correct, wrong, score } = meta.stats;
                const maxScore = meta.totalQuestions * 4;
                const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
                const progressPct =
                  meta.totalQuestions > 0
                    ? Math.round((attempted / meta.totalQuestions) * 100)
                    : 0;
                const bookmarkCount = Object.values(progress.bookmarks).filter(Boolean).length;

                return (
                  <article
                    key={meta.id}
                    className="flex flex-col justify-between rounded-xl border border-line bg-surface p-5 transition hover:border-line-strong"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${SUBJECT_BADGE[meta.subject]}`}
                        >
                          {meta.subject}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="rounded-md border border-line bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase text-ink-muted">
                            {meta.mode === 'omr' ? 'OMR' : 'PPT'}
                          </span>
                          {!meta.verified ? (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-md border border-pyq-border bg-pyq-bg px-1.5 py-0.5 text-[10px] font-medium text-pyq-text"
                              title="Unverified draft"
                            >
                              <AlertCircle className="h-2.5 w-2.5" /> Draft
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <h3 className="mt-3 line-clamp-2 font-display text-base font-semibold leading-snug text-ink">
                        {meta.title}
                      </h3>

                      <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-line bg-canvas p-2.5 text-center">
                        <div>
                          <p className="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                            Questions
                          </p>
                          <p className="mt-0.5 font-mono text-sm font-semibold text-ink">
                            {meta.totalQuestions}
                          </p>
                        </div>
                        <div className="border-x border-line">
                          <p className="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                            Score
                          </p>
                          <p className="mt-0.5 font-mono text-sm font-semibold text-ink">
                            {attempted > 0 ? `${score}/${maxScore}` : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                            Accuracy
                          </p>
                          <p className="mt-0.5 font-mono text-sm font-semibold text-accent">
                            {attempted > 0 ? `${accuracy}%` : '—'}
                          </p>
                        </div>
                      </div>

                      {/* Thin progress bar */}
                      <div className="mt-3">
                        <div className="mb-1 flex items-center justify-between text-[11px] text-ink-muted">
                          <span>
                            {attempted}/{meta.totalQuestions} attempted
                          </span>
                          <span>
                            {wrong > 0 ? `${wrong} wrong` : ''}
                            {wrong > 0 && bookmarkCount > 0 ? ' · ' : ''}
                            {bookmarkCount > 0 ? `${bookmarkCount} saved` : ''}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                          <div
                            className="h-full rounded-full bg-accent transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-line pt-3.5">
                      <Link
                        href={`/quiz/?id=${encodeURIComponent(meta.id)}`}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
                      >
                        <Play className="h-3.5 w-3.5" />
                        {attempted > 0 ? 'Continue' : 'Start Quiz'}
                      </Link>

                      {wrong > 0 ? (
                        <Link
                          href={`/quiz/?id=${encodeURIComponent(meta.id)}&filter=wrong`}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-wrong-border/60 bg-wrong-bg px-2.5 py-1.5 text-xs font-medium text-wrong-text transition hover:opacity-90"
                          title="Revise wrong questions"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Wrong</span>
                        </Link>
                      ) : null}

                      <Link
                        href={`/scorecard/?id=${encodeURIComponent(meta.id)}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-secondary transition hover:bg-subtle hover:text-ink"
                        title="Scorecard & Analytics"
                        aria-label="Scorecard & Analytics"
                      >
                        <BarChart3 className="h-3.5 w-3.5" />
                      </Link>

                      <Link
                        href={`/verify/?id=${encodeURIComponent(meta.id)}`}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-secondary transition hover:bg-subtle hover:text-ink"
                        title="Verify / Edit Questions"
                        aria-label="Verify / Edit Questions"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Link>

                      <button
                        type="button"
                        onClick={() => setDeleteTarget({ id: meta.id, title: meta.title })}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-muted transition hover:border-wrong-border hover:bg-wrong-bg hover:text-wrong-text"
                        title="Delete Quiz"
                        aria-label="Delete Quiz"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* v2.5 Revision & Offline Export Quick Strip */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/flashcards/?id=${encodeURIComponent(meta.id)}`}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-line bg-canvas px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:border-accent/50 hover:bg-accent-soft/40 hover:text-accent"
                        title="Generate / Open NCERT Flashcards"
                      >
                        <Layers3 className="h-3 w-3" />
                        Flashcards
                      </Link>
                      <Link
                        href={`/cheatsheet/?id=${encodeURIComponent(meta.id)}`}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-line bg-canvas px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:border-accent/50 hover:bg-accent-soft/40 hover:text-accent"
                        title="1-Page Printable Chapter Cheat Sheet"
                      >
                        <ScrollText className="h-3 w-3" />
                        Cheat Sheet
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          downloadOfflineHtmlQuiz(bundle);
                          toast(`Downloaded offline HTML quiz for "${meta.title}".`, 'success');
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded-md border border-line bg-canvas px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:bg-subtle hover:text-ink"
                        title="Download standalone offline HTML quiz"
                        aria-label="Download offline HTML quiz"
                      >
                        <FileDown className="h-3 w-3" />
                        <span className="hidden sm:inline">HTML</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete this quiz deck?"
        description={`"${deleteTarget?.title ?? ''}" and all of its saved progress, answers, and bookmarks will be permanently removed.`}
        confirmLabel="Delete Deck"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
