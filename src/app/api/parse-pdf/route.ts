import { NextResponse } from 'next/server';
import {
  buildNeetParsePrompt,
  NEET_PARSE_RESPONSE_SCHEMA,
  type ParsedPagePayload,
  type RawGeminiQuestion,
} from '@/lib/gemini';
import {
  extractAiErrorDiagnostic,
  extractKeyPoolFromRequest,
  formatFriendlyAiError,
  routeAiJson,
} from '@/lib/aiRouter';
import { isModelNotFoundError } from '@/lib/gemini-models';
import type { Subject } from '@/types/quiz';

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      subject: Subject;
      pages: ParsedPagePayload[];
      answerKeyHint?: string;
      model?: string;
    };

    if (!body?.pages || !Array.isArray(body.pages) || body.pages.length === 0) {
      return NextResponse.json({ error: 'No PDF pages supplied.' }, { status: 400 });
    }

    // Small 1–2 page batch cap to prevent 503 overload and Vercel timeouts
    const cappedPages = body.pages.slice(0, 2);
    const pool = extractKeyPoolFromRequest(req, body.model);

    const prompt = buildNeetParsePrompt({
      subject: body.subject || 'Biology',
      pageNumbers: cappedPages.map((p) => p.pageNumber),
      answerKeyHint: body.answerKeyHint,
    });

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: prompt },
    ];

    for (const p of cappedPages) {
      const m = p.imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!m) continue;
      parts.push({ text: `--- PDF PAGE ${p.pageNumber} ---` });
      parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }

    const { data, meta } = await routeAiJson<{ questions?: RawGeminiQuestion[] }>({
      task: 'vision',
      pool,
      prompt,
      parts,
      responseSchema: NEET_PARSE_RESPONSE_SCHEMA,
      temperature: 0.15,
      timeoutMs: 8500,
    });

    return NextResponse.json({
      questions: data.questions ?? [],
      modelUsed: meta.modelUsed,
      aiMeta: meta,
    });
  } catch (err: unknown) {
    const message = formatFriendlyAiError(err);
    const diagnostic = extractAiErrorDiagnostic(err);
    const rawMsg = err instanceof Error ? err.message : '';
    const isBusy = /429|503|504|408|quota|rate|resource_exhausted|unavailable|high demand|overloaded/i.test(rawMsg);
    const status = (err as { status?: number })?.status || (isBusy ? 503 : isModelNotFoundError(err) ? 404 : 500);
    return NextResponse.json({ error: message, diagnostic }, { status });
  }
}
