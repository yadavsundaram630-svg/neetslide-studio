import type { OptionNumber } from '@/types/quiz';

const LETTER_MAP: Record<string, OptionNumber> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
};

/**
 * Parses pasted NEET answer keys in flexible formats:
 * - "1-2, 2-4, 3-1"
 * - "1.B 2.A 3.C 4.D"
 * - "1) (2)  2) (3)"
 * - "Q1: C\nQ2: A"
 * - "1 2\n2 4"
 */
export function parseAnswerKeyText(raw: string): Record<number, OptionNumber> {
  const result: Record<number, OptionNumber> = {};
  if (!raw || !raw.trim()) return result;

  const cleaned = raw.replace(/\r/g, '\n').trim();
  const pattern = /(?:Q\s*)?(\d{1,4})\s*(?:[-–—.:=)]\s*|\s+)\(?\s*([1-4A-Da-d])\s*\)?(?=$|[\s,;|])/g;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(cleaned)) !== null) {
    const qNum = Number.parseInt(match[1], 10);
    const keyChar = match[2].toUpperCase();
    const option = LETTER_MAP[keyChar];
    if (Number.isFinite(qNum) && qNum > 0 && option) {
      result[qNum] = option;
    }
  }

  return result;
}
