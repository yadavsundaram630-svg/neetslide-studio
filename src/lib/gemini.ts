import { GoogleGenAI, Type } from '@google/genai';
import {
  getGeminiModelCandidates,
  isModelNotFoundError,
} from '@/lib/gemini-models';
import { routeAiJson, type AiKeyPool, type AiRouteMeta } from '@/lib/aiRouter';
import { buildAiHeaders, isStaticGithubPages } from '@/lib/aiClient';
import type { OptionNumber, QuizQuestion, Subject } from '@/types/quiz';

export type { AiKeyPool, AiRouteMeta };

export interface ParsedPagePayload {
  pageNumber: number;
  imageDataUrl: string; // data:image/jpeg;base64,...
}

export interface RawGeminiQuestion {
  qNum: number;
  exercise?: string;
  topic: string;
  year?: string;
  code?: string;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
  pageNumber: number;
  hasDiagram: boolean;
}

export const NEET_PARSE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          qNum: { type: Type.INTEGER },
          exercise: { type: Type.STRING },
          topic: { type: Type.STRING },
          year: { type: Type.STRING },
          code: { type: Type.STRING },
          question: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          answer: { type: Type.INTEGER },
          explanation: { type: Type.STRING },
          pageNumber: { type: Type.INTEGER },
          hasDiagram: { type: Type.BOOLEAN },
        },
        required: [
          'qNum',
          'topic',
          'question',
          'options',
          'answer',
          'explanation',
          'pageNumber',
          'hasDiagram',
        ],
      },
    },
  },
  required: ['questions'],
};

export function buildNeetParsePrompt(params: {
  subject: Subject;
  pageNumbers: number[];
  answerKeyHint?: string;
}): string {
  const pagesList = params.pageNumbers.join(', ');
  const keySection = params.answerKeyHint?.trim()
    ? `\nOFFICIAL ANSWER KEY REFERENCE (match strictly by question number when present):\n${params.answerKeyHint.slice(0, 6000)}\n`
    : '';

  return `You are an expert NEET (${params.subject}) coaching PDF parser and NCERT educator.
Extract EVERY multiple-choice question visible on PDF pages [${pagesList}] in exact order. Handle both 1-column and 2-column coaching module layouts (Allen / PW / Aakash / PYQ sheets).

STRICT RULES:
1. Extract exact question number (qNum), exercise/section name (if shown), specific Topic heading, PYQ exam year tag if present (e.g. "NEET 2023", "AIPMT 2015", "NEET 2020 Phase-II"), and question code if shown.
2. Format multi-statement questions cleanly with newlines:
   - Put "Statement I: ..." and "Statement II: ..." on separate lines.
   - Put "Assertion (A): ..." and "Reason (R): ..." on separate lines.
   - For "Match List-I / List-II" tables, write:
     List-I | List-II
     A. item | I. match
     B. item | II. match
     ...
3. Provide exactly 4 clean option strings (no "(1)" or "(a)" prefix inside the option text).
4. Set "answer" strictly to 1, 2, 3, or 4 (matching the official answer key reference when provided, otherwise solve accurately using NCERT ${params.subject}).
5. Set "hasDiagram" to true whenever the question references a figure, diagram, graph, pedigree, circuit, chemical structure, or "given below" visual.
6. Set "pageNumber" to the exact PDF page number (${pagesList}) where the question appears.
7. CRITICAL — EXPLANATION QUALITY: Write a UNIQUE, concise, question-specific NCERT-grounded explanation (2–3 sentences) specifically explaining WHY that exact option is correct (and contrasting distractors when helpful). NEVER repeat a generic chapter summary across multiple questions.
8. MATH & CHEMISTRY FORMULAS: Emit mathematical equations, fractions, exponents, roots, vectors, Greek symbols, and chemical reactions/formulas in clean inline KaTeX LaTeX wrapped in single dollar signs (e.g., $\frac{1}{2}mv^2$, $E = mc^2$, $2\text{H}_2 + \text{O}_2 \rightarrow 2\text{H}_2\text{O}$, $\Delta G = \Delta H - T\Delta S$). Do NOT wrap plain English words or option numbers in $.
${keySection}
Ignore headers, footers, page numbers, watermarks, and answer-key-only grids at the bottom of the page. Return ONLY valid JSON conforming to the schema.`;
}

function splitDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('Invalid base64 image data URL');
  }
  return { mimeType: match[1], data: match[2] };
}

function normalizeGeminiQuestions(rawList: RawGeminiQuestion[], fallbackPage: number): QuizQuestion[] {
  return rawList.map((r, i) => {
    const opts = Array.isArray(r.options) ? r.options.slice(0, 4) : [];
    while (opts.length < 4) opts.push('');
    const ans = [1, 2, 3, 4].includes(r.answer) ? (r.answer as OptionNumber) : 1;
    const qNum = Number.isFinite(r.qNum) && r.qNum > 0 ? Math.round(r.qNum) : i + 1;
    return {
      id: `q-${qNum}-${fallbackPage}-${i}`,
      index: i,
      qNum,
      exercise: r.exercise?.trim() || undefined,
      topic: r.topic?.trim() || 'General',
      year: r.year?.trim() || undefined,
      code: r.code?.trim() || undefined,
      question: (r.question || '').trim(),
      options: [opts[0].trim(), opts[1].trim(), opts[2].trim(), opts[3].trim()],
      answer: ans,
      explanation: (r.explanation || '').trim(),
      pageNumber: Number.isFinite(r.pageNumber) && r.pageNumber > 0 ? r.pageNumber : fallbackPage,
      hasDiagram: Boolean(r.hasDiagram),
    };
  });
}

/**
 * Calls Gemini generateContent with automatic 404 / model-not-found fallback:
 * tries preferredModel first, then gemini-3.5-flash-lite -> gemini-2.5-flash-lite -> gemini-2.0-flash.
 */
export async function generateContentWithModelFallback(
  ai: GoogleGenAI,
  params: {
    preferredModel?: string;
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config: Parameters<GoogleGenAI['models']['generateContent']>[0]['config'];
    onModelFallback?: (failedModel: string, nextModel: string) => void;
  },
) {
  const candidates = getGeminiModelCandidates(params.preferredModel);
  let lastError: unknown;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents: params.contents,
        config: params.config,
      });
      return { response, modelUsed: model };
    } catch (err) {
      lastError = err;
      if (isModelNotFoundError(err) && i < candidates.length - 1) {
        const nextModel = candidates[i + 1];
        params.onModelFallback?.(model, nextModel);
        continue;
      }
      throw err;
    }
  }

  throw lastError ?? new Error('No available Gemini model succeeded.');
}

async function parseBatchDirectBrowser(params: {
  pool: AiKeyPool;
  subject: Subject;
  pages: ParsedPagePayload[];
  answerKeyHint?: string;
}): Promise<{ questions: QuizQuestion[]; aiMeta: AiRouteMeta }> {
  const prompt = buildNeetParsePrompt({
    subject: params.subject,
    pageNumbers: params.pages.map((p) => p.pageNumber),
    answerKeyHint: params.answerKeyHint,
  });

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
    { text: prompt },
  ];

  for (const p of params.pages) {
    const { mimeType, data } = splitDataUrl(p.imageDataUrl);
    parts.push({ text: `--- PDF PAGE ${p.pageNumber} ---` });
    parts.push({ inlineData: { mimeType, data } });
  }

  const { data, meta } = await routeAiJson<{ questions?: RawGeminiQuestion[] }>({
    task: 'vision',
    pool: params.pool,
    prompt,
    parts,
    responseSchema: NEET_PARSE_RESPONSE_SCHEMA,
    temperature: 0.15,
    timeoutMs: 14000,
  });

  return {
    questions: normalizeGeminiQuestions(data.questions ?? [], params.pages[0]?.pageNumber ?? 1),
    aiMeta: meta,
  };
}

