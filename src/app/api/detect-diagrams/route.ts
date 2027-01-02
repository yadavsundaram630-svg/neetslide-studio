import { NextResponse } from 'next/server';
import {
  buildDiagramDetectPrompt,
  DIAGRAM_DETECT_SCHEMA,
  type DiagramPageQuestionHint,
  type RawDiagramBox,
} from '@/lib/diagram-autocrop';
import { extractKeyPoolFromRequest, formatFriendlyAiError, routeAiJson } from '@/lib/aiRouter';

export const maxDuration = 45;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      pageNumber: number;
      imageDataUrl: string;
      questions?: DiagramPageQuestionHint[];
      model?: string;
    };

    if (!body?.imageDataUrl) {
      return NextResponse.json({ diagrams: [] });
    }

    const m = body.imageDataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!m) {
      return NextResponse.json({ error: 'Invalid page image format.' }, { status: 400 });
    }

    const pool = extractKeyPoolFromRequest(req, body.model);
    const prompt = buildDiagramDetectPrompt(body.pageNumber || 1, body.questions ?? []);

    const { data, meta } = await routeAiJson<{ diagrams?: RawDiagramBox[] }>({
      task: 'vision',
      pool,
      prompt,
      parts: [
        { text: prompt },
        { inlineData: { mimeType: m[1], data: m[2] } },
      ],
      responseSchema: DIAGRAM_DETECT_SCHEMA,
      temperature: 0.1,
      timeoutMs: 9000,
    });

    return NextResponse.json({
      diagrams: Array.isArray(data.diagrams) ? data.diagrams : [],
      aiMeta: meta,
    });
  } catch (err: unknown) {
    const message = formatFriendlyAiError(err);
    const status = (err as { status?: number })?.status || 500;
    return NextResponse.json({ error: message }, { status });
  }
}
