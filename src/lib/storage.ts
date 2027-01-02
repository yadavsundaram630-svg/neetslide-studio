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
  idbPutDailyLog,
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
  fbSaveDailyLog,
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

export interface ImportBackupSummary {
  quizzes: number;
  mistakes: number;
  mockAttempts: number;
  dailyLogs: number;
  flashcards: number;
  pushedToCloud: boolean;
}

/**
 * Safely restores an exported NEETSlide Studio JSON backup into local IndexedDB + localStorage
 * progress snapshots, and pushes every restored record to Firestore when signed in with Google.
 */
export async function importAllUserDataJson(
  user: AuthUser,
  rawJson: string,
): Promise<ImportBackupSummary> {
  let parsed: {
    quizzes?: FullQuizBundle[];
    mistakes?: MistakeRecord[];
    mockAttempts?: MockAttemptRecord[];
    dailyLogs?: DailyLogRecord[];
    flashcards?: FlashcardDeckRecord[];
  };
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON file. Please pick a valid NEETSlide Studio backup (.json).');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file is empty or corrupted.');
  }

  const quizzes = Array.isArray(parsed.quizzes) ? parsed.quizzes : [];
  const mistakes = Array.isArray(parsed.mistakes) ? parsed.mistakes : [];
  const mockAttempts = Array.isArray(parsed.mockAttempts) ? parsed.mockAttempts : [];
  const dailyLogs = Array.isArray(parsed.dailyLogs) ? parsed.dailyLogs : [];
  const flashcards = Array.isArray(parsed.flashcards) ? parsed.flashcards : [];

  if (
    quizzes.length === 0 &&
    mistakes.length === 0 &&
    mockAttempts.length === 0 &&
    dailyLogs.length === 0 &&
    flashcards.length === 0
  ) {
    throw new Error('Backup JSON contains no quizzes, tests, mistakes, or flashcards to restore.');
  }

  const pushCloud = user.mode === 'firebase';
  let qCount = 0;
  let mCount = 0;
  let aCount = 0;
  let dCount = 0;
  let fCount = 0;

  for (const b of quizzes) {
    if (!b?.meta?.id || !Array.isArray(b.questions)) continue;
    await idbSaveQuiz(b.meta, b.questions, b.progress);
    if (b.progress && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(
          `neetslide_progress_snap_${b.meta.id}`,
          JSON.stringify(b.progress),
        );
      } catch {
        // ignore quota errors
      }
    }
    if (pushCloud) {
      await fbSaveQuiz(user.uid, b.meta, b.questions, b.progress);
    }
    qCount += 1;
  }

  for (const m of mistakes) {
    if (!m?.id) continue;
    await idbPutMistake(m);
    if (pushCloud) await fbPutMistake(user.uid, m);
    mCount += 1;
  }

  for (const att of mockAttempts) {
    if (!att?.id) continue;
    await idbSaveMockAttempt(att);
    if (pushCloud) await fbSaveMockAttempt(user.uid, att);
    aCount += 1;
  }

  for (const log of dailyLogs) {
    if (!log?.dateKey) continue;
    await idbPutDailyLog(log);
    if (pushCloud) await fbSaveDailyLog(user.uid, log);
    dCount += 1;
  }

  for (const deck of flashcards) {
    if (!deck?.id) continue;
    await idbSaveFlashcardDeck(deck);
    if (pushCloud) await fbSaveFlashcardDeck(user.uid, deck);
    fCount += 1;
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('neetslide-data-updated'));
  }

  return {
    quizzes: qCount,
    mistakes: mCount,
    mockAttempts: aCount,
    dailyLogs: dCount,
    flashcards: fCount,
    pushedToCloud: pushCloud,
  };
}

export interface CloudSyncSummary {
  uploaded: number;
  pulled: number;
  syncedAt: number;
}

/**
 * Full two-way Upload & Pull merge between local IndexedDB and Cloud Firestore (/users/{uid}/...).
 * Guarantees tests/quizzes/progress taken on phone appear on laptop and vice versa.
 */
