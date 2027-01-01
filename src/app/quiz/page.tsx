'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Lightbulb,
  LayoutGrid,
  RotateCcw,
  Volume2,
  VolumeX,
  Clock,
  BarChart3,
  Check,
  X,
  Filter,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { FormattedQuestion } from '@/components/FormattedQuestion';
import { ConfirmModal } from '@/components/ConfirmModal';
import { useApp } from '@/components/AppProvider';
import { playCorrectSound, playWrongSound } from '@/lib/audio';
import { computeQuizStats, getFullQuiz, saveProgress } from '@/lib/storage';
import type {
  OptionNumber,
  QuizMeta,
  QuizProgress,
  QuizQuestion,
  TimerMode,
} from '@/types/quiz';

type StatusFilter = 'all' | 'unattempted' | 'wrong' | 'bookmarked';

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function QuizPlayerInner() {
  const searchParams = useSearchParams();
  const quizId = searchParams.get('id') || '';
  const initialFilter = (searchParams.get('filter') as StatusFilter) || 'all';

  const { user, authLoading, settings, updateSettings, toast } = useApp();

  const [meta, setMeta] = useState<QuizMeta | null>(null);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [progress, setProgress] = useState<QuizProgress | null>(null);
  const [loading, setLoading] = useState(true);

  const [slideIdx, setSlideIdx] = useState(0);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const [showExplanation, setShowExplanation] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    ['all', 'unattempted', 'wrong', 'bookmarked'].includes(initialFilter) ? initialFilter : 'all',
  );
  const [topicFilter, setTopicFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');

  const [timerMode, setTimerMode] = useState<TimerMode>(settings.defaultTimerMode || 'practice');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [perQRemaining, setPerQRemaining] = useState<number>(45);
  const [fullRemaining, setFullRemaining] = useState<number>(0);

  const [floatingBadge, setFloatingBadge] = useState<{
    id: number;
    text: string;
    kind: 'correct' | 'wrong';
  } | null>(null);
  const [shakingOpt, setShakingOpt] = useState<number | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartXRef = useRef<number | null>(null);

  useEffect(() => {
    setTimerMode(settings.defaultTimerMode || 'practice');
  }, [settings.defaultTimerMode]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !quizId) {
      setLoading(false);
      return;
    }

    (async () => {
      try {
        const bundle = await getFullQuiz(user, quizId);
        if (bundle) {
          setMeta(bundle.meta);
          setQuestions(bundle.questions);
          setProgress(bundle.progress);
          setElapsedSec(bundle.progress.timeSpentSec || 0);
          setFullRemaining(Math.max(bundle.questions.length * 60, 60));
          if (initialFilter === 'all') {
            setSlideIdx(
              Math.max(0, Math.min(bundle.questions.length - 1, bundle.progress.lastIndex || 0)),
            );
          } else {
            setSlideIdx(0);
          }
        }
      } catch (err) {
        console.error(err);
        toast('Failed to load quiz deck.', 'error');
      } finally {
        setLoading(false);
      }
    })();
  }, [user, authLoading, quizId, initialFilter, toast]);

  const deck = useMemo(() => {
    const answers = progress?.answers ?? {};
    const bookmarks = progress?.bookmarks ?? {};
    return questions.filter((q) => {
      if (topicFilter !== 'ALL' && q.topic !== topicFilter) return false;
      if (yearFilter !== 'ALL' && q.year !== yearFilter) return false;
      if (statusFilter === 'unattempted' && answers[q.id]) return false;
      if (statusFilter === 'wrong' && (!answers[q.id] || answers[q.id] === q.answer)) return false;
      if (statusFilter === 'bookmarked' && !bookmarks[q.id]) return false;
      return true;
    });
  }, [questions, progress, topicFilter, yearFilter, statusFilter]);

  const safeSlideIdx = Math.max(0, Math.min(deck.length - 1, slideIdx));
  const currentQ = deck[safeSlideIdx] ?? null;

  const stats = useMemo(
    () => computeQuizStats(questions, progress?.answers ?? {}),
    [questions, progress],
  );

  // Debounced persist helper so tapping options feels instantaneous
  const persistProgressDebounced = useCallback(
    (nextProgress: QuizProgress) => {
      if (!user) return;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const nextStats = computeQuizStats(questions, nextProgress.answers);
        saveProgress(user, nextProgress, nextStats).catch((err) => console.error(err));
      }, 220);
    },
    [user, questions],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Active timer interval
  useEffect(() => {
    if (!currentQ) return;
    if (timerMode === '45s') setPerQRemaining(45);
    if (timerMode === '60s') setPerQRemaining(60);
  }, [currentQ?.id, timerMode]);

  useEffect(() => {
    if (!meta || loading) return;
    const id = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
      if (timerMode === '45s' || timerMode === '60s') {
        setPerQRemaining((prev) => (prev > 0 ? prev - 1 : 0));
      } else if (timerMode === 'full') {
        setFullRemaining((prev) => (prev > 0 ? prev - 1 : 0));
      }
    }, 1000);
    return () => clearInterval(id);
  }, [meta, loading, timerMode]);

  const goToIndex = useCallback(
    (nextIdx: number) => {
      if (deck.length === 0) return;
      const clamped = Math.max(0, Math.min(deck.length - 1, nextIdx));
      setSlideDir(clamped >= safeSlideIdx ? 1 : -1);
      setSlideIdx(clamped);
      setShowExplanation(false);

      if (progress && statusFilter === 'all' && topicFilter === 'ALL' && yearFilter === 'ALL') {
        const nextProgress: QuizProgress = {
          ...progress,
          lastIndex: clamped,
          timeSpentSec: elapsedSec,
          updatedAt: Date.now(),
        };
        setProgress(nextProgress);
        persistProgressDebounced(nextProgress);
      }
    },
    [deck.length, safeSlideIdx, progress, statusFilter, topicFilter, yearFilter, elapsedSec, persistProgressDebounced],
  );

  const handleSelectOption = useCallback(
    (opt: OptionNumber) => {
      if (!currentQ || !progress) return;
      if (progress.answers[currentQ.id]) return; // Locked until Reset

      const isCorrect = opt === currentQ.answer;
      const nextProgress: QuizProgress = {
        ...progress,
        answers: {
          ...progress.answers,
          [currentQ.id]: opt,
        },
        timeSpentSec: elapsedSec,
        lastIndex: safeSlideIdx,
        updatedAt: Date.now(),
      };
      setProgress(nextProgress);
      persistProgressDebounced(nextProgress);

      setFloatingBadge({
        id: Date.now(),
        text: isCorrect ? '+4 Marks' : '-1 Mark',
        kind: isCorrect ? 'correct' : 'wrong',
      });
      setTimeout(() => setFloatingBadge(null), 1100);

      if (isCorrect) {
        if (settings.soundEnabled) playCorrectSound();
        if (settings.confettiEnabled) {
          confetti({
            particleCount: 38,
            spread: 60,
            origin: { y: 0.65 },
            colors: ['#059669', '#10B981', '#34D399', '#FBBF24'],
            disableForReducedMotion: true,
          });
        }
      } else {
        if (settings.soundEnabled) playWrongSound();
        setShakingOpt(opt);
        setTimeout(() => setShakingOpt(null), 400);
      }
    },
    [currentQ, progress, elapsedSec, safeSlideIdx, persistProgressDebounced, settings],
  );

  const handleToggleBookmark = useCallback(() => {
    if (!currentQ || !progress) return;
    const nextBookmarks = { ...progress.bookmarks };
    if (nextBookmarks[currentQ.id]) {
      delete nextBookmarks[currentQ.id];
    } else {
      nextBookmarks[currentQ.id] = true;
    }
    const nextProgress: QuizProgress = {
      ...progress,
      bookmarks: nextBookmarks,
      updatedAt: Date.now(),
    };
    setProgress(nextProgress);
    persistProgressDebounced(nextProgress);
  }, [currentQ, progress, persistProgressDebounced]);

  const handleResetQuiz = async () => {
    if (!user || !progress || !meta) return;
    const fresh: QuizProgress = {
      quizId: meta.id,
      answers: {},
      bookmarks: {},
      timeSpentSec: 0,
      lastIndex: 0,
      updatedAt: Date.now(),
    };
    setProgress(fresh);
    setElapsedSec(0);
    setFullRemaining(Math.max(questions.length * 60, 60));
    setSlideIdx(0);
    setShowExplanation(false);
    setResetOpen(false);
    setStatusFilter('all');
    setTopicFilter('ALL');
    setYearFilter('ALL');
    await saveProgress(user, fresh, { attempted: 0, correct: 0, wrong: 0, score: 0 });
    toast('Quiz progress reset cleanly.');
  };

  // Keyboard shortcuts: Arrows, 1-4, B (bookmark), H (explanation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        goToIndex(safeSlideIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToIndex(safeSlideIdx - 1);
      } else if (['1', '2', '3', '4'].includes(e.key)) {
        handleSelectOption(Number(e.key) as OptionNumber);
      } else if (e.key.toLowerCase() === 'b') {
        handleToggleBookmark();
      } else if (e.key.toLowerCase() === 'h') {
        setShowExplanation((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [safeSlideIdx, goToIndex, handleSelectOption, handleToggleBookmark]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null) return;
    const diff = e.changedTouches[0].clientX - touchStartXRef.current;
    touchStartXRef.current = null;
    if (Math.abs(diff) > 64) {
      if (diff < 0) goToIndex(safeSlideIdx + 1);
      else goToIndex(safeSlideIdx - 1);
    }
  };

  if (loading || authLoading) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopNav backHref="/" backLabel="Library" />
        <div className="flex h-[70vh] items-center justify-center text-sm text-ink-secondary">
          Loading quiz deck...
        </div>
      </div>
    );
  }

  if (!meta || !progress) {
    return (
      <div className="min-h-screen bg-canvas">
        <TopNav backHref="/" backLabel="Library" />
        <div className="mx-auto max-w-md px-4 py-20 text-center">
          <p className="font-display text-lg font-semibold text-ink">Quiz not found</p>
          <Link
            href="/"
            className="mt-4 inline-flex rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover"
          >
            Back to Library
          </Link>
        </div>
      </div>
    );
  }

  const pickedAnswer = currentQ ? progress.answers[currentQ.id] : undefined;
  const isBookmarked = currentQ ? Boolean(progress.bookmarks[currentQ.id]) : false;

  const timerDisplay =
    timerMode === 'practice'
      ? formatClock(elapsedSec)
      : timerMode === 'full'
        ? formatClock(fullRemaining)
        : formatClock(perQRemaining);
  const timerWarn =
    (timerMode === '45s' || timerMode === '60s') && perQRemaining <= 10 && !pickedAnswer;

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <TopNav
        backHref="/"
        backLabel="Library"
        rightSlot={
          <div className="flex items-center gap-1.5">
            <span
              className="hidden items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1 font-mono text-xs font-semibold text-ink md:inline-flex"
              title="Current NEET Score (+4 / -1)"
            >
              <span className="text-accent">{stats.score}</span>
              <span className="text-ink-muted">/ {questions.length * 4}</span>
            </span>

            <button
              type="button"
              onClick={() =>
                updateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
              }
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary hover:bg-subtle hover:text-ink"
              title={settings.soundEnabled ? 'Mute sound' : 'Unmute sound'}
              aria-label="Toggle sound"
            >
              {settings.soundEnabled ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4 text-ink-muted" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-ink transition hover:bg-subtle"
              aria-label="Open CBT question palette"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-accent" />
              <span className="hidden sm:inline">Palette</span>
            </button>

            <Link
              href={`/scorecard/?id=${encodeURIComponent(meta.id)}`}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-accent px-2.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Scorecard</span>
            </Link>
          </div>
        }
      />

      {/* Slim control strip: Timer mode, Filters, Reset */}
      <div className="border-b border-line bg-surface/70">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-display text-xs font-semibold text-ink sm:text-sm">
              {meta.title}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Timer Pill */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${
                timerWarn
                  ? 'border-wrong-border bg-wrong-bg text-wrong-text'
                  : 'border-line bg-canvas text-ink-secondary'
              }`}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span className="font-mono font-semibold">{timerDisplay}</span>
              <select
                value={timerMode}
                onChange={(e) => setTimerMode(e.target.value as TimerMode)}
                className="bg-transparent text-[11px] font-medium focus:outline-none"
                aria-label="Timer mode"
              >
                <option value="practice">Practice</option>
                <option value="45s">45s/Q</option>
                <option value="60s">60s/Q</option>
                <option value="full">Full Test</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition ${
                statusFilter !== 'all' || topicFilter !== 'ALL' || yearFilter !== 'ALL'
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-line bg-canvas text-ink-secondary hover:bg-subtle'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Filter</span>
            </button>

            <button
              type="button"
              onClick={() => setResetOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2 py-1 text-xs font-medium text-ink-secondary transition hover:border-wrong-border hover:bg-wrong-bg hover:text-wrong-text"
              title="Reset quiz progress"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          </div>
        </div>

        {/* Collapsible Filter Bar */}
        {filtersOpen ? (
          <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2 border-t border-line px-3 py-2.5 text-xs sm:px-5">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setSlideIdx(0);
              }}
              className="rounded-md border border-line bg-canvas px-2.5 py-1.5 text-ink focus:border-accent focus:outline-none"
            >
              <option value="all">Status: All</option>
              <option value="unattempted">Unattempted Only</option>
              <option value="wrong">Wrong Only</option>
              <option value="bookmarked">Bookmarked Only</option>
            </select>

            <select
              value={topicFilter}
              onChange={(e) => {
                setTopicFilter(e.target.value);
                setSlideIdx(0);
              }}
              className="max-w-[200px] rounded-md border border-line bg-canvas px-2.5 py-1.5 text-ink focus:border-accent focus:outline-none"
            >
              <option value="ALL">All Topics</option>
              {meta.topics.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            {meta.years.length > 0 ? (
              <select
                value={yearFilter}
                onChange={(e) => {
                  setYearFilter(e.target.value);
                  setSlideIdx(0);
                }}
                className="rounded-md border border-line bg-canvas px-2.5 py-1.5 text-ink focus:border-accent focus:outline-none"
              >
                <option value="ALL">All PYQ Years</option>
                {meta.years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            ) : null}

            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setTopicFilter('ALL');
                setYearFilter('ALL');
                setSlideIdx(0);
              }}
              className="ml-auto font-medium text-accent hover:underline"
            >
              Clear filters
            </button>
          </div>
        ) : null}
      </div>

      {/* Main PPT Slide Stage */}
      <main
        className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-3 py-5 sm:px-5 sm:py-7"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {!currentQ ? (
          <div className="my-auto rounded-2xl border border-line bg-surface px-6 py-16 text-center">
            <p className="font-display text-lg font-semibold text-ink">
              No questions match your active filter
            </p>
            <p className="mt-1 text-sm text-ink-secondary">
              Clear the filter to return to the full quiz deck.
            </p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setTopicFilter('ALL');
                setYearFilter('ALL');
              }}
              className="mt-4 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              Show All Questions
            </button>
          </div>
        ) : (
          <div className="relative flex flex-1 flex-col">
            {/* Floating +4 / -1 feedback indicator */}
            {floatingBadge ? (
              <div
                key={floatingBadge.id}
                className={`animate-float-up pointer-events-none absolute right-4 top-2 z-20 rounded-full border px-3 py-1 font-mono text-sm font-bold ${
                  floatingBadge.kind === 'correct'
                    ? 'border-correct-border bg-correct-bg text-correct-text'
                    : 'border-wrong-border bg-wrong-bg text-wrong-text'
                }`}
              >
                {floatingBadge.text}
              </div>
            ) : null}

            <AnimatePresence mode="wait" initial={false}>
              <motion.article
                key={currentQ.id}
                initial={{ opacity: 0, x: slideDir * 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: slideDir * -24 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                className="flex flex-1 flex-col rounded-2xl border border-line bg-surface p-5 sm:p-8"
              >
                {/* Slide Meta Strip */}
                <div className="mb-5 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md border border-line bg-canvas px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                      Slide {safeSlideIdx + 1} / {deck.length}
                    </span>

                    {currentQ.exercise ? (
                      <span className="rounded-md border border-line bg-subtle px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                        {currentQ.exercise}
                      </span>
                    ) : null}

                    <span className="rounded-md border border-accent/25 bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                      {currentQ.topic}
                    </span>

                    {currentQ.year ? (
                      <span className="rounded-md border border-pyq-border bg-pyq-bg px-2 py-0.5 font-mono text-[11px] font-semibold text-pyq-text">
                        {currentQ.year}
                      </span>
                    ) : null}

                    {currentQ.code ? (
                      <span className="font-mono text-[11px] text-ink-muted">
                        #{currentQ.code}
                      </span>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    onClick={handleToggleBookmark}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      isBookmarked
                        ? 'border-pyq-border bg-pyq-bg text-pyq-text'
                        : 'border-line bg-canvas text-ink-secondary hover:bg-subtle hover:text-ink'
                    }`}
                    title="Bookmark / Doubt (Shortcut: B)"
                  >
                    <Bookmark
                      className={`h-3.5 w-3.5 ${isBookmarked ? 'fill-current' : ''}`}
                    />
                    <span>{isBookmarked ? 'Saved Doubt' : 'Bookmark'}</span>
                  </button>
                </div>

                {/* Question Body */}
                <div className="mb-5">
                  <div className="mb-2 font-mono text-xs font-semibold text-ink-muted">
                    Q{currentQ.qNum}
                  </div>
                  <FormattedQuestion text={currentQ.question} />
                </div>

                {/* Optional Cropped Diagram or OMR Full Page */}
                {currentQ.imageDataUri ? (
                  <div className="mb-6 flex justify-center rounded-xl border border-line bg-white p-3">
                    <img
                      src={currentQ.imageDataUri}
                      alt={`Question ${currentQ.qNum} diagram`}
                      className={`w-auto max-w-full rounded object-contain ${
                        meta.mode === 'omr' ? 'max-h-[58vh]' : 'max-h-80'
                      }`}
                    />
                  </div>
                ) : null}

                {/* 4 Tactile Options */}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {currentQ.options.map((optText, i) => {
                    const optNum = (i + 1) as OptionNumber;
                    const isPicked = pickedAnswer === optNum;
                    const isCorrectOpt = currentQ.answer === optNum;
                    const revealed = Boolean(pickedAnswer);

                    let optionClasses =
                      'border-line bg-canvas text-ink hover:border-accent/60 hover:bg-accent-soft/30';
                    let badgeClasses = 'border-line bg-surface text-ink-secondary';

                    if (revealed) {
                      if (isCorrectOpt) {
                        optionClasses =
                          'border-correct-border bg-correct-bg text-correct-text';
                        badgeClasses =
                          'border-correct-border bg-accent text-white';
                      } else if (isPicked && !isCorrectOpt) {
                        optionClasses =
                          'border-wrong-border bg-wrong-bg text-wrong-text';
                        badgeClasses =
                          'border-wrong-border bg-rose-600 text-white';
                      } else {
                        optionClasses = 'border-line bg-canvas/60 text-ink-muted opacity-75';
                      }
                    }

                    return (
                      <button
                        key={optNum}
                        type="button"
                        disabled={revealed}
                        onClick={() => handleSelectOption(optNum)}
                        className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition sm:p-4 ${optionClasses} ${
                          shakingOpt === optNum ? 'animate-shake' : ''
                        } ${revealed ? 'cursor-default' : 'cursor-pointer active:scale-[0.99]'}`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-bold ${badgeClasses}`}
                        >
                          {optNum}
                        </span>
                        <span className="flex-1 text-[14.5px] font-medium leading-snug sm:text-[15px]">
                          {optText}
                        </span>
                        {revealed && isCorrectOpt ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-accent px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                            {isPicked ? '+4' : ''} <Check className="h-3 w-3" />
                          </span>
                        ) : null}
                        {revealed && isPicked && !isCorrectOpt ? (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-rose-600 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">
                            -1 <X className="h-3 w-3" />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                {/* Toggleable NCERT Explanation Drawer */}
                <div className="mt-6 border-t border-line pt-4">
                  <button
                    type="button"
                    onClick={() => setShowExplanation((v) => !v)}
                    className="inline-flex items-center gap-2 rounded-lg border border-line bg-canvas px-3.5 py-2 text-xs font-semibold text-ink transition hover:bg-subtle"
                  >
                    <Lightbulb className="h-3.5 w-3.5 text-pyq-text" />
                    {showExplanation
                      ? 'Hide Answer Key & NCERT Explanation'
                      : 'Show Answer Key & NCERT Explanation'}
                    <span className="ml-1 hidden font-mono text-[10px] text-ink-muted sm:inline">
                      [H]
                    </span>
                  </button>

                  {showExplanation ? (
                    <div className="mt-3 rounded-xl border border-accent/25 bg-accent-soft/40 p-4 text-sm leading-relaxed text-ink">
                      <div className="mb-1.5 flex items-center gap-2">
                        <span className="rounded bg-accent px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                          Official Answer: Option ({currentQ.answer})
                        </span>
                        <span className="text-xs font-medium text-ink-secondary">
                          {currentQ.topic}
                        </span>
                      </div>
                      <p className="mt-2 text-[14.5px] leading-[1.65] text-ink">
                        {currentQ.explanation || 'No explanation provided for this question yet.'}
                      </p>
                    </div>
                  ) : null}
                </div>
              </motion.article>
            </AnimatePresence>

            {/* Bottom Navigation Controls */}
            <div className="mt-4 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={safeSlideIdx <= 0}
                onClick={() => goToIndex(safeSlideIdx - 1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink transition hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" />
                Previous
              </button>

              <p className="hidden text-center text-xs text-ink-muted sm:block">
                Keys: <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">1–4</kbd> answer ·{' '}
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">← →</kbd> slide ·{' '}
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">B</kbd> bookmark ·{' '}
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">H</kbd> hint
              </p>

              {safeSlideIdx < deck.length - 1 ? (
                <button
                  type="button"
                  onClick={() => goToIndex(safeSlideIdx + 1)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover"
                >
                  Next Slide
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                <Link
                  href={`/scorecard/?id=${encodeURIComponent(meta.id)}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover"
                >
                  <BarChart3 className="h-4 w-4" />
                  Finish & Scorecard
                </Link>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Slide-out NEET CBT Question Palette */}
      {paletteOpen ? (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px]"
          onClick={() => setPaletteOpen(false)}
          role="dialog"
          aria-modal="true"
        >
          <aside
            className="flex h-full w-full max-w-xs flex-col border-l border-line bg-surface p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-ink">
                  NEET CBT Palette
                </h2>
                <p className="text-xs text-ink-muted">
                  {stats.attempted}/{questions.length} attempted · Score {stats.score}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaletteOpen(false)}
                className="rounded-lg border border-line p-1.5 text-ink-secondary hover:bg-subtle"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 grid grid-cols-2 gap-1.5 text-[11px] text-ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-correct-border bg-correct-bg" /> Correct ({stats.correct})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-wrong-border bg-wrong-bg" /> Wrong ({stats.wrong})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border-2 border-pyq-text bg-canvas" /> Bookmarked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded border border-line bg-canvas" /> Unattempted
              </span>
            </div>

            <div className="grid flex-1 grid-cols-5 content-start gap-2 overflow-y-auto py-1">
              {deck.map((q, idx) => {
                const picked = progress.answers[q.id];
                const bm = Boolean(progress.bookmarks[q.id]);
                const isCurrent = idx === safeSlideIdx;

                let cellCls = 'border-line bg-canvas text-ink-secondary hover:bg-subtle';
                if (picked) {
                  cellCls =
                    picked === q.answer
                      ? 'border-correct-border bg-correct-bg text-correct-text'
                      : 'border-wrong-border bg-wrong-bg text-wrong-text';
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      goToIndex(idx);
                      setPaletteOpen(false);
                    }}
                    className={`relative flex h-10 items-center justify-center rounded-lg border font-mono text-xs font-bold transition ${cellCls} ${
                      bm ? 'ring-2 ring-amber-500 ring-inset' : ''
                    } ${isCurrent ? 'outline outline-2 outline-accent outline-offset-2' : ''}`}
                  >
                    {q.qNum}
                    {bm ? (
                      <span
                        className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-surface"
                        aria-hidden="true"
                      />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      ) : null}

      <ConfirmModal
        open={resetOpen}
        title="Reset all progress for this deck?"
        description="This clears all saved answers, bookmarks, and timer progress for this quiz so you can attempt it fresh."
        confirmLabel="Reset Quiz"
        destructive
        onCancel={() => setResetOpen(false)}
        onConfirm={handleResetQuiz}
      />
    </div>
  );
}

export default function QuizPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-ink-secondary">
          Loading PPT Quiz Player...
        </div>
      }
    >
      <QuizPlayerInner />
    </Suspense>
  );
}
