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

  const [activeSubject, setActiveSubject] = useState<Subject>('Biology');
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

  const subjectQuizzes = useMemo(() => {
    return bundles.filter((b) => inferQuizSubject(b.meta) === activeSubject);
  }, [bundles, activeSubject]);

  const subjectAttempts = useMemo(() => {
    return attempts.filter((a) => inferAttemptSubjects(a).includes(activeSubject));
  }, [attempts, activeSubject]);

  const countBySubject = useMemo(() => {
    const out: Record<Subject, number> = { Biology: 0, Physics: 0, Chemistry: 0 };
    for (const b of bundles) {
      out[inferQuizSubject(b.meta)] += 1;
    }
    return out;
  }, [bundles]);

  const handleMoveSubject = async (bundle: FullQuizBundle, nextSubj: Subject) => {
    if (!user || inferQuizSubject(bundle.meta) === nextSubj) return;
    const updatedMeta = { ...bundle.meta, subject: nextSubj, updatedAt: Date.now() };
    setBundles((prev) =>
      prev.map((b) => (b.meta.id === bundle.meta.id ? { ...b, meta: updatedMeta } : b)),
    );
    await saveQuiz(user, updatedMeta, bundle.questions, bundle.progress).catch(() => {});
    toast(`Moved "${bundle.meta.title}" to ${nextSubj}.`, 'success');
  };

  const theme = SUBJECT_META[activeSubject];

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav
        backHref="/"
        backLabel="Library"
        rightSlot={
          <Link
            href={`/mock-builder/?subject=${activeSubject}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover"
          >
            <ClipboardList className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Build {activeSubject} Mock</span>
            <span className="sm:hidden">Mock</span>
          </Link>
        }
      />

      <main className="mx-auto max-w-5xl space-y-6 px-3 py-6 sm:px-5 sm:py-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
              Test Section
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Biology, Physics, and Chemistry chapter quizzes, subject mocks, and past attempt
              reviews — neatly separated.
            </p>
          </div>
          <Link
            href={`/upload/?subject=${activeSubject}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink transition hover:bg-subtle"
          >
            <Upload className="h-3.5 w-3.5 text-accent" />
            Upload {activeSubject} PDF
          </Link>
        </div>

        {/* 3 Subject Cards / Tabs */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3" role="tablist" aria-label="Select subject">
          {(['Biology', 'Physics', 'Chemistry'] as const).map((subj) => {
            const cfg = SUBJECT_META[subj];
            const Icon = cfg.icon;
            const active = activeSubject === subj;
            return (
              <button
                key={subj}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveSubject(subj)}
                className={`flex min-w-0 flex-col items-start gap-1 rounded-xl border p-3 text-left transition sm:flex-row sm:items-center sm:justify-between sm:p-4 ${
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
                <span className="rounded-md border border-current/20 px-1.5 py-0.5 font-mono text-[10px] font-bold sm:text-xs">
                  {countBySubject[subj]}
                </span>
              </button>
            );
          })}
        </div>

        {loading || authLoading ? (
          <div className="py-16 text-center text-sm text-ink-secondary">
            Loading {activeSubject} tests...
          </div>
        ) : (
          <>
            {/* Subject Quiz Decks */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-ink-muted">
                  {activeSubject} Chapter Quizzes ({subjectQuizzes.length})
                </h2>
                <Link
                  href={`/mock-builder/?subject=${activeSubject}`}
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold hover:underline ${theme.accentText}`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  Build {activeSubject} Mock →
                </Link>
              </div>

              {subjectQuizzes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-line-strong bg-surface px-5 py-12 text-center">
                  <p className="font-display text-base font-semibold text-ink">
                    No {activeSubject} PDFs uploaded yet
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-xs text-ink-secondary">
                    Upload a {activeSubject} coaching module or switch an existing quiz&apos;s
                    subject tag into {activeSubject}.
                  </p>
                  <Link
                    href={`/upload/?subject=${activeSubject}`}
                    className={`mt-4 inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition ${theme.accentBtn}`}
                  >
                    <Upload className="h-3.5 w-3.5" /> Upload {activeSubject} PDF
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

                    return (
                      <article
                        key={meta.id}
                        className={`flex flex-col justify-between rounded-xl border bg-surface p-4 sm:p-5 ${theme.border}`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${theme.accentSoft}`}
                            >
                              {activeSubject}
                            </span>

                            {/* 1-tap Subject Switcher Pill */}
                            <select
                              value={inferQuizSubject(meta)}
                              onChange={(e) =>
                                handleMoveSubject(bundle, e.target.value as Subject)
                              }
                              className="rounded-md border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-secondary focus:border-accent focus:outline-none"
                              aria-label="Move quiz to another subject"
                              title="Switch subject"
                            >
                              <option value="Biology">Biology</option>
                              <option value="Physics">Physics</option>
                              <option value="Chemistry">Chemistry</option>
                            </select>
                          </div>

                          <h3 className="mt-2.5 line-clamp-2 font-display text-base font-semibold text-ink">
                            {meta.title}
                          </h3>

                          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
                            <span className="font-mono">{meta.totalQuestions} Qs</span>
                            <span>·</span>
                            <span className="font-mono">
                              {attempted > 0 ? `Score ${score}/${maxScore} (${acc}%)` : 'Not attempted'}
                            </span>
                            {verified3 > 0 ? (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 font-medium text-correct-text">
                                  <CheckCircle2 className="h-3 w-3" /> {verified3}/{meta.totalQuestions}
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
                <History className="h-4 w-4" /> Past {activeSubject} Test History (
                {subjectAttempts.length})
              </h2>

              {subjectAttempts.length === 0 ? (
                <div className="rounded-xl border border-line bg-surface p-6 text-center text-xs text-ink-muted">
                  No completed {activeSubject} mock tests yet. Launch one from{' '}
                  <strong>Build {activeSubject} Mock</strong> above.
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {subjectAttempts.map((att) => (
                    <article
                      key={att.id}
                      className="flex flex-col justify-between rounded-xl border border-line bg-surface p-4"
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
                              <Clock className="h-3 w-3" />{' '}
                              {Math.max(1, Math.round(att.timeSpentSec / 60))}m
                            </span>
                            <span>·</span>
                            <span>{att.totalQs} Qs</span>
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="inline-flex items-center gap-1 font-mono text-lg font-bold text-ink">
                            <Trophy className="h-4 w-4 text-pyq-text" />
                            {att.score}
                            <span className="text-xs font-normal text-ink-muted">
                              /{att.maxScore}
                            </span>
                          </p>
                          <p className="font-mono text-[11px] font-semibold text-accent">
                            {att.accuracy}% accuracy
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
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

                        {att.deckId ? (
                          <Link
                            href={`/quiz/?mockId=${encodeURIComponent(att.deckId)}&review=${encodeURIComponent(att.id)}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-accent/35 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent hover:opacity-90"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Review
                          </Link>
                        ) : null}
                      </div>
                    </article>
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
