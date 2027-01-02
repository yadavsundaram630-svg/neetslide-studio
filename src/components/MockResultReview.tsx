'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Loader2,
  RotateCcw,
  AlertTriangle,
  ShieldCheck,
  ArrowLeft,
  BookOpen,
} from 'lucide-react';
import { FormattedQuestion } from '@/components/FormattedQuestion';
import { FormattedStem } from '@/components/FormattedStem';
import { VoiceReadAloud } from '@/components/VoiceReadAloud';
import { ZoomableDiagram } from '@/components/ZoomableDiagram';
import { useApp } from '@/components/AppProvider';
import { explainInHinglishWithFallback, type AiRouteMeta } from '@/lib/gemini';
import { buildKeyPoolFromSettings } from '@/lib/aiClient';
import { formatFriendlyAiError } from '@/lib/aiRouter';
import { updateQuestionCacheFields } from '@/lib/storage';
import type {
  MockAttemptRecord,
  OptionNumber,
  QuizQuestion,
  Subject,
} from '@/types/quiz';

export interface ReviewQuestion extends QuizQuestion {
  sourceQuizId: string;
  sourceQuestionId: string;
  sourceSubject: Subject;
}

type ReviewFilter = 'all' | 'wrong' | 'correct' | 'unattempted';

interface MockResultReviewProps {
  title: string;
  attempt: MockAttemptRecord;
  questions: ReviewQuestion[];
  answers: Record<string, OptionNumber>;
  initialOpenReview?: boolean;
  onUpdateQuestion?: (id: string, patch: Partial<QuizQuestion>) => void;
}

