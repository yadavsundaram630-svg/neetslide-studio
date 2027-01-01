'use client';

import React, { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  RotateCw,
  Check,
  Repeat,
  Loader2,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Layers,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { FormattedStem } from '@/components/FormattedStem';
import { VoiceReadAloud } from '@/components/VoiceReadAloud';
import { useApp } from '@/components/AppProvider';
import { buildKeyPoolFromSettings, generateFlashcardsWithFallback } from '@/lib/aiClient';
import {
  getAllFullQuizzes,
  getFlashcardDeck,
  getFullQuiz,
  listMistakes,
  saveFlashcardDeck,
} from '@/lib/storage';
import type { FlashcardSourceItem } from '@/lib/aiPrompts';
import type { AiRouteMeta } from '@/lib/aiRouter';
import type { FlashcardDeckRecord, Subject } from '@/types/quiz';

function FlashcardsInner() {
  const searchParams = useSearchParams();
  const quizId = searchParams.get('id') || '';
  const source = searchParams.get('source') || '';
  const { user, authLoading, settings, toast } = useApp();

  const [deck, setDeck] = useState<FlashcardDeckRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [aiMeta, setAiMeta] = useState<AiRouteMeta | null>(null);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const deckKey = quizId
    ? `quiz_${quizId}`
    : source === 'mistakes'
      ? 'source_mistakes'
      : source === 'bookmarks'
        ? 'source_bookmarks'
        : '';

  useEffect(() => {
    if (authLoading) return;
    if (!user || !deckKey) {
      setLoading(false);
      return;
    }

    (async () => {
      try {
        const cached = await getFlashcardDeck(user, deckKey);
        if (cached && cached.cards.length > 0) {
          setDeck(cached);
          setLoading(false);
          return;
        }

        // Gather source questions to generate flashcards
        let title = 'NCERT Flashcards';
        let subject: Subject | 'Mixed' = 'Mixed';
        let items: FlashcardSourceItem[] = [];

        if (quizId) {
          const bundle = await getFullQuiz(user, quizId);
          if (bundle) {
            title = `${bundle.meta.title} — Flashcards`;
            subject = bundle.meta.subject;
            items = bundle.questions.map((q) => ({
              qNum: q.qNum,
              topic: q.topic,
              year: q.year,
              question: q.question,
              correctOption: q.options[(q.answer || 1) - 1] || '',
              explanation: q.explanation,
            }));
          }
        } else if (source === 'mistakes') {
          title = 'Mistake Notebook — Flashcards';
          const [ms, all] = await Promise.all([listMistakes(user), getAllFullQuizzes(user)]);
          const qLookup = new Map<string, { qNum: number; topic: string; year?: string; question: string; correctOption: string; explanation: string }>();
          for (const b of all) {
            for (const q of b.questions) {
              qLookup.set(`${b.meta.id}::${q.id}`, {
                qNum: q.qNum,
                topic: q.topic,
                year: q.year,
                question: q.question,
                correctOption: q.options[(q.answer || 1) - 1] || '',
                explanation: q.explanation,
              });
            }
          }
          items = ms
            .filter((m) => !m.mastered)
            .map((m) => qLookup.get(`${m.quizId}::${m.qId}`))
            .filter((x): x is FlashcardSourceItem => Boolean(x));
        } else if (source === 'bookmarks') {
          title = 'Bookmarked Doubts — Flashcards';
          const all = await getAllFullQuizzes(user);
          for (const b of all) {
            for (const q of b.questions) {
              if (b.progress.bookmarks[q.id]) {
                items.push({
                  qNum: q.qNum,
                  topic: q.topic,
                  year: q.year,
                  question: q.question,
                  correctOption: q.options[(q.answer || 1) - 1] || '',
                  explanation: q.explanation,
                });
              }
            }
          }
        }

        if (items.length === 0) {
          setErrorMsg('No source questions found to build flashcards.');
          setLoading(false);
          return;
        }

        setLoading(false);
        setGenerating(true);
        const res = await generateFlashcardsWithFallback({
          title,
          subject,
          items,
          pool: buildKeyPoolFromSettings(settings),
        });
        if (res.aiMeta) setAiMeta(res.aiMeta);

        const newDeck: FlashcardDeckRecord = {
          id: deckKey,
          title,
          subject,
          cards: res.cards.map((c, i) => ({
            id: `fc-${i + 1}`,
            front: c.front,
            back: c.back,
            trick: c.trick,
            topic: c.topic,
            year: c.year || undefined,
            status: 'new',
          })),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };

        setDeck(newDeck);
        await saveFlashcardDeck(user, newDeck).catch(() => {});
        toast(`Generated ${newDeck.cards.length} active-recall flashcards.`, 'success');
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to generate flashcards.';
        setErrorMsg(msg);
      } finally {
        setLoading(false);
        setGenerating(false);
      }
    })();
  }, [user, authLoading, deckKey, quizId, source, settings, toast]);

  const markCard = async (status: 'got_it' | 'review') => {
    if (!deck || !user) return;
    const nextCards = deck.cards.map((c, i) => (i === idx ? { ...c, status } : c));
    const nextDeck = { ...deck, cards: nextCards, updatedAt: Date.now() };
    setDeck(nextDeck);
    await saveFlashcardDeck(user, nextDeck).catch(() => {});
    setFlipped(false);
    if (idx < nextCards.length - 1) setIdx(idx + 1);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    const x = e.touches[0].clientX;
    if (x < 24 || x > window.innerWidth - 24) return;
    touchStartRef.current = { x, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current || !deck) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0 && idx < deck.cards.length - 1) {
        setFlipped(false);
        setIdx((i) => i + 1);
      } else if (dx > 0 && idx > 0) {
        setFlipped(false);
        setIdx((i) => i - 1);
      }
    }
  };

  const currentCard = deck?.cards[idx] ?? null;
  const gotItCount = deck?.cards.filter((c) => c.status === 'got_it').length ?? 0;

  return (
    <div className="min-h-screen bg-canvas">
      <TopNav backHref="/" backLabel="Library" />

      <main
        className="mx-auto max-w-2xl space-y-5 px-3 py-6 sm:px-5 sm:py-8"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-ink sm:text-2xl">
              {deck?.title || 'NCERT Active-Recall Flashcards'}
            </h1>
            {deck ? (
              <p className="mt-0.5 text-xs text-ink-secondary">
                Card {idx + 1} / {deck.cards.length} ·{' '}
                <span className="font-mono font-semibold text-accent">{gotItCount} mastered</span>
              </p>
            ) : null}
          </div>

          {aiMeta && aiMeta.failoversCount > 0 ? (
            <span className="rounded-md border border-pyq-border bg-pyq-bg px-2 py-0.5 text-[10px] font-semibold text-pyq-text">
              Powered by {aiMeta.usedLabel}
            </span>
          ) : null}
        </div>

        {loading || generating ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-line bg-surface px-6 py-20 text-center">
            <Loader2 className="mb-3 h-7 w-7 animate-spin text-accent" />
            <p className="font-display text-sm font-semibold text-ink">
              {generating ? 'Generating concise NCERT flashcards...' : 'Loading deck...'}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Cached automatically so future opens are instant.
            </p>
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl border border-wrong-border bg-wrong-bg p-6 text-center text-sm text-wrong-text">
            <p>{errorMsg}</p>
            <Link
              href="/"
              className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white"
            >
              Back to Library
            </Link>
          </div>
        ) : !currentCard || !deck ? (
          <div className="rounded-2xl border border-line bg-surface px-6 py-16 text-center">
            <Layers className="mx-auto mb-2 h-8 w-8 text-ink-muted" />
            <p className="font-display text-base font-semibold text-ink">No flashcards selected</p>
            <Link
              href="/"
              className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white"
            >
              Back to Library
            </Link>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded border border-accent/25 bg-accent-soft px-2 py-0.5 font-semibold text-accent">
                  {currentCard.topic}
                </span>
                {currentCard.year ? (
                  <span className="rounded border border-pyq-border bg-pyq-bg px-2 py-0.5 font-mono font-semibold text-pyq-text">
                    {currentCard.year}
                  </span>
                ) : null}
              </div>
              <VoiceReadAloud
                text={
                  flipped
                    ? `${currentCard.back}. Memory trick: ${currentCard.trick}`
                    : currentCard.front
                }
              />
            </div>

            {/* Flip Card Surface */}
            <button
              type="button"
              onClick={() => setFlipped((v) => !v)}
              className="flex min-h-[270px] w-full flex-col justify-between rounded-2xl border border-line bg-surface p-6 text-left transition hover:border-line-strong sm:p-8"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                <span>{flipped ? 'NCERT Answer & Trick' : 'Active Recall Prompt'}</span>
                <span className="inline-flex items-center gap-1 text-accent">
                  <RotateCw className="h-3 w-3" /> Tap to flip
                </span>
              </div>

              <div className="my-6 text-base font-medium leading-[1.65] text-ink sm:text-lg">
                {flipped ? (
                  <div className="space-y-4">
                    <p>
                      <FormattedStem text={currentCard.back} />
                    </p>
                    {currentCard.trick ? (
                      <div className="rounded-xl border border-pyq-border bg-pyq-bg px-3.5 py-2.5 text-sm text-ink">
                        <span className="mr-1.5 inline-flex items-center gap-1 font-semibold text-pyq-text">
                          <Sparkles className="h-3.5 w-3.5" /> Trick:
                        </span>
                        <FormattedStem text={currentCard.trick} />
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <FormattedStem text={currentCard.front} highlightTraps />
                )}
              </div>

              <div className="text-[11px] text-ink-muted">
                Status:{' '}
                <strong
                  className={
                    currentCard.status === 'got_it'
                      ? 'text-accent'
                      : currentCard.status === 'review'
                        ? 'text-pyq-text'
                        : 'text-ink-secondary'
                  }
                >
                  {currentCard.status === 'got_it'
                    ? 'Got It'
                    : currentCard.status === 'review'
                      ? 'Review Again'
                      : 'New'}
                </strong>
              </div>
            </button>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => markCard('review')}
                className="flex items-center justify-center gap-2 rounded-xl border border-pyq-border bg-pyq-bg px-4 py-3 text-sm font-semibold text-pyq-text transition hover:opacity-90"
              >
                <Repeat className="h-4 w-4" />
                Review Again
              </button>
              <button
                type="button"
                onClick={() => markCard('got_it')}
                className="flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white transition hover:bg-accent-hover"
              >
                <Check className="h-4 w-4" />
                Got It
              </button>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => {
                  setFlipped(false);
                  setIdx((i) => i - 1);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" /> Prev
              </button>
              <button
                type="button"
                disabled={idx >= deck.cards.length - 1}
                onClick={() => {
                  setFlipped(false);
                  setIdx((i) => i + 1);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-40"
              >
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function FlashcardsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
          Loading Flashcards...
        </div>
      }
    >
      <FlashcardsInner />
    </Suspense>
  );
}
