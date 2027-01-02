export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-lite';

export const GEMINI_FALLBACK_MODELS: readonly string[] = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-2.0-flash',
  'gemini-3.5-flash-lite',
];

/** Normalizes user-supplied model names (trims whitespace and strips optional "models/" prefix). */
export function normalizeGeminiModel(model?: string | null): string {
  if (!model) return '';
  return model.trim().replace(/^models\//i, '');
}

/**
 * Builds a deduplicated ordered list of Gemini models to try:
 * preferred/configured model first, followed by safe fallbacks.
 */
export function getGeminiModelCandidates(preferredModel?: string | null): string[] {
  const envModel =
    typeof process !== 'undefined' ? normalizeGeminiModel(process.env.GEMINI_MODEL) : '';
  const primary = normalizeGeminiModel(preferredModel) || envModel || DEFAULT_GEMINI_MODEL;

  const list = [primary, ...GEMINI_FALLBACK_MODELS];
  return Array.from(new Set(list.filter(Boolean)));
}

/** Detects 404 / deprecated / unavailable Gemini model errors eligible for fallback retry. */
export function isModelNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: number; code?: number | string; message?: string };
  if (e.status === 404 || e.code === 404 || e.code === 'NOT_FOUND') return true;
  const msg = (e.message || '').toLowerCase();
  return (
    msg.includes('404') ||
    msg.includes('not found') ||
    msg.includes('no longer available') ||
    msg.includes('not supported for generatecontent') ||
    msg.includes('model_not_found') ||
    (msg.includes('model') && msg.includes('deprecated'))
  );
}
