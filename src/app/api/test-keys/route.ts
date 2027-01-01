import { NextResponse } from 'next/server';
import { extractKeyPoolFromRequest, testAllAiKeys } from '@/lib/aiRouter';

export const maxDuration = 30;

export async function POST(req: Request) {
  try {
    let model: string | undefined;
    try {
      const body = (await req.json()) as { model?: string };
      model = body?.model;
    } catch {
      // empty body allowed
    }
    const pool = extractKeyPoolFromRequest(req, model);
    const results = await testAllAiKeys(pool);
    return NextResponse.json({ results });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Key test failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
