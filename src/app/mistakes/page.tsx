'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Play,
  CheckCircle2,
  Clock,
  Tag,
  Trash2,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { FormattedStem } from '@/components/FormattedStem';
import { ZoomableDiagram } from '@/components/ZoomableDiagram';
import { useApp } from '@/components/AppProvider';
import {
  getAllFullQuizzes,
  listMistakes,
  removeMistake,
  saveMockDeck,
  setMistakeTag,
} from '@/lib/storage';
import {
  MISTAKE_TAGS,
  type FullQuizBundle,
  type MistakeRecord,
  type MistakeTag,
  type MockDeckQuestion,
  type QuizQuestion,
  type Subject,
} from '@/types/quiz';

type NotebookTab = 'due' | 'active' | 'mastered';

interface EnrichedMistake {
  record: MistakeRecord;
  question: QuizQuestion | null;
  quizTitle: string;
}

function formatDueLabel(record: MistakeRecord, now: number): string {
  if (record.mastered) return 'Mastered';
  const diff = record.nextReviewAt - now;
  if (diff <= 0) return 'Due today';
  const days = Math.ceil(diff / (24 * 60 * 60 * 1000));
  return `Review in ${days}d`;
}

export default function MistakeNotebookPage() {
  const router = useRouter();
  const { user, authLoading, toast } = useApp();

  const [mistakes, setMistakes] = useState<MistakeRecord[]>([]);
  const [bundles, setBundles] = useState<FullQuizBundle[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<NotebookTab>('due');
  const [subjectFilter, setSubjectFilter] = useState<'All' | Subject>('All');
  const [tagFilter, setTagFilter] = useState<'All' | MistakeTag | 'Untagged'>('All');

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [mList, bList] = await Promise.all([
        listMistakes(user),
        getAllFullQuizzes(user),
      ]);
      setMistakes(mList);
      setBundles(bList);
    } catch (err) {
      console.error(err);
      toast('Could not load Mistake Notebook.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  useEffect(() => {
    if (!authLoading && user) loadData();
    else if (!authLoading) setLoading(false);
  }, [authLoading, user, loadData]);

  const now = Date.now();

  const enriched = useMemo<EnrichedMistake[]>(() => {
    const qMap = new Map<string, { q: QuizQuestion; title: string }>();
    for (const b of bundles) {
      for (const q of b.questions) {
        qMap.set(`${b.meta.id}::${q.id}`, { q, title: b.meta.title });
      }
    }
    return mistakes.map((m) => {
      const hit = qMap.get(`${m.quizId}::${m.qId}`);
      return {
        record: m,
        question: hit?.q ?? null,
        quizTitle: hit?.title ?? 'Saved Deck',
      };
    });
  }, [mistakes, bundles]);

  const tabCounts = useMemo(() => {
    let due = 0;
    let active = 0;
    let mastered = 0;
    for (const { record } of enriched) {
      if (record.mastered) {
        mastered += 1;
      } else {
        active += 1;
        if (record.nextReviewAt <= now) due += 1;
      }
    }
    return { due, active, mastered };
  }, [enriched, now]);

  const filtered = useMemo(() => {
    return enriched.filter(({ record }) => {
      if (tab === 'mastered' && !record.mastered) return false;
      if (tab === 'active' && record.mastered) return false;
      if (tab === 'due' && (record.mastered || record.nextReviewAt > now)) return false;

      if (subjectFilter !== 'All' && record.subject !== subjectFilter) return false;
      if (tagFilter === 'Untagged' && record.mistakeTag !== null) return false;
      if (tagFilter !== 'All' && tagFilter !== 'Untagged' && record.mistakeTag !== tagFilter) {
        return false;
      }
      return true;
    });
  }, [enriched, tab, subjectFilter, tagFilter, now]);

  const handleLaunchRevision = async () => {
    const playable = filtered.filter((e) => e.question !== null);
    if (playable.length === 0) {
      toast('No questions available in this filter to launch.', 'error');
      return;
    }

    const deckQuestions: MockDeckQuestion[] = playable.map((e, idx) => ({
      ...e.question!,
      id: `ms-${idx + 1}-${e.record.qId}`,
      index: idx,
      qNum: e.question!.qNum || idx + 1,
      sourceQuizId: e.record.quizId,
      sourceQuestionId: e.record.qId,
      sourceSubject: e.record.subject,
    }));

    const deckId = `mistakes-${Date.now()}`;
    await saveMockDeck({
      id: deckId,
      title: `Mistake Notebook — ${tab === 'due' ? 'Due Today' : tab === 'active' ? 'Active Mistakes' : 'Mastered Review'}`,
      durationMinutes: 0,
      examMode: false,
      questions: deckQuestions,
      createdAt: Date.now(),
      kind: 'mistakes',
    });

    router.push(`/quiz/?mockId=${encodeURIComponent(deckId)}&source=mistakes`);
  };

  const handleUpdateTag = async (rec: MistakeRecord, tag: MistakeTag | null) => {
    if (!user) return;
    setMistakes((prev) =>
      prev.map((m) => (m.id === rec.id ? { ...m, mistakeTag: tag } : m)),
    );
    await setMistakeTag(user, {
      quizId: rec.quizId,
      qId: rec.qId,
      subject: rec.subject,
      topic: rec.topic,
      year: rec.year,
      tag,
    }).catch(() => {});
  };

  const handleRemove = async (id: string) => {
    if (!user) return;
    setMistakes((prev) => prev.filter((m) => m.id !== id));
    await removeMistake(user, id).catch(() => {});
    toast('Removed from Mistake Notebook.');
  };

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav
        backHref="/"
        backLabel="Library"
        rightSlot={
          filtered.some((f) => f.question !== null) ? (
            <button
              type="button"
              onClick={handleLaunchRevision}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-accent px-3 text-xs font-semibold text-white transition hover:bg-accent-hover"
            >
              <Play className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Start Revision Deck</span>
              <span className="sm:hidden">Revise</span>
            </button>
          ) : null
        }
      />

      <main className="mx-auto max-w-5xl space-y-6 px-3 py-6 sm:px-5 sm:py-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink">
              Spaced-Repetition Mistake Notebook
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Wrong answers auto-queue for 3-day review → 7-day review →{' '}
              <strong className="text-accent">Mastered</strong> after 2 consecutive correct tries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/flashcards/?source=mistakes"
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent/30 bg-accent-soft px-3 py-1.5 text-xs font-semibold text-accent hover:opacity-90"
            >
              <Sparkles className="h-3.5 w-3.5" /> Generate Flashcards
            </Link>
            <Link
              href="/revision/"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-accent hover:underline"
            >
              <BookOpen className="h-3.5 w-3.5" /> Open Bookmarked Doubts
            </Link>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('due')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                tab === 'due' ? 'bg-wrong-bg text-wrong-text' : 'text-ink-secondary'
              }`}
            >
              Due Today ({tabCounts.due})
            </button>
            <button
              type="button"
              onClick={() => setTab('active')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                tab === 'active' ? 'bg-pyq-bg text-pyq-text' : 'text-ink-secondary'
              }`}
            >
              All Active Mistakes ({tabCounts.active})
            </button>
            <button
              type="button"
              onClick={() => setTab('mastered')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                tab === 'mastered' ? 'bg-correct-bg text-correct-text' : 'text-ink-secondary'
              }`}
            >
              Mastered ({tabCounts.mastered})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value as 'All' | Subject)}
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-ink focus:border-accent focus:outline-none"
            >
              <option value="All">All Subjects</option>
              <option value="Biology">Biology</option>
              <option value="Physics">Physics</option>
              <option value="Chemistry">Chemistry</option>
            </select>

            <select
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value as 'All' | MistakeTag | 'Untagged')}
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-ink focus:border-accent focus:outline-none"
            >
              <option value="All">All Mistake Tags</option>
              {MISTAKE_TAGS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
              <option value="Untagged">Untagged</option>
            </select>
          </div>
        </div>

        {/* List */}
        {loading || authLoading ? (
          <div className="py-16 text-center text-sm text-ink-secondary">
            Loading Mistake Notebook...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface px-6 py-16 text-center">
            {tab === 'mastered' ? (
              <Sparkles className="mx-auto mb-3 h-8 w-8 text-accent" />
            ) : (
              <CheckCircle2 className="mx-auto mb-3 h-8 w-8 text-accent" />
            )}
            <p className="font-display text-base font-semibold text-ink">
              {tab === 'due'
                ? 'Zero mistakes due today!'
                : tab === 'active'
                  ? 'No active mistakes in this filter'
                  : 'No graduated questions yet'}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-ink-secondary sm:text-sm">
              {tab === 'due'
                ? 'Check "All Active Mistakes" to practice upcoming review cards early, or solve a new quiz deck.'
                : 'Wrong answers automatically appear here with 1-tap mistake tagging.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(({ record, question, quizTitle }) => (
              <article
                key={record.id}
                className="rounded-xl border border-line bg-surface p-4 sm:p-5"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="font-semibold text-ink">{record.subject}</span>
                    <span className="text-ink-muted">·</span>
                    <span className="rounded border border-accent/25 bg-accent-soft px-1.5 py-0.5 font-semibold text-accent">
                      {record.topic}
                    </span>
                    {record.year ? (
                      <span className="rounded border border-pyq-border bg-pyq-bg px-1.5 py-0.5 font-mono font-semibold text-pyq-text">
                        {record.year}
                      </span>
                    ) : null}
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono font-semibold ${
                        record.mastered
                          ? 'border-correct-border bg-correct-bg text-correct-text'
                          : record.nextReviewAt <= now
                            ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                            : 'border-line bg-canvas text-ink-secondary'
                      }`}
                    >
                      <Clock className="h-3 w-3" />
                      {formatDueLabel(record, now)}
                    </span>
                    <span className="font-mono text-ink-muted">
                      {record.wrongCount}× missed · {record.consecutiveCorrect}/2 streak
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemove(record.id)}
                    className="rounded p-1 text-ink-muted hover:bg-wrong-bg hover:text-wrong-text"
                    title="Remove from notebook"
                    aria-label="Remove mistake"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {question ? (
                  <div className="space-y-3">
                    <p className="text-sm font-medium leading-relaxed text-ink">
                      <span className="mr-1.5 font-mono text-xs text-ink-muted">
                        Q{question.qNum}
                      </span>
                      <FormattedStem text={question.question} highlightTraps />
                    </p>
                    {question.imageDataUri ? (
                      <ZoomableDiagram
                        src={question.imageDataUri}
                        alt={`Q${question.qNum} diagram`}
                        className="max-h-56 w-auto max-w-full rounded object-contain"
                        containerClassName="flex justify-center rounded-xl border border-line bg-white p-2.5"
                      />
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs italic text-ink-muted">
                    Source question from &ldquo;{quizTitle}&rdquo; is no longer in your library.
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-ink-muted" />
                    {MISTAKE_TAGS.map((tg) => {
                      const active = record.mistakeTag === tg;
                      return (
                        <button
                          key={tg}
                          type="button"
                          onClick={() => handleUpdateTag(record, active ? null : tg)}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                            active
                              ? 'border-accent bg-accent text-white'
                              : 'border-line bg-canvas text-ink-secondary hover:bg-subtle'
                          }`}
                        >
                          {tg}
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[11px] text-ink-muted">{quizTitle}</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
