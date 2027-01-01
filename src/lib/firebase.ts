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
  type Firestore,
} from 'firebase/firestore';
import { getActiveFirebaseConfig } from '@/lib/settings';
import type {
  FullQuizBundle,
  QuizMeta,
  QuizProgress,
  QuizQuestion,
} from '@/types/quiz';

let cachedApp: FirebaseApp | null = null;
let cachedConfigKey = '';

function getFirebaseApp(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  const config = getActiveFirebaseConfig();
  if (!config) return null;

  const key = `${config.apiKey}:${config.projectId}:${config.appId}`;
  if (!cachedApp || cachedConfigKey !== key) {
    const existing = getApps().find((a) => a.name === 'neetslide-studio');
    cachedApp = existing ?? initializeApp(config, 'neetslide-studio');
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
