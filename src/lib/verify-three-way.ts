import { Type } from '@google/genai';
import { buildAiHeaders, isStaticGithubPages } from '@/lib/aiClient';
import { routeAiJson, type AiKeyPool, type AiRouteMeta } from '@/lib/aiRouter';
import type { OptionNumber, QuizQuestion, Subject } from '@/types/quiz';

export interface SectionedKeyEntry {
  section: string;
  qNum: number;
  answer: OptionNumber;
}

const LETTER_MAP: Record<string, OptionNumber> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
};

function normSection(s?: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Check 1 helper: Parses answer keys preserving optional exercise/section headers
 * (e.g. "Exercise 1\n1-2, 2-4\nSection B\n1.A 2.C").
 */
export function parseSectionedAnswerKey(raw: string): {
  bySectionAndNum: Map<string, OptionNumber>;
  byUniqueNum: Map<number, OptionNumber>;
  ambiguousNums: Set<number>;
} {
  const bySectionAndNum = new Map<string, OptionNumber>();
  const numCounts = new Map<number, number>();
  const numLatest = new Map<number, OptionNumber>();

  const lines = (raw || '').replace(/\r/g, '\n').split('\n');
  let currentSection = '';
  const pairRegex = /(?:Q\s*)?(\d{1,4})\s*(?:[-–—.:=)]\s*|\s+)\(?\s*([1-4A-Da-d])\s*\)?(?=$|[\s,;|])/g;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Detect section header lines like "Exercise 1", "Section A", "PYQ Drill", "Part-II"
    if (
      /^(exercise|section|part|level|module|pyq|topic|set|drill|assignment)\b/i.test(trimmed) &&
      trimmed.length < 48 &&
      !/^\d+\s*[-.:)=]\s*[1-4a-d]/i.test(trimmed)
    ) {
      currentSection = normSection(trimmed);
      continue;
    }

    pairRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pairRegex.exec(trimmed)) !== null) {
      const qNum = Number.parseInt(m[1], 10);
      const ans = LETTER_MAP[m[2].toUpperCase()];
      if (!Number.isFinite(qNum) || qNum <= 0 || !ans) continue;

      if (currentSection) {
        bySectionAndNum.set(`${currentSection}::${qNum}`, ans);
      }
      numCounts.set(qNum, (numCounts.get(qNum) ?? 0) + 1);
      numLatest.set(qNum, ans);
    }
  }

  const byUniqueNum = new Map<number, OptionNumber>();
  const ambiguousNums = new Set<number>();
  for (const [qNum, count] of numCounts.entries()) {
    if (count === 1) {
      byUniqueNum.set(qNum, numLatest.get(qNum)!);
    } else {
      ambiguousNums.add(qNum);
    }
  }

  return { bySectionAndNum, byUniqueNum, ambiguousNums };
}

/**
 * Matches a question's answer key strictly by explicit (exercise/section, qNum),
 * falling back to unique qNum only when unambiguous (never sequential array index!).
 */
export function resolveAlignedKey(
  q: { exercise?: string; qNum: number },
  parsed: ReturnType<typeof parseSectionedAnswerKey>,
): { matched: boolean; answer?: OptionNumber; reason?: string } {
  const sec = normSection(q.exercise);
  if (sec && parsed.bySectionAndNum.has(`${sec}::${q.qNum}`)) {
    return { matched: true, answer: parsed.bySectionAndNum.get(`${sec}::${q.qNum}`) };
  }
  if (parsed.byUniqueNum.has(q.qNum)) {
    return { matched: true, answer: parsed.byUniqueNum.get(q.qNum) };
  }
  if (parsed.ambiguousNums.has(q.qNum)) {
    return {
      matched: false,
      reason: `Ambiguous Q${q.qNum} appears in multiple answer-key sections — verify section match.`,
    };
  }
  return { matched: false };
}

/**
 * Check 2: Option & schema integrity check.
 */
