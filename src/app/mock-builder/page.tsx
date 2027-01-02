'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Play,
  CheckSquare,
  Square,
  ShieldCheck,
  Clock,
  Layers,
  History,
  Trophy,
  Eye,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { useApp } from '@/components/AppProvider';
import { inferQuizSubject } from '@/lib/subject-detect';
import {
  getAllFullQuizzes,
  listMockAttempts,
  saveMockDeck,
} from '@/lib/storage';
import type {
  FullQuizBundle,
  MockAttemptRecord,
  MockDeckQuestion,
  Subject,
} from '@/types/quiz';

type PresetMode = 'neet720' | 'custom';

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function MockBuilderInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const querySubj = searchParams.get('subject');
  const prefilterSubject: Subject | null =
    querySubj === 'Biology' || querySubj === 'Physics' || querySubj === 'Chemistry'
      ? querySubj
      : null;

  const { user, authLoading, toast } = useApp();

  const [bundles, setBundles] = useState<FullQuizBundle[]>([]);
  const [history, setHistory] = useState<MockAttemptRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [preset, setPreset] = useState<PresetMode>(prefilterSubject ? 'custom' : 'neet720');
  const [customCount, setCustomCount] = useState<number>(45);
  const [customDuration, setCustomDuration] = useState<number>(45);
  const [prioritizeWeak, setPrioritizeWeak] = useState(true);
  const [examMode, setExamMode] = useState(true);
  const [title, setTitle] = useState(prefilterSubject ? `${prefilterSubject} Subject Mock` : '');

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [bList, hList] = await Promise.all([
        getAllFullQuizzes(user),
        listMockAttempts(user),
      ]);
      setBundles(bList);
      setHistory(hList);
      const initial = prefilterSubject
        ? bList.filter((b) => inferQuizSubject(b.meta) === prefilterSubject)
        : bList;
      setSelectedIds(new Set(initial.map((b) => b.meta.id)));
    } catch (err) {
      console.error(err);
      toast('Could not load saved quizzes for Mock Builder.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, prefilterSubject, toast]);

  useEffect(() => {
    if (!authLoading && user) loadData();
    else if (!authLoading) setLoading(false);
  }, [authLoading, user, loadData]);

  const toggleQuiz = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedBundles = useMemo(
    () => bundles.filter((b) => selectedIds.has(b.meta.id)),
    [bundles, selectedIds],
  );

  const poolStats = useMemo(() => {
    const bySubj: Record<Subject, number> = { Biology: 0, Physics: 0, Chemistry: 0 };
    let total = 0;
    for (const b of selectedBundles) {
      const subj = inferQuizSubject(b.meta);
      bySubj[subj] += b.questions.length;
      total += b.questions.length;
    }
    return { bySubj, total };
  }, [selectedBundles]);

  const handleLaunchMock = async () => {
    if (selectedBundles.length === 0 || poolStats.total === 0) {
      toast('Select at least one quiz deck first.', 'error');
      return;
    }

    const buildPool = (subjFilter?: Subject): Array<{ q: MockDeckQuestion; priority: number }> => {
      const list: Array<{ q: MockDeckQuestion; priority: number }> = [];
      for (const b of selectedBundles) {
        const subj = inferQuizSubject(b.meta);
        if (subjFilter && subj !== subjFilter) continue;
        for (const q of b.questions) {
          const picked = b.progress.answers[q.id];
          const priority = !picked ? 0 : picked !== q.answer ? 1 : 2;
          list.push({
            q: {
              ...q,
              id: `mk-${b.meta.id}-${q.id}`,
              index: 0,
              qNum: 0,
              sourceQuizId: b.meta.id,
              sourceQuestionId: q.id,
              sourceSubject: subj,
            },
            priority,
          });
        }
      }
      if (prioritizeWeak) {
        const g0 = shuffle(list.filter((x) => x.priority === 0));
        const g1 = shuffle(list.filter((x) => x.priority === 1));
        const g2 = shuffle(list.filter((x) => x.priority === 2));
        return [...g0, ...g1, ...g2];
      }
      return shuffle(list);
    };

    let chosen: MockDeckQuestion[] = [];
    let durationMinutes = 180;
    let mockTitle = title.trim();

    if (preset === 'neet720') {
      const bio = buildPool('Biology').slice(0, 90).map((x) => x.q);
      const phy = buildPool('Physics').slice(0, 45).map((x) => x.q);
      const chem = buildPool('Chemistry').slice(0, 45).map((x) => x.q);
      chosen = [...bio, ...phy, ...chem];
      durationMinutes = Math.max(15, Math.min(180, chosen.length));
      if (!mockTitle) {
        mockTitle =
          chosen.length >= 180
            ? 'Full NEET 720 Mock Test'
            : `NEET Scaled Mock (${chosen.length} Qs)`;
      }
    } else {
      const target = Math.min(customCount, poolStats.total);
      chosen = buildPool()
        .slice(0, target)
        .map((x) => x.q);
      durationMinutes = customDuration;
      if (!mockTitle) mockTitle = `Custom Mini-Mock (${chosen.length} Qs)`;
    }

    const numbered = chosen.map((q, idx) => ({
      ...q,
      index: idx,
      qNum: idx + 1,
    }));

    const deckId = `mockdeck-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMockDeck({
      id: deckId,
      title: mockTitle,
      durationMinutes,
      examMode,
      questions: numbered,
      createdAt: Date.now(),
      kind: 'mock',
    });

    router.push(`/quiz/?mockId=${encodeURIComponent(deckId)}`);
  };

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav backHref="/tests/" backLabel="Tests" />

      <main className="mx-auto max-w-5xl space-y-6 px-3 pt-6 pb-28 sm:px-5 sm:pt-8">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
            {prefilterSubject
              ? `${prefilterSubject} Mock Test Builder`
              : 'Custom 720-Mark NEET Mock Test Builder'}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Combine saved Biology, Physics, and Chemistry decks into an authentic NTA-style CBT mock
            test with deferred scoring and full post-submit Review Mode.
          </p>
        </div>

        {loading || authLoading ? (
          <div className="py-16 text-center text-sm text-ink-secondary">
            Loading your saved decks...
          </div>
        ) : bundles.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface px-6 py-16 text-center">
            <Layers className="mx-auto mb-3 h-8 w-8 text-ink-muted" />
            <p className="font-display text-base font-semibold text-ink">
              No saved quizzes to combine yet
            </p>
            <p className="mt-1 text-sm text-ink-secondary">
              Upload a coaching PDF or load the Sample Biology Deck from the Dashboard first.
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Back to Library
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-5">
            {/* Left: Select Quizzes */}
            <section className="min-w-0 space-y-3 lg:col-span-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="min-w-0 truncate font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
                  1. Select Source Decks ({selectedIds.size}/{bundles.length})
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(
                      selectedIds.size === bundles.length
                        ? new Set()
                        : new Set(bundles.map((b) => b.meta.id)),
                    )
                  }
                  className="shrink-0 text-xs font-medium text-accent hover:underline"
                >
                  {selectedIds.size === bundles.length ? 'Clear all' : 'Select all'}
                </button>
              </div>

              <div className="space-y-2">
                {bundles.map((b) => {
                  const checked = selectedIds.has(b.meta.id);
                  const subj = inferQuizSubject(b.meta);
                  return (
                    <button
                      key={b.meta.id}
                      type="button"
                      onClick={() => toggleQuiz(b.meta.id)}
                      className={`flex w-full min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-xl border p-3.5 text-left transition ${
                        checked
                          ? 'border-accent bg-accent-soft/40'
                          : 'border-line bg-surface hover:bg-subtle'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {checked ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-accent" />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-ink-muted" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-sm font-semibold text-ink">
                            {b.meta.title}
                          </p>
                          <p className="truncate text-xs text-ink-secondary">
                            {subj} · {b.questions.length} Qs
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 rounded border border-line bg-canvas px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-secondary">
                        {b.meta.stats.attempted}/{b.questions.length}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-xl border border-line bg-surface p-3 text-center text-xs">
                <div>
                  <span className="text-ink-muted">Biology</span>
                  <p className="font-mono text-base font-bold text-ink">
                    {poolStats.bySubj.Biology}
                  </p>
                </div>
                <div className="border-x border-line">
                  <span className="text-ink-muted">Physics</span>
                  <p className="font-mono text-base font-bold text-ink">
                    {poolStats.bySubj.Physics}
                  </p>
                </div>
                <div>
                  <span className="text-ink-muted">Chemistry</span>
                  <p className="font-mono text-base font-bold text-ink">
                    {poolStats.bySubj.Chemistry}
                  </p>
                </div>
              </div>
            </section>

            {/* Right: Configuration */}
            <section className="min-w-0 space-y-4 rounded-2xl border border-line bg-surface p-4 sm:p-5 lg:col-span-2">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
                2. Configure Mock
              </h2>

              <div className="space-y-1.5">
                <label htmlFor="mock-title" className="block text-xs font-medium text-ink-secondary">
                  Mock Test Title (optional)
                </label>
                <input
                  id="mock-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Sunday Full Syllabus Test #1"
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPreset('neet720')}
                  className={`rounded-xl border p-3 text-left transition ${
                    preset === 'neet720'
                      ? 'border-accent bg-accent-soft/50'
                      : 'border-line bg-canvas hover:bg-subtle'
                  }`}
                >
                  <p className="font-display text-xs font-bold text-ink">NEET 720 Preset</p>
                  <p className="mt-0.5 text-[11px] text-ink-secondary">
                    90B + 45P + 45C · 180m
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setPreset('custom')}
                  className={`rounded-xl border p-3 text-left transition ${
                    preset === 'custom'
                      ? 'border-accent bg-accent-soft/50'
                      : 'border-line bg-canvas hover:bg-subtle'
                  }`}
                >
                  <p className="font-display text-xs font-bold text-ink">Custom Mini-Mock</p>
                  <p className="mt-0.5 text-[11px] text-ink-secondary">
                    Pick Qs & timer
                  </p>
                </button>
              </div>

              {preset === 'custom' ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">
                      Questions
                    </label>
                    <select
                      value={customCount}
                      onChange={(e) => setCustomCount(Number(e.target.value))}
                      className="w-full rounded-lg border border-line bg-canvas px-2.5 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                    >
                      {[30, 45, 90, 180].map((n) => (
                        <option key={n} value={n}>
                          {n} Qs
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-ink-secondary">
                      Duration
                    </label>
                    <select
                      value={customDuration}
                      onChange={(e) => setCustomDuration(Number(e.target.value))}
                      className="w-full rounded-lg border border-line bg-canvas px-2.5 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                    >
                      {[30, 45, 90, 180].map((m) => (
                        <option key={m} value={m}>
                          {m} min
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-[11px] text-ink-secondary">
                  {poolStats.total >= 180
                    ? 'Full 180 Q / 720 marks / 180 min blueprint ready.'
                    : `Auto-scaled to ${poolStats.total} available Qs (${poolStats.total * 4} max marks).`}
                </p>
              )}

              <div className="space-y-2.5 border-t border-line pt-3 text-xs">
                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span className="font-medium text-ink">
                    Prioritize Unattempted / Wrong Qs
                  </span>
                  <input
                    type="checkbox"
                    checked={prioritizeWeak}
                    onChange={(e) => setPrioritizeWeak(e.target.checked)}
                    className="h-4 w-4 rounded border-line-strong text-accent focus:ring-accent"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                    <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                    Exam Mode (Hide Answer Until Submit)
                  </span>
                  <input
                    type="checkbox"
                    checked={examMode}
                    onChange={(e) => setExamMode(e.target.checked)}
                    className="h-4 w-4 rounded border-line-strong text-accent focus:ring-accent"
                  />
                </label>
              </div>

              <button
                type="button"
                disabled={poolStats.total === 0}
                onClick={handleLaunchMock}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                Start Mock Test
              </button>
            </section>
          </div>
        )}

        {/* Recent Mock History with Working Review Button */}
        <section className="space-y-3 border-t border-line pt-6">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
            <History className="h-4 w-4" /> Recent Mock Attempts ({history.length})
          </h2>

          {history.length === 0 ? (
            <div className="rounded-xl border border-line bg-surface p-6 text-center text-xs text-ink-muted">
              Completed mock tests in Exam Mode will appear here with subject-wise scores.
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {history.map((att) => (
                <article
                  key={att.id}
                  className="rounded-xl border border-line bg-surface p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-sm font-semibold text-ink">
                        {att.title}
                      </h3>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                        <span>{new Date(att.createdAt).toLocaleDateString()}</span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" /> {Math.max(1, Math.round(att.timeSpentSec / 60))}m
                        </span>
                        <span>·</span>
                        <span>{att.totalQs} Qs</span>
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="inline-flex items-center gap-1 font-mono text-lg font-bold text-ink">
                        <Trophy className="h-4 w-4 text-pyq-text" />
                        {att.score}
                        <span className="text-xs font-normal text-ink-muted">/{att.maxScore}</span>
                      </p>
                      <p className="font-mono text-[11px] font-semibold text-accent">
                        {att.accuracy}% accuracy
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-col gap-2.5 border-t border-line pt-3 text-[11px] sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap gap-1.5">
                      {att.subjectBreakdown.map((sb) => (
                        <span
                          key={sb.subject}
                          className="rounded border border-line bg-canvas px-2 py-0.5 font-mono text-ink-secondary"
                        >
                          {sb.subject}: <strong className="text-ink">{sb.score}</strong> ({sb.correct}✓/{sb.wrong}✗)
                        </span>
                      ))}
                    </div>
                    {att.deckId ? (
                      <Link
                        href={`/quiz/?mockId=${encodeURIComponent(att.deckId)}&review=${encodeURIComponent(att.id)}`}
                        className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover sm:w-auto sm:py-1.5"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Review Solutions
                      </Link>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default function MockBuilderPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
          Loading Mock Test Builder...
        </div>
      }
    >
      <MockBuilderInner />
    </Suspense>
  );
}
