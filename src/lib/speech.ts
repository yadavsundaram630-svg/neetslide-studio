/**
 * Zero-cost browser speech synthesis helpers for Audio Revision Mode.
 * Strips raw LaTeX tokens into natural spoken phrases so Physics/Chemistry reads smoothly.
 */

export function cleanTextForSpeech(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\$\$/g, ' ')
    .replace(/\$/g, ' ')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1 over $2')
    .replace(/\\sqrt\{([^}]+)\}/g, 'square root of $1')
    .replace(/\\rightarrow|\\to/g, ' gives ')
    .replace(/\\Delta/g, ' delta ')
    .replace(/\\alpha/g, ' alpha ')
    .replace(/\\beta/g, ' beta ')
    .replace(/\\gamma/g, ' gamma ')
    .replace(/\\theta/g, ' theta ')
    .replace(/\\lambda/g, ' lambda ')
    .replace(/\\mu/g, ' mu ')
    .replace(/\\pi/g, ' pi ')
    .replace(/\\text\{([^}]+)\}/g, '$1')
    .replace(/\\times/g, ' times ')
    .replace(/\\cdot/g, ' dot ')
    .replace(/\\pm/g, ' plus or minus ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    .replace(/[_^{}|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopSpeech(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakText(
  text: string,
  options?: { rate?: number; onEnd?: () => void; onError?: () => void },
): void {
  if (!isSpeechSupported()) return;
  stopSpeech();
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) {
    options?.onEnd?.();
    return;
  }

  const utterance = new SpeechSynthesisUtterance(cleaned);
  utterance.lang = 'en-IN';
  utterance.rate = options?.rate ?? 1;
  utterance.onend = () => options?.onEnd?.();
  utterance.onerror = () => options?.onError?.();

  window.speechSynthesis.speak(utterance);
}
