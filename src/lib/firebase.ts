import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  query,
  orderBy,
  Timestamp,
  increment,
  type Firestore,
} from 'firebase/firestore';
import { getActiveFirebaseConfig } from '@/lib/settings';
import type {
  CheatSheetRecord,
  DailyLogRecord,
  FlashcardDeckRecord,
  FullQuizBundle,
  MistakeRecord,
  MockAttemptRecord,
  QuizMeta,
  QuizProgress,
  QuizQuestion,
} from '@/types/quiz';

let cachedApp: FirebaseApp | null = null;
let cachedConfigKey = '';

function hashConfigKey(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) {
    h = (Math.imul(31, h) + key.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(36);
}

function getFirebaseApp(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  const config = getActiveFirebaseConfig();
  if (!config) return null;

  const key = `${config.apiKey}:${config.authDomain}:${config.projectId}:${config.appId}`;
  if (!cachedApp || cachedConfigKey !== key) {
    const appName = `neetslide-studio-${hashConfigKey(key)}`;
    const existing = getApps().find((a) => a.name === appName);
    cachedApp = existing ?? initializeApp(config, appName);
    cachedConfigKey = key;
  }

  return {
    app: cachedApp,
    auth: getAuth(cachedApp),
    db: getFirestore(cachedApp),
  };
}

export function isFirebaseConfigured(): boolean {
  return Boolean(getActiveFirebaseConfig());
}

export function subscribeFirebaseAuth(cb: (user: User | null) => void): () => void {
  const instance = getFirebaseApp();
  if (!instance) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(instance.auth, cb);
}

export async function firebaseSignInWithGoogle(): Promise<User> {
  const instance = getFirebaseApp();
  if (!instance) {
    throw new Error('Firebase is not configured yet. Add your Firebase Web App keys in Settings or .env.local.');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(instance.auth, provider);
  return cred.user;
}

export async function firebaseSignOut(): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) return;
  await fbSignOut(instance.auth);
}

function quizzesCol(db: Firestore, uid: string) {
  return collection(db, 'users', uid, 'quizzes');
}

function questionsCol(db: Firestore, uid: string, quizId: string) {
  return collection(db, 'users', uid, 'quizzes', quizId, 'questions');
}

function progressDoc(db: Firestore, uid: string, quizId: string) {
  return doc(db, 'users', uid, 'progress', quizId);
}

export async function fbListQuizzes(uid: string): Promise<QuizMeta[]> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const q = query(quizzesCol(instance.db, uid), orderBy('updatedAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as QuizMeta), id: d.id }));
}

export async function fbGetFullQuiz(uid: string, quizId: string): Promise<FullQuizBundle | null> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');

  const metaRef = doc(instance.db, 'users', uid, 'quizzes', quizId);
  const metaSnap = await getDoc(metaRef);
  if (!metaSnap.exists()) return null;

  const meta = { ...(metaSnap.data() as QuizMeta), id: metaSnap.id };

  const [qSnap, pSnap] = await Promise.all([
    getDocs(query(questionsCol(instance.db, uid, quizId), orderBy('index', 'asc'))),
    getDoc(progressDoc(instance.db, uid, quizId)),
  ]);

  const questions = qSnap.docs.map((d) => ({ ...(d.data() as QuizQuestion), id: d.id }));
  const progress: QuizProgress = pSnap.exists()
    ? { ...(pSnap.data() as QuizProgress), quizId }
    : {
        quizId,
        answers: {},
        bookmarks: {},
        timeSpentSec: 0,
        lastIndex: 0,
        updatedAt: Date.now(),
      };

  return { meta, questions, progress };
}

export async function fbGetAllFullQuizzes(uid: string): Promise<FullQuizBundle[]> {
  const metas = await fbListQuizzes(uid);
  const bundles = await Promise.all(metas.map((m) => fbGetFullQuiz(uid, m.id)));
  return bundles.filter((b): b is FullQuizBundle => b !== null);
}

/**
 * Saves quiz metadata + questions subcollection in safe Firestore batches (<= 400 ops each).
 * Each question is its own document so 350+ question PDFs with compressed WebP diagrams never hit 1 MB limit.
 */