async function parseBatchViaServerApi(params: {
  pool: AiKeyPool;
  subject: Subject;
  pages: ParsedPagePayload[];
  answerKeyHint?: string;
}): Promise<{ questions: QuizQuestion[]; aiMeta?: AiRouteMeta }> {
  const res = await fetch('/api/parse-pdf', {
    method: 'POST',
    headers: buildAiHeaders(params.pool),
    body: JSON.stringify({
      subject: params.subject,
      pages: params.pages,
      answerKeyHint: params.answerKeyHint,
      model: params.pool.preferredGeminiModel,
    }),
  });

  if (res.status === 405) {
    throw Object.assign(new Error('STATIC_NO_API'), { code: 'STATIC_NO_API' });
  }

  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    let errMsg = `HTTP ${res.status}`;
    let diagnostic = '';
    let hasJsonError = false;
    if (contentType.includes('application/json')) {
      try {
        const json = await res.json();
        if (json?.error) {
          errMsg = json.error;
          hasJsonError = true;
        }
        if (json?.diagnostic) {
          diagnostic = String(json.diagnostic);
        }
      } catch {
        // ignore json parse error
      }
    }
    if (res.status === 404 && !hasJsonError) {
      throw Object.assign(new Error('STATIC_NO_API'), { code: 'STATIC_NO_API' });
    }
    const err = Object.assign(new Error(errMsg), {
      status: res.status,
      ...(diagnostic ? { diagnostic } : {}),
    });
    throw err;
  }

  const data = (await res.json()) as {
    questions?: RawGeminiQuestion[];
    aiMeta?: AiRouteMeta;
  };
  return {
    questions: normalizeGeminiQuestions(data.questions ?? [], params.pages[0]?.pageNumber ?? 1),
    aiMeta: data.aiMeta,
  };
}

function isRetryableBusyBatchError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; message?: string };
  if (e.status && [408, 429, 500, 502, 503, 504].includes(e.status)) return true;
  const msg = (e.message || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('rate limit') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('busy')
  );
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parses a small 1–2 page PDF batch with multi-model + multi-key failover
 * and exponential backoff (1.5s, 3s, 5s) on 503/429/UNAVAILABLE errors.
 */
export async function parsePdfBatchWithRetry(params: {
  apiKey?: string;
  model?: string;
  pool?: AiKeyPool;
  subject: Subject;
  pages: ParsedPagePayload[];
  answerKeyHint?: string;
  onRetryWait?: (attempt: number, waitSec: number) => void;
  onModelFallback?: (failedModel: string, nextModel: string) => void;
  onAiMeta?: (meta: AiRouteMeta) => void;
}): Promise<QuizQuestion[]> {
  const pool: AiKeyPool = params.pool ?? {
    geminiKey1: params.apiKey,
    preferredGeminiModel: params.model,
  };
  const hasVisionKey = Boolean(pool.geminiKey1 || pool.geminiKey2 || pool.openrouterKey);
  const backoffMsList = [1500, 3000, 5000];
  const maxAttempts = 1 + backoffMsList.length;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (isStaticGithubPages() && hasVisionKey) {
        const res = await parseBatchDirectBrowser({
          pool,
          subject: params.subject,
          pages: params.pages,
          answerKeyHint: params.answerKeyHint,
        });
        params.onAiMeta?.(res.aiMeta);
        return res.questions;
      }

      try {
        const res = await parseBatchViaServerApi({
          pool,
          subject: params.subject,
          pages: params.pages,
          answerKeyHint: params.answerKeyHint,
        });
        if (res.aiMeta) params.onAiMeta?.(res.aiMeta);
        return res.questions;
      } catch (innerErr: unknown) {
        const code = (innerErr as { code?: string })?.code;
        if (code === 'STATIC_NO_API') {
          if (!hasVisionKey) {
            throw new Error(
              'Add at least one free Google AI Studio Gemini API Key in Settings to parse PDFs.',
            );
          }
          const res = await parseBatchDirectBrowser({
            pool,
            subject: params.subject,
            pages: params.pages,
            answerKeyHint: params.answerKeyHint,
          });
          params.onAiMeta?.(res.aiMeta);
          return res.questions;
        }
        throw innerErr;
      }
    } catch (err) {
      if (isRetryableBusyBatchError(err) && attempt < maxAttempts) {
        const waitMs = backoffMsList[attempt - 1];
        params.onRetryWait?.(attempt, Math.round((waitMs / 1000) * 10) / 10);
        await sleep(waitMs);
        continue;
      }
      throw err;
    }
  }

  return [];
}

