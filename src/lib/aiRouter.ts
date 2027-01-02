import { GoogleGenAI } from '@google/genai';
import { safeParseJson } from '@/lib/safeJson';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_FALLBACK_MODELS,
  normalizeGeminiModel,
} from '@/lib/gemini-models';

export type AiProviderId = 'gemini' | 'groq' | 'openrouter';

export type AiTaskKind = 'vision' | 'text';

export interface AiKeyPool {
  geminiKey1?: string;
  geminiKey2?: string;
  groqKey?: string;
  openrouterKey?: string;
  preferredGeminiModel?: string;
}

export interface AiRouteMeta {
  usedProvider: AiProviderId;
  usedSlotIndex: 1 | 2 | 3 | 4;
  usedLabel: string;
  modelUsed: string;
  failoversCount: number;
}

export interface AiRouteResult<T> {
  data: T;
  meta: AiRouteMeta;
}

export interface AiVisionPart {
  text?: string;
  inlineData?: { mimeType: string; data: string };
}

interface SlotDef {
  slotIndex: 1 | 2 | 3 | 4;
  provider: AiProviderId;
  label: string;
  apiKey: string;
  supportsVision: boolean;
}

const COOLDOWN_MS = 60 * 1000;
const ATTEMPT_TIMEOUT_MS = 8500;

export const GROQ_DEFAULT_MODEL = 'llama-3.3-70b-versatile';
export const OPENROUTER_DEFAULT_MODELS = [
  'meta-llama/llama-3.3-70b-instruct:free',
  'google/gemma-3-27b-it:free',
];

// In-memory 60s cooldown registry per slot fingerprint
const cooldownUntil = new Map<string, number>();

function slotCacheKey(slot: SlotDef): string {
  const tail = slot.apiKey.slice(-6);
  return `${slot.slotIndex}:${slot.provider}:${tail}`;
}

function isOnCooldown(slot: SlotDef): boolean {
  const until = cooldownUntil.get(slotCacheKey(slot)) ?? 0;
  return Date.now() < until;
}

function markCooldown(slot: SlotDef, durationMs = COOLDOWN_MS): void {
  cooldownUntil.set(slotCacheKey(slot), Date.now() + durationMs);
}

export function clearSlotCooldown(slotIndex: number): void {
  for (const key of cooldownUntil.keys()) {
    if (key.startsWith(`${slotIndex}:`)) {
      cooldownUntil.delete(key);
    }
  }
}

function resolveEnvPool(override?: AiKeyPool): AiKeyPool {
  const hasProcessEnv = typeof process !== 'undefined' && process.env;
  return {
    geminiKey1:
      override?.geminiKey1?.trim() ||
      (hasProcessEnv ? process.env.GEMINI_API_KEY_1?.trim() || process.env.GEMINI_API_KEY?.trim() : undefined),
    geminiKey2:
      override?.geminiKey2?.trim() ||
      (hasProcessEnv ? process.env.GEMINI_API_KEY_2?.trim() : undefined),
    groqKey:
      override?.groqKey?.trim() ||
      (hasProcessEnv ? process.env.GROQ_API_KEY?.trim() : undefined),
    openrouterKey:
      override?.openrouterKey?.trim() ||
      (hasProcessEnv ? process.env.OPENROUTER_API_KEY?.trim() : undefined),
    preferredGeminiModel:
      normalizeGeminiModel(override?.preferredGeminiModel) ||
      (hasProcessEnv ? normalizeGeminiModel(process.env.GEMINI_MODEL) : '') ||
      DEFAULT_GEMINI_MODEL,
  };
}

/** Reads optional custom headers forwarded from Settings Modal */
export function extractKeyPoolFromRequest(req: Request, bodyModel?: string): AiKeyPool {
  return resolveEnvPool({
    geminiKey1:
      req.headers.get('x-gemini-api-key-1')?.trim() ||
      req.headers.get('x-gemini-api-key')?.trim(),
    geminiKey2: req.headers.get('x-gemini-api-key-2')?.trim(),
    groqKey: req.headers.get('x-groq-api-key')?.trim(),
    openrouterKey: req.headers.get('x-openrouter-api-key')?.trim(),
    preferredGeminiModel:
      bodyModel || req.headers.get('x-gemini-model')?.trim(),
  });
}