export async function syncAllDataWithFirestore(user: AuthUser): Promise<CloudSyncSummary> {
  if (user.mode !== 'firebase') {
    throw new Error('Not Signed In');
  }

  const [
    localQuizzes,
    cloudQuizzes,
    localMistakes,
    cloudMistakes,
    localAttempts,
    cloudAttempts,
    localLogs,
    cloudLogs,
    localFlashcards,
    cloudFlashcards,
  ] = await Promise.all([
    idbGetAllFullQuizzes(),
    fbGetAllFullQuizzes(user.uid),
    idbListMistakes().catch(() => []),
    fbListMistakes(user.uid),
    idbListMockAttempts().catch(() => []),
    fbListMockAttempts(user.uid),
    idbListDailyLogs().catch(() => []),
    fbListDailyLogs(user.uid),
    idbListFlashcardDecks().catch(() => []),
    fbListFlashcardDecks(user.uid),
  ]);

  let uploaded = 0;
  let pulled = 0;

  // 1. Quizzes + Progress
  const localQMap = new Map(localQuizzes.map((q) => [q.meta.id, q]));
  const cloudQMap = new Map(cloudQuizzes.map((q) => [q.meta.id, q]));
  const allQuizIds = new Set([...localQMap.keys(), ...cloudQMap.keys()]);

  for (const id of allQuizIds) {
    const l = localQMap.get(id);
    const c = cloudQMap.get(id);

    if (l && !c) {
      await fbSaveQuiz(user.uid, l.meta, l.questions, l.progress);
      uploaded += 1;
    } else if (!l && c) {
      await idbSaveQuiz(c.meta, c.questions, c.progress);
      pulled += 1;
    } else if (l && c) {
      const lTime = l.meta.updatedAt || 0;
      const cTime = c.meta.updatedAt || 0;
      const bestProgress =
        (c.progress?.updatedAt || 0) >= (l.progress?.updatedAt || 0) ? c.progress : l.progress;

      if (lTime > cTime) {
        await fbSaveQuiz(user.uid, l.meta, l.questions, bestProgress);
        await idbSaveProgress(bestProgress, l.meta.stats);
        uploaded += 1;
      } else if (cTime > lTime) {
        await idbSaveQuiz(c.meta, c.questions, bestProgress);
        if ((l.progress?.updatedAt || 0) > (c.progress?.updatedAt || 0)) {
          await fbSaveProgress(user.uid, bestProgress, c.meta.stats);
        }
        pulled += 1;
      } else if ((l.progress?.updatedAt || 0) > (c.progress?.updatedAt || 0)) {
        await fbSaveProgress(user.uid, bestProgress, l.meta.stats);
        uploaded += 1;
      } else if ((c.progress?.updatedAt || 0) > (l.progress?.updatedAt || 0)) {
        await idbSaveProgress(bestProgress, c.meta.stats);
        pulled += 1;
      }
    }
  }

  // 2. Mistakes (newer updatedAt wins)
  const localMMap = new Map(localMistakes.map((m) => [m.id, m]));
  const cloudMMap = new Map(cloudMistakes.map((m) => [m.id, m]));
  for (const id of new Set([...localMMap.keys(), ...cloudMMap.keys()])) {
    const l = localMMap.get(id);
    const c = cloudMMap.get(id);
    if (l && (!c || (l.updatedAt || 0) > (c.updatedAt || 0))) {
      await fbPutMistake(user.uid, l);
      uploaded += 1;
    } else if (c && (!l || (c.updatedAt || 0) > (l.updatedAt || 0))) {
      await idbPutMistake(c);
      pulled += 1;
    }
  }

  // 3. Mock Attempts (union by id — never lose a test taken on phone or laptop!)
  const localAMap = new Map(localAttempts.map((a) => [a.id, a]));
  const cloudAMap = new Map(cloudAttempts.map((a) => [a.id, a]));
  for (const id of new Set([...localAMap.keys(), ...cloudAMap.keys()])) {
    const l = localAMap.get(id);
    const c = cloudAMap.get(id);
    if (l && !c) {
      await fbSaveMockAttempt(user.uid, l);
      uploaded += 1;
    } else if (c && !l) {
      await idbSaveMockAttempt(c);
      pulled += 1;
    }
  }

  // 4. Daily Logs (max counters per dateKey)
  const localDMap = new Map(localLogs.map((d) => [d.dateKey, d]));
  const cloudDMap = new Map(cloudLogs.map((d) => [d.dateKey, d]));
  for (const dateKey of new Set([...localDMap.keys(), ...cloudDMap.keys()])) {
    const l = localDMap.get(dateKey);
    const c = cloudDMap.get(dateKey);
    if (l && !c) {
      await fbSaveDailyLog(user.uid, l);
      uploaded += 1;
    } else if (c && !l) {
      await idbPutDailyLog(c);
      pulled += 1;
    } else if (l && c) {
      const merged: DailyLogRecord = {
        dateKey,
        solved: Math.max(l.solved || 0, c.solved || 0),
        correct: Math.max(l.correct || 0, c.correct || 0),
        wrong: Math.max(l.wrong || 0, c.wrong || 0),
        updatedAt: Math.max(l.updatedAt || 0, c.updatedAt || 0),
      };
      if (merged.solved !== l.solved || merged.correct !== l.correct || merged.wrong !== l.wrong) {
        await idbPutDailyLog(merged);
        pulled += 1;
      }
      if (merged.solved !== c.solved || merged.correct !== c.correct || merged.wrong !== c.wrong) {
        await fbSaveDailyLog(user.uid, merged);
        uploaded += 1;
      }
    }
  }

  // 5. Flashcards (newer updatedAt wins)
  const localFMap = new Map(localFlashcards.map((f) => [f.id, f]));
  const cloudFMap = new Map(cloudFlashcards.map((f) => [f.id, f]));
  for (const id of new Set([...localFMap.keys(), ...cloudFMap.keys()])) {
    const l = localFMap.get(id);
    const c = cloudFMap.get(id);
    if (l && (!c || (l.updatedAt || 0) > (c.updatedAt || 0))) {
      await fbSaveFlashcardDeck(user.uid, l);
      uploaded += 1;
    } else if (c && (!l || (c.updatedAt || 0) > (l.updatedAt || 0))) {
      await idbSaveFlashcardDeck(c);
      pulled += 1;
    }
  }

  if (typeof window !== 'undefined' && (pulled > 0 || uploaded > 0)) {
    window.dispatchEvent(new CustomEvent('neetslide-data-updated'));
  }

  return { uploaded, pulled, syncedAt: Date.now() };
}
