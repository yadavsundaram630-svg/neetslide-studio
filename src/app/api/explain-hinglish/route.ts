import { NextResponse } from 'next/server';
import {
  buildHinglishPrompt,
  HINGLISH_RESPONSE_SCHEMA,
  type HinglishRequestPayload,
} from '@/lib/gemini';
import { extractKeyPoolFromRequest, routeAiJson } from '@/lib/aiRouter';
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
    const message =
      err instanceof Error ? err.message : 'Failed to generate Hinglish explanation';
    const is429 = /429|quota|rate|resource_exhausted/i.test(message);
    const status = (err as { status?: number })?.status || (is429 ? 429 : isModelNotFoundError(err) ? 404 : 500);
    return NextResponse.json({ error: message }, { status });
  }
}
