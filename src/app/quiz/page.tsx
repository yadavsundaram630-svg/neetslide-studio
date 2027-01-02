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
  Sparkles,
  Loader2,
  Highlighter,
  Flag,
  Send,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { TopNav } from '@/components/TopNav';
import { FormattedQuestion } from '@/components/FormattedQuestion';
import { FormattedStem } from '@/components/FormattedStem';
import { VoiceReadAloud } from '@/components/VoiceReadAloud';
import { ConfirmModal } from '@/components/ConfirmModal';
import { MockResultReview } from '@/components/MockResultReview';
import { ZoomableDiagram } from '@/components/ZoomableDiagram';
import { useApp } from '@/components/AppProvider';
import { playCorrectSound, playWrongSound } from '@/lib/audio';
import { explainInHinglishWithFallback, type AiRouteMeta } from '@/lib/gemini';
import { buildKeyPoolFromSettings } from '@/lib/aiClient';
import { formatFriendlyAiError } from '@/lib/aiRouter';
import {
  computeQuizStats,
  getFullQuiz,
  getMockDeck,
  listMistakes,
  listMockAttempts,
  mistakeDocId,
  recordDailyAnswer,
  recordMistakeCorrectReview,
  recordWrongMistake,
  saveMockAttempt,
  saveProgress,
  setMistakeTag,
  updateQuestionCacheFields,
} from '@/lib/storage';
import {
  MISTAKE_TAGS,
  type MistakeTag,
  type MockAttemptRecord,
  type OptionNumber,
  type QuizMeta,
  type QuizProgress,
  type QuizQuestion,
  type Subject,
  type SubjectBreakdownItem,
  type TimerMode,
} from '@/types/quiz';

type StatusFilter = 'all' | 'unattempted' | 'wrong' | 'bookmarked';

interface PlayerQuestion extends QuizQuestion {
  sourceQuizId: string;
  sourceQuestionId: string;
  sourceSubject: Subject;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function QuizPlayerInner() {
  const searchParams = useSearchParams();
  const quizId = searchParams.get('id') || '';
  const mockId = searchParams.get('mockId') || '';
  const reviewAttemptId = searchParams.get('review') || '';
  const initialFilter = (searchParams.get('filter') as StatusFilter) || 'all';
  const isMistakesMode = searchParams.get('source') === 'mistakes';

  const { user, authLoading, settings, updateSettings, toast } = useApp();

  const [meta, setMeta] = useState<QuizMeta | null>(null);
  const [questions, setQuestions] = useState<PlayerQuestion[]>([]);
  const [progress, setProgress] = useState<QuizProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [deckKind, setDeckKind] = useState<'quiz' | 'mock' | 'mistakes' | 'topic'>('quiz');

  // Exam Mode (hide answers until submit)
  const [examMode, setExamMode] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitModalOpen, setSubmitModalOpen] = useState(false);
  const [lastMockResult, setLastMockResult] = useState<MockAttemptRecord | null>(null);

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

  // v2 Mistake tags map keyed by `${sourceQuizId}_${sourceQuestionId}`
  const [mistakeTags, setMistakeTags] = useState<Record<string, MistakeTag | null>>({});

  // v2 Hinglish AI Tutor state
  const [hinglishLoading, setHinglishLoading] = useState(false);
  const [hinglishError, setHinglishError] = useState('');
  const [hinglishOpen, setHinglishOpen] = useState(false);
  const [hinglishAiMeta, setHinglishAiMeta] = useState<AiRouteMeta | null>(null);

