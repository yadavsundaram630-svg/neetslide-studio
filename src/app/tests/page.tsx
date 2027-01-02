'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Play,
  ClipboardList,
  History,
  Trophy,
  Clock,
  Upload,
  CheckCircle2,
  Eye,
  BookOpen,
  Atom,
  FlaskConical,
  Layers,
  Image as ImageIcon,
  Plus,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { useApp } from '@/components/AppProvider';
import { inferQuizSubject } from '@/lib/subject-detect';
import {
  getAllFullQuizzes,
  listMockAttempts,
  saveQuiz,
} from '@/lib/storage';
import type { FullQuizBundle, MockAttemptRecord, Subject } from '@/types/quiz';

type TestTab = Subject | 'FullMock';

const SUBJECT_META: Record<
  Subject,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tabActive: string;
    accentText: string;
    accentSoft: string;
    accentBtn: string;
    border: string;
  }
> = {
  Biology: {
    label: 'Biology',
    icon: BookOpen,
    tabActive:
      'border-emerald-500 bg-emerald-50 text-emerald-800 dark:border-emerald-500/70 dark:bg-emerald-950/70 dark:text-emerald-200',
    accentText: 'text-emerald-600 dark:text-emerald-400',
    accentSoft:
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300',
    accentBtn: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    border: 'border-emerald-500/30',
  },
  Physics: {
    label: 'Physics',
    icon: Atom,
    tabActive:
      'border-cyan-500 bg-cyan-50 text-cyan-900 dark:border-cyan-500/70 dark:bg-cyan-950/70 dark:text-cyan-200',
    accentText: 'text-cyan-600 dark:text-cyan-400',
    accentSoft:
      'border-cyan-200 bg-cyan-50 text-cyan-700 dark:border-cyan-800/70 dark:bg-cyan-950/60 dark:text-cyan-300',
    accentBtn: 'bg-cyan-600 hover:bg-cyan-700 text-white',
    border: 'border-cyan-500/30',
  },
  Chemistry: {
    label: 'Chemistry',
    icon: FlaskConical,
    tabActive:
      'border-amber-500 bg-amber-50 text-amber-900 dark:border-amber-500/70 dark:bg-amber-950/70 dark:text-amber-200',
    accentText: 'text-amber-600 dark:text-amber-400',
    accentSoft:
      'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-300',
    accentBtn: 'bg-amber-600 hover:bg-amber-700 text-white',
    border: 'border-amber-500/30',
  },
};

function inferAttemptSubjects(att: MockAttemptRecord): Subject[] {
  if (att.subject && att.subject !== 'Mixed') return [att.subject];
  if (att.subjectBreakdown && att.subjectBreakdown.length > 0) {
    return att.subjectBreakdown.map((sb) => sb.subject);
  }
  return [inferQuizSubject({ title: att.title })];
}