export async function fbSaveQuiz(
  uid: string,
  meta: QuizMeta,
  questions: QuizQuestion[],
  progress?: QuizProgress,
): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');

  const metaRef = doc(instance.db, 'users', uid, 'quizzes', meta.id);
  await setDoc(metaRef, meta, { merge: true });

  // Clean out any removed question docs only if overwriting an existing quiz
  const existingQSnap = await getDocs(questionsCol(instance.db, uid, meta.id));
  const incomingIds = new Set(questions.map((q) => q.id));
  const staleDocs = existingQSnap.docs.filter((d) => !incomingIds.has(d.id));

  const BATCH_LIMIT = 400;
  let batch = writeBatch(instance.db);
  let opCount = 0;

  for (const stale of staleDocs) {
    batch.delete(stale.ref);
    opCount += 1;
    if (opCount >= BATCH_LIMIT) {
      await batch.commit();
      batch = writeBatch(instance.db);
      opCount = 0;
    }
  }

  for (const q of questions) {
    const qRef = doc(instance.db, 'users', uid, 'quizzes', meta.id, 'questions', q.id);
    // Strip undefined fields for Firestore strict serialization
    const payload = JSON.parse(JSON.stringify(q)) as QuizQuestion;
    batch.set(qRef, payload);
    opCount += 1;
    if (opCount >= BATCH_LIMIT) {
      await batch.commit();
      batch = writeBatch(instance.db);
      opCount = 0;
    }
  }

  if (opCount > 0) {
    await batch.commit();
  }

  if (progress) {
    await setDoc(progressDoc(instance.db, uid, meta.id), progress);
  }
}

export async function fbSaveProgress(
  uid: string,
  progress: QuizProgress,
  metaStats?: QuizMeta['stats'],
): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');

  await setDoc(progressDoc(instance.db, uid, progress.quizId), progress);
  if (metaStats) {
    const metaRef = doc(instance.db, 'users', uid, 'quizzes', progress.quizId);
    await setDoc(metaRef, { stats: metaStats, updatedAt: Date.now() }, { merge: true });
  }
}

export async function fbDeleteQuiz(uid: string, quizId: string): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');

  const qSnap = await getDocs(questionsCol(instance.db, uid, quizId));
  let batch = writeBatch(instance.db);
  let count = 0;
  for (const d of qSnap.docs) {
    batch.delete(d.ref);
    count += 1;
    if (count >= 400) {
      await batch.commit();
      batch = writeBatch(instance.db);
      count = 0;
    }
  }
  if (count > 0) await batch.commit();

  await deleteDoc(progressDoc(instance.db, uid, quizId));
  await deleteDoc(doc(instance.db, 'users', uid, 'quizzes', quizId));
}

// ============================================================
// v2.0 Firestore Collections (already covered by users/{userId}/{document=**})
// ============================================================

function toMillis(val: unknown, fallback = Date.now()): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return fallback;
}

export async function fbUpdateQuestionPatch(
  uid: string,
  quizId: string,
  qId: string,
  patch: Partial<QuizQuestion>,
): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const qRef = doc(instance.db, 'users', uid, 'quizzes', quizId, 'questions', qId);
  const clean = JSON.parse(JSON.stringify(patch)) as Partial<QuizQuestion>;
  await setDoc(qRef, clean, { merge: true });
}

export async function fbListMistakes(uid: string): Promise<MistakeRecord[]> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const snap = await getDocs(collection(instance.db, 'users', uid, 'mistakes'));
  return snap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        quizId: data.quizId,
        qId: data.qId,
        subject: data.subject,
        topic: data.topic || 'General',
        year: data.year || undefined,
        wrongCount: Number(data.wrongCount ?? 1),
        consecutiveCorrect: Number(data.consecutiveCorrect ?? 0),
        mistakeTag: data.mistakeTag ?? null,
        nextReviewAt: toMillis(data.nextReviewAt),
        mastered: Boolean(data.mastered),
        updatedAt: toMillis(data.updatedAt),
      } as MistakeRecord;
    })
    .sort((a, b) => a.nextReviewAt - b.nextReviewAt);
}

export async function fbGetMistake(uid: string, id: string): Promise<MistakeRecord | null> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const snap = await getDoc(doc(instance.db, 'users', uid, 'mistakes', id));
  if (!snap.exists()) return null;
  const data = snap.data();
  return {
    id: snap.id,
    quizId: data.quizId,
    qId: data.qId,
    subject: data.subject,
    topic: data.topic || 'General',
    year: data.year || undefined,
    wrongCount: Number(data.wrongCount ?? 1),
    consecutiveCorrect: Number(data.consecutiveCorrect ?? 0),
    mistakeTag: data.mistakeTag ?? null,
    nextReviewAt: toMillis(data.nextReviewAt),
    mastered: Boolean(data.mastered),
    updatedAt: toMillis(data.updatedAt),
  };
}

