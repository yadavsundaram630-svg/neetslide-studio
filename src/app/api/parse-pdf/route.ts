import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import {
  buildNeetParsePrompt,
  generateContentWithModelFallback,
  NEET_PARSE_RESPONSE_SCHEMA,
  type ParsedPagePayload,
} from '@/lib/gemini';
import { isModelNotFoundError } from '@/lib/gemini-models';
import type { Subject } from '@/types/quiz';

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const headerKey = req.headers.get('x-gemini-api-key')?.trim();
    const headerModel = req.headers.get('x-gemini-model')?.trim();
    const apiKey = process.env.GEMINI_API_KEY?.trim() || headerKey;

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            'Missing Gemini API Key. Set GEMINI_API_KEY in .env.local or paste your free Google AI Studio key in Settings.',
        },
        { status: 400 },
      );
    }

    const body = (await req.json()) as {
      subject: Subject;
      pages: ParsedPagePayload[];
      answerKeyHint?: string;
      model?: string;
    };

    if (!body?.pages || !Array.isArray(body.pages) || body.pages.length === 0) {
      return NextResponse.json({ error: 'No PDF pages supplied.' }, { status: 400 });
    }

    const ai = new GoogleGenAI({ apiKey });
    const prompt = buildNeetParsePrompt({
      subject: body.subject || 'Biology',
      pageNumbers: body.pages.map((p) => p.pageNumber),
      answerKeyHint: body.answerKeyHint,
    });

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
      { text: prompt },
    ];

    for (const p of body.pages) {
      const m = p.imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
      if (!m) continue;
      parts.push({ text: `--- PDF PAGE ${p.pageNumber} ---` });
      parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
    }

    const { response, modelUsed } = await generateContentWithModelFallback(ai, {
      preferredModel: body.model || headerModel,
      contents: [{ role: 'user', parts }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: NEET_PARSE_RESPONSE_SCHEMA,
        temperature: 0.15,
      },
    });

    const text = response.text || '{"questions":[]}';
    const parsed = JSON.parse(text);
    return NextResponse.json({ ...parsed, modelUsed });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to parse PDF pages with Gemini';
    const is429 = /429|quota|rate|resource_exhausted/i.test(message);
    const status = is429 ? 429 : isModelNotFoundError(err) ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