export default function TestSectionPage() {
  const { user, authLoading, toast } = useApp();

  const [activeTab, setActiveTab] = useState<TestTab>('Biology');
  const [bundles, setBundles] = useState<FullQuizBundle[]>([]);
  const [attempts, setAttempts] = useState<MockAttemptRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [bList, aList] = await Promise.all([
        getAllFullQuizzes(user),
        listMockAttempts(user).catch(() => []),
      ]);
      setBundles(bList);
      setAttempts(aList);
    } catch {
      toast('Could not load Test Section.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    if (!authLoading && user) loadAll();
    else if (!authLoading) setLoading(false);
  }, [authLoading, user, loadAll]);

  useEffect(() => {
    if (!user) return;
    const onUpdated = () => {
      loadAll();
    };
    window.addEventListener('neetslide-data-updated', onUpdated);
    return () => window.removeEventListener('neetslide-data-updated', onUpdated);
  }, [user, loadAll]);

  const countBySubject = useMemo(() => {
    const out: Record<Subject, number> = { Biology: 0, Physics: 0, Chemistry: 0 };
    for (const b of bundles) {
      out[inferQuizSubject(b.meta)] += 1;
    }
    return out;
  }, [bundles]);

  const totalQuestionsAll = useMemo(
    () => bundles.reduce((acc, b) => acc + b.questions.length, 0),
    [bundles],
  );

  const multiSubjectAttempts = useMemo(
    () =>
      attempts.filter(
        (a) => a.subject === 'Mixed' || (a.subjectBreakdown && a.subjectBreakdown.length > 1),
      ),
    [attempts],
  );

  const isSubjectTab = activeTab !== 'FullMock';
  const currentSubject: Subject = isSubjectTab ? activeTab : 'Biology';

  const subjectQuizzes = useMemo(() => {
    if (!isSubjectTab) return [];
    return bundles.filter((b) => inferQuizSubject(b.meta) === currentSubject);
  }, [bundles, isSubjectTab, currentSubject]);

  const subjectAttempts = useMemo(() => {
    if (!isSubjectTab) return multiSubjectAttempts.length > 0 ? multiSubjectAttempts : attempts;
    return attempts.filter((a) => inferAttemptSubjects(a).includes(currentSubject));
  }, [attempts, isSubjectTab, currentSubject, multiSubjectAttempts]);

  const subjectStats = useMemo(() => {
    const totalTests = subjectQuizzes.length;
    const totalQs = subjectQuizzes.reduce((acc, b) => acc + b.questions.length, 0);
    const totalDiagrams = subjectQuizzes.reduce(
      (acc, b) => acc + b.questions.filter((q) => Boolean(q.imageDataUri)).length,
      0,
    );

    const attemptedQuizzes = subjectQuizzes.filter((b) => b.meta.stats.attempted > 0);
    let bestScoreText = '—';
    let avgAccText = '—';

    if (subjectAttempts.length > 0) {
      const best = subjectAttempts.reduce((prev, cur) =>
        cur.score > prev.score ? cur : prev,
      );
      bestScoreText = `${best.score}/${best.maxScore}`;
      const avg = Math.round(
        subjectAttempts.reduce((s, a) => s + a.accuracy, 0) / subjectAttempts.length,
      );
      avgAccText = `${avg}%`;
    } else if (attemptedQuizzes.length > 0) {
      const bestQ = attemptedQuizzes.reduce((prev, cur) =>
        cur.meta.stats.score > prev.meta.stats.score ? cur : prev,
      );
      bestScoreText = `${bestQ.meta.stats.score}/${bestQ.meta.totalQuestions * 4}`;
      const avg = Math.round(
        attemptedQuizzes.reduce(
          (s, b) => s + (b.meta.stats.correct / Math.max(1, b.meta.stats.attempted)) * 100,
          0,
        ) / attemptedQuizzes.length,
      );
      avgAccText = `${avg}%`;
    }

    return { totalTests, totalQs, totalDiagrams, bestScoreText, avgAccText };
  }, [subjectQuizzes, subjectAttempts]);

  const handleMoveSubject = async (bundle: FullQuizBundle, nextSubj: Subject) => {
    if (!user || inferQuizSubject(bundle.meta) === nextSubj) return;
    const updatedMeta = { ...bundle.meta, subject: nextSubj, updatedAt: Date.now() };
    setBundles((prev) =>
      prev.map((b) => (b.meta.id === bundle.meta.id ? { ...b, meta: updatedMeta } : b)),
    );
    await saveQuiz(user, updatedMeta, bundle.questions, bundle.progress).catch(() => {});
    toast(`Moved "${bundle.meta.title}" to ${nextSubj}.`, 'success');
  };

  const theme = SUBJECT_META[currentSubject];

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav
        rightSlot={
          <Link
            href={
              activeTab === 'FullMock'
                ? '/mock-builder/'
                : `/mock-builder/?subject=${currentSubject}`
            }
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {activeTab === 'FullMock' ? 'Build Full Mock' : `Build ${currentSubject} Mock`}
            </span>
            <span className="sm:hidden">Mock</span>
          </Link>
        }
      />

      <main className="mx-auto max-w-5xl space-y-6 px-3 pt-6 pb-28 sm:px-5 sm:pt-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
              Tests
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Dedicated subject-wise chapter tests, 720-mark full mocks, and post-submit review
              history.
            </p>
          </div>
          {isSubjectTab ? (
            <Link
              href={`/upload/?subject=${currentSubject}`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:bg-subtle"
            >
              <Upload className="h-3.5 w-3.5 text-accent" />
              Upload {currentSubject} PDF
            </Link>
          ) : null}
        </div>

        {/* 4 Clean Sub-Tabs / Cards: Biology | Physics | Chemistry | Full Mock (720) */}
        <div
          className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3"
          role="tablist"
          aria-label="Test categories"
        >
          {(['Biology', 'Physics', 'Chemistry'] as const).map((subj) => {
            const cfg = SUBJECT_META[subj];
            const Icon = cfg.icon;
            const active = activeTab === subj;
            return (
              <button
                key={subj}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(subj)}
                className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3 text-left transition sm:p-4 ${
                  active
                    ? cfg.tabActive
                    : 'border-line bg-surface text-ink-secondary hover:bg-subtle hover:text-ink'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate font-display text-xs font-bold sm:text-sm">
                    {cfg.label}
                  </span>
                </span>
                <span className="shrink-0 rounded-md border border-current/20 px-1.5 py-0.5 font-mono text-[10px] font-bold sm:text-xs">
                  {countBySubject[subj]}
                </span>
              </button>
            );
          })}

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'FullMock'}
            onClick={() => setActiveTab('FullMock')}
            className={`flex min-w-0 items-center justify-between gap-2 rounded-xl border p-3 text-left transition sm:p-4 ${
              activeTab === 'FullMock'
                ? 'border-violet-500 bg-violet-50 text-violet-900 dark:border-violet-500/70 dark:bg-violet-950/70 dark:text-violet-200'
                : 'border-line bg-surface text-ink-secondary hover:bg-subtle hover:text-ink'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Layers className="h-4 w-4 shrink-0" />
              <span className="truncate font-display text-xs font-bold sm:text-sm">
                Full Mock (720)
              </span>
            </span>
            <span className="shrink-0 rounded-md border border-current/20 px-1.5 py-0.5 font-mono text-[10px] font-bold sm:text-xs">
              {attempts.length}
            </span>
          </button>
        </div>

        {loading || authLoading ? (
          <div className="py-16 text-center text-sm text-ink-secondary">
            Loading tests...
          </div>
        ) : activeTab === 'FullMock' ? (
          <div className="space-y-6">
            {/* Full Mock 720 Hero Launcher */}
            <section className="rounded-2xl border border-violet-500/30 bg-surface p-5 sm:p-7">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1.5">
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/60 dark:text-violet-300">
                    <Layers className="h-3.5 w-3.5" /> Multi-Subject NTA CBT Pattern
                  </span>
                  <h2 className="font-display text-xl font-bold text-ink">
                    Build a Custom NEET Full Mock (up to 720 Marks)
                  </h2>
                  <p className="max-w-xl text-xs leading-relaxed text-ink-secondary sm:text-sm">
                    Combine your uploaded Biology ({countBySubject.Biology}), Physics (
                    {countBySubject.Physics}), and Chemistry ({countBySubject.Chemistry}) chapters
                    into one timed exam with deferred scoring and full Read-Only Review Mode.
                  </p>
                </div>

                <Link
                  href="/mock-builder/"
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-violet-700"
                >
                  <ClipboardList className="h-4 w-4" />
                  Open Mock Builder
                </Link>
              </div>

              <div className="mt-5 grid grid-cols-3 gap-2 border-t border-line pt-4 text-center sm:gap-4">
                <div>
                  <p className="font-mono text-lg font-bold text-ink">{bundles.length}</p>
                  <p className="text-[11px] text-ink-muted">Total Chapter PDFs</p>
                </div>
                <div className="border-x border-line">
                  <p className="font-mono text-lg font-bold text-ink">{totalQuestionsAll}</p>
                  <p className="text-[11px] text-ink-muted">Question Pool</p>
                </div>
                <div>
                  <p className="font-mono text-lg font-bold text-violet-600 dark:text-violet-400">
                    {attempts.length}
                  </p>
                  <p className="text-[11px] text-ink-muted">Mocks Completed</p>
                </div>
              </div>
            </section>

            {/* Full Mock / Recent History */}
            <section className="space-y-3">
              <h2 className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
                <History className="h-4 w-4" /> Past Mock Test Attempts ({subjectAttempts.length})
              </h2>
              {subjectAttempts.length === 0 ? (
                <div className="rounded-xl border border-line bg-surface p-8 text-center text-xs text-ink-muted">
                  No mock tests completed yet. Launch one using <strong>Open Mock Builder</strong>{' '}
                  above.
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {subjectAttempts.map((att) => (
                    <AttemptCard key={att.id} att={att} />
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          <>
            {/* Subject Stats Strip */}
            <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
              <div className={`rounded-xl border bg-surface p-3.5 ${theme.border}`}>
                <p className="text-[11px] font-medium text-ink-muted">Chapter Tests</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink">
                  {subjectStats.totalTests}
                </p>
              </div>
              <div className={`rounded-xl border bg-surface p-3.5 ${theme.border}`}>
                <p className="text-[11px] font-medium text-ink-muted">Questions Available</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink">
                  {subjectStats.totalQs}
                </p>
              </div>
              <div className={`rounded-xl border bg-surface p-3.5 ${theme.border}`}>
                <p className="text-[11px] font-medium text-ink-muted">Best Score</p>
                <p className={`mt-1 font-mono text-xl font-bold ${theme.accentText}`}>
                  {subjectStats.bestScoreText}
                </p>
              </div>
              <div className={`rounded-xl border bg-surface p-3.5 ${theme.border}`}>
                <p className="text-[11px] font-medium text-ink-muted">Avg Accuracy</p>
                <p className="mt-1 font-mono text-xl font-bold text-ink">
                  {subjectStats.avgAccText}
                </p>
              </div>
            </section>

            {/* Subject Chapter Tests List */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
                  {currentSubject} Chapter Tests ({subjectQuizzes.length})
                </h2>
                <Link
                  href={`/mock-builder/?subject=${currentSubject}`}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition hover:opacity-90 ${theme.accentSoft}`}
                >
                  <Plus className="h-3.5 w-3.5" /> Build {currentSubject} Mock
                </Link>
              </div>

              {subjectQuizzes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line-strong bg-surface px-5 py-12 text-center">
                  <p className="font-display text-base font-semibold text-ink">
                    No {currentSubject} PDFs uploaded yet
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-xs text-ink-secondary">
                    Upload a {currentSubject} coaching module or switch an existing quiz&apos;s
                    subject pill into {currentSubject}.
                  </p>
                  <Link
                    href={`/upload/?subject=${currentSubject}`}
                    className={`mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${theme.accentBtn}`}
                  >
                    <Upload className="h-3.5 w-3.5" /> Upload {currentSubject} PDF
                  </Link>
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {subjectQuizzes.map((bundle) => {
                    const { meta, questions } = bundle;
                    const { attempted, correct, score } = meta.stats;
                    const maxScore = meta.totalQuestions * 4;
                    const acc = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
                    const verified3 = questions.filter(
                      (q) => q.verificationStatus === 'verified',
                    ).length;
                    const diagramCount = questions.filter((q) => Boolean(q.imageDataUri)).length;

                    return (
                      <article
                        key={meta.id}
                        className={`flex flex-col justify-between rounded-xl border bg-surface p-4 sm:p-5 ${theme.border}`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${theme.accentSoft}`}
                              >
                                {currentSubject}
                              </span>
                              {diagramCount > 0 ? (
                                <span className="inline-flex items-center gap-1 rounded-md border border-line bg-canvas px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary">
                                  <ImageIcon className="h-3 w-3 text-accent" />
                                  {diagramCount} diagram{diagramCount === 1 ? '' : 's'}
                                </span>
                              ) : null}
                            </div>

                            {/* 1-tap Change Subject Pill */}
                            <select
                              value={inferQuizSubject(meta)}
                              onChange={(e) =>
                                handleMoveSubject(bundle, e.target.value as Subject)
                              }
                              className="rounded-md border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-secondary focus:border-accent focus:outline-none"
                              aria-label="Change subject"
                              title="Change Subject"
                            >
                              <option value="Biology">Biology</option>
                              <option value="Physics">Physics</option>
                              <option value="Chemistry">Chemistry</option>
                            </select>
                          </div>

                          <h3 className="mt-2.5 line-clamp-2 font-display text-base font-semibold text-ink">
                            {meta.title}
                          </h3>

                          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                            <span className="font-mono">{meta.totalQuestions} Qs</span>
                            <span>·</span>
                            <span className="font-mono">
                              {attempted > 0
                                ? `Score ${score}/${maxScore} (${acc}%)`
                                : 'Not attempted'}
                            </span>
                            {verified3 > 0 ? (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 font-medium text-correct-text">
                                  <CheckCircle2 className="h-3 w-3" /> {verified3}/
                                  {meta.totalQuestions}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
                          <Link
                            href={`/quiz/?id=${encodeURIComponent(meta.id)}`}
                            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition ${theme.accentBtn}`}
                          >
                            <Play className="h-3.5 w-3.5" />
                            Start Test
                          </Link>
                          <Link
                            href={`/scorecard/?id=${encodeURIComponent(meta.id)}`}
                            className="inline-flex items-center justify-center rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
                          >
                            Scorecard
                          </Link>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Subject Past Test History */}
            <section className="space-y-3 border-t border-line pt-6">
              <h2 className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
                <History className="h-4 w-4" /> Past {currentSubject} Test History (
                {subjectAttempts.length})
              </h2>

              {subjectAttempts.length === 0 ? (
                <div className="rounded-xl border border-line bg-surface p-6 text-center text-xs text-ink-muted">
                  No completed {currentSubject} mock tests yet. Tap{' '}
                  <strong>+ Build {currentSubject} Mock</strong> above to launch one.
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {subjectAttempts.map((att) => (
                    <AttemptCard key={att.id} att={att} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function AttemptCard({ att }: { att: MockAttemptRecord }) {
  return (
    <article className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-display text-sm font-semibold text-ink">{att.title}</h3>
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

      <div className="mt-3 flex flex-col gap-2.5 border-t border-line pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {att.subjectBreakdown.map((sb) => (
            <span
              key={sb.subject}
              className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-ink-secondary"
            >
              {sb.subject}: <strong className="text-ink">{sb.score}</strong>
            </span>
          ))}
        </div>

        <Link
          href={
            att.deckId
              ? `/quiz/?mockId=${encodeURIComponent(att.deckId)}&review=${encodeURIComponent(att.id)}`
              : '/mock-builder/'
          }
          className="inline-flex w-full shrink-0 items-center justify-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-accent-hover sm:w-auto sm:py-1.5"
        >
          <Eye className="h-3.5 w-3.5" />
          Review Solutions
        </Link>
      </div>
    </article>
  );
}
