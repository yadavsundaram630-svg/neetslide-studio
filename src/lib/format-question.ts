export type StructuredBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'statement'; label: string; text: string }
  | { type: 'match_table'; leftHeader: string; rightHeader: string; rows: Array<[string, string]> };

/**
 * Parses NEET question text into clean typographic blocks for:
 * - Statement I / Statement II
 * - Assertion (A) / Reason (R)
 * - Match List-I / List-II (pipe or tab separated lines)
 */
export function parseQuestionBlocks(raw: string): StructuredBlock[] {
  if (!raw) return [];

  const lines = raw
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const blocks: StructuredBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Match table detection: line contains List-I and List-II headers OR pipe rows
    if (
      /list[- ]?i\b/i.test(line) &&
      /list[- ]?ii\b/i.test(line) &&
      (line.includes('|') || line.includes('\t'))
    ) {
      const [lh, rh] = line.split(/[|\t]+/).map((s) => s.trim());
      const rows: Array<[string, string]> = [];
      i += 1;
      while (i < lines.length && (lines[i].includes('|') || lines[i].includes('\t'))) {
        const parts = lines[i].split(/[|\t]+/).map((s) => s.trim());
        rows.push([parts[0] || '', parts[1] || '']);
        i += 1;
      }
      blocks.push({
        type: 'match_table',
        leftHeader: lh || 'List-I',
        rightHeader: rh || 'List-II',
        rows,
      });
      continue;
    }

    // Statement I / II or Assertion (A) / Reason (R)
    const stmtMatch = line.match(
      /^(Statement\s*(?:I{1,3}|1|2)|Assertion\s*(?:\(A\))?|Reason\s*(?:\(R\))?)\s*[:–—-]\s*(.+)$/i,
    );
    if (stmtMatch) {
      blocks.push({
        type: 'statement',
        label: stmtMatch[1].trim(),
        text: stmtMatch[2].trim(),
      });
      i += 1;
      continue;
    }

    blocks.push({ type: 'paragraph', text: line });
    i += 1;
  }

  return blocks;
}
