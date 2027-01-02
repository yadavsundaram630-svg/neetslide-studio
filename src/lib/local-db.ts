import type {
  CheatSheetRecord,
  DailyLogRecord,
  DraftQuizPayload,
  FlashcardDeckRecord,
  FullQuizBundle,
  MistakeRecord,
  MockAttemptRecord,
  MockDeckPayload,
  QuizMeta,
  QuizProgress,
  QuizQuestion,
  UploadResumeDraft,
} from '@/types/quiz';

const DB_NAME = 'neetslide_studio_db_v1';
const DB_VERSION = 3;

const STORE_QUIZZES = 'quizzes';
const STORE_QUESTIONS = 'questions';
const STORE_PROGRESS = 'progress';
const STORE_DRAFT_PAGES = 'draft_pages';
// v2 stores
const STORE_MISTAKES = 'mistakes';
const STORE_MOCK_ATTEMPTS = 'mock_attempts';
const STORE_DAILY_LOGS = 'daily_logs';
const STORE_UPLOAD_RESUMES = 'upload_resumes';
const STORE_MOCK_DECKS = 'mock_decks';
// v2.5 stores
const STORE_FLASHCARDS = 'flashcards';
const STORE_CHEATSHEETS = 'cheatsheets';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_QUIZZES)) {
        db.createObjectStore(STORE_QUIZZES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_QUESTIONS)) {
        const qStore = db.createObjectStore(STORE_QUESTIONS, { keyPath: 'key' });
        qStore.createIndex('by_quiz', 'quizId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) {
        db.createObjectStore(STORE_PROGRESS, { keyPath: 'quizId' });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFT_PAGES)) {
        db.createObjectStore(STORE_DRAFT_PAGES, { keyPath: 'quizId' });
      }
      if (!db.objectStoreNames.contains(STORE_MISTAKES)) {
        db.createObjectStore(STORE_MISTAKES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MOCK_ATTEMPTS)) {
        db.createObjectStore(STORE_MOCK_ATTEMPTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DAILY_LOGS)) {
        db.createObjectStore(STORE_DAILY_LOGS, { keyPath: 'dateKey' });
      }
      if (!db.objectStoreNames.contains(STORE_UPLOAD_RESUMES)) {
        db.createObjectStore(STORE_UPLOAD_RESUMES, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_MOCK_DECKS)) {
        db.createObjectStore(STORE_MOCK_DECKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FLASHCARDS)) {
        db.createObjectStore(STORE_FLASHCARDS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CHEATSHEETS)) {
        db.createObjectStore(STORE_CHEATSHEETS, { keyPath: 'quizId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function reqPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function idbListQuizzes(): Promise<QuizMeta[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_QUIZZES, 'readonly');
  const items = await reqPromise(tx.objectStore(STORE_QUIZZES).getAll());
  return (items as QuizMeta[]).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function idbGetQuizMeta(quizId: string): Promise<QuizMeta | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_QUIZZES, 'readonly');
  const item = await reqPromise(tx.objectStore(STORE_QUIZZES).get(quizId));
  return (item as QuizMeta) ?? null;
}

export async function idbGetQuestions(quizId: string): Promise<QuizQuestion[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_QUESTIONS, 'readonly');
  const idx = tx.objectStore(STORE_QUESTIONS).index('by_quiz');
  const rows = (await reqPromise(idx.getAll(quizId))) as Array<{
    key: string;
    quizId: string;
    data: QuizQuestion;
  }>;
  return rows.map((r) => r.data).sort((a, b) => a.index - b.index);
}

export async function idbUpdateQuestionPatch(
  quizId: string,
  qId: string,
  patch: Partial<QuizQuestion>,
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_QUESTIONS, 'readwrite');
  const store = tx.objectStore(STORE_QUESTIONS);
  const key = `${quizId}::${qId}`;
  const row = (await reqPromise(store.get(key))) as
    | { key: string; quizId: string; data: QuizQuestion }
    | undefined;
  if (row) {
    store.put({ ...row, data: { ...row.data, ...patch } });
  }
  await txDone(tx);
}

export async function idbGetProgress(quizId: string): Promise<QuizProgress> {
  const db = await openDB();
  const tx = db.transaction(STORE_PROGRESS, 'readonly');
  const item = await reqPromise(tx.objectStore(STORE_PROGRESS).get(quizId));
  if (item) return item as QuizProgress;
  return {
    quizId,
    answers: {},
    bookmarks: {},
    timeSpentSec: 0,
    lastIndex: 0,
    updatedAt: Date.now(),
  };
}

