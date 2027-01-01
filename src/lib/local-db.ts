import type {
  DraftQuizPayload,
  FullQuizBundle,
  QuizMeta,
  QuizProgress,
  QuizQuestion,
} from '@/types/quiz';

const DB_NAME = 'neetslide_studio_db_v1';
const DB_VERSION = 1;

const STORE_QUIZZES = 'quizzes';
const STORE_QUESTIONS = 'questions';
const STORE_PROGRESS = 'progress';
const STORE_DRAFT_PAGES = 'draft_pages';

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

  // Remove old questions for this quiz first so edits/deletions stay clean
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

export async function idbSaveProgress(progress: QuizProgress, metaStats?: QuizMeta['stats']): Promise<void> {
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

// Keep unused type export meaningful for callers
export type { DraftQuizPayload };