  const highlightTraps = settings.highlightTraps ?? true;

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);

  useEffect(() => {
    setTimerMode(settings.defaultTimerMode || 'practice');
  }, [settings.defaultTimerMode]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || (!quizId && !mockId)) {
      setLoading(false);
      return;
    }

    (async () => {
      try {
        // Preload existing mistake tags safely
        listMistakes(user)
          .then((ms) => {
            const map: Record<string, MistakeTag | null> = {};
            for (const m of ms) map[m.id] = m.mistakeTag;
            setMistakeTags(map);
          })
          .catch(() => {});

        if (mockId) {
          const mockDeck = await getMockDeck(mockId);
          if (mockDeck) {
            setDeckKind(mockDeck.kind || 'mock');
            const mappedQs: PlayerQuestion[] = mockDeck.questions.map((q, idx) => ({
              ...q,
              id: q.id || `m-${idx + 1}`,
              index: idx,
              sourceQuizId: q.sourceQuizId,
              sourceQuestionId: q.sourceQuestionId,
              sourceSubject: q.sourceSubject,
            }));
            const subjects = Array.from(new Set(mappedQs.map((q) => q.sourceSubject)));
            setMeta({
              id: mockDeck.id,
              title: mockDeck.title,
              subject: subjects.length === 1 ? subjects[0] : 'Biology',
              mode: 'structured',
              totalQuestions: mappedQs.length,
              topics: Array.from(new Set(mappedQs.map((q) => q.topic))),
              years: Array.from(
                new Set(mappedQs.map((q) => q.year).filter((y): y is string => Boolean(y))),
              ),
              createdAt: mockDeck.createdAt,
              updatedAt: mockDeck.createdAt,
              stats: { attempted: 0, correct: 0, wrong: 0, score: 0 },
              verified: true,
            });
            setQuestions(mappedQs);
            let loadedAttempt: MockAttemptRecord | null = null;
            if (reviewAttemptId) {
              const allAttempts = await listMockAttempts(user).catch(() => []);
              loadedAttempt = allAttempts.find((a) => a.id === reviewAttemptId) ?? null;
            }
            setProgress({
              quizId: mockDeck.id,
              answers: loadedAttempt?.answers ? { ...loadedAttempt.answers } : {},
              bookmarks: {},
              markedForReview: {},
              timeSpentSec: loadedAttempt?.timeSpentSec ?? 0,
              lastIndex: 0,
              updatedAt: Date.now(),
              examMode: loadedAttempt ? true : mockDeck.examMode,
            });
            setLastMockResult(loadedAttempt);
            setExamMode(loadedAttempt ? true : Boolean(mockDeck.examMode));
            setSubmitted(Boolean(loadedAttempt));
            setTimerMode(mockDeck.examMode || mockDeck.durationMinutes > 0 ? 'full' : 'practice');
            setFullRemaining(Math.max(mockDeck.durationMinutes * 60, 60));
            setSlideIdx(0);
          }
        } else if (quizId) {
          const bundle = await getFullQuiz(user, quizId);
          if (bundle) {
            setDeckKind(isMistakesMode ? 'mistakes' : 'quiz');
            setMeta(bundle.meta);
            setQuestions(
              bundle.questions.map((q) => ({
                ...q,
                sourceQuizId: bundle.meta.id,
                sourceQuestionId: q.id,
                sourceSubject: bundle.meta.subject,
              })),
            );
            setProgress({
              ...bundle.progress,
              markedForReview: bundle.progress.markedForReview ?? {},
            });
            setElapsedSec(bundle.progress.timeSpentSec || 0);
            setFullRemaining(Math.max(bundle.questions.length * 60, 60));
            setExamMode(false);
            setSubmitted(false);
            if (initialFilter === 'all') {
              setSlideIdx(
                Math.max(0, Math.min(bundle.questions.length - 1, bundle.progress.lastIndex || 0)),
              );
            } else {
              setSlideIdx(0);
            }
          }
        }
      } catch (err) {
        console.error(err);
        toast('Failed to load quiz deck.', 'error');
      } finally {
        setLoading(false);
      }
    })();
  }, [user, authLoading, quizId, mockId, reviewAttemptId, initialFilter, isMistakesMode, toast]);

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

  const isAnswerRevealed = Boolean(
    currentQ &&
      progress?.answers[currentQ.id] &&
      (!examMode || submitted),
  );

  const stats = useMemo(
    () => computeQuizStats(questions, progress?.answers ?? {}),
    [questions, progress],
  );

  const persistProgressDebounced = useCallback(
    (nextProgress: QuizProgress) => {
      if (!user || deckKind !== 'quiz') return;
      // Instant localStorage snapshot so refresh never loses the latest tap while cutting Firestore writes ~70%
      try {
        window.localStorage.setItem(
          `neetslide_progress_snap_${nextProgress.quizId}`,
          JSON.stringify(nextProgress),
        );
      } catch {
        // ignore quota errors
      }
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        const nextStats = computeQuizStats(questions, nextProgress.answers);
        saveProgress(user, nextProgress, nextStats).catch((err) => console.error(err));
      }, 2000);
    },
    [user, questions, deckKind],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setHinglishError('');
    setHinglishOpen(Boolean(currentQ?.hinglishExplanation));
  }, [currentQ?.id, currentQ?.hinglishExplanation]);

  useEffect(() => {
    if (!currentQ) return;
    if (timerMode === '45s') setPerQRemaining(45);
    if (timerMode === '60s') setPerQRemaining(60);
  }, [currentQ?.id, timerMode]);

  useEffect(() => {
    if (!meta || loading || (examMode && submitted)) return;
    const id = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
      if (timerMode === '45s' || timerMode === '60s') {
        setPerQRemaining((prev) => (prev > 0 ? prev - 1 : 0));
      } else if (timerMode === 'full') {
        setFullRemaining((prev) => (prev > 0 ? prev - 1 : 0));
      }
    }, 1000);
    return () => clearInterval(id);
  }, [meta, loading, timerMode, examMode, submitted]);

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
    [
      deck.length,
      safeSlideIdx,
      progress,
      statusFilter,
      topicFilter,
      yearFilter,
      elapsedSec,
      persistProgressDebounced,
    ],
  );

  const handleSelectOption = useCallback(
    (opt: OptionNumber) => {
      if (!currentQ || !progress || !user) return;

      // Exam Mode (not submitted): neutral selection, changeable freely!
      if (examMode && !submitted) {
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
        return;
      }

      // Normal Practice Mode: locked once answered until Reset
      if (progress.answers[currentQ.id]) return;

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

      // v2 Daily Streak Log
      recordDailyAnswer(user, isCorrect).catch(() => {});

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
        // v2 Spaced-Repetition Graduation when practicing from Mistake Notebook
        if (isMistakesMode || deckKind === 'mistakes') {
          recordMistakeCorrectReview(user, currentQ.sourceQuizId, currentQ.sourceQuestionId)
            .then(({ record, graduated }) => {
              if (graduated) {
                toast('Mastered! Graduated out of your Mistake Notebook.', 'success');
              } else if (record) {
                toast('Great! Scheduled for review again in 7 days.', 'success');
              }
            })
            .catch(() => {});
        }
      } else {
        if (settings.soundEnabled) playWrongSound();
        setShakingOpt(opt);
        setTimeout(() => setShakingOpt(null), 400);
        // v2 Auto-capture into Mistake Notebook (resets consecutiveCorrect & +3 days)
        recordWrongMistake(user, {
          quizId: currentQ.sourceQuizId,
          qId: currentQ.sourceQuestionId,
          subject: currentQ.sourceSubject,
          topic: currentQ.topic,
          year: currentQ.year,
        })
          .then((rec) => {
            setMistakeTags((prev) => ({ ...prev, [rec.id]: rec.mistakeTag }));
          })
          .catch(() => {});
      }
    },
    [
      currentQ,
      progress,
      user,
      examMode,
      submitted,
      elapsedSec,
      safeSlideIdx,
      persistProgressDebounced,
      settings,
      isMistakesMode,
      deckKind,
      toast,
    ],
  );

  const handleClearExamChoice = () => {
    if (!currentQ || !progress || !examMode || submitted) return;
    const nextAnswers = { ...progress.answers };
    delete nextAnswers[currentQ.id];
    setProgress({ ...progress, answers: nextAnswers, updatedAt: Date.now() });
  };

  const handleToggleMarkForReview = () => {
    if (!currentQ || !progress) return;
    const cur = { ...(progress.markedForReview ?? {}) };
    if (cur[currentQ.id]) delete cur[currentQ.id];
    else cur[currentQ.id] = true;
    setProgress({ ...progress, markedForReview: cur, updatedAt: Date.now() });
  };

  const handleSubmitMockExam = async () => {
    if (!user || !meta || !progress) return;
    setSubmitModalOpen(false);
    setSubmitted(true);

    const answers = progress.answers;
    const finalStats = computeQuizStats(questions, answers);
    const maxScore = questions.length * 4;
    const accuracy =
      finalStats.attempted > 0 ? Math.round((finalStats.correct / finalStats.attempted) * 100) : 0;

    // Build subject breakdown
    const subjMap = new Map<Subject, SubjectBreakdownItem>();
    for (const q of questions) {
      const s = q.sourceSubject;
      const item = subjMap.get(s) ?? {
        subject: s,
        total: 0,
        attempted: 0,
        correct: 0,
        wrong: 0,
        score: 0,
      };
      item.total += 1;
      const picked = answers[q.id];
      if (picked) {
        item.attempted += 1;
        if (picked === q.answer) {
          item.correct += 1;
          item.score += 4;
        } else {
          item.wrong += 1;
          item.score -= 1;
        }
      }
      subjMap.set(s, item);
    }

    const uniqueSubjects = Array.from(new Set(questions.map((q) => q.sourceSubject)));
    const attempt: MockAttemptRecord = {
      id: `mock-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: meta.title,
      subject: uniqueSubjects.length === 1 ? uniqueSubjects[0] : 'Mixed',
      deckId: mockId || meta.id,
      answers: { ...answers },
      totalQs: questions.length,
      score: finalStats.score,
      maxScore,
      accuracy,
      subjectBreakdown: Array.from(subjMap.values()),
      timeSpentSec: elapsedSec,
      examMode: true,
      createdAt: Date.now(),
    };

    setLastMockResult(attempt);
    await saveMockAttempt(user, attempt).catch(() => {});

    // Record daily logs & mistakes for all answered questions
    for (const q of questions) {
      const picked = answers[q.id];
      if (!picked) continue;
      const ok = picked === q.answer;
      recordDailyAnswer(user, ok).catch(() => {});
      if (!ok) {
        recordWrongMistake(user, {
          quizId: q.sourceQuizId,
          qId: q.sourceQuestionId,
          subject: q.sourceSubject,
          topic: q.topic,
          year: q.year,
        }).catch(() => {});
      }
    }

    if (settings.confettiEnabled && finalStats.score > 0) {
      confetti({
        particleCount: 90,
        spread: 75,
        origin: { y: 0.6 },
        colors: ['#059669', '#10B981', '#34D399', '#FBBF24'],
      });
    }
    if (settings.soundEnabled) playCorrectSound();
    toast(`Mock test submitted! Score: ${finalStats.score} / ${maxScore}`, 'success');
  };

  const handleTagMistake = async (tag: MistakeTag) => {
    if (!user || !currentQ) return;
    const mId = mistakeDocId(currentQ.sourceQuizId, currentQ.sourceQuestionId);
    const nextTag = mistakeTags[mId] === tag ? null : tag;
    setMistakeTags((prev) => ({ ...prev, [mId]: nextTag }));
    try {
      await setMistakeTag(user, {
        quizId: currentQ.sourceQuizId,
        qId: currentQ.sourceQuestionId,
        subject: currentQ.sourceSubject,
        topic: currentQ.topic,
        year: currentQ.year,
        tag: nextTag,
      });
      toast(nextTag ? `Tagged as "${nextTag}"` : 'Mistake tag cleared');
    } catch {
      toast('Could not save mistake tag.', 'error');
    }
  };

  const handleExplainHinglish = async (forceRetry = false) => {
    if (!user || !currentQ) return;
    setHinglishError('');

    // Smart cache hit: zero API call!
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
      setQuestions((prev) =>
        prev.map((q) => (q.id === currentQ.id ? { ...q, ...patch } : q)),
      );
      // Persist back to source question document in Firestore / IndexedDB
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

  const handleResolveQuestionKey = async (useAi: boolean) => {
    if (!user || !currentQ) return;
    const chosenKey = (useAi ? currentQ.aiSuggestedKey : currentQ.pdfKey) ?? currentQ.answer;
    const patch: Partial<QuizQuestion> = {
      answer: chosenKey as OptionNumber,
      verificationStatus: 'verified',
      mismatchReason: '',
    };
    setQuestions((prev) =>
      prev.map((q) => (q.id === currentQ.id ? { ...q, ...patch } : q)),
    );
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

  const handleToggleBookmark = useCallback(() => {
    if (!currentQ || !progress) return;
    const nextBookmarks = { ...progress.bookmarks };
    if (nextBookmarks[currentQ.id]) delete nextBookmarks[currentQ.id];
    else nextBookmarks[currentQ.id] = true;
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
      markedForReview: {},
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
    setSubmitted(false);
    setLastMockResult(null);
    setStatusFilter('all');
    setTopicFilter('ALL');
    setYearFilter('ALL');
    if (deckKind === 'quiz') {
      await saveProgress(user, fresh, { attempted: 0, correct: 0, wrong: 0, score: 0 });
    }
    toast('Quiz progress reset cleanly.');
  };

  // Keyboard shortcuts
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
      } else if (e.key.toLowerCase() === 'h' && (!examMode || submitted)) {
        setShowExplanation((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [safeSlideIdx, goToIndex, handleSelectOption, handleToggleBookmark, examMode, submitted]);

  const handleTouchStart = (e: React.TouchEvent) => {
    const x = e.touches[0].clientX;
    // Ignore swipes starting within 24px of left/right edges so Android back gesture never conflicts
    if (x < 24 || x > window.innerWidth - 24) {
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      return;
    }
    touchStartXRef.current = x;
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    const dx = e.changedTouches[0].clientX - touchStartXRef.current;
    const dy = e.changedTouches[0].clientY - touchStartYRef.current;
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) goToIndex(safeSlideIdx + 1);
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

  // Dedicated post-submit Scorecard & Read-Only Review Mode (hides active test card completely)
  if (examMode && submitted && lastMockResult) {
    return (
      <div className="flex min-h-screen flex-col bg-canvas">
        <TopNav backHref="/tests/" backLabel="Tests" />
        <MockResultReview
          title={meta.title}
          attempt={lastMockResult}
          questions={questions}
          answers={progress.answers}
          initialOpenReview={Boolean(reviewAttemptId)}
          onUpdateQuestion={(id, patch) =>
            setQuestions((prev) => prev.map((q) => (q.id === id ? { ...q, ...patch } : q)))
          }
        />
      </div>
    );
  }

  const pickedAnswer = currentQ ? progress.answers[currentQ.id] : undefined;
  const isBookmarked = currentQ ? Boolean(progress.bookmarks[currentQ.id]) : false;
  const isMarkedReview = currentQ ? Boolean(progress.markedForReview?.[currentQ.id]) : false;
  const isWrongRevealed = Boolean(currentQ && isAnswerRevealed && pickedAnswer !== currentQ.answer);
  const currentMistakeId = currentQ
    ? mistakeDocId(currentQ.sourceQuizId, currentQ.sourceQuestionId)
    : '';
  const activeTag = currentMistakeId ? (mistakeTags[currentMistakeId] ?? null) : null;

  const timerDisplay =
    timerMode === 'practice'
      ? formatClock(elapsedSec)
      : timerMode === 'full'
        ? formatClock(fullRemaining)
        : formatClock(perQRemaining);
  const timerWarn =
    (timerMode === '45s' || timerMode === '60s') && perQRemaining <= 10 && !pickedAnswer;

  const answeredCount = Object.keys(progress.answers).length;

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <TopNav
        backHref={deckKind === 'mistakes' ? '/mistakes/' : deckKind === 'mock' ? '/mock-builder/' : '/'}
        backLabel={deckKind === 'mistakes' ? 'Mistakes' : deckKind === 'mock' ? 'Mocks' : 'Library'}
        rightSlot={
          <div className="flex items-center gap-1.5">
            {!examMode || submitted ? (
              <span
                className="hidden items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1 font-mono text-xs font-semibold text-ink md:inline-flex"
                title="Current NEET Score (+4 / -1)"
              >
                <span className="text-accent">{stats.score}</span>
                <span className="text-ink-muted">/ {questions.length * 4}</span>
              </span>
            ) : (
              <span className="hidden items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1 font-mono text-xs font-semibold text-ink-secondary md:inline-flex">
                <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                Exam Mode
              </span>
            )}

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

            {examMode && !submitted ? (
              <button
                type="button"
                onClick={() => setSubmitModalOpen(true)}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-accent px-2.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Submit</span>
              </button>
            ) : deckKind === 'quiz' ? (
              <Link
                href={`/scorecard/?id=${encodeURIComponent(meta.id)}`}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-accent px-2.5 text-xs font-semibold text-white transition hover:bg-accent-hover"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Scorecard</span>
              </Link>
            ) : (
              <Link
                href={deckKind === 'mock' ? '/mock-builder/' : '/mistakes/'}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-subtle"
              >
                <span>Done</span>
              </Link>
            )}
          </div>
        }
      />

      {/* Slim control strip: Timer mode, Highlight Traps, Filters, Reset */}
      <div className="border-b border-line bg-surface/70">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-display text-xs font-semibold text-ink sm:text-sm">
              {meta.title}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Highlight Traps Toggle */}
            <button
              type="button"
              onClick={() =>
                updateSettings({ ...settings, highlightTraps: !highlightTraps })
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition ${
                highlightTraps
                  ? 'border-pyq-border bg-pyq-bg text-pyq-text'
                  : 'border-line bg-canvas text-ink-secondary hover:bg-subtle'
              }`}
              title="Highlight high-risk NEET trap words (NOT, INCORRECT, EXCEPT, ONLY...)"
            >
              <Highlighter className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Traps</span>
            </button>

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
        className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-3 pt-5 pb-28 sm:px-5 sm:pt-7"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Submitted Exam Summary Banner */}
        {examMode && submitted && lastMockResult ? (
          <div className="mb-4 rounded-2xl border border-correct-border bg-correct-bg p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-correct-text">
                  Mock Test Submitted
                </p>
                <p className="mt-1 font-mono text-2xl font-bold text-correct-text">
                  {lastMockResult.score} / {lastMockResult.maxScore}{' '}
                  <span className="text-sm font-medium">({lastMockResult.accuracy}% accuracy)</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                {lastMockResult.subjectBreakdown.map((sb) => (
                  <span
                    key={sb.subject}
                    className="rounded-lg border border-correct-border/40 bg-surface px-2.5 py-1 font-mono text-ink"
                  >
                    {sb.subject}: <strong>{sb.score}</strong> ({sb.correct}✓/{sb.wrong}✗)
                  </span>
                ))}
              </div>
            </div>
          </div>
        ) : null}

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

                  <div className="flex flex-wrap items-center gap-1.5">
                    <VoiceReadAloud
                      compact
                      text={
                        isAnswerRevealed
                          ? `Question ${currentQ.qNum}. ${currentQ.question}. Options: 1, ${currentQ.options[0]}. 2, ${currentQ.options[1]}. 3, ${currentQ.options[2]}. 4, ${currentQ.options[3]}. Official Answer: Option ${currentQ.answer}. ${currentQ.explanation}`
                          : `Question ${currentQ.qNum}. ${currentQ.question}. Options: 1, ${currentQ.options[0]}. 2, ${currentQ.options[1]}. 3, ${currentQ.options[2]}. 4, ${currentQ.options[3]}.`
                      }
                    />
                    {examMode && !submitted ? (
                      <button
                        type="button"
                        onClick={handleToggleMarkForReview}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                          isMarkedReview
                            ? 'border-sky-400 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                            : 'border-line bg-canvas text-ink-secondary hover:bg-subtle'
                        }`}
                      >
                        <Flag className={`h-3.5 w-3.5 ${isMarkedReview ? 'fill-current' : ''}`} />
                        <span className="hidden sm:inline">
                          {isMarkedReview ? 'For Review' : 'Review'}
                        </span>
                      </button>
                    ) : null}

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
                      <span className="hidden sm:inline">
                        {isBookmarked ? 'Saved Doubt' : 'Bookmark'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* 3-Way Key Conflict Resolution Bar (only shown after answer reveal or non-exam practice) */}
                {(!examMode || submitted) &&
                currentQ.verificationStatus === 'needs_review' &&
                currentQ.aiSuggestedKey ? (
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
                        onClick={() => handleResolveQuestionKey(false)}
                        className="rounded-md border border-pyq-border bg-surface px-2.5 py-1 font-semibold text-ink hover:bg-subtle"
                      >
                        Keep PDF Key
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveQuestionKey(true)}
                        className="rounded-md bg-accent px-2.5 py-1 font-semibold text-white hover:bg-accent-hover"
                      >
                        Use AI Key
                      </button>
                    </div>
                  </div>
                ) : null}

                {/* Question Body with KaTeX + Trap-Word Highlighter */}
                <div className="mb-5">
                  <div className="mb-2 font-mono text-xs font-semibold text-ink-muted">
                    Q{currentQ.qNum}
                  </div>
                  <FormattedQuestion
                    text={currentQ.question}
                    highlightTraps={highlightTraps}
                  />
                </div>

                {/* Optional Cropped Diagram or OMR Full Page */}
                {currentQ.imageDataUri ? (
                  <ZoomableDiagram
                    src={currentQ.imageDataUri}
                    alt={`Question ${currentQ.qNum} diagram`}
                    className={`w-auto max-w-full rounded object-contain ${
                      meta.mode === 'omr' ? 'max-h-[58vh]' : 'max-h-80'
                    }`}
                    containerClassName="mb-6 flex justify-center rounded-xl border border-line bg-white p-3"
                  />
                ) : null}

                {/* 4 Tactile Options */}
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {currentQ.options.map((optText, i) => {
                    const optNum = (i + 1) as OptionNumber;
                    const isPicked = pickedAnswer === optNum;
                    const isCorrectOpt = currentQ.answer === optNum;
                    const revealed = isAnswerRevealed;
                    const neutralExamPicked = examMode && !submitted && isPicked;

                    let optionClasses =
                      'border-line bg-canvas text-ink hover:border-accent/60 hover:bg-accent-soft/30';
                    let badgeClasses = 'border-line bg-surface text-ink-secondary';

                    if (neutralExamPicked) {
                      optionClasses =
                        'border-slate-500 bg-slate-100 text-slate-900 dark:border-slate-400 dark:bg-slate-800 dark:text-slate-100';
                      badgeClasses =
                        'border-slate-600 bg-slate-700 text-white dark:bg-slate-200 dark:text-slate-900';
                    } else if (revealed) {
                      if (isCorrectOpt) {
                        optionClasses =
                          'border-correct-border bg-correct-bg text-correct-text';
                        badgeClasses = 'border-correct-border bg-accent text-white';
                      } else if (isPicked && !isCorrectOpt) {
                        optionClasses =
                          'border-wrong-border bg-wrong-bg text-wrong-text';
                        badgeClasses = 'border-wrong-border bg-rose-600 text-white';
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
                          <FormattedStem text={optText} />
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

                {/* Exam Mode clear answer helper */}
                {examMode && !submitted && pickedAnswer ? (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={handleClearExamChoice}
                      className="text-xs font-medium text-ink-muted hover:text-ink hover:underline"
                    >
                      Clear response
                    </button>
                  </div>
                ) : null}

                {/* v2 Compact 1-Tap Mistake Tagging strip (shown right below wrong feedback) */}
                {isWrongRevealed ? (
                  <div className="mt-4 rounded-xl border border-wrong-border/50 bg-wrong-bg/60 p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-wrong-text">
                        Added to Mistake Notebook (review in 3d) — why did you miss it?
                      </span>
                      {activeTag ? (
                        <span className="rounded bg-surface px-2 py-0.5 font-mono text-[10px] font-semibold text-ink">
                          {activeTag}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {MISTAKE_TAGS.map((tag) => {
                        const selected = activeTag === tag;
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => handleTagMistake(tag)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                              selected
                                ? 'border-rose-600 bg-rose-600 text-white'
                                : 'border-wrong-border/50 bg-surface text-ink-secondary hover:bg-subtle hover:text-ink'
                            }`}
                          >
                            {tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {/* Toggleable NCERT Explanation + Hinglish AI Tutor (hidden during active Exam Mode) */}
                {!examMode || submitted ? (
                  <div className="mt-6 border-t border-line pt-4">
                    <div className="flex flex-wrap items-center gap-2">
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
                    </div>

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
                          <FormattedStem
                            text={
                              currentQ.explanation ||
                              'No explanation provided for this question yet.'
                            }
                          />
                        </p>
                      </div>
                    ) : null}

                    {/* Hinglish + Memory Trick Panel */}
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
                ) : null}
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
                Keys:{' '}
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                  1–4
                </kbd>{' '}
                answer ·{' '}
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                  ← →
                </kbd>{' '}
                slide ·{' '}
                <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                  B
                </kbd>{' '}
                bookmark
                {!examMode || submitted ? (
                  <>
                    {' '}
                    ·{' '}
                    <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px]">
                      H
                    </kbd>{' '}
                    hint
                  </>
                ) : null}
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
              ) : examMode && !submitted ? (
                <button
                  type="button"
                  onClick={() => setSubmitModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover"
                >
                  <Send className="h-4 w-4" />
                  Submit Mock Test
                </button>
              ) : deckKind === 'quiz' ? (
                <Link
                  href={`/scorecard/?id=${encodeURIComponent(meta.id)}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover"
                >
                  <BarChart3 className="h-4 w-4" />
                  Finish & Scorecard
                </Link>
              ) : (
                <Link
                  href={deckKind === 'mock' ? '/mock-builder/' : '/mistakes/'}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-hover"
                >
                  <Check className="h-4 w-4" />
                  Finish Session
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
                  {answeredCount}/{questions.length} answered
                  {!examMode || submitted ? ` · Score ${stats.score}` : ' · Exam Mode'}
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
              {examMode && !submitted ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-slate-500 bg-slate-200 dark:bg-slate-700" /> Answered
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-sky-400 bg-sky-100 dark:bg-sky-900" /> For Review
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-correct-border bg-correct-bg" /> Correct ({stats.correct})
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded border border-wrong-border bg-wrong-bg" /> Wrong ({stats.wrong})
                  </span>
                </>
              )}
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
                const rev = Boolean(progress.markedForReview?.[q.id]);
                const isCurrent = idx === safeSlideIdx;

                let cellCls = 'border-line bg-canvas text-ink-secondary hover:bg-subtle';
                if (examMode && !submitted) {
                  if (rev) {
                    cellCls =
                      'border-sky-400 bg-sky-50 text-sky-700 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-300';
                  } else if (picked) {
                    cellCls =
                      'border-slate-500 bg-slate-200 text-slate-900 dark:border-slate-400 dark:bg-slate-700 dark:text-slate-100';
                  }
                } else if (picked) {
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

      <ConfirmModal
        open={submitModalOpen}
        title="Submit Mock Test now?"
        description={`You have answered ${answeredCount} of ${questions.length} questions (${questions.length - answeredCount} unattempted). Submitting will lock answers and reveal your +4 / -1 score.`}
        confirmLabel="Submit Mock Test"
        destructive={false}
        onCancel={() => setSubmitModalOpen(false)}
        onConfirm={handleSubmitMockExam}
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
