import {
  buildCheatSheetPrompt,
  buildFlashcardsPrompt,
  CHEATSHEET_RESPONSE_SCHEMA,
  FLASHCARDS_RESPONSE_SCHEMA,
  type CheatSheetData,
  type FlashcardSourceItem,
  type GeneratedFlashcard,
} from '@/lib/aiPrompts';
import {
  routeAiJson,
  testAllAiKeys,
  type AiKeyPool,
  type AiRouteMeta,
  type KeyTestResult,
} from '@/lib/aiRouter';
import type { AppSettings, Subject } from '@/types/quiz';

export function buildKeyPoolFromSettings(settings: AppSettings): AiKeyPool {
  return {
    geminiKey1: settings.geminiApiKey || undefined,
    geminiKey2: settings.geminiApiKey2 || undefined,
    groqKey: settings.groqApiKey || undefined,
    openrouterKey: settings.openrouterApiKey || undefined,
    preferredGeminiModel: settings.geminiModel || undefined,
  };
}

export function buildAiHeaders(pool: AiKeyPool): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (pool.geminiKey1) {
    headers['x-gemini-api-key-1'] = pool.geminiKey1;
    headers['x-gemini-api-key'] = pool.geminiKey1;
  }
  if (pool.geminiKey2) headers['x-gemini-api-key-2'] = pool.geminiKey2;
  if (pool.groqKey) headers['x-groq-api-key'] = pool.groqKey;
  if (pool.openrouterKey) headers['x-openrouter-api-key'] = pool.openrouterKey;
  if (pool.preferredGeminiModel) headers['x-gemini-model'] = pool.preferredGeminiModel;
  return headers;
}

export function isStaticGithubPages(): boolean {
  return Boolean(
    typeof window !== 'undefined' &&
      (window.location.hostname.endsWith('github.io') ||
        window.location.hostname.endsWith('netlify.app')),
  );
}

async function postJsonOrFallback<T>(params: {
  endpoint: string;
  body: Record<string, unknown>;
  pool: AiKeyPool;
  directFallback: () => Promise<T>;
}): Promise<T> {
  const hasAnyKey = Boolean(
    params.pool.geminiKey1 ||
      params.pool.geminiKey2 ||
      params.pool.groqKey ||
      params.pool.openrouterKey,
  );

  if (isStaticGithubPages() && hasAnyKey) {
    return params.directFallback();
  }

  const res = await fetch(params.endpoint, {
    method: 'POST',
    headers: buildAiHeaders(params.pool),
    body: JSON.stringify({ ...params.body, model: params.pool.preferredGeminiModel }),
  });

  if (res.status === 405) {
    return params.directFallback();
  }

  if (!res.ok) {
    const ct = res.headers.get('content-type') || '';
    if (res.status === 404 && !ct.includes('application/json')) {
      return params.directFallback();
    }
    let msg = `HTTP ${res.status}`;
    if (ct.includes('application/json')) {
      try {
        const j = await res.json();
        if (j?.error) msg = j.error;
      } catch {
        // ignore
      }
    }
    throw new Error(msg);
  }

  return (await res.json()) as T;
}

export async function generateFlashcardsWithFallback(params: {
  title: string;
  subject?: Subject | 'Mixed';
  items: FlashcardSourceItem[];
  pool: AiKeyPool;
}): Promise<{ cards: GeneratedFlashcard[]; aiMeta?: AiRouteMeta }> {
  return postJsonOrFallback({
    endpoint: '/api/generate-flashcards',
    body: {
      title: params.title,
      subject: params.subject,
      items: params.items,
    },
    pool: params.pool,
    directFallback: async () => {
      const prompt = buildFlashcardsPrompt({
        title: params.title,
        subject: params.subject,
        items: params.items,
      });
      const { data, meta } = await routeAiJson<{ cards?: GeneratedFlashcard[] }>({
        task: 'text',
        pool: params.pool,
        prompt,
        responseSchema: FLASHCARDS_RESPONSE_SCHEMA,
        temperature: 0.3,
        timeoutMs: 12000,
      });
      return { cards: Array.isArray(data.cards) ? data.cards : [], aiMeta: meta };
    },
  });
}

export async function generateCheatSheetWithFallback(params: {
  title: string;
  subject: Subject;
  items: FlashcardSourceItem[];
  pool: AiKeyPool;
}): Promise<{ cheatSheet: CheatSheetData; aiMeta?: AiRouteMeta }> {
  return postJsonOrFallback({
    endpoint: '/api/generate-cheatsheet',
    body: {
      title: params.title,
      subject: params.subject,
      items: params.items,
    },
    pool: params.pool,
    directFallback: async () => {
      const prompt = buildCheatSheetPrompt({
        title: params.title,
        subject: params.subject,
        items: params.items,
      });
      const { data, meta } = await routeAiJson<Omit<CheatSheetData, 'title' | 'subject'>>({
        task: 'text',
        pool: params.pool,
        prompt,
        responseSchema: CHEATSHEET_RESPONSE_SCHEMA,
        temperature: 0.25,
        timeoutMs: 12000,
      });
      return {
        cheatSheet: {
          title: params.title,
          subject: params.subject,
          scientistsAndYears: Array.isArray(data.scientistsAndYears)
            ? data.scientistsAndYears
            : [],
          ncertFactsAndExceptions: Array.isArray(data.ncertFactsAndExceptions)
            ? data.ncertFactsAndExceptions
            : [],
          coreFormulas: Array.isArray(data.coreFormulas) ? data.coreFormulas : [],
          topPyqTraps: Array.isArray(data.topPyqTraps) ? data.topPyqTraps : [],
        },
        aiMeta: meta,
      };
    },
  });
}

export async function testAllKeysWithFallback(pool: AiKeyPool): Promise<KeyTestResult[]> {
  if (isStaticGithubPages()) {
    return testAllAiKeys(pool);
  }
  try {
    const res = await fetch('/api/test-keys', {
      method: 'POST',
      headers: buildAiHeaders(pool),
      body: JSON.stringify({ model: pool.preferredGeminiModel }),
    });
    if (res.status === 404 || res.status === 405) {
      return testAllAiKeys(pool);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as { results?: KeyTestResult[] };
    return json.results ?? [];
  } catch {
    return testAllAiKeys(pool);
  }
}
