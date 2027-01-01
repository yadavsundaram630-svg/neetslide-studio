import { GoogleGenAI, Type } from '@google/genai';
import {
  getGeminiModelCandidates,
  isModelNotFoundError,
} from '@/lib/gemini-models';
import type { OptionNumber, QuizQuestion, Subject } from '@/types/quiz';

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
  apiKey: string;
  model?: string;
  subject: Subject;
  pages: ParsedPagePayload[];
  answerKeyHint?: string;
  onModelFallback?: (failedModel: string, nextModel: string) => void;
}): Promise<QuizQuestion[]> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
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

  const { response } = await generateContentWithModelFallback(ai, {
    preferredModel: params.model,
    contents: [{ role: 'user', parts }],
    config: {
      responseMimeType: 'application/json',
      responseSchema: NEET_PARSE_RESPONSE_SCHEMA,
      temperature: 0.15,
    },
    onModelFallback: params.onModelFallback,
  });

  const text = response.text || '{}';
  const parsed = JSON.parse(text) as { questions?: RawGeminiQuestion[] };
  return normalizeGeminiQuestions(parsed.questions ?? [], params.pages[0]?.pageNumber ?? 1);
}

async function parseBatchViaServerApi(params: {
  apiKey?: string;
  model?: string;
  subject: Subject;
  pages: ParsedPagePayload[];
  answerKeyHint?: string;
}): Promise<QuizQuestion[]> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.apiKey) {
    headers['x-gemini-api-key'] = params.apiKey;
  }
  if (params.model) {
    headers['x-gemini-model'] = params.model;
  }

  const res = await fetch('/api/parse-pdf', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      subject: params.subject,
      pages: params.pages,
      answerKeyHint: params.answerKeyHint,
      model: params.model,
    }),
  });

  if (res.status === 405) {
    // Static hosting (GitHub Pages / Netlify static) has no /api POST route
    throw Object.assign(new Error('STATIC_NO_API'), { code: 'STATIC_NO_API' });
  }

  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    let errMsg = `HTTP ${res.status}`;
    let hasJsonError = false;
    if (contentType.includes('application/json')) {
      try {
        const json = await res.json();
        if (json?.error) {
          errMsg = json.error;
          hasJsonError = true;
        }
      } catch {
        // ignore json parse error
      }
    }
    if (res.status === 404 && !hasJsonError) {
      // Missing /api/parse-pdf route on static hosting (HTML 404)
      throw Object.assign(new Error('STATIC_NO_API'), { code: 'STATIC_NO_API' });
    }
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  const data = (await res.json()) as { questions?: RawGeminiQuestion[] };
  return normalizeGeminiQuestions(data.questions ?? [], params.pages[0]?.pageNumber ?? 1);
}

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; message?: string };
  if (e.status === 429) return true;
  const msg = (e.message || '').toLowerCase();
  return msg.includes('429') || msg.includes('rate limit') || msg.includes('resource_exhausted') || msg.includes('quota');
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parses a batch of 3–4 PDF page images with automatic exponential backoff on 429 rate limits
 * and automatic fallback across Gemini models on 404 model-not-found errors.
 * Uses server `/api/parse-pdf` when available, seamlessly falling back to direct browser @google/genai
 * on static hosts (GitHub Pages / Netlify).
 */
export async function parsePdfBatchWithRetry(params: {
  apiKey?: string;
  model?: string;
  subject: Subject;
  pages: ParsedPagePayload[];
  answerKeyHint?: string;
  onRetryWait?: (attempt: number, waitSec: number) => void;
  onModelFallback?: (failedModel: string, nextModel: string) => void;
}): Promise<QuizQuestion[]> {
  const isStaticBuild = Boolean(process.env.NEXT_PUBLIC_BASE_PATH !== undefined && typeof window !== 'undefined' && window.location.hostname.endsWith('github.io'));
  const maxAttempts = 4;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (isStaticBuild && params.apiKey) {
        return await parseBatchDirectBrowser({
          apiKey: params.apiKey,
          model: params.model,
          subject: params.subject,
          pages: params.pages,
          answerKeyHint: params.answerKeyHint,
          onModelFallback: params.onModelFallback,
        });
      }

      try {
        return await parseBatchViaServerApi(params);
      } catch (innerErr: unknown) {
        const code = (innerErr as { code?: string })?.code;
        if (code === 'STATIC_NO_API') {
          if (!params.apiKey) {
            throw new Error(
              'Add your free Google AI Studio Gemini API Key in Settings to parse PDFs directly in the browser.',
            );
          }
          return await parseBatchDirectBrowser({
            apiKey: params.apiKey,
            model: params.model,
            subject: params.subject,
            pages: params.pages,
            answerKeyHint: params.answerKeyHint,
            onModelFallback: params.onModelFallback,
          });
        }
        throw innerErr;
      }
    } catch (err) {
      if (isRateLimitError(err) && attempt < maxAttempts) {
        const waitSec = Math.min(24, 3 * 2 ** (attempt - 1));
        params.onRetryWait?.(attempt, waitSec);
        await sleep(waitSec * 1000);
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
}): Promise<HinglishTutorResult> {
  const isStaticBuild = Boolean(
    process.env.NEXT_PUBLIC_BASE_PATH !== undefined &&
      typeof window !== 'undefined' &&
      window.location.hostname.endsWith('github.io'),
  );

  const callDirect = async (): Promise<HinglishTutorResult> => {
    if (!params.apiKey) {
      throw new Error(
        'Add your free Google AI Studio Gemini API Key in Settings to use the Hinglish AI Tutor.',
      );
    }
    const ai = new GoogleGenAI({ apiKey: params.apiKey });
    const prompt = buildHinglishPrompt(params.payload);
    const { response, modelUsed } = await generateContentWithModelFallback(ai, {
      preferredModel: params.model,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: HINGLISH_RESPONSE_SCHEMA,
        temperature: 0.35,
      },
    });
    const parsed = JSON.parse(response.text || '{}') as {
      hinglishExplanation?: string;
      memoryTrick?: string;
    };
    return {
      hinglishExplanation: (parsed.hinglishExplanation || '').trim(),
      memoryTrick: (parsed.memoryTrick || '').trim(),
      modelUsed,
    };
  };

  if (isStaticBuild && params.apiKey) {
    return callDirect();
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.apiKey) headers['x-gemini-api-key'] = params.apiKey;
  if (params.model) headers['x-gemini-model'] = params.model;

  const res = await fetch('/api/explain-hinglish', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...params.payload, model: params.model }),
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