// ============================================================
// v2.0 Upgrade 3: Slide-Level Hinglish AI Tutor + Memory Trick
// ============================================================

export interface HinglishRequestPayload {
  question: string;
  options: string[];
  correctOption: number;
  existingExplanation: string;
  subject: Subject;
  topic: string;
}

export interface HinglishTutorResult {
  hinglishExplanation: string;
  memoryTrick: string;
  modelUsed?: string;
  aiMeta?: AiRouteMeta;
}

export const HINGLISH_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    hinglishExplanation: { type: Type.STRING },
    memoryTrick: { type: Type.STRING },
  },
  required: ['hinglishExplanation', 'memoryTrick'],
};

export function buildHinglishPrompt(payload: HinglishRequestPayload): string {
  const optionsText = payload.options
    .map((o, i) => `(${i + 1}) ${o}`)
    .join('\n');

  return `You are a friendly, sharp NEET (${payload.subject}) teacher explaining a question to an Indian student in simple **Hinglish** (Roman Hindi mixed naturally with English scientific terms — never Devanagari script).

Topic: ${payload.topic}
Question:
${payload.question}

Options:
${optionsText}

Official Correct Option: (${payload.correctOption})
Existing NCERT Explanation: ${payload.existingExplanation || 'Not provided'}

Return JSON with:
1. "hinglishExplanation": Clear, step-by-step Hinglish explanation (3–5 short sentences) focused specifically on THIS question — why option (${payload.correctOption}) is right and why the tricky distractor(s) are wrong. Use inline $...$ LaTeX only for math/chemistry formulas if needed.
2. "memoryTrick": One crisp, unforgettable 1-line NEET mnemonic, shortcut, or NCERT comparison tip so the student never misses this concept again.`;
}

export async function explainInHinglishWithFallback(params: {
  payload: HinglishRequestPayload;
  apiKey?: string;
  model?: string;
  pool?: AiKeyPool;
}): Promise<HinglishTutorResult> {
  const pool: AiKeyPool = params.pool ?? {
    geminiKey1: params.apiKey,
    preferredGeminiModel: params.model,
  };
  const hasAnyKey = Boolean(
    pool.geminiKey1 || pool.geminiKey2 || pool.groqKey || pool.openrouterKey,
  );

  const callDirect = async (): Promise<HinglishTutorResult> => {
    const prompt = buildHinglishPrompt(params.payload);
    const { data, meta } = await routeAiJson<{
      hinglishExplanation?: string;
      memoryTrick?: string;
    }>({
      task: 'text',
      pool,
      prompt,
      responseSchema: HINGLISH_RESPONSE_SCHEMA,
      temperature: 0.35,
      timeoutMs: 11000,
    });
    return {
      hinglishExplanation: (data.hinglishExplanation || '').trim(),
      memoryTrick: (data.memoryTrick || '').trim(),
      modelUsed: meta.modelUsed,
      aiMeta: meta,
    };
  };

  if (isStaticGithubPages() && hasAnyKey) {
    return callDirect();
  }

  const res = await fetch('/api/explain-hinglish', {
    method: 'POST',
    headers: buildAiHeaders(pool),
    body: JSON.stringify({ ...params.payload, model: pool.preferredGeminiModel }),
  });

  if (res.status === 405) {
    return callDirect();
  }

  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 && !contentType.includes('application/json')) {
      return callDirect();
    }
    let msg = `HTTP ${res.status}`;
    if (contentType.includes('application/json')) {
      try {
        const json = await res.json();
        if (json?.error) msg = json.error;
      } catch {
        // ignore parse error
      }
    }
    throw new Error(msg);
  }

  return (await res.json()) as HinglishTutorResult;
}

