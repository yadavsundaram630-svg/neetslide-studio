import { Type } from '@google/genai';
import type { Subject } from '@/types/quiz';

export interface FlashcardSourceItem {
  qNum: number;
  topic: string;
  year?: string;
  question: string;
  correctOption: string;
  explanation: string;
}

export interface GeneratedFlashcard {
  front: string;
  back: string;
  trick: string;
  topic: string;
  year?: string;
}

export const FLASHCARDS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    cards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          front: { type: Type.STRING },
          back: { type: Type.STRING },
          trick: { type: Type.STRING },
          topic: { type: Type.STRING },
          year: { type: Type.STRING },
        },
        required: ['front', 'back', 'trick', 'topic'],
      },
    },
  },
  required: ['cards'],
};

export function buildFlashcardsPrompt(params: {
  title: string;
  subject?: Subject | 'Mixed';
  items: FlashcardSourceItem[];
}): string {
  const sample = params.items.slice(0, 28).map((item) => ({
    qNum: item.qNum,
    topic: item.topic,
    year: item.year || '',
    q: item.question.slice(0, 320),
    ans: item.correctOption.slice(0, 140),
    exp: item.explanation.slice(0, 240),
  }));

  return `You are a sharp NEET (${params.subject || 'Biology/Physics/Chemistry'}) educator creating concise **active-recall NCERT flashcards** from a student's quiz questions.

Deck: "${params.title}"
Source items JSON:
${JSON.stringify(sample)}

Return a JSON object with a "cards" array containing 1 crisp high-yield flashcard per source item (max 25 cards).
Rules:
- "front": Short, punchy recall question/prompt (1–2 sentences max; use inline $...$ LaTeX for math/chemistry formulas if needed).
- "back": Exact, crisp NCERT fact/answer (1–2 sentences max).
- "trick": One memorable 1-line NEET mnemonic, shortcut, or comparison tip.
- "topic": Exact topic string.
- "year": PYQ year tag if present, else empty string.
No markdown fences. Return ONLY valid JSON.`;
}

export interface CheatSheetData {
  title: string;
  subject: string;
  scientistsAndYears: Array<{ name: string; contribution: string }>;
  ncertFactsAndExceptions: string[];
  coreFormulas: Array<{ label: string; formula: string; note: string }>;
  topPyqTraps: string[];
}

export const CHEATSHEET_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    scientistsAndYears: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          contribution: { type: Type.STRING },
        },
        required: ['name', 'contribution'],
      },
    },
    ncertFactsAndExceptions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
    coreFormulas: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          formula: { type: Type.STRING },
          note: { type: Type.STRING },
        },
        required: ['label', 'formula', 'note'],
      },
    },
    topPyqTraps: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    'scientistsAndYears',
    'ncertFactsAndExceptions',
    'coreFormulas',
    'topPyqTraps',
  ],
};

export function buildCheatSheetPrompt(params: {
  title: string;
  subject: Subject;
  items: FlashcardSourceItem[];
}): string {
  const sample = params.items.slice(0, 40).map((i) => ({
    topic: i.topic,
    year: i.year || '',
    q: i.question.slice(0, 260),
    ans: i.correctOption.slice(0, 120),
    exp: i.explanation.slice(0, 220),
  }));

  return `You are a top NEET (${params.subject}) mentor building a **1-page printable high-yield chapter cheat sheet** strictly grounded in these questions.

Chapter / Deck: "${params.title}"
Questions JSON:
${JSON.stringify(sample)}

Return ONLY a valid JSON object matching the schema with:
1. "scientistsAndYears": Array of { "name", "contribution" } (include key scientists, discoveries, years, or classifications relevant to these questions; return [] if none apply).
2. "ncertFactsAndExceptions": 6–10 crisp, exam-critical bullet facts and exceptions students frequently forget.
3. "coreFormulas": 3–8 core equations/reactions/ratios formatted with inline KaTeX LaTeX inside single dollar signs (e.g., "$E = mc^2$", "$\\Delta G = \\Delta H - T\\Delta S$"). Use [] only if purely non-quantitative.
4. "topPyqTraps": 5–8 specific traps/confusions from these exact questions (e.g., NOT/INCORRECT stems, similar-sounding terms, sign errors).
No markdown fences. Keep every bullet punchy so the entire sheet prints cleanly on 1 A4 page.`;
}