function buildSlots(pool: AiKeyPool, task: AiTaskKind): SlotDef[] {
  const slots: SlotDef[] = [];
  if (pool.geminiKey1) {
    slots.push({
      slotIndex: 1,
      provider: 'gemini',
      label: 'Gemini Primary',
      apiKey: pool.geminiKey1,
      supportsVision: true,
    });
  }
  if (pool.geminiKey2) {
    slots.push({
      slotIndex: 2,
      provider: 'gemini',
      label: 'Backup Key #2 (Gemini)',
      apiKey: pool.geminiKey2,
      supportsVision: true,
    });
  }
  if (task === 'text' && pool.groqKey) {
    slots.push({
      slotIndex: 3,
      provider: 'groq',
      label: 'Backup Key #3 (Groq)',
      apiKey: pool.groqKey,
      supportsVision: false,
    });
  }
  if (pool.openrouterKey) {
    slots.push({
      slotIndex: 4,
      provider: 'openrouter',
      label: task === 'vision' ? 'Backup Key #4 (OpenRouter Vision)' : 'Backup Key #4 (OpenRouter)',
      apiKey: pool.openrouterKey,
      supportsVision: true,
    });
  }
  return slots;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractHttpStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const e = err as { status?: number; code?: number | string; message?: string };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.code === 'number') return e.code;
  const m = (e.message || '').match(/\b(401|403|404|408|429|500|502|503|504)\b/);
  return m ? Number(m[1]) : undefined;
}

function isTransientBusyError(err: unknown): boolean {
  const status = extractHttpStatus(err);
  if (status && [408, 429, 500, 502, 503, 504].includes(status)) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('timeout') ||
    msg.includes('abort') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('fetch failed') ||
    msg.includes('network')
  );
}

function isModelUnavailableOrNotFoundError(err: unknown): boolean {
  const status = extractHttpStatus(err);
  if (status === 404 || status === 429 || status === 503 || status === 500 || status === 502 || status === 504) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('not found') ||
    msg.includes('no longer available') ||
    msg.includes('not supported') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded') ||
    msg.includes('resource_exhausted') ||
    msg.includes('rate limit') ||
    msg.includes('quota')
  );
}

function isRetryableFailoverError(err: unknown): boolean {
  const status = extractHttpStatus(err);
  if (status && [401, 403, 404, 408, 429, 500, 502, 503, 504].includes(status)) return true;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    isTransientBusyError(err) ||
    msg.includes('no longer available') ||
    msg.includes('not found') ||
    msg.includes('api key not valid') ||
    msg.includes('invalid api key')
  );
}

/** Extracts compact diagnostic line like "Last error: 503 on gemini-3.5-flash-lite". */
export function extractAiErrorDiagnostic(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const e = err as { diagnostic?: string; lastStatus?: number | string; lastModel?: string; status?: number };
  if (e.diagnostic) return e.diagnostic;
  const status = e.lastStatus ?? e.status ?? extractHttpStatus(err);
  if (status && e.lastModel) {
    return `Last error: ${status} on ${e.lastModel}`;
  }
  if (status) return `Last error: HTTP ${status}`;
  if (e.lastModel) return `Last error on ${e.lastModel}`;
  return '';
}

/**
 * Strips raw JSON API errors like {"error":{"code":503,...}} into crisp user-friendly messages.
 */
