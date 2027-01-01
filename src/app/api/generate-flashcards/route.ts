import { NextResponse } from 'next/server';
import {
  buildFlashcardsPrompt,
  FLASHCARDS_RESPONSE_SCHEMA,
  type FlashcardSourceItem,
  type GeneratedFlashcard,
} from '@/lib/aiPrompts';
import { extractKeyPoolFromRequest, routeAiJson } from '@/lib/aiRouter';
import type { Subject } from '@/types/quiz';

export const maxDuration = 45;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      title: string;
      subject?: Subject | 'Mixed';
      items: FlashcardSourceItem[];
      model?: string;
    };

    if (!body?.items || !Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ error: 'No source questions supplied.' }, { status: 400 });
    }

    const pool = extractKeyPoolFromRequest(req, body.model);
    const prompt = buildFlashcardsPrompt({
      title: body.title || 'NEET Revision Deck',
      subject: body.subject,
      items: body.items,
    });

    const { data, meta } = await routeAiJson<{ cards?: GeneratedFlashcard[] }>({
      task: 'text',
      pool,
      prompt,
      responseSchema: FLASHCARDS_RESPONSE_SCHEMA,
      temperature: 0.3,
      timeoutMs: 8500,
    });

    return NextResponse.json({
      cards: Array.isArray(data.cards) ? data.cards : [],
      aiMeta: meta,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate flashcards';
    const status = (err as { status?: number })?.status || 500;
    return NextResponse.json({ error: message }, { status });
  }
}
