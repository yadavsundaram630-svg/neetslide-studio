'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bookmark,
  XCircle,
  Lightbulb,
  ExternalLink,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { FormattedQuestion } from '@/components/FormattedQuestion';
import { FormattedStem } from '@/components/FormattedStem';
import { useApp } from '@/components/AppProvider';
import { getAllFullQuizzes } from '@/lib/storage';
import type { FullQuizBundle, OptionNumber, QuizQuestion, Subject } from '@/types/quiz';

interface RevisionItem {
  key: string;
  quizId: string;
  quizTitle: string;
  subject: Subject;
  question: QuizQuestion;
  picked?: OptionNumber;
  isWrong: boolean;
  isBookmarked: boolean;
}

export default function RevisionBankPage() {
  const { user, authLoading, toast } = useApp();
  const [bundles, setBundles] = useState<FullQuizBundle[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'all' | 'wrong' | 'bookmarked'>('wrong');
  const [subject, setSubject] = useState<'All' | Subject>('All');
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await getAllFullQuizzes(user);
      setBundles(data);
    } catch (err) {
      console.error(err);
      toast('Could not load cross-quiz revision bank.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    if (!authLoading && user) {
      loadAll();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, user, loadAll]);

  const items = useMemo<RevisionItem[]>(() => {
    const out: RevisionItem[] = [];
    for (const b of bundles) {
      for (const q of b.questions) {
        const picked = b.progress.answers[q.id];
        const isWrong = Boolean(picked && picked !== q.answer);
        const isBookmarked = Boolean(b.progress.bookmarks[q.id]);
        if (!isWrong && !isBookmarked) continue;
        out.push({
          key: `${b.meta.id}::${q.id}`,
          quizId: b.meta.id,
          quizTitle: b.meta.title,
          subject: b.meta.subject,
          question: q,
          picked,
          isWrong,
          isBookmarked,
        });
      }
    }
    return out;
  }, [bundles]);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (subject !== 'All' && item.subject !== subject) return false;
      if (mode === 'wrong' && !item.isWrong) return false;
      if (mode === 'bookmarked' && !item.isBookmarked) return false;
      return true;
    });
  }, [items, subject, mode]);

  const toggleReveal = (key: string) => {
    setRevealedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav backHref="/" backLabel="Library" />

      <main className="mx-auto max-w-4xl space-y-6 px-3 py-6 sm:px-5 sm:py-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
              Wrong Bank & Bookmarked Doubts
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Instant cross-quiz revision across every saved deck. Reveal official answer keys and
              unique NCERT explanations side by side.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/flashcards/?source=bookmarks"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
            >
              <Lightbulb className="h-3.5 w-3.5 text-pyq-text" /> Generate Flashcards
            </Link>
            <Link
              href="/mistakes/"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-accent/30 bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent hover:opacity-90"
            >
              <BookOpen className="h-3.5 w-3.5" /> Spaced-Repetition Notebook
            </Link>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('wrong')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                mode === 'wrong' ? 'bg-wrong-bg text-wrong-text' : 'text-ink-secondary'
              }`}
            >
              Wrong ({items.filter((i) => i.isWrong).length})
            </button>
            <button
              type="button"
              onClick={() => setMode('bookmarked')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                mode === 'bookmarked' ? 'bg-pyq-bg text-pyq-text' : 'text-ink-secondary'
              }`}
            >
              Bookmarked ({items.filter((i) => i.isBookmarked).length})
            </button>
            <button
              type="button"
              onClick={() => setMode('all')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                mode === 'all' ? 'bg-accent-soft text-accent' : 'text-ink-secondary'
              }`}
            >
              All ({items.length})
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['All', 'Biology', 'Physics', 'Chemistry'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSubject(s)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  subject === s
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-secondary hover:bg-subtle'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        {loading || authLoading ? (
          <div className="py-16 text-center text-sm text-ink-secondary">
            Loading wrong bank & doubts...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface px-6 py-16 text-center">
            <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-accent" />
            <p className="font-display text-base font-semibold text-ink">
              Nothing to revise in this filter
            </p>
            <p className="mt-1 text-xs text-ink-secondary sm:text-sm">
              Any wrong answers (-1) or bookmarked doubts you mark while solving quizzes will appear
              here automatically.
            </p>
            <Link
              href="/"
              className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Back to Library
            </Link>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((item) => {
              const revealed = Boolean(revealedKeys[item.key]);
              return (
                <article
                  key={item.key}
                  className="rounded-xl border border-line bg-surface p-5"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-semibold text-ink">{item.quizTitle}</span>
                      <span className="text-ink-muted">·</span>
                      <span className="font-mono text-ink-muted">Q{item.question.qNum}</span>
                      <span className="rounded border border-accent/25 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent">
                        {item.question.topic}
                      </span>
                      {item.question.year ? (
                        <span className="rounded border border-pyq-border bg-pyq-bg px-1.5 py-0.5 font-mono font-semibold text-pyq-text">
                          {item.question.year}
                        </span>
                      ) : null}
                      {item.isWrong ? (
                        <span className="inline-flex items-center gap-0.5 rounded border border-wrong-border bg-wrong-bg px-1.5 py-0.5 font-semibold text-wrong-text">
                          <XCircle className="h-3 w-3" /> Wrong
                        </span>
                      ) : null}
                      {item.isBookmarked ? (
                        <span className="inline-flex items-center gap-0.5 rounded border border-pyq-border bg-pyq-bg px-1.5 py-0.5 font-semibold text-pyq-text">
                          <Bookmark className="h-3 w-3 fill-current" /> Saved
                        </span>
                      ) : null}
                    </div>

                    <Link
                      href={`/quiz/?id=${encodeURIComponent(item.quizId)}&filter=${
                        item.isWrong ? 'wrong' : 'bookmarked'
                      }`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                    >
                      Open in Deck <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>

                  <FormattedQuestion
                    text={item.question.question}
                    highlightTraps
                    className="text-[15px]"
                  />

                  {item.question.imageDataUri ? (
                    <div className="mt-3 flex justify-center rounded-lg border border-line bg-white p-2">
                      <img
                        src={item.question.imageDataUri}
                        alt={`Q${item.question.qNum} diagram`}
                        className="max-h-56 w-auto object-contain"
                      />
                    </div>
                  ) : null}

                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    {item.question.options.map((opt, idx) => {
                      const num = (idx + 1) as OptionNumber;
                      const isCorrect = item.question.answer === num;
                      const isPickedWrong = item.picked === num && !isCorrect;
                      return (
                        <div
                          key={num}
                          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs sm:text-sm ${
                            revealed && isCorrect
                              ? 'border-correct-border bg-correct-bg font-medium text-correct-text'
                              : isPickedWrong
                                ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                                : 'border-line bg-canvas text-ink-secondary'
                          }`}
                        >
                          <span className="font-mono font-bold">({num})</span>
                          <span>
                            <FormattedStem text={opt} />
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => toggleReveal(item.key)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle"
                    >
                      <Lightbulb className="h-3.5 w-3.5 text-pyq-text" />
                      {revealed ? 'Hide Answer & NCERT Explanation' : 'Reveal Answer & NCERT Explanation'}
                    </button>

                    {revealed ? (
                      <div className="mt-2.5 space-y-2 rounded-lg border border-accent/25 bg-accent-soft/40 p-3.5 text-sm leading-relaxed text-ink">
                        <div>
                          <span className="mr-2 rounded bg-accent px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                            Option ({item.question.answer})
                          </span>
                          <FormattedStem text={item.question.explanation} />
                        </div>
                        {item.question.memoryTrick ? (
                          <div className="rounded border border-pyq-border bg-pyq-bg px-2.5 py-1.5 text-xs text-pyq-text">
                            <strong>Trick:</strong> <FormattedStem text={item.question.memoryTrick} />
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