export function checkQuestionSchemaIntegrity(q: QuizQuestion): {
  ok: boolean;
  reason?: string;
} {
  if (!q.question || !q.question.trim()) {
    return { ok: false, reason: 'Question stem is empty.' };
  }
  if (!Array.isArray(q.options) || q.options.length !== 4) {
    return { ok: false, reason: 'Expected exactly 4 options.' };
  }
  const normalizedOpts = q.options.map((o) => (o || '').trim().toLowerCase());
  if (normalizedOpts.some((o) => o.length === 0)) {
    return { ok: false, reason: 'One or more options are empty.' };
  }
  if (new Set(normalizedOpts).size !== 4) {
    return { ok: false, reason: 'Duplicate option text detected.' };
  }
  if (![1, 2, 3, 4].includes(q.answer)) {
    return { ok: false, reason: 'Answer key must be an integer between 1 and 4.' };
  }
  return { ok: true };
}

export interface VerifyItemInput {
  id: string;
  qNum: number;
  question: string;
  options: [string, string, string, string];
  pdfKey: OptionNumber;
}

export interface VerifyItemResult {
  id: string;
  agrees: boolean;
  aiSuggestedKey: OptionNumber;
  reason: string;
}

export const VERIFY_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          agrees: { type: Type.BOOLEAN },
          aiSuggestedKey: { type: Type.INTEGER },
          reason: { type: Type.STRING },
        },
        required: ['id', 'agrees', 'aiSuggestedKey', 'reason'],
      },
    },
  },
  required: ['results'],
};

export function buildVerifyPrompt(subject: Subject, items: VerifyItemInput[]): string {
  return `You are a strict NEET (${subject}) NCERT fact-checker verifying extracted MCQs against their PDF Answer Key to catch key shifts or typos.

For EACH item below, independently determine the correct option (1, 2, 3, or 4) using standard NCERT ${subject}, then compare it to "pdfKey".
- If "pdfKey" is factually correct -> set agrees: true, aiSuggestedKey: pdfKey, reason: "Matches NCERT".
- If "pdfKey" appears shifted, wrong, or contradictory -> set agrees: false, aiSuggestedKey: <correct 1..4>, reason: "<brief 1-sentence NCERT explanation>".

Items:
${JSON.stringify(items)}

Return ONLY valid JSON conforming to the schema.`;
}

async function runCheck3Batch(params: {
  subject: Subject;
  items: VerifyItemInput[];
  pool: AiKeyPool;
}): Promise<{ results: VerifyItemResult[]; aiMeta?: AiRouteMeta }> {
  const hasAnyKey = Boolean(
    params.pool.geminiKey1 ||
      params.pool.geminiKey2 ||
      params.pool.groqKey ||
      params.pool.openrouterKey,
  );

  const callDirect = async () => {
    const prompt = buildVerifyPrompt(params.subject, params.items);
    const { data, meta } = await routeAiJson<{ results?: VerifyItemResult[] }>({
      task: 'text',
      pool: params.pool,
      prompt,
      responseSchema: VERIFY_RESPONSE_SCHEMA,
      temperature: 0.1,
      timeoutMs: 11000,
    });
    return { results: Array.isArray(data.results) ? data.results : [], aiMeta: meta };
  };

  if (isStaticGithubPages() && hasAnyKey) {
    return callDirect();
  }

  const res = await fetch('/api/verify-questions', {
    method: 'POST',
    headers: buildAiHeaders(params.pool),
    body: JSON.stringify({
      subject: params.subject,
      items: params.items,
      model: params.pool.preferredGeminiModel,
    }),
  });

  if (res.status === 405) return callDirect();
  if (!res.ok) {
    const ct = res.headers.get('content-type') || '';
    if (res.status === 404 && !ct.includes('application/json')) return callDirect();
    throw new Error(`Verification HTTP ${res.status}`);
  }
  return (await res.json()) as { results: VerifyItemResult[]; aiMeta?: AiRouteMeta };
}

/**
 * Runs the full 3-Way Verification Check on extracted MCQs:
 * 1) Strict (Section, Q#) key alignment
 * 2) Option & schema integrity (non-empty stem, 4 distinct options, valid 1..4 key)
 * 3) Batched NCERT AI cross-check (NEVER silently overwrites PDF key!)
 */