export function formatFriendlyAiError(
  err: unknown,
  options?: { hinglish?: boolean },
): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();
  const status = extractHttpStatus(err);

  if (
    status === 503 ||
    status === 429 ||
    status === 504 ||
    status === 408 ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit')
  ) {
    return options?.hinglish
      ? 'AI server abhi thoda busy hai (high demand). 5 second baad Retry dabao.'
      : 'AI server is temporarily busy (high demand). Please wait a few seconds and retry.';
  }

  if (status === 401 || status === 403 || lower.includes('api key not valid') || lower.includes('invalid api key')) {
    return 'API key invalid or unauthorized. Please check your keys in Studio Settings.';
  }

  // Never dump raw JSON blobs to the UI
  if (raw.trim().startsWith('{') || raw.includes('"error":')) {
    return options?.hinglish
      ? 'AI server abhi thoda busy hai (high demand). 5 second baad Retry dabao.'
      : 'AI request could not be completed right now. Please try again shortly.';
  }

  return raw || 'AI request failed. Please try again.';
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs = ATTEMPT_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error(`AI request timed out after ${timeoutMs}ms`), { status: 504 }));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function callGeminiSlot(params: {
  apiKey: string;
  preferredModel?: string;
  parts: AiVisionPart[];
  responseSchema?: Record<string, unknown>;
  temperature: number;
  timeoutMs: number;
  backoffOnBusy?: boolean;
}): Promise<{ text: string; modelUsed: string }> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  // Preferred model first, then full fallback chain
  const candidates = Array.from(
    new Set(
      [
        normalizeGeminiModel(params.preferredModel) || DEFAULT_GEMINI_MODEL,
        ...GEMINI_FALLBACK_MODELS,
      ].filter(Boolean),
    ),
  );

  let lastErr: unknown;
  let lastModel = candidates[0] || DEFAULT_GEMINI_MODEL;
  let lastStatus: number | string | undefined;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    lastModel = model;

    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: [{ role: 'user', parts: params.parts }],
          config: {
            responseMimeType: 'application/json',
            ...(params.responseSchema ? { responseSchema: params.responseSchema } : {}),
            temperature: params.temperature,
          },
        }),
        params.timeoutMs,
      );
      return { text: response.text || '{}', modelUsed: model };
    } catch (err) {
      const status = extractHttpStatus(err);
      lastStatus = status ?? (String(err).toLowerCase().includes('unavailable') ? 'UNAVAILABLE' : undefined);
      const annotated = Object.assign(
        err instanceof Error ? err : new Error(String(err)),
        {
          status: status ?? (err as { status?: number })?.status,
          lastModel,
          lastStatus,
          diagnostic: `Last error: ${lastStatus ?? 'ERR'} on ${lastModel}`,
        },
      );
      lastErr = annotated;

      // Invalid key: stop trying other models on this key, let router advance to next valid key
      if (status === 401 || status === 403) {
        throw annotated;
      }
      // On 503/429/UNAVAILABLE/404, immediately try the next Gemini model in chain
      if (isModelUnavailableOrNotFoundError(err) && i < candidates.length - 1) {
        continue;
      }
      throw annotated;
    }
  }
  throw lastErr ?? Object.assign(new Error('Gemini request failed'), { lastModel, lastStatus });
}