export async function idbSaveQuiz(
  meta: QuizMeta,
  questions: QuizQuestion[],
  progress?: QuizProgress,
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_QUIZZES, STORE_QUESTIONS, STORE_PROGRESS], 'readwrite');
  const quizStore = tx.objectStore(STORE_QUIZZES);
  const qStore = tx.objectStore(STORE_QUESTIONS);
  const pStore = tx.objectStore(STORE_PROGRESS);

  quizStore.put(meta);

  const idx = qStore.index('by_quiz');
  const existingKeys = (await reqPromise(idx.getAllKeys(meta.id))) as IDBValidKey[];
  for (const key of existingKeys) {
    qStore.delete(key);
  }

  for (const q of questions) {
    qStore.put({
      key: `${meta.id}::${q.id}`,
      quizId: meta.id,
      data: q,
    });
  }

  if (progress) {
    pStore.put(progress);
  } else {
    const existing = await reqPromise(pStore.get(meta.id));
    if (!existing) {
      pStore.put({
        quizId: meta.id,
        answers: {},
        bookmarks: {},
        timeSpentSec: 0,
        lastIndex: 0,
        updatedAt: Date.now(),
      });
    }
  }

  await txDone(tx);
}

export async function idbSaveProgress(
  progress: QuizProgress,
  metaStats?: QuizMeta['stats'],
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORE_PROGRESS, STORE_QUIZZES], 'readwrite');
  tx.objectStore(STORE_PROGRESS).put(progress);

  if (metaStats) {
    const qStore = tx.objectStore(STORE_QUIZZES);
    const meta = (await reqPromise(qStore.get(progress.quizId))) as QuizMeta | undefined;
    if (meta) {
      meta.stats = metaStats;
      meta.updatedAt = Date.now();
      qStore.put(meta);
    }
  }

  await txDone(tx);
}

export async function idbDeleteQuiz(quizId: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(
    [STORE_QUIZZES, STORE_QUESTIONS, STORE_PROGRESS, STORE_DRAFT_PAGES],
    'readwrite',
  );
  tx.objectStore(STORE_QUIZZES).delete(quizId);
  tx.objectStore(STORE_PROGRESS).delete(quizId);
  tx.objectStore(STORE_DRAFT_PAGES).delete(quizId);

  const qStore = tx.objectStore(STORE_QUESTIONS);
  const idx = qStore.index('by_quiz');
  const keys = (await reqPromise(idx.getAllKeys(quizId))) as IDBValidKey[];
  for (const key of keys) {
    qStore.delete(key);
  }

  await txDone(tx);
}

export async function idbSaveDraftPages(
  quizId: string,
  pages: Record<number, string>,
): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_DRAFT_PAGES, 'readwrite');
  tx.objectStore(STORE_DRAFT_PAGES).put({ quizId, pages, updatedAt: Date.now() });
  await txDone(tx);
}

export async function idbGetDraftPages(quizId: string): Promise<Record<number, string> | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_DRAFT_PAGES, 'readonly');
  const row = (await reqPromise(tx.objectStore(STORE_DRAFT_PAGES).get(quizId))) as
    | { quizId: string; pages: Record<number, string> }
    | undefined;
  return row?.pages ?? null;
}

export async function idbGetFullQuiz(quizId: string): Promise<FullQuizBundle | null> {
  const meta = await idbGetQuizMeta(quizId);
  if (!meta) return null;
  const [questions, progress] = await Promise.all([
    idbGetQuestions(quizId),
    idbGetProgress(quizId),
  ]);
  return { meta, questions, progress };
}

export async function idbGetAllFullQuizzes(): Promise<FullQuizBundle[]> {
  const metas = await idbListQuizzes();
  const bundles = await Promise.all(metas.map((m) => idbGetFullQuiz(m.id)));
  return bundles.filter((b): b is FullQuizBundle => b !== null);
}

// ============================================================
// v2.0 IndexedDB Stores: Mistakes, Mock Attempts, Daily Logs, Resumes, Mock Decks
// ============================================================

export async function idbListMistakes(): Promise<MistakeRecord[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_MISTAKES, 'readonly');
  const items = await reqPromise(tx.objectStore(STORE_MISTAKES).getAll());
  return (items as MistakeRecord[]).sort((a, b) => a.nextReviewAt - b.nextReviewAt);
}

export async function idbGetMistake(id: string): Promise<MistakeRecord | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_MISTAKES, 'readonly');
  const item = await reqPromise(tx.objectStore(STORE_MISTAKES).get(id));
  return (item as MistakeRecord) ?? null;
}

export async function idbPutMistake(record: MistakeRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_MISTAKES, 'readwrite');
  tx.objectStore(STORE_MISTAKES).put(record);
  await txDone(tx);
}

export async function idbDeleteMistake(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_MISTAKES, 'readwrite');
  tx.objectStore(STORE_MISTAKES).delete(id);
  await txDone(tx);
}

