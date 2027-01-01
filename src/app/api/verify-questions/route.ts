import { NextResponse } from 'next/server';
import {
  buildVerifyPrompt,
  VERIFY_RESPONSE_SCHEMA,
  type VerifyItemInput,
  type VerifyItemResult,
} from '@/lib/verify-three-way';
import { extractKeyPoolFromRequest, formatFriendlyAiError, routeAiJson } from '@/lib/aiRouter';
import type { Subject } from '@/types/quiz';

export const maxDuration = 45;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      subject: Subject;
      items: VerifyItemInput[];
      model?: string;
    };

    if (!body?.items || !Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ results: [] });
    }

    const pool = extractKeyPoolFromRequest(req, body.model);
    const prompt = buildVerifyPrompt(body.subject || 'Biology', body.items.slice(0, 12));

    const { data, meta } = await routeAiJson<{ results?: VerifyItemResult[] }>({
      task: 'text',
      pool,
      prompt,
      responseSchema: VERIFY_RESPONSE_SCHEMA,
      temperature: 0.1,
      timeoutMs: 8500,
    });

    return NextResponse.json({
      results: Array.isArray(data.results) ? data.results : [],
      aiMeta: meta,
    });
  } catch (err: unknown) {
    const message = formatFriendlyAiError(err);
    const status = (err as { status?: number })?.status || 500;
    return NextResponse.json({ error: message }, { status });
  }
}
