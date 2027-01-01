import {
  idbDeleteQuiz,
  idbGetAllFullQuizzes,
  idbGetFullQuiz,
  idbListQuizzes,
  idbSaveProgress,
  idbSaveQuiz,
  idbSaveDraftPages,
  idbGetDraftPages,
  idbUpdateQuestionPatch,
  idbListMistakes,
  idbGetMistake,
  idbPutMistake,
  idbDeleteMistake,
  idbListMockAttempts,
  idbSaveMockAttempt,
  idbListDailyLogs,
  idbIncrementDailyLog,
  idbSaveUploadResume,
  idbGetLatestUploadResume,
  idbGetUploadResume,
  idbDeleteUploadResume,
  idbSaveMockDeck,
  idbGetMockDeck,
  idbListFlashcardDecks,
  idbGetFlashcardDeck,
  idbSaveFlashcardDeck,
  idbGetCheatSheet,
  idbSaveCheatSheet,
} from '@/lib/local-db';
import {
  fbDeleteQuiz,
  fbGetAllFullQuizzes,
  fbGetFullQuiz,
  fbListQuizzes,
  fbSaveProgress,
  fbSaveQuiz,
  fbUpdateQuestionPatch,
  fbListMistakes,
  fbGetMistake,
  fbPutMistake,
  fbDeleteMistake,
  fbListMockAttempts,
  fbSaveMockAttempt,
  fbListDailyLogs,
  fbIncrementDailyLog,
  fbListFlashcardDecks,
  fbGetFlashcardDeck,
  fbSaveFlashcardDeck,
  fbGetCheatSheet,
  fbSaveCheatSheet,
} from '@/lib/firebase';
import type {
  AuthUser,
  CheatSheetRecord,
  DailyLogRecord,
  FlashcardDeckRecord,
  FullQuizBundle,
  GlobalStats,
  MistakeRecord,
  MistakeTag,
  MockAttemptRecord,
  OptionNumber,
  QuizMeta,
  QuizProgress,
  QuizQuestion,
  QuizStats,
  Subject,
  TopicHeatmapItem,
} from '@/types/quiz';

const DAY_MS = 24 * 60 * 60 * 1000;

export function mistakeDocId(quizId: string, qId: string): string {
  return `${quizId}_${qId}`;
}

export function todayDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeQuizStats(
  questions: QuizQuestion[],
  answers: Record<string, OptionNumber>,
): QuizStats {
  let attempted = 0;
  let correct = 0;
  let wrong = 0;

  for (const q of questions) {
    const picked = answers[q.id];
    if (!picked) continue;
    attempted += 1;
    if (picked === q.answer) {
      correct += 1;
    } else {
      wrong += 1;
    }
  }

  return {
    attempted,
    correct,
    wrong,
    score: correct * 4 - wrong,
  };
}

export function computeGlobalStats(bundles: FullQuizBundle[]): GlobalStats {
  let questionsSolved = 0;
  let totalCorrect = 0;
  let wrongCount = 0;
  let bookmarkCount = 0;

  for (const b of bundles) {
    for (const q of b.questions) {
      const picked = b.progress.answers[q.id];
      if (picked) {
        questionsSolved += 1;
        if (picked === q.answer) totalCorrect += 1;
        else wrongCount += 1;
      }
      if (b.progress.bookmarks[q.id]) {
        bookmarkCount += 1;
      }
    }
  }

  const accuracyPercent =
    questionsSolved > 0 ? Math.round((totalCorrect / questionsSolved) * 100) : 0;

  return {
    quizzesSaved: bundles.length,
    questionsSolved,
    accuracyPercent,
    wrongCount,
    bookmarkCount,
  };
}

