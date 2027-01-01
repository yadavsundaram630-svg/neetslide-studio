/**
 * Bulletproof JSON & LaTeX backslash sanitizer for AI responses.
 * Strips markdown fences, fixes unescaped LaTeX backslashes (e.g. \frac, \alpha, \rightarrow)
 * that commonly break JSON.parse, and extracts the outermost JSON object cleanly.
 */

const VALID_JSON_ESCAPE_NEXT = new Set(['"', '\\', '/', 'b', 'f', 'n', 'r', 't', 'u']);

/**
 * Strips ```json ... ``` fences and trims surrounding commentary.
 */
export function stripCodeFences(raw: string): string {
  let s = (raw || '').trim();
  s = s.replace(/^```(?:json|JSON)?\s*\n?/, '').replace(/\n?\s*```\s*$/, '').trim();
  return s;
}

/**
 * Escapes stray single backslashes that are not valid JSON escapes.
 * Also handles common LaTeX commands starting with \f, \n, \r, \t, \b (e.g. \frac, \nu, \rho, \theta, \text, \beta, \rightarrow)
 * when they appear inside JSON string values.
 */
export function sanitizeLatexBackslashes(raw: string): string {
  // First protect valid LaTeX commands that collide with JSON short escapes (\frac, \text, \rightarrow, \theta, \beta, \bar, \rho, \nu, \nabla, \times, \tau, \neq, \not)
  const latexCollide = raw.replace(
    /(?<!\\)\\(frac|forall|frown|text|textbf|textit|textrm|theta|Theta|times|tau|tan|to|tilde|triangle|rightarrow|Rightarrow|rho|right|rceil|rfloor|beta|bar|binom|begin|big|bullet|nabla|neq|nu|not|neg|nexists|normalsize|newline|infty)/g,
    '\\\\$1',
  );

  let out = '';
  for (let i = 0; i < latexCollide.length; i++) {
    const ch = latexCollide[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = latexCollide[i + 1];
    if (next === '\\') {
      // Already escaped pair
      out += '\\\\';
      i += 1;
      continue;
    }
    if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(latexCollide.slice(i + 2, i + 6))) {
      out += latexCollide.slice(i, i + 6);
      i += 5;
      continue;
    }
    if (next && VALID_JSON_ESCAPE_NEXT.has(next)) {
      out += '\\' + next;
      i += 1;
      continue;
    }
    // Stray backslash (e.g. \alpha, \Delta, \lambda, \Omega, \pi, \mu, \cdot, \left) -> escape it!
    out += '\\\\';
  }

  return out;
}

function extractOutermostJson(text: string): string {
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  let start = -1;
  let openCh = '{';
  let closeCh = '}';

  if (firstBrace >= 0 && (firstBracket < 0 || firstBrace < firstBracket)) {
    start = firstBrace;
  } else if (firstBracket >= 0) {
    start = firstBracket;
    openCh = '[';
    closeCh = ']';
  }

  if (start < 0) return text;

  const end = text.lastIndexOf(closeCh);
  if (end > start) {
    return text.slice(start, end + 1);
  }
  return text.slice(start);
}

/**
 * Safely parses JSON returned by any LLM provider.
 * Tries strict parse -> fence-stripped -> outermost extracted -> LaTeX-escaped.
 */
export function safeParseJson<T = unknown>(raw: string): T {
  const cleaned = stripCodeFences(raw);

  // Pass 1: Direct parse
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // continue
  }

  // Pass 2: Outermost object/array
  const extracted = extractOutermostJson(cleaned);
  try {
    return JSON.parse(extracted) as T;
  } catch {
    // continue
  }

  // Pass 3: Repair stray LaTeX backslashes
  const repaired = sanitizeLatexBackslashes(extracted);
  try {
    return JSON.parse(repaired) as T;
  } catch {
    // continue
  }

  // Pass 4: Strip trailing commas before } or ]
  const noTrailingCommas = repaired.replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(noTrailingCommas) as T;
}
