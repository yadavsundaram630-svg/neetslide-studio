export type Subject = 'Biology' | 'Physics' | 'Chemistry';

export type QuizMode = 'structured' | 'omr';

export type OptionNumber = 1 | 2 | 3 | 4;

export interface QuizQuestion {
  id: string;
  index: number;
  qNum: number;
  exercise?: string;
  topic: string;
  year?: string;
  code?: string;
  question: string;
  options: [string, string, string, string];
  answer: OptionNumber;
  explanation: string;
  imageDataUri?: string;
  pageNumber: number;
  hasDiagram: boolean;
}

export interface QuizStats {
  attempted: number;
  correct: number;
  wrong: number;
  score: number;
}

export interface QuizMeta {
  id: string;
  title: string;
  subject: Subject;
  mode: QuizMode;
  totalQuestions: number;
  topics: string[];
  years: string[];
  createdAt: number;
  updatedAt: number;
  stats: QuizStats;
  verified?: boolean;
  /** Optional stored page count for OMR fallback mode */
  pageCount?: number;
}

export interface QuizProgress {
  quizId: string;
  answers: Record<string, OptionNumber>;
  bookmarks: Record<string, boolean>;
  timeSpentSec: number;
  lastIndex: number;
  updatedAt: number;
}

export interface FullQuizBundle {
  meta: QuizMeta;
  questions: QuizQuestion[];
  progress: QuizProgress;
}

export interface FirebaseUserConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

export interface AppSettings {
  geminiApiKey: string;
  geminiModel?: string;
  firebaseConfig?: FirebaseUserConfig;
  soundEnabled: boolean;
  confettiEnabled: boolean;
  defaultTimerMode: TimerMode;
}

export type TimerMode = 'practice' | '45s' | '60s' | 'full';

export type IssueKind =
  | 'missing_number'
  | 'invalid_options'
  | 'invalid_answer'
  | 'empty_explanation'
  | 'duplicate_explanation'
  | 'missing_diagram';

export interface QuestionIssue {
  kind: IssueKind;
  label: string;
  severity: 'error' | 'warning';
}

export interface AuditedQuestion {
  question: QuizQuestion;
  issues: QuestionIssue[];
}

export interface AuthUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  mode: 'firebase' | 'local';
}

export interface GlobalStats {
  quizzesSaved: number;
  questionsSolved: number;
  accuracyPercent: number;
  wrongCount: number;
  bookmarkCount: number;
}

export interface DraftQuizPayload {
  title: string;
  subject: Subject;
  mode: QuizMode;
  questions: QuizQuestion[];
  /** Stored only transiently in memory/IndexedDB for Verification Studio cropping & OMR mode */
  pdfPages?: Record<number, string>;
  createdAt: number;
}