async function callOpenAiCompatibleSlot(params: {
  endpoint: string;
  apiKey: string;
  models: string[];
  prompt: string;
  parts?: AiVisionPart[];
  temperature: number;
  timeoutMs: number;
  extraHeaders?: Record<string, string>;
}): Promise<{ text: string; modelUsed: string }> {
  let lastErr: unknown;
  const hasImages = Boolean(params.parts?.some((p) => p.inlineData));
  const userContent = hasImages
    ? (params.parts ?? []).map((p) =>
        p.inlineData
          ? {
              type: 'image_url',
              image_url: { url: `data:${p.inlineData.mimeType};base64,${p.inlineData.data}` },
            }
          : { type: 'text', text: p.text || '' },
      )
    : params.prompt;

  for (let i = 0; i < params.models.length; i++) {
    const model = params.models[i];
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);

    try {
      const res = await fetch(params.endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.apiKey}`,
          ...(params.extraHeaders ?? {}),
        },
        body: JSON.stringify({
          model,
          temperature: params.temperature,
          ...(hasImages ? {} : { response_format: { type: 'json_object' } }),
          messages: [
            {
              role: 'system',
              content:
                'Return ONLY a single valid JSON object. Escape all LaTeX backslashes properly for JSON (e.g. "\\\\frac{1}{2}"). Do not wrap output in markdown fences.',
            },
            { role: 'user', content: userContent },
          ],
        }),
      });

      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        const err = Object.assign(
          new Error(`Provider HTTP ${res.status}: ${bodyText.slice(0, 220)}`),
          { status: res.status },
        );
        if (res.status === 404 && i < params.models.length - 1) {
          lastErr = err;
          continue;
        }
        throw err;
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = json.choices?.[0]?.message?.content || '{}';
      return { text: content, modelUsed: model };
    } catch (err) {
      lastErr = err;
      if (i < params.models.length - 1 && extractHttpStatus(err) === 404) {
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr ?? new Error('OpenAI-compatible provider failed');
}

/**
 * Executes a Vision/PDF or Text JSON task across the 4-slot multi-provider pool:
 * - Vision: Slot 1 (Gemini Primary) -> Slot 2 (Gemini Backup)
 * - Text: Slot 1 -> Slot 2 -> Slot 3 (Groq) -> Slot 4 (OpenRouter)
 * Includes:
 * - 8.5s per-attempt timeout (Vercel 10s serverless guard)
 * - 60s in-memory cooldown on 429/503/404/401/403/timeout
 * - 1 silent retry when JSON parsing fails (using safeJson LaTeX sanitizer)
 */
export async function routeAiJson<T>(params: {
  task: AiTaskKind;
  pool: AiKeyPool;
  parts?: AiVisionPart[];
  prompt: string;
  responseSchema?: Record<string, unknown>;
  temperature?: number;
  timeoutMs?: number;
}): Promise<AiRouteResult<T>> {
  const pool = resolveEnvPool(params.pool);
  const allSlots = buildSlots(pool, params.task);

  if (allSlots.length === 0) {
    throw Object.assign(
      new Error(
        params.task === 'vision'
          ? 'Missing Gemini API Key. Add GEMINI_API_KEY_1 in .env.local or paste your free Google AI Studio key in Settings.'
          : 'No AI API keys configured. Add at least one free key (Gemini, Groq, or OpenRouter) in Settings or .env.local.',
      ),
      { status: 400 },
    );
  }

  // Prefer non-cooled-down slots first, keep cooled-down slots as last resort so user isn't stuck
  const healthy = allSlots.filter((s) => !isOnCooldown(s));
  const cooled = allSlots.filter((s) => isOnCooldown(s));
  const ordered = [...healthy, ...cooled];

  const temperature = params.temperature ?? 0.2;
  const timeoutMs = params.timeoutMs ?? ATTEMPT_TIMEOUT_MS;
  const geminiParts: AiVisionPart[] = params.parts?.length
    ? params.parts
    : [{ text: params.prompt }];

  let failoversCount = 0;
  let lastError: unknown;

  for (let i = 0; i < ordered.length; i++) {
    const slot = ordered[i];
    // Up to 2 tries per slot ONLY if JSON parsing fails (silent JSON repair retry)
    for (let jsonTry = 0; jsonTry < 2; jsonTry++) {
      try {
        let raw: { text: string; modelUsed: string };

        if (slot.provider === 'gemini') {
          raw = await callGeminiSlot({
            apiKey: slot.apiKey,
            preferredModel: pool.preferredGeminiModel,
            parts: geminiParts,
            responseSchema: params.responseSchema,
            temperature,
            timeoutMs,
            backoffOnBusy: params.task === 'text',
          });
        } else if (slot.provider === 'groq') {
          raw = await callOpenAiCompatibleSlot({
            endpoint: 'https://api.groq.com/openai/v1/chat/completions',
            apiKey: slot.apiKey,
            models: [GROQ_DEFAULT_MODEL],
            prompt: params.prompt,
            temperature,
            timeoutMs,
          });
        } else {
          raw = await callOpenAiCompatibleSlot({
            endpoint: 'https://openrouter.ai/api/v1/chat/completions',
            apiKey: slot.apiKey,
            models:
              params.task === 'vision'
                ? ['google/gemma-3-27b-it:free']
                : OPENROUTER_DEFAULT_MODELS,
            prompt: params.prompt,
            parts: params.task === 'vision' ? geminiParts : undefined,
            temperature,
            timeoutMs,
            extraHeaders: {
              'HTTP-Referer': 'https://yadavsundaram630-svg.github.io/neetslide-studio/',
              'X-Title': 'NEETSlide Studio',
            },
          });
        }

        try {
          const parsed = safeParseJson<T>(raw.text);
          return {
            data: parsed,
            meta: {
              usedProvider: slot.provider,
              usedSlotIndex: slot.slotIndex,
              usedLabel: slot.label,
              modelUsed: raw.modelUsed,
              failoversCount,
            },
          };
        } catch (jsonErr) {
          lastError = jsonErr;
          if (jsonTry === 0) {
            // Silent single retry on malformed JSON
            continue;
          }
          throw jsonErr;
        }
      } catch (err) {
        const status = extractHttpStatus(err);
        const prevStatus = extractHttpStatus(lastError);
        const isBackupAuthFailure =
          failoversCount > 0 && (status === 401 || status === 403) && Boolean(prevStatus && prevStatus !== 401 && prevStatus !== 403);
        if (!isBackupAuthFailure) {
          lastError = err;
        }
        if (isRetryableFailoverError(err)) {
          markCooldown(slot);
          failoversCount += 1;
          break; // Jump immediately to next healthy slot
        }
        // Non-retryable client error
        if (i < ordered.length - 1) {
          failoversCount += 1;
          break;
        }
        throw lastError;
      }
    }
  }

  throw lastError ?? new Error('All configured AI API keys failed.');
}

export interface KeyTestResult {
  slotIndex: 1 | 2 | 3 | 4;
  label: string;
  provider: AiProviderId;
  configured: boolean;
  status: 'ready' | 'rate_limited' | 'invalid' | 'unconfigured';
  message: string;
}

/** Pings every configured slot to report Green (Ready) / Amber (Rate Limited) / Red (Invalid). */
export async function testAllAiKeys(poolInput: AiKeyPool): Promise<KeyTestResult[]> {
  const pool = resolveEnvPool(poolInput);
  const defs: Array<{ slotIndex: 1 | 2 | 3 | 4; label: string; provider: AiProviderId; key?: string }> = [
    { slotIndex: 1, label: 'Gemini Primary', provider: 'gemini', key: pool.geminiKey1 },
    { slotIndex: 2, label: 'Gemini Backup #2', provider: 'gemini', key: pool.geminiKey2 },
    { slotIndex: 3, label: 'Groq Fast Backup', provider: 'groq', key: pool.groqKey },
    { slotIndex: 4, label: 'OpenRouter Free', provider: 'openrouter', key: pool.openrouterKey },
  ];

  return Promise.all(
    defs.map(async (d): Promise<KeyTestResult> => {
      if (!d.key) {
        return {
          slotIndex: d.slotIndex,
          label: d.label,
          provider: d.provider,
          configured: false,
          status: 'unconfigured',
          message: 'Not set',
        };
      }

      try {
        if (d.provider === 'gemini') {
          const res = await callGeminiSlot({
            apiKey: d.key,
            preferredModel: pool.preferredGeminiModel,
            parts: [{ text: 'Respond with JSON: {"ok":true}' }],
            temperature: 0,
            timeoutMs: 7000,
          });
          clearSlotCooldown(d.slotIndex);
          return {
            slotIndex: d.slotIndex,
            label: d.label,
            provider: d.provider,
            configured: true,
            status: 'ready',
            message: `Ready (${res.modelUsed})`,
          };
        }

        const endpoint =
          d.provider === 'groq'
            ? 'https://api.groq.com/openai/v1/chat/completions'
            : 'https://openrouter.ai/api/v1/chat/completions';
        const models = d.provider === 'groq' ? [GROQ_DEFAULT_MODEL] : OPENROUTER_DEFAULT_MODELS;
        const res = await callOpenAiCompatibleSlot({
          endpoint,
          apiKey: d.key,
          models,
          prompt: 'Return JSON {"ok":true}',
          temperature: 0,
          timeoutMs: 7000,
          extraHeaders:
            d.provider === 'openrouter'
              ? {
                  'HTTP-Referer': 'https://yadavsundaram630-svg.github.io/neetslide-studio/',
                  'X-Title': 'NEETSlide Studio',
                }
              : undefined,
        });
        clearSlotCooldown(d.slotIndex);
        return {
          slotIndex: d.slotIndex,
          label: d.label,
          provider: d.provider,
          configured: true,
          status: 'ready',
          message: `Ready (${res.modelUsed})`,
        };
      } catch (err) {
        const status = extractHttpStatus(err);
        const msg = err instanceof Error ? err.message : 'Request failed';
        if (status === 429 || status === 503 || /quota|rate|limit/i.test(msg)) {
          return {
            slotIndex: d.slotIndex,
            label: d.label,
            provider: d.provider,
            configured: true,
            status: 'rate_limited',
            message: 'Rate limited',
          };
        }
        return {
          slotIndex: d.slotIndex,
          label: d.label,
          provider: d.provider,
          configured: true,
          status: 'invalid',
          message: msg.slice(0, 72),
        };
      }
    }),
  );
}