export async function runThreeWayVerification(params: {
  questions: QuizQuestion[];
  subject: Subject;
  pool: AiKeyPool;
  rawAnswerKeyText?: string;
  onProgress?: (msg: string) => void;
}): Promise<{
  questions: QuizQuestion[];
  verifiedCount: number;
  needsReviewCount: number;
}> {
  const sectioned = parseSectionedAnswerKey(params.rawAnswerKeyText || '');

  // Pass 1 & Check 2
  const stage1: QuizQuestion[] = params.questions.map((q) => {
    const aligned = params.rawAnswerKeyText?.trim()
      ? resolveAlignedKey(q, sectioned)
      : { matched: false };

    const pdfKey: OptionNumber = aligned.matched && aligned.answer ? aligned.answer : q.answer;
    const withPdfKey: QuizQuestion = { ...q, answer: pdfKey, pdfKey };
    const schema = checkQuestionSchemaIntegrity(withPdfKey);

    if (aligned.reason) {
      return {
        ...withPdfKey,
        verificationStatus: 'needs_review',
        mismatchReason: aligned.reason,
      };
    }

    if (!schema.ok) {
      return {
        ...withPdfKey,
        verificationStatus: 'needs_review',
        mismatchReason: schema.reason,
      };
    }

    return withPdfKey;
  });

  // Pass 3: Batched NCERT AI cross-check for schema-valid items
  const checkable = stage1.filter((q) => q.verificationStatus !== 'needs_review');
  const aiResultMap = new Map<string, VerifyItemResult>();
  const BATCH = 10;

  try {
    for (let i = 0; i < checkable.length; i += BATCH) {
      const slice = checkable.slice(i, i + BATCH);
      params.onProgress?.(
        `3/3 NCERT cross-check: Q${slice[0].qNum}–Q${slice[slice.length - 1].qNum}...`,
      );
      const { results } = await runCheck3Batch({
        subject: params.subject,
        items: slice.map((q) => ({
          id: q.id,
          qNum: q.qNum,
          question: q.question,
          options: q.options,
          pdfKey: (q.pdfKey ?? q.answer) as OptionNumber,
        })),
        pool: params.pool,
      });
      for (const r of results) {
        if (r?.id) aiResultMap.set(r.id, r);
      }
    }
  } catch {
    // Graceful degradation: if AI busy during cross-check, do not block import
  }

  let verifiedCount = 0;
  let needsReviewCount = 0;

  const finalQuestions: QuizQuestion[] = stage1.map((q) => {
    if (q.verificationStatus === 'needs_review') {
      needsReviewCount += 1;
      return q;
    }

    const aiRes = aiResultMap.get(q.id);
    if (!aiRes) {
      // Schema & alignment passed; AI cross-check unavailable -> mark needs_review softly or verified?
      // Be honest: if AI check ran and returned nothing, flag needs_review so badge reflects true 3/3!
      needsReviewCount += 1;
      return {
        ...q,
        verificationStatus: 'needs_review',
        mismatchReason: 'NCERT AI cross-check skipped (server busy). Please spot-check key.',
      };
    }

    const validAiKey = ([1, 2, 3, 4].includes(aiRes.aiSuggestedKey)
      ? aiRes.aiSuggestedKey
      : q.pdfKey ?? q.answer) as OptionNumber;

    if (aiRes.agrees && validAiKey === (q.pdfKey ?? q.answer)) {
      verifiedCount += 1;
      return {
        ...q,
        verificationStatus: 'verified',
        pdfKey: q.pdfKey ?? q.answer,
        aiSuggestedKey: validAiKey,
        mismatchReason: undefined,
      };
    }

    // Conflict: NEVER silently overwrite PDF key!
    needsReviewCount += 1;
    return {
      ...q,
      verificationStatus: 'needs_review',
      pdfKey: q.pdfKey ?? q.answer,
      aiSuggestedKey: validAiKey,
      mismatchReason: aiRes.reason || `AI suggests Option (${validAiKey}) instead of PDF key (${q.pdfKey ?? q.answer}).`,
    };
  });

  return { questions: finalQuestions, verifiedCount, needsReviewCount };
}
