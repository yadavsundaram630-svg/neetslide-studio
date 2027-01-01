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
  /** v2 optional cached AI Hinglish explanation & NEET memory trick */
  hinglishExplanation?: string;
  memoryTrick?: string;
  /** v3 optional 3-way verification fields (backward compatible) */
  verificationStatus?: 'verified' | 'needs_review';
  pdfKey?: OptionNumber;
  aiSuggestedKey?: OptionNumber;
  mismatchReason?: string;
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
  /** v2 optional Exam Mode & Mark-for-Review fields */
  markedForReview?: Record<string, boolean>;
  examMode?: boolean;
  submittedAt?: number;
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
  geminiApiKey2?: string;
  groqApiKey?: string;
  openrouterApiKey?: string;
  geminiModel?: string;
  firebaseConfig?: FirebaseUserConfig;
  soundEnabled: boolean;
  confettiEnabled: boolean;
  defaultTimerMode: TimerMode;
  /** v2 optional preferences */
  dailyTarget?: number;
  highlightTraps?: boolean;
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

// ============================================================
// v2.0 Upgrade Types (all backward-compatible / optional)
// ============================================================

export type MistakeTag =
  | 'Silly Mistake'
  | 'Forgot NCERT Line'
  | 'Calculation Error'
  | 'Concept Weak';

export const MISTAKE_TAGS: readonly MistakeTag[] = [
  'Silly Mistake',
  'Forgot NCERT Line',
  'Calculation Error',
  'Concept Weak',
];

export interface MistakeRecord {
  /** Document ID: `${quizId}_${qId}` */
  id: string;
  quizId: string;
  qId: string;
  subject: Subject;
  topic: string;
  year?: string;
  wrongCount: number;
  consecutiveCorrect: number;
  mistakeTag: MistakeTag | null;
  /** Epoch milliseconds (stored as Firestore Timestamp or number safely normalized on read) */
  nextReviewAt: number;
  mastered: boolean;
  updatedAt: number;
}

export interface SubjectBreakdownItem {
  subject: Subject;
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  score: number;
}

export interface MockAttemptRecord {
  id: string;
  title: string;
  totalQs: number;
  score: number;
  maxScore: number;
  accuracy: number;
  subjectBreakdown: SubjectBreakdownItem[];
  timeSpentSec: number;
  examMode: boolean;
  createdAt: number;
  /** v3 optional fields for dedicated Test Section & post-submit Review Mode */
  subject?: Subject | 'Mixed';
  deckId?: string;
  answers?: Record<string, OptionNumber>;
}

export interface DailyLogRecord {
  /** YYYY-MM-DD in local timezone */
  dateKey: string;
  solved: number;
  correct: number;
  wrong: number;
  updatedAt: number;
}

export interface UploadResumeDraft {
  /** `${file.name}_${file.size}_${fromPage}_${toPage}` */
  key: string;
  fileName: string;
  fileSize: number;
  title: string;
  subject: Subject;
  fromPage: number;
  toPage: number;
  batchSize: number;
  answerKeyPaste: string;
  completedPages: number[];
  nextPage: number;
  questions: QuizQuestion[];
  renderedPages: Record<number, string>;
  updatedAt: number;
}

export interface TopicHeatmapItem {
  topic: string;
  subject: Subject;
  attempted: number;
  correct: number;
  wrong: number;
  total: number;
  accuracy: number;
}

export interface MockDeckQuestion extends QuizQuestion {
  sourceQuizId: string;
  sourceQuestionId: string;
  sourceSubject: Subject;
}

export interface MockDeckPayload {
  id: string;
  title: string;
  durationMinutes: number;
  examMode: boolean;
  questions: MockDeckQuestion[];
  createdAt: number;
  /** Optional custom mode origin */
  kind?: 'mock' | 'mistakes' | 'topic';
}

// ============================================================
// v2.5 Power Revision Features
// ============================================================

export interface FlashcardItem {
  id: string;
  front: string;
  back: string;
  trick: string;
  topic: string;
  year?: string;
  status?: 'new' | 'got_it' | 'review';
}

export interface FlashcardDeckRecord {
  id: string;
  title: string;
  subject: Subject | 'Mixed';
  cards: FlashcardItem[];
  createdAt: number;
  updatedAt: number;
}

export interface CheatSheetRecord {
  quizId: string;
  title: string;
  subject: Subject;
  scientistsAndYears: Array<{ name: string; contribution: string }>;
  ncertFactsAndExceptions: string[];
  coreFormulas: Array<{ label: string; formula: string; note: string }>;
  topPyqTraps: string[];
  createdAt: number;
}