export async function fbPutMistake(uid: string, record: MistakeRecord): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const ref = doc(instance.db, 'users', uid, 'mistakes', record.id);
  const payload: Record<string, unknown> = {
    quizId: record.quizId,
    qId: record.qId,
    subject: record.subject,
    topic: record.topic,
    wrongCount: record.wrongCount,
    consecutiveCorrect: record.consecutiveCorrect,
    mistakeTag: record.mistakeTag,
    nextReviewAt: Timestamp.fromMillis(record.nextReviewAt),
    mastered: record.mastered,
    updatedAt: Timestamp.fromMillis(record.updatedAt),
  };
  if (record.year) payload.year = record.year;
  await setDoc(ref, payload, { merge: true });
}

export async function fbDeleteMistake(uid: string, id: string): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  await deleteDoc(doc(instance.db, 'users', uid, 'mistakes', id));
}

export async function fbListMockAttempts(uid: string): Promise<MockAttemptRecord[]> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const q = query(collection(instance.db, 'users', uid, 'mockAttempts'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => {
    const data = d.data() as MockAttemptRecord;
    return {
      ...data,
      id: d.id,
      createdAt: toMillis(data.createdAt),
    };
  });
}

export async function fbSaveMockAttempt(uid: string, attempt: MockAttemptRecord): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const clean = JSON.parse(JSON.stringify(attempt)) as MockAttemptRecord;
  await setDoc(doc(instance.db, 'users', uid, 'mockAttempts', attempt.id), clean);
}

export async function fbListDailyLogs(uid: string): Promise<DailyLogRecord[]> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const snap = await getDocs(collection(instance.db, 'users', uid, 'dailyLogs'));
  return snap.docs
    .map((d) => {
      const data = d.data();
      return {
        dateKey: d.id,
        solved: Number(data.solved ?? 0),
        correct: Number(data.correct ?? 0),
        wrong: Number(data.wrong ?? 0),
        updatedAt: toMillis(data.updatedAt),
      } as DailyLogRecord;
    })
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

export async function fbIncrementDailyLog(
  uid: string,
  dateKey: string,
  isCorrect: boolean,
): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const ref = doc(instance.db, 'users', uid, 'dailyLogs', dateKey);
  await setDoc(
    ref,
    {
      solved: increment(1),
      correct: increment(isCorrect ? 1 : 0),
      wrong: increment(isCorrect ? 0 : 1),
      updatedAt: Date.now(),
    },
    { merge: true },
  );
}

export async function fbSaveDailyLog(uid: string, record: DailyLogRecord): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const ref = doc(instance.db, 'users', uid, 'dailyLogs', record.dateKey);
  await setDoc(
    ref,
    {
      solved: record.solved,
      correct: record.correct,
      wrong: record.wrong,
      updatedAt: record.updatedAt || Date.now(),
    },
    { merge: true },
  );
}

// ============================================================
// v2.5 Firestore Caching: Flashcards & Cheat Sheets
// ============================================================

export async function fbListFlashcardDecks(uid: string): Promise<FlashcardDeckRecord[]> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const snap = await getDocs(collection(instance.db, 'users', uid, 'flashcards'));
  return snap.docs
    .map((d) => ({ ...(d.data() as FlashcardDeckRecord), id: d.id }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function fbGetFlashcardDeck(
  uid: string,
  deckId: string,
): Promise<FlashcardDeckRecord | null> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const snap = await getDoc(doc(instance.db, 'users', uid, 'flashcards', deckId));
  if (!snap.exists()) return null;
  return { ...(snap.data() as FlashcardDeckRecord), id: snap.id };
}

export async function fbSaveFlashcardDeck(
  uid: string,
  deck: FlashcardDeckRecord,
): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const clean = JSON.parse(JSON.stringify(deck)) as FlashcardDeckRecord;
  await setDoc(doc(instance.db, 'users', uid, 'flashcards', deck.id), clean);
}

export async function fbGetCheatSheet(
  uid: string,
  quizId: string,
): Promise<CheatSheetRecord | null> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const snap = await getDoc(doc(instance.db, 'users', uid, 'cheatsheets', quizId));
  if (!snap.exists()) return null;
  return { ...(snap.data() as CheatSheetRecord), quizId: snap.id };
}

export async function fbSaveCheatSheet(
  uid: string,
  sheet: CheatSheetRecord,
): Promise<void> {
  const instance = getFirebaseApp();
  if (!instance) throw new Error('Firebase not configured');
  const clean = JSON.parse(JSON.stringify(sheet)) as CheatSheetRecord;
  await setDoc(doc(instance.db, 'users', uid, 'cheatsheets', sheet.quizId), clean);
}

