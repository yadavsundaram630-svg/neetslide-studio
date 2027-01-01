import { NextResponse } from 'next/server';
import {
  buildHinglishPrompt,
  HINGLISH_RESPONSE_SCHEMA,
  type HinglishRequestPayload,
} from '@/lib/gemini';
import {
  extractKeyPoolFromRequest,
  formatFriendlyAiError,
  routeAiJson,
} from '@/lib/aiRouter';
import { isModelNotFoundError } from '@/lib/gemini-models';

export const maxDuration = 45;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as HinglishRequestPayload & { model?: string };
    if (!body?.question || !Array.isArray(body.options)) {
      return NextResponse.json({ error: 'Invalid question payload.' }, { status: 400 });
    }

    const pool = extractKeyPoolFromRequest(req, body.model);
    const prompt = buildHinglishPrompt(body);

    const { data, meta } = await routeAiJson<{
      hinglishExplanation?: string;
      memoryTrick?: string;
    }>({
      task: 'text',
      pool,
      prompt,
      responseSchema: HINGLISH_RESPONSE_SCHEMA,
      temperature: 0.35,
      timeoutMs: 8500,
    });

    return NextResponse.json({
      hinglishExplanation: (data.hinglishExplanation || '').trim(),
      memoryTrick: (data.memoryTrick || '').trim(),
      modelUsed: meta.modelUsed,
      aiMeta: meta,
    });
  } catch (err: unknown) {
    const friendly = formatFriendlyAiError(err, { hinglish: true });
    const rawMsg = err instanceof Error ? err.message : '';
    const isBusy = /429|503|504|408|quota|rate|resource_exhausted|unavailable|high demand|overloaded/i.test(rawMsg);
    const status = (err as { status?: number })?.status || (isBusy ? 503 : isModelNotFoundError(err) ? 404 : 500);
    return NextResponse.json({ error: friendly }, { status });
  }
}
