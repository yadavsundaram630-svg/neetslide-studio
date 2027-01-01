import {
  idbDeleteQuiz,
  idbGetAllFullQuizzes,
  idbGetFullQuiz,
  idbListQuizzes,
  idbSaveProgress,
  idbSaveQuiz,
  idbSaveDraftPages,
  idbGetDraftPages,
} from '@/lib/local-db';
import {
  fbDeleteQuiz,
  fbGetAllFullQuizzes,
  fbGetFullQuiz,
  fbListQuizzes,
  fbSaveProgress,
  fbSaveQuiz,
} from '@/lib/firebase';
import type {
  AuthUser,
  FullQuizBundle,
  GlobalStats,
  OptionNumber,
  QuizMeta,
  QuizProgress,
  QuizQuestion,
  QuizStats,
} from '@/types/quiz';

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

export { idbSaveDraftPages as saveDraftPages, idbGetDraftPages as getDraftPages };
