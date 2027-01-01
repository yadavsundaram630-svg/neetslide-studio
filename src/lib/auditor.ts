import type { AuditedQuestion, QuestionIssue, QuizQuestion } from '@/types/quiz';

const DIAGRAM_REGEX =
  /\b(fig(?:ure)?\.?|diagram|graph|adjacent\s+fig|circuit\s+shown|in\s+the\s+figure|following\s+structure|structure\s+below|pedigree|labeled\s+as|labelled\s+as|shown\s+in\s+the\s+(?:fig|diagram|graph|image|picture)|diagram\s+below|graph\s+below|figure\s+below)\b/i;

function normalizeExplanation(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').replace(/[^a-z0-9 ]/g, '').trim();
}

export function detectDiagramMention(question: string): boolean {
  const withoutStatementIntro = question.replace(/given\s+below\s+are\s+(?:two|three|the\s+following)\s+statements?/gi, '');
  return DIAGRAM_REGEX.test(withoutStatementIntro);
}

/**
 * Automated Zero-Error Sanity Auditor:
 * Checks every parsed question before saving to Firebase / Local Studio.
 */
export function auditQuestions(questions: QuizQuestion[]): {
  audited: AuditedQuestion[];
  totalIssues: number;
  flaggedCount: number;
  missingNumbers: number[];
} {
  const explanationCounts = new Map<string, number>();
  for (const q of questions) {
    const norm = normalizeExplanation(q.explanation || '');
    if (norm.length >= 16) {
      explanationCounts.set(norm, (explanationCounts.get(norm) ?? 0) + 1);
    }
  }

  const presentNums = new Set(questions.map((q) => q.qNum).filter((n) => n > 0));
  const sortedNums = Array.from(presentNums).sort((a, b) => a - b);
  const missingNumbers: number[] = [];
  if (sortedNums.length > 1) {
    const start = sortedNums[0];
    const end = sortedNums[sortedNums.length - 1];
    // Only flag gaps when sequence looks sane (avoid huge gaps if user selected partial pages)
    if (end - start <= Math.max(questions.length * 2, 400)) {
      for (let n = start; n <= end; n++) {
        if (!presentNums.has(n)) missingNumbers.push(n);
      }
    }
  }

  let totalIssues = 0;
  let flaggedCount = 0;

  const audited: AuditedQuestion[] = questions.map((q, idx) => {
    const issues: QuestionIssue[] = [];

    // 1. Missing or non-sequential number check
    if (!Number.isFinite(q.qNum) || q.qNum <= 0) {
      issues.push({
        kind: 'missing_number',
        label: 'Missing question number',
        severity: 'error',
      });
    } else if (idx > 0 && questions[idx - 1].qNum > 0 && q.qNum > questions[idx - 1].qNum + 1) {
      issues.push({
        kind: 'missing_number',
        label: `Gap after Q${questions[idx - 1].qNum} (jumped to Q${q.qNum})`,
        severity: 'warning',
      });
    }

    // 2. Options check (must have 4 non-empty options)
    const validOptions =
      Array.isArray(q.options) &&
      q.options.length === 4 &&
      q.options.every((opt) => typeof opt === 'string' && opt.trim().length > 0);
    if (!validOptions) {
      issues.push({
        kind: 'invalid_options',
        label: 'Incomplete or missing 4 options',
        severity: 'error',
      });
    }

    // 3. Answer key validity (1..4)
    if (![1, 2, 3, 4].includes(q.answer)) {
      issues.push({
        kind: 'invalid_answer',
        label: 'Invalid answer key (must be 1–4)',
        severity: 'error',
      });
    }

    // 4. Empty or duplicate explanation
    const normExp = normalizeExplanation(q.explanation || '');
    if (!normExp || normExp.length < 12) {
      issues.push({
        kind: 'empty_explanation',
        label: 'Empty or too-short NCERT explanation',
        severity: 'warning',
      });
    } else if ((explanationCounts.get(normExp) ?? 0) > 1) {
      issues.push({
        kind: 'duplicate_explanation',
        label: 'Duplicate explanation shared with another Q',
        severity: 'warning',
      });
    }

    // 5. Missing diagram attachment
    if ((q.hasDiagram || detectDiagramMention(q.question)) && !q.imageDataUri) {
      issues.push({
        kind: 'missing_diagram',
        label: 'Diagram mentioned — crop & attach image',
        severity: 'warning',
      });
    }

    if (issues.length > 0) {
      flaggedCount += 1;
      totalIssues += issues.length;
    }

    return { question: q, issues };
  });

  return { audited, totalIssues, flaggedCount, missingNumbers };
}