export function computeTopicHeatmap(bundles: FullQuizBundle[]): TopicHeatmapItem[] {
  const map = new Map<string, TopicHeatmapItem>();

  for (const b of bundles) {
    for (const q of b.questions) {
      const topic = (q.topic || 'General').trim();
      const key = `${b.meta.subject}::${topic.toLowerCase()}`;
      const cur = map.get(key) ?? {
        topic,
        subject: b.meta.subject,
        attempted: 0,
        correct: 0,
        wrong: 0,
        total: 0,
        accuracy: 0,
      };
      cur.total += 1;
      const picked = b.progress.answers[q.id];
      if (picked) {
        cur.attempted += 1;
        if (picked === q.answer) cur.correct += 1;
        else cur.wrong += 1;
      }
      map.set(key, cur);
    }
  }

  return Array.from(map.values())
    .filter((item) => item.attempted > 0)
    .map((item) => ({
      ...item,
      accuracy: Math.round((item.correct / item.attempted) * 100),
    }))
    .sort((a, b) => a.accuracy - b.accuracy || b.wrong - a.wrong);
}

export function computeDailyStreak(logs: DailyLogRecord[]): {
  todaySolved: number;
  streakDays: number;
} {
  const byDate = new Map<string, DailyLogRecord>();
  for (const l of logs) byDate.set(l.dateKey, l);

  const todayKey = todayDateKey();
  const todaySolved = byDate.get(todayKey)?.solved ?? 0;

  // Walk backwards from today (or yesterday if nothing solved yet today)
  let streakDays = 0;
  const cursor = new Date();
  cursor.setHours(12, 0, 0, 0);

  if ((byDate.get(todayDateKey(cursor))?.solved ?? 0) === 0) {
    cursor.setDate(cursor.getDate() - 1);
  }

  for (let i = 0; i < 365; i++) {
    const key = todayDateKey(cursor);
    if ((byDate.get(key)?.solved ?? 0) > 0) {
      streakDays += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  return { todaySolved, streakDays };
}

export function buildQuizMetaFromQuestions(params: {
  id: string;
  title: string;
  subject: QuizMeta['subject'];
  mode: QuizMeta['mode'];
  questions: QuizQuestion[];
  verified?: boolean;
  pageCount?: number;
  existingCreatedAt?: number;
  stats?: QuizStats;
}): QuizMeta {
  const topics = Array.from(
    new Set(params.questions.map((q) => q.topic?.trim()).filter((t): t is string => Boolean(t))),
  );
  const years = Array.from(
    new Set(params.questions.map((q) => q.year?.trim()).filter((y): y is string => Boolean(y))),
  ).sort((a, b) => b.localeCompare(a));

  const now = Date.now();
  return {
    id: params.id,
    title: params.title.trim() || 'Untitled NEET Quiz',
    subject: params.subject,
    mode: params.mode,
    totalQuestions: params.questions.length,
    topics,
    years,
    createdAt: params.existingCreatedAt ?? now,
    updatedAt: now,
    verified: params.verified ?? false,
    pageCount: params.pageCount,
    stats: params.stats ?? { attempted: 0, correct: 0, wrong: 0, score: 0 },
  };
}

// ============================================================
// v1 Core Quiz CRUD
// ============================================================

export async function listQuizzes(user: AuthUser): Promise<QuizMeta[]> {
  if (user.mode === 'firebase') return fbListQuizzes(user.uid);
  return idbListQuizzes();
}

export async function getFullQuiz(user: AuthUser, quizId: string): Promise<FullQuizBundle | null> {
  if (user.mode === 'firebase') return fbGetFullQuiz(user.uid, quizId);
  return idbGetFullQuiz(quizId);
}

export async function getAllFullQuizzes(user: AuthUser): Promise<FullQuizBundle[]> {
  if (user.mode === 'firebase') return fbGetAllFullQuizzes(user.uid);
  return idbGetAllFullQuizzes();
}

export async function saveQuiz(
  user: AuthUser,
  meta: QuizMeta,
  questions: QuizQuestion[],
  progress?: QuizProgress,
): Promise<void> {
  if (user.mode === 'firebase') {
    await fbSaveQuiz(user.uid, meta, questions, progress);
    return;
  }
  await idbSaveQuiz(meta, questions, progress);
}

export async function saveProgress(
  user: AuthUser,
  progress: QuizProgress,
  metaStats?: QuizStats,
): Promise<void> {
  if (user.mode === 'firebase') {
    await fbSaveProgress(user.uid, progress, metaStats);
    return;
  }
  await idbSaveProgress(progress, metaStats);
}

export async function deleteQuiz(user: AuthUser, quizId: string): Promise<void> {
  if (user.mode === 'firebase') {
    await fbDeleteQuiz(user.uid, quizId);
    return;
  }
  await idbDeleteQuiz(quizId);
}

export async function updateQuestionCacheFields(
  user: AuthUser,
  quizId: string,
  qId: string,
  patch: Partial<
    Pick<
      QuizQuestion,
      | 'hinglishExplanation'
      | 'memoryTrick'
      | 'answer'
      | 'verificationStatus'
      | 'mismatchReason'
    >
  >,
): Promise<void> {
  if (user.mode === 'firebase') {
    await fbUpdateQuestionPatch(user.uid, quizId, qId, patch);
    return;
  }
  await idbUpdateQuestionPatch(quizId, qId, patch);
}

// ============================================================
// v2 Spaced-Repetition Mistake Notebook
// ============================================================

export async function listMistakes(user: AuthUser): Promise<MistakeRecord[]> {
  if (user.mode === 'firebase') return fbListMistakes(user.uid);
  return idbListMistakes();
}

export async function recordWrongMistake(
  user: AuthUser,
  params: {
    quizId: string;
    qId: string;
    subject: Subject;
    topic: string;
    year?: string;
    mistakeTag?: MistakeTag | null;
  },
): Promise<MistakeRecord> {
  const id = mistakeDocId(params.quizId, params.qId);
  const now = Date.now();
  const existing =
    user.mode === 'firebase' ? await fbGetMistake(user.uid, id) : await idbGetMistake(id);

  const next: MistakeRecord = {
    id,
    quizId: params.quizId,
    qId: params.qId,
    subject: params.subject,
    topic: params.topic || 'General',
    year: params.year || existing?.year,
    wrongCount: (existing?.wrongCount ?? 0) + 1,
    consecutiveCorrect: 0,
    mistakeTag: params.mistakeTag !== undefined ? params.mistakeTag : (existing?.mistakeTag ?? null),
    nextReviewAt: now + 3 * DAY_MS,
    mastered: false,
    updatedAt: now,
  };

  if (user.mode === 'firebase') await fbPutMistake(user.uid, next);
  else await idbPutMistake(next);

  return next;
}

export async function setMistakeTag(
  user: AuthUser,
  params: {
    quizId: string;
    qId: string;
    subject: Subject;
    topic: string;
    year?: string;
    tag: MistakeTag | null;
  },
): Promise<MistakeRecord> {
  const id = mistakeDocId(params.quizId, params.qId);
  const now = Date.now();
  const existing =
    user.mode === 'firebase' ? await fbGetMistake(user.uid, id) : await idbGetMistake(id);

  const next: MistakeRecord = existing
    ? { ...existing, mistakeTag: params.tag, updatedAt: now }
    : {
        id,
        quizId: params.quizId,
        qId: params.qId,
        subject: params.subject,
        topic: params.topic || 'General',
        year: params.year,
        wrongCount: 1,
        consecutiveCorrect: 0,
        mistakeTag: params.tag,
        nextReviewAt: now + 3 * DAY_MS,
        mastered: false,
        updatedAt: now,
      };

  if (user.mode === 'firebase') await fbPutMistake(user.uid, next);
  else await idbPutMistake(next);

  return next;
}

/**
 * Spaced-repetition graduation when answered right in Mistake Notebook practice:
 * - consecutiveCorrect === 1 -> nextReviewAt = now + 7 days
 * - consecutiveCorrect >= 2 -> mastered = true
 */
export async function recordMistakeCorrectReview(
  user: AuthUser,
  quizId: string,
  qId: string,
): Promise<{ record: MistakeRecord | null; graduated: boolean }> {
  const id = mistakeDocId(quizId, qId);
  const existing =
    user.mode === 'firebase' ? await fbGetMistake(user.uid, id) : await idbGetMistake(id);
  if (!existing) return { record: null, graduated: false };

  const now = Date.now();
  const nextConsecutive = (existing.consecutiveCorrect ?? 0) + 1;
  const graduated = nextConsecutive >= 2;
  const next: MistakeRecord = {
    ...existing,
    consecutiveCorrect: nextConsecutive,
    mastered: graduated,
    nextReviewAt: graduated ? now + 30 * DAY_MS : now + 7 * DAY_MS,
    updatedAt: now,
  };

  if (user.mode === 'firebase') await fbPutMistake(user.uid, next);
  else await idbPutMistake(next);

  return { record: next, graduated };
}

export async function removeMistake(user: AuthUser, id: string): Promise<void> {
  if (user.mode === 'firebase') await fbDeleteMistake(user.uid, id);
  else await idbDeleteMistake(id);
}

// ============================================================
// v2 Mock Attempts & Daily Logs
// ============================================================

export async function listMockAttempts(user: AuthUser): Promise<MockAttemptRecord[]> {
  if (user.mode === 'firebase') return fbListMockAttempts(user.uid);
  return idbListMockAttempts();
}

export async function saveMockAttempt(
  user: AuthUser,
  attempt: MockAttemptRecord,
): Promise<void> {
  if (user.mode === 'firebase') await fbSaveMockAttempt(user.uid, attempt);
  else await idbSaveMockAttempt(attempt);
}

export async function listDailyLogs(user: AuthUser): Promise<DailyLogRecord[]> {
  if (user.mode === 'firebase') return fbListDailyLogs(user.uid);
  return idbListDailyLogs();
}

export async function recordDailyAnswer(
  user: AuthUser,
  isCorrect: boolean,
): Promise<void> {
  const dateKey = todayDateKey();
  if (user.mode === 'firebase') {
    await fbIncrementDailyLog(user.uid, dateKey, isCorrect);
    return;
  }
  await idbIncrementDailyLog(dateKey, isCorrect);
}

export {
  idbSaveDraftPages as saveDraftPages,
  idbGetDraftPages as getDraftPages,
  idbSaveUploadResume as saveUploadResume,
  idbGetLatestUploadResume as getLatestUploadResume,
  idbGetUploadResume as getUploadResume,
  idbDeleteUploadResume as deleteUploadResume,
  idbSaveMockDeck as saveMockDeck,
  idbGetMockDeck as getMockDeck,
};

// ============================================================
// v2.5 Flashcards, Cheat Sheets & Full Library JSON Backup
// ============================================================

export async function listFlashcardDecks(user: AuthUser): Promise<FlashcardDeckRecord[]> {
  if (user.mode === 'firebase') return fbListFlashcardDecks(user.uid);
  return idbListFlashcardDecks();
}

export async function getFlashcardDeck(
  user: AuthUser,
  deckId: string,
): Promise<FlashcardDeckRecord | null> {
  if (user.mode === 'firebase') return fbGetFlashcardDeck(user.uid, deckId);
  return idbGetFlashcardDeck(deckId);
}

export async function saveFlashcardDeck(
  user: AuthUser,
  deck: FlashcardDeckRecord,
): Promise<void> {
  if (user.mode === 'firebase') {
    await fbSaveFlashcardDeck(user.uid, deck);
    return;
  }
  await idbSaveFlashcardDeck(deck);
}

export async function getCheatSheet(
  user: AuthUser,
  quizId: string,
): Promise<CheatSheetRecord | null> {
  if (user.mode === 'firebase') return fbGetCheatSheet(user.uid, quizId);
  return idbGetCheatSheet(quizId);
}

export async function saveCheatSheet(
  user: AuthUser,
  sheet: CheatSheetRecord,
): Promise<void> {
  if (user.mode === 'firebase') {
    await fbSaveCheatSheet(user.uid, sheet);
    return;
  }
  await idbSaveCheatSheet(sheet);
}

export async function exportAllUserDataJson(user: AuthUser): Promise<string> {
  const [quizzes, mistakes, mockAttempts, dailyLogs, flashcards] = await Promise.all([
    getAllFullQuizzes(user),
    listMistakes(user).catch(() => []),
    listMockAttempts(user).catch(() => []),
    listDailyLogs(user).catch(() => []),
    listFlashcardDecks(user).catch(() => []),
  ]);

  const backup = {
    app: 'NEETSlide Studio',
    schemaVersion: '2.5',
    exportedAt: new Date().toISOString(),
    quizzes,
    mistakes,
    mockAttempts,
    dailyLogs,
    flashcards,
  };

  return JSON.stringify(backup, null, 2);
}