export function MockResultReview({
  title,
  attempt,
  questions,
  answers,
  initialOpenReview = false,
  onUpdateQuestion,
}: MockResultReviewProps) {
  const { user, settings, toast } = useApp();

  const [reviewOpen, setReviewOpen] = useState(initialOpenReview);
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [activeIdx, setActiveIdx] = useState(0);

  const [hinglishLoading, setHinglishLoading] = useState(false);
  const [hinglishError, setHinglishError] = useState('');
  const [hinglishOpen, setHinglishOpen] = useState(false);
  const [hinglishAiMeta, setHinglishAiMeta] = useState<AiRouteMeta | null>(null);

  // Smoothly scroll to top whenever entering the Result Scorecard view
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const counts = useMemo(() => {
    let correct = 0;
    let wrong = 0;
    let unattempted = 0;
    for (const q of questions) {
      const a = answers[q.id];
      if (!a) unattempted += 1;
      else if (a === q.answer) correct += 1;
      else wrong += 1;
    }
    return { correct, wrong, unattempted };
  }, [questions, answers]);

  const subjectsPresent = useMemo(
    () => Array.from(new Set(questions.map((q) => q.sourceSubject))),
    [questions],
  );

  const filteredQuestions = useMemo(() => {
    return questions.filter((q) => {
      if (subjectFilter !== 'All' && q.sourceSubject !== subjectFilter) return false;
      const a = answers[q.id];
      if (filter === 'correct' && a !== q.answer) return false;
      if (filter === 'wrong' && (!a || a === q.answer)) return false;
      if (filter === 'unattempted' && Boolean(a)) return false;
      return true;
    });
  }, [questions, answers, filter, subjectFilter]);

  const safeIdx = Math.max(0, Math.min(filteredQuestions.length - 1, activeIdx));
  const currentQ = filteredQuestions[safeIdx] ?? null;
  const userPick = currentQ ? answers[currentQ.id] : undefined;

  useEffect(() => {
    setHinglishError('');
    setHinglishOpen(Boolean(currentQ?.hinglishExplanation));
  }, [currentQ?.id, currentQ?.hinglishExplanation]);

  const handleExplainHinglish = async (forceRetry = false) => {
    if (!user || !currentQ) return;
    setHinglishError('');

    if (!forceRetry && currentQ.hinglishExplanation) {
      setHinglishOpen((v) => !v);
      return;
    }

    setHinglishLoading(true);
    setHinglishOpen(true);
    setHinglishAiMeta(null);
    try {
      const res = await explainInHinglishWithFallback({
        pool: buildKeyPoolFromSettings(settings),
        payload: {
          question: currentQ.question,
          options: currentQ.options,
          correctOption: currentQ.answer,
          existingExplanation: currentQ.explanation,
          subject: currentQ.sourceSubject,
          topic: currentQ.topic,
        },
      });
      if (res.aiMeta) setHinglishAiMeta(res.aiMeta);

      const patch = {
        hinglishExplanation: res.hinglishExplanation,
        memoryTrick: res.memoryTrick,
      };
      onUpdateQuestion?.(currentQ.id, patch);
      await updateQuestionCacheFields(
        user,
        currentQ.sourceQuizId,
        currentQ.sourceQuestionId,
        patch,
      ).catch(() => {});
      toast('Saved Hinglish explanation & trick for instant future reuse.', 'success');
    } catch (err) {
      setHinglishError(formatFriendlyAiError(err, { hinglish: true }));
    } finally {
      setHinglishLoading(false);
    }
  };

  const handleResolveKey = async (useAi: boolean) => {
    if (!user || !currentQ) return;
    const chosenKey = (useAi ? currentQ.aiSuggestedKey : currentQ.pdfKey) ?? currentQ.answer;
    const patch: Partial<QuizQuestion> = {
      answer: chosenKey as OptionNumber,
      verificationStatus: 'verified',
      mismatchReason: '',
    };
    onUpdateQuestion?.(currentQ.id, patch);
    await updateQuestionCacheFields(
      user,
      currentQ.sourceQuizId,
      currentQ.sourceQuestionId,
      patch,
    ).catch(() => {});
    toast(
      useAi
        ? `Updated to AI suggested Option (${chosenKey}).`
        : `Kept official PDF Key Option (${chosenKey}).`,
      'success',
    );
  };

  const minutes = Math.max(1, Math.round(attempt.timeSpentSec / 60));

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-3 pt-5 pb-28 sm:px-5 sm:pt-8">
      {/* Dedicated Result Scorecard View */}
      <section className="rounded-2xl border border-line bg-surface p-5 sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-correct-border bg-correct-bg px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-correct-text">
              <CheckCircle2 className="h-3.5 w-3.5" /> Test Submitted
            </span>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-ink">
              {title}
            </h1>
            <p className="mt-1 text-xs text-ink-secondary sm:text-sm">
              Completed in <span className="font-mono font-semibold text-ink">{minutes} min</span> ·{' '}
              Official NEET <span className="font-mono">+4 / -1 / 0</span> scheme
            </p>
          </div>

          <div className="flex items-baseline gap-2 rounded-xl border border-line bg-canvas px-5 py-3.5">
            <span className="font-mono text-4xl font-bold tracking-tight text-ink">
              {attempt.score}
            </span>
            <span className="font-mono text-lg font-medium text-ink-muted">
              / {attempt.maxScore}
            </span>
          </div>
        </div>

        {/* 4 Compact Summary KPIs */}
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-correct-border/60 bg-correct-bg p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-correct-text">
              <CheckCircle2 className="h-3.5 w-3.5" /> Correct (+4)
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-correct-text">
              {counts.correct}
            </p>
            <p className="font-mono text-[11px] text-correct-text/80">
              +{counts.correct * 4} marks
            </p>
          </div>

          <div className="rounded-xl border border-wrong-border/60 bg-wrong-bg p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-wrong-text">
              <XCircle className="h-3.5 w-3.5" /> Wrong (-1)
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-wrong-text">{counts.wrong}</p>
            <p className="font-mono text-[11px] text-wrong-text/80">-{counts.wrong} penalty</p>
          </div>

          <div className="rounded-xl border border-line bg-canvas p-3.5">
            <p className="flex items-center gap-1.5 text-xs font-medium text-ink-secondary">
              <MinusCircle className="h-3.5 w-3.5" /> Unattempted (0)
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-ink">{counts.unattempted}</p>
            <p className="font-mono text-[11px] text-ink-muted">0 marks</p>
          </div>

          <div className="rounded-xl border border-line bg-canvas p-3.5">
            <p className="text-xs font-medium text-ink-secondary">Accuracy</p>
            <p className="mt-1.5 font-mono text-2xl font-bold text-accent">
              {attempt.accuracy}%
            </p>
            <p className="font-mono text-[11px] text-ink-muted">
              {counts.correct + counts.wrong}/{questions.length} attempted
            </p>
          </div>
        </div>

        {/* Subject-wise Breakdown Pills */}
        {attempt.subjectBreakdown.length > 0 ? (
          <div className="mt-5 flex flex-wrap gap-2">
            {attempt.subjectBreakdown.map((sb) => {
              const cls =
                sb.subject === 'Biology'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : sb.subject === 'Physics'
                    ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/70 dark:bg-sky-950/60 dark:text-sky-200'
                    : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/60 dark:text-amber-200';
              return (
                <div
                  key={sb.subject}
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${cls}`}
                >
                  <span className="font-display font-semibold">{sb.subject}</span>
                  <span className="font-mono font-bold">{sb.score}</span>
                  <span className="font-mono text-[11px] opacity-80">
                    ({sb.correct}✓ · {sb.wrong}✗)
                  </span>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Clear Primary Actions */}
        <div className="mt-6 flex flex-col gap-2.5 border-t border-line pt-5 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={() => {
              setReviewOpen(true);
              setTimeout(() => {
                document
                  .getElementById('mock-review-section')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 80);
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-sm font-semibold text-white transition hover:bg-accent-hover sm:w-auto sm:py-2.5"
          >
            <BookOpen className="h-4 w-4" />
            {reviewOpen ? 'Viewing Solutions Below' : 'Review Solutions'}
          </button>

          <Link
            href="/tests/"
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-4 py-3 text-sm font-medium text-ink transition hover:bg-subtle sm:w-auto sm:py-2.5"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Test Section
          </Link>
        </div>
      </section>

      {/* Interactive Read-Only Review Mode */}
      {reviewOpen ? (
        <section id="mock-review-section" className="space-y-4">
          {/* Filter Tabs + Subject Filter */}
          <div className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(
                [
                  { id: 'all', label: `All (${questions.length})` },
                  { id: 'wrong', label: `Wrong Only ✗ (${counts.wrong})` },
                  { id: 'correct', label: `Correct ✓ (${counts.correct})` },
                  { id: 'unattempted', label: `Unattempted (${counts.unattempted})` },
                ] as const
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setFilter(tab.id);
                      setActiveIdx(0);
                    }}
                    className={`rounded-lg border px-2.5 py-1.5 font-medium transition ${
                      active
                        ? tab.id === 'wrong'
                          ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                          : tab.id === 'correct'
                            ? 'border-correct-border bg-correct-bg text-correct-text'
                            : 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-canvas text-ink-secondary hover:bg-subtle'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {subjectsPresent.length > 1 ? (
              <select
                value={subjectFilter}
                onChange={(e) => {
                  setSubjectFilter(e.target.value as 'All' | Subject);
                  setActiveIdx(0);
                }}
                className="rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-medium text-ink focus:border-accent focus:outline-none"
                aria-label="Filter review by subject"
              >
                <option value="All">All Subjects</option>
                {subjectsPresent.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            ) : null}
          </div>

          {/* Functional Question Number Palette */}
          {filteredQuestions.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface p-3">
              {filteredQuestions.map((q, idx) => {
                const a = answers[q.id];
                const isCur = idx === safeIdx;
                const cls = !a
                  ? 'border-line bg-canvas text-ink-secondary'
                  : a === q.answer
                    ? 'border-correct-border bg-correct-bg text-correct-text'
                    : 'border-wrong-border bg-wrong-bg text-wrong-text';
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => setActiveIdx(idx)}
                    className={`flex h-9 min-w-[36px] items-center justify-center rounded-lg border px-2 font-mono text-xs font-bold transition ${cls} ${
                      isCur ? 'outline outline-2 outline-accent outline-offset-2' : ''
                    }`}
                  >
                    {q.qNum}
                  </button>
                );
              })}
            </div>
          ) : null}

          {!currentQ ? (
            <div className="rounded-2xl border border-line bg-surface px-6 py-14 text-center">
              <p className="font-display text-base font-semibold text-ink">
                No questions in this review filter
              </p>
              <button
                type="button"
                onClick={() => {
                  setFilter('all');
                  setSubjectFilter('All');
                }}
                className="mt-3 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                Show All Questions
              </button>
            </div>
          ) : (
            <article className="rounded-2xl border border-line bg-surface p-5 sm:p-8">
              {/* Meta Header */}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                    Q{currentQ.qNum} ({safeIdx + 1}/{filteredQuestions.length})
                  </span>
                  <span className="rounded-md border border-accent/25 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                    {currentQ.sourceSubject} · {currentQ.topic}
                  </span>
                  {currentQ.year ? (
                    <span className="rounded-md border border-pyq-border bg-pyq-bg px-2 py-0.5 font-mono text-[11px] font-semibold text-pyq-text">
                      {currentQ.year}
                    </span>
                  ) : null}
                  {!userPick ? (
                    <span className="rounded-md border border-line-strong bg-subtle px-2 py-0.5 text-[11px] font-semibold text-ink-secondary">
                      Unattempted
                    </span>
                  ) : userPick === currentQ.answer ? (
                    <span className="rounded-md border border-correct-border bg-correct-bg px-2 py-0.5 font-mono text-[11px] font-bold text-correct-text">
                      +4 Correct
                    </span>
                  ) : (
                    <span className="rounded-md border border-wrong-border bg-wrong-bg px-2 py-0.5 font-mono text-[11px] font-bold text-wrong-text">
                      -1 Wrong
                    </span>
                  )}

                  {currentQ.verificationStatus === 'verified' ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-correct-border bg-correct-bg px-2 py-0.5 text-[11px] font-semibold text-correct-text">
                      <ShieldCheck className="h-3 w-3" /> 3/3 Verified ✓
                    </span>
                  ) : currentQ.verificationStatus === 'needs_review' ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-pyq-border bg-pyq-bg px-2 py-0.5 text-[11px] font-semibold text-pyq-text">
                      <AlertTriangle className="h-3 w-3" /> Check Key ⚠
                    </span>
                  ) : null}
                </div>

                <VoiceReadAloud
                  compact
                  text={`Question ${currentQ.qNum}. ${currentQ.question}. Official Answer: Option ${currentQ.answer}. ${currentQ.explanation}`}
                />
              </div>

              {/* Conflict resolution box if Check 3 flagged a mismatch */}
              {currentQ.verificationStatus === 'needs_review' && currentQ.aiSuggestedKey ? (
                <div className="mb-4 flex flex-col gap-2 rounded-xl border border-pyq-border bg-pyq-bg p-3 text-xs text-pyq-text sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold">
                      PDF Key ({currentQ.pdfKey ?? currentQ.answer}) vs AI Suggested (
                      {currentQ.aiSuggestedKey})
                    </p>
                    {currentQ.mismatchReason ? (
                      <p className="mt-0.5 text-ink">{currentQ.mismatchReason}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleResolveKey(false)}
                      className="rounded-md border border-pyq-border bg-surface px-2.5 py-1 font-semibold text-ink hover:bg-subtle"
                    >
                      Keep PDF Key
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveKey(true)}
                      className="rounded-md bg-accent px-2.5 py-1 font-semibold text-white hover:bg-accent-hover"
                    >
                      Use AI Key
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Question Stem */}
              <div className="mb-5">
                <FormattedQuestion
                  text={currentQ.question}
                  highlightTraps={settings.highlightTraps ?? true}
                />
              </div>

              {currentQ.imageDataUri ? (
                <ZoomableDiagram
                  src={currentQ.imageDataUri}
                  alt={`Q${currentQ.qNum} diagram`}
                  className="max-h-72 w-auto max-w-full rounded object-contain"
                  containerClassName="mb-5 flex justify-center rounded-xl border border-line bg-white p-3"
                />
              ) : null}

              {/* Read-Only Options */}
              <div className="grid gap-2.5 sm:grid-cols-2">
                {currentQ.options.map((optText, i) => {
                  const num = (i + 1) as OptionNumber;
                  const isCorrectOpt = num === currentQ.answer;
                  const isWrongUserPick = num === userPick && !isCorrectOpt;

                  let cls = 'border-line bg-canvas/70 text-ink-secondary';
                  let badgeCls = 'border-line bg-surface text-ink-muted';
                  if (isCorrectOpt) {
                    cls = 'border-correct-border bg-correct-bg text-correct-text';
                    badgeCls = 'border-correct-border bg-accent text-white';
                  } else if (isWrongUserPick) {
                    cls = 'border-wrong-border bg-wrong-bg text-wrong-text';
                    badgeCls = 'border-wrong-border bg-rose-600 text-white';
                  }

                  return (
                    <div
                      key={num}
                      className={`flex items-start gap-3 rounded-xl border p-3.5 text-left ${cls}`}
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${badgeCls}`}
                      >
                        {num}
                      </span>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-[14.5px] font-medium leading-snug">
                          <FormattedStem text={optText} />
                        </p>
                        {isCorrectOpt ? (
                          <span className="inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-[10px] font-bold text-white">
                            ✓ Correct Answer
                          </span>
                        ) : null}
                        {isWrongUserPick ? (
                          <span className="inline-flex items-center gap-1 rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            ✗ Your Answer
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Always-Accessible Official NCERT Explanation */}
              <div className="mt-5 rounded-xl border border-accent/25 bg-accent-soft/40 p-4 text-sm leading-relaxed text-ink">
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <span className="rounded bg-accent px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                    Official Answer: Option ({currentQ.answer})
                  </span>
                  <span className="text-xs font-medium text-ink-secondary">
                    {currentQ.topic}
                  </span>
                </div>
                <p className="mt-1.5 text-[14.5px] leading-[1.65] text-ink">
                  <FormattedStem
                    text={currentQ.explanation || 'No explanation provided for this question yet.'}
                  />
                </p>
              </div>

              {/* Explain in Hinglish + Trick inside Review Mode */}
              <div className="mt-4">
                <button
                  type="button"
                  disabled={hinglishLoading}
                  onClick={() => handleExplainHinglish(false)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-accent/35 bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent transition hover:opacity-90 disabled:opacity-60"
                >
                  {hinglishLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {currentQ.hinglishExplanation
                    ? hinglishOpen
                      ? 'Hide Hinglish + Trick'
                      : 'Hinglish + Trick (Cached)'
                    : 'Explain in Hinglish + Trick'}
                </button>

                {hinglishOpen ? (
                  <div className="mt-3 rounded-xl border border-pyq-border bg-pyq-bg/60 p-4 text-sm leading-relaxed text-ink">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-display text-xs font-bold uppercase tracking-wide text-pyq-text">
                        <Sparkles className="h-3.5 w-3.5" /> Hinglish Tutor + NEET Trick
                      </span>
                      {hinglishAiMeta && hinglishAiMeta.failoversCount > 0 ? (
                        <span className="rounded border border-pyq-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-pyq-text">
                          Powered by {hinglishAiMeta.usedLabel}
                        </span>
                      ) : null}
                    </div>

                    {hinglishLoading ? (
                      <p className="flex items-center gap-2 text-xs text-ink-secondary">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                        Generating simple Hinglish explanation & memory trick...
                      </p>
                    ) : hinglishError ? (
                      <div className="flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between">
                        <p className="font-medium text-wrong-text">{hinglishError}</p>
                        <button
                          type="button"
                          onClick={() => handleExplainHinglish(true)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-3 py-1.5 font-semibold text-white hover:bg-accent-hover"
                        >
                          <RotateCcw className="h-3 w-3" /> Retry
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[14.5px] leading-[1.65] text-ink">
                          <FormattedStem text={currentQ.hinglishExplanation || ''} />
                        </p>
                        {currentQ.memoryTrick ? (
                          <div className="rounded-lg border border-pyq-border bg-surface px-3 py-2 text-xs font-medium text-ink">
                            <span className="mr-1.5 font-semibold text-pyq-text">
                              Memory Trick:
                            </span>
                            <FormattedStem text={currentQ.memoryTrick} />
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* Prev / Next Navigation */}
              <div className="mt-6 flex items-center justify-between gap-3 border-t border-line pt-4">
                <button
                  type="button"
                  disabled={safeIdx <= 0}
                  onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 py-2 text-sm font-medium text-ink transition hover:bg-subtle disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" /> Previous
                </button>
                <span className="font-mono text-xs text-ink-muted">
                  {safeIdx + 1} / {filteredQuestions.length}
                </span>
                <button
                  type="button"
                  disabled={safeIdx >= filteredQuestions.length - 1}
                  onClick={() => setActiveIdx((i) => Math.min(filteredQuestions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white transition hover:bg-accent-hover disabled:opacity-40"
                >
                  Next <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </article>
          )}
        </section>
      ) : null}
    </div>
  );
}
