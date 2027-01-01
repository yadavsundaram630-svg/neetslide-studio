import { NextResponse } from 'next/server';
import {
  buildCheatSheetPrompt,
  CHEATSHEET_RESPONSE_SCHEMA,
  type CheatSheetData,
  type FlashcardSourceItem,
} from '@/lib/aiPrompts';
import { extractKeyPoolFromRequest, routeAiJson } from '@/lib/aiRouter';
import type { Subject } from '@/types/quiz';

export const maxDuration = 45;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      title: string;
      subject: Subject;
      items: FlashcardSourceItem[];
      model?: string;
    };

    if (!body?.items || !Array.isArray(body.items) || body.items.length === 0) {
      return NextResponse.json({ error: 'No source questions supplied.' }, { status: 400 });
    }

    const pool = extractKeyPoolFromRequest(req, body.model);
    const prompt = buildCheatSheetPrompt({
      title: body.title || 'Chapter Cheat Sheet',
      subject: body.subject || 'Biology',
      items: body.items,
    });

    const { data, meta } = await routeAiJson<Omit<CheatSheetData, 'title' | 'subject'>>({
      task: 'text',
      pool,
      prompt,
      responseSchema: CHEATSHEET_RESPONSE_SCHEMA,
      temperature: 0.25,
      timeoutMs: 8500,
    });

    return NextResponse.json({
      cheatSheet: {
        title: body.title,
        subject: body.subject,
        scientistsAndYears: Array.isArray(data.scientistsAndYears) ? data.scientistsAndYears : [],
        ncertFactsAndExceptions: Array.isArray(data.ncertFactsAndExceptions)
          ? data.ncertFactsAndExceptions
          : [],
        coreFormulas: Array.isArray(data.coreFormulas) ? data.coreFormulas : [],
        topPyqTraps: Array.isArray(data.topPyqTraps) ? data.topPyqTraps : [],
      },
      aiMeta: meta,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate cheat sheet';
    const status = (err as { status?: number })?.status || 500;
    return NextResponse.json({ error: message }, { status });
  }
}