export async function idbListMockAttempts(): Promise<MockAttemptRecord[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_MOCK_ATTEMPTS, 'readonly');
  const items = await reqPromise(tx.objectStore(STORE_MOCK_ATTEMPTS).getAll());
  return (items as MockAttemptRecord[]).sort((a, b) => b.createdAt - a.createdAt);
}

export async function idbSaveMockAttempt(attempt: MockAttemptRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_MOCK_ATTEMPTS, 'readwrite');
  tx.objectStore(STORE_MOCK_ATTEMPTS).put(attempt);
  await txDone(tx);
}

export async function idbListDailyLogs(): Promise<DailyLogRecord[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_DAILY_LOGS, 'readonly');
  const items = await reqPromise(tx.objectStore(STORE_DAILY_LOGS).getAll());
  return (items as DailyLogRecord[]).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

export async function idbIncrementDailyLog(dateKey: string, isCorrect: boolean): Promise<DailyLogRecord> {
  const db = await openDB();
  const tx = db.transaction(STORE_DAILY_LOGS, 'readwrite');
  const store = tx.objectStore(STORE_DAILY_LOGS);
  const existing = (await reqPromise(store.get(dateKey))) as DailyLogRecord | undefined;
  const next: DailyLogRecord = {
    dateKey,
    solved: (existing?.solved ?? 0) + 1,
    correct: (existing?.correct ?? 0) + (isCorrect ? 1 : 0),
    wrong: (existing?.wrong ?? 0) + (isCorrect ? 0 : 1),
    updatedAt: Date.now(),
  };
  store.put(next);
  await txDone(tx);
  return next;
}

export async function idbPutDailyLog(record: DailyLogRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_DAILY_LOGS, 'readwrite');
  tx.objectStore(STORE_DAILY_LOGS).put(record);
  await txDone(tx);
}

export async function idbSaveUploadResume(draft: UploadResumeDraft): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_UPLOAD_RESUMES, 'readwrite');
  tx.objectStore(STORE_UPLOAD_RESUMES).put(draft);
  await txDone(tx);
}

export async function idbGetLatestUploadResume(): Promise<UploadResumeDraft | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_UPLOAD_RESUMES, 'readonly');
  const items = (await reqPromise(tx.objectStore(STORE_UPLOAD_RESUMES).getAll())) as UploadResumeDraft[];
  if (!items.length) return null;
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return items[0];
}

export async function idbGetUploadResume(key: string): Promise<UploadResumeDraft | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_UPLOAD_RESUMES, 'readonly');
  const item = await reqPromise(tx.objectStore(STORE_UPLOAD_RESUMES).get(key));
  return (item as UploadResumeDraft) ?? null;
}

export async function idbDeleteUploadResume(key: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_UPLOAD_RESUMES, 'readwrite');
  tx.objectStore(STORE_UPLOAD_RESUMES).delete(key);
  await txDone(tx);
}

export async function idbSaveMockDeck(deck: MockDeckPayload): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_MOCK_DECKS, 'readwrite');
  tx.objectStore(STORE_MOCK_DECKS).put(deck);
  await txDone(tx);
}

export async function idbGetMockDeck(id: string): Promise<MockDeckPayload | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_MOCK_DECKS, 'readonly');
  const item = await reqPromise(tx.objectStore(STORE_MOCK_DECKS).get(id));
  return (item as MockDeckPayload) ?? null;
}

// ============================================================
// v2.5 Flashcards & Cheat Sheets
// ============================================================

export async function idbListFlashcardDecks(): Promise<FlashcardDeckRecord[]> {
  const db = await openDB();
  const tx = db.transaction(STORE_FLASHCARDS, 'readonly');
  const items = await reqPromise(tx.objectStore(STORE_FLASHCARDS).getAll());
  return (items as FlashcardDeckRecord[]).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function idbGetFlashcardDeck(id: string): Promise<FlashcardDeckRecord | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_FLASHCARDS, 'readonly');
  const item = await reqPromise(tx.objectStore(STORE_FLASHCARDS).get(id));
  return (item as FlashcardDeckRecord) ?? null;
}

export async function idbSaveFlashcardDeck(deck: FlashcardDeckRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_FLASHCARDS, 'readwrite');
  tx.objectStore(STORE_FLASHCARDS).put(deck);
  await txDone(tx);
}

export async function idbGetCheatSheet(quizId: string): Promise<CheatSheetRecord | null> {
  const db = await openDB();
  const tx = db.transaction(STORE_CHEATSHEETS, 'readonly');
  const item = await reqPromise(tx.objectStore(STORE_CHEATSHEETS).get(quizId));
  return (item as CheatSheetRecord) ?? null;
}

export async function idbSaveCheatSheet(sheet: CheatSheetRecord): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORE_CHEATSHEETS, 'readwrite');
  tx.objectStore(STORE_CHEATSHEETS).put(sheet);
  await txDone(tx);
}

export type { DraftQuizPayload };
