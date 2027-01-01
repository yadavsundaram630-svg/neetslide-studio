import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import {
  buildHinglishPrompt,
  generateContentWithModelFallback,
  HINGLISH_RESPONSE_SCHEMA,
  type HinglishRequestPayload,
} from '@/lib/gemini';
import { isModelNotFoundError } from '@/lib/gemini-models';

export const maxDuration = 45;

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

    const body = (await req.json()) as HinglishRequestPayload & { model?: string };
    if (!body?.question || !Array.isArray(body.options)) {
      return NextResponse.json({ error: 'Invalid question payload.' }, { status: 400 });
    }

    const ai = new GoogleGenAI({ apiKey });
    const prompt = buildHinglishPrompt(body);

    const { response, modelUsed } = await generateContentWithModelFallback(ai, {
      preferredModel: body.model || headerModel,
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: HINGLISH_RESPONSE_SCHEMA,
        temperature: 0.35,
      },
    });

    const text = response.text || '{}';
    const parsed = JSON.parse(text) as { hinglishExplanation?: string; memoryTrick?: string };
    return NextResponse.json({
      hinglishExplanation: (parsed.hinglishExplanation || '').trim(),
      memoryTrick: (parsed.memoryTrick || '').trim(),
      modelUsed,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate Hinglish explanation';
    const is429 = /429|quota|rate|resource_exhausted/i.test(message);
    const status = is429 ? 429 : isModelNotFoundError(err) ? 404 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
