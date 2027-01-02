import { Type } from '@google/genai';
import { buildAiHeaders, isStaticGithubPages } from '@/lib/aiClient';
import { routeAiJson, type AiKeyPool, type AiRouteMeta } from '@/lib/aiRouter';
import type { QuizQuestion } from '@/types/quiz';

export interface RawDiagramBox {
  questionNumber: number;
  section?: string;
  box_2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] normalized 0..1000
  label?: string;
}

export interface DetectedDiagramItem {
  id: string;
  pageNumber: number;
  questionId: string;
  questionNumber: number;
  section: string;
  label: string;
  box_2d: [number, number, number, number];
  dataUrl: string;
}

export interface DiagramPageQuestionHint {
  qNum: number;
  exercise?: string;
}

export const DIAGRAM_DETECT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    diagrams: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumber: { type: Type.INTEGER },
          section: { type: Type.STRING },
          box_2d: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
          },
          label: { type: Type.STRING },
        },
        required: ['questionNumber', 'box_2d', 'label'],
      },
    },
  },
  required: ['diagrams'],
};

export function buildDiagramDetectPrompt(
  pageNumber: number,
  questions: DiagramPageQuestionHint[],
): string {
  const hintList =
    questions.length > 0
      ? questions
          .map((q) => (q.exercise ? `Q${q.qNum} (${q.exercise})` : `Q${q.qNum}`))
          .join(', ')
      : 'Detect based on visible question numbers on the page.';

  return `You are a precision NEET exam PDF diagram detector inspecting PDF page ${pageNumber}.

Find EVERY diagram, figure, graph, circuit, ray diagram, pedigree chart, Punnett square, flowchart, anatomical drawing, biological cycle, or chemical structure on this page.

Questions present on this page: ${hintList}

For each diagram found, return normalized bounding-box coordinates (integers from 0 to 1000):
- "questionNumber": integer matching the question this diagram belongs to
- "section": exercise/section name if visible (e.g. "EXERCISE-I", or "" if none)
- "box_2d": [ymin, xmin, ymax, xmax] where top-left is [0, 0] and bottom-right is [1000, 1000]
- "label": crisp 3-6 word description (e.g. "DNA replication fork diagram")

STRICT RULES:
1. Tightly wrap the entire figure PLUS all of its internal labels, arrows, axes, and callouts (e.g. A, B, C, D).
2. EXCLUDE surrounding MCQ option text, unrelated question stems, page headers/footers, and watermarks.
3. Do NOT return text-only tables/statements unless they are visual figures or diagrams.
4. If this page has NO diagrams or figures, return {"diagrams": []}.

Return ONLY valid JSON matching the schema.`;
}

function normSection(s?: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Renders a PDF page to an offscreen <canvas> at scale = 2.0 for crisp diagram cropping.
 */
export async function renderPdfPageCanvas(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfDoc: any,
  pageNumber: number,
  scale = 2.0,
): Promise<HTMLCanvasElement> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseVp = page.getViewport({ scale: 1 });
  // Safety cap so gigantic vector sheets don't exhaust mobile RAM while preserving ~2.0 sharpness
  const safeScale = Math.min(scale, 2200 / Math.max(baseVp.width, 1));
  const viewport = page.getViewport({ scale: Math.max(1.2, safeScale) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable for diagram cropping.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas;
}

/**
 * Crops a normalized [ymin, xmin, ymax, xmax] (0..1000) region from a canvas with 12px white safety padding.
 * Rejects bogus tiny boxes (w < 40px or h < 40px). Exports JPEG (maxWidth 900px, quality 0.85).
 */
export function cropBoxFromCanvas(
  canvas: HTMLCanvasElement,
  box_2d: [number, number, number, number],
  options?: { paddingPx?: number; maxWidth?: number; quality?: number },
): string | null {
  if (!Array.isArray(box_2d) || box_2d.length !== 4) return null;
  const [rawYmin, rawXmin, rawYmax, rawXmax] = box_2d.map((n) => Number(n));
  if ([rawYmin, rawXmin, rawYmax, rawXmax].some((n) => !Number.isFinite(n))) return null;

  const ymin = Math.max(0, Math.min(1000, Math.min(rawYmin, rawYmax)));
  const ymax = Math.max(0, Math.min(1000, Math.max(rawYmin, rawYmax)));
  const xmin = Math.max(0, Math.min(1000, Math.min(rawXmin, rawXmax)));
  const xmax = Math.max(0, Math.min(1000, Math.max(rawXmin, rawXmax)));

  const rawX = (xmin / 1000) * canvas.width;
  const rawY = (ymin / 1000) * canvas.height;
  const rawW = ((xmax - xmin) / 1000) * canvas.width;
  const rawH = ((ymax - ymin) / 1000) * canvas.height;

  // Reject tiny bogus boxes
  if (rawW < 40 || rawH < 40) return null;

  const pad = options?.paddingPx ?? 14;
  const sx = Math.max(0, Math.floor(rawX - pad));
  const sy = Math.max(0, Math.floor(rawY - pad));
  const ex = Math.min(canvas.width, Math.ceil(rawX + rawW + pad));
  const ey = Math.min(canvas.height, Math.ceil(rawY + rawH + pad));
  const sw = ex - sx;
  const sh = ey - sy;

  if (sw < 40 || sh < 40) return null;

  const maxWidth = options?.maxWidth ?? 900;
  const outScale = Math.min(1, maxWidth / sw);
  const ow = Math.max(40, Math.round(sw * outScale));
  const oh = Math.max(40, Math.round(sh * outScale));

  const out = document.createElement('canvas');
  out.width = ow;
  out.height = oh;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, ow, oh);
  ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, ow, oh);

  const quality = options?.quality ?? 0.85;
  return out.toDataURL('image/jpeg', quality);
}

function splitDataUrl(dataUrl: string): { mimeType: string; data: string } {
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return { mimeType: 'image/jpeg', data: dataUrl };
  return { mimeType: m[1], data: m[2] };
}

export async function detectPageDiagramsWithFallback(params: {
  pageNumber: number;
  imageDataUrl: string;
  questions: DiagramPageQuestionHint[];
  pool: AiKeyPool;
}): Promise<{ diagrams: RawDiagramBox[]; aiMeta?: AiRouteMeta }> {
  const hasVisionKey = Boolean(
    params.pool.geminiKey1 || params.pool.geminiKey2 || params.pool.openrouterKey,
  );

  const callDirect = async () => {
    const prompt = buildDiagramDetectPrompt(params.pageNumber, params.questions);
    const { mimeType, data } = splitDataUrl(params.imageDataUrl);
    const result = await routeAiJson<{ diagrams?: RawDiagramBox[] }>({
      task: 'vision',
      pool: params.pool,
      prompt,
      parts: [
        { text: prompt },
        { inlineData: { mimeType, data } },
      ],
      responseSchema: DIAGRAM_DETECT_SCHEMA,
      temperature: 0.1,
      timeoutMs: 12000,
    });
    return {
      diagrams: Array.isArray(result.data?.diagrams) ? result.data.diagrams : [],
      aiMeta: result.meta,
    };
  };

  if (isStaticGithubPages() && hasVisionKey) {
    return callDirect();
  }

  const res = await fetch('/api/detect-diagrams', {
    method: 'POST',
    headers: buildAiHeaders(params.pool),
    body: JSON.stringify({
      pageNumber: params.pageNumber,
      imageDataUrl: params.imageDataUrl,
      questions: params.questions,
      model: params.pool.preferredGeminiModel,
    }),
  });

  if (res.status === 405) return callDirect();
  if (!res.ok) {
    const ct = res.headers.get('content-type') || '';
    if (res.status === 404 && !ct.includes('application/json')) return callDirect();
    throw new Error(`Diagram detection HTTP ${res.status}`);
  }

  const json = (await res.json()) as { diagrams?: RawDiagramBox[]; aiMeta?: AiRouteMeta };
  return {
    diagrams: Array.isArray(json.diagrams) ? json.diagrams : [],
    aiMeta: json.aiMeta,
  };
}

function matchDiagramToQuestion(
  box: RawDiagramBox,
  pageNumber: number,
  allQuestions: QuizQuestion[],
): QuizQuestion | null {
  const qNum = Number(box.questionNumber);
  if (!Number.isFinite(qNum) || qNum <= 0) return null;

  const targetSec = normSection(box.section);
  // 1) Exact (section, qNum) on same page
  if (targetSec) {
    const exactPage = allQuestions.find(
      (q) => q.pageNumber === pageNumber && q.qNum === qNum && normSection(q.exercise) === targetSec,
    );
    if (exactPage) return exactPage;
    // 2) Exact (section, qNum) anywhere
    const exactAny = allQuestions.find(
      (q) => q.qNum === qNum && normSection(q.exercise) === targetSec,
    );
    if (exactAny) return exactAny;
  }

  // 3) Same page + qNum
  const samePage = allQuestions.filter((q) => q.pageNumber === pageNumber && q.qNum === qNum);
  if (samePage.length === 1) return samePage[0];

  // 4) Globally unique qNum
  const globalMatches = allQuestions.filter((q) => q.qNum === qNum);
  if (globalMatches.length === 1) return globalMatches[0];

  return samePage[0] ?? null;
}

/**
 * High-res renders PDF pages containing questions, detects diagrams with Vision AI,
 * crops with 14px white padding, and attaches them to the matching MCQs.
 * Gracefully skips pages with no diagrams or detection errors.
 */
export async function autoCropDiagramsForPdfPages(params: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfDoc: any;
  questions: QuizQuestion[];
  pool: AiKeyPool;
  onProgress?: (msg: string) => void;
}): Promise<{
  questions: QuizQuestion[];
  detected: DetectedDiagramItem[];
  highResPages: Record<number, string>;
}> {
  const pagesWithQs = Array.from(
    new Set(params.questions.map((q) => q.pageNumber).filter((p) => Number.isFinite(p) && p >= 1)),
  ).sort((a, b) => a - b);

  if (pagesWithQs.length === 0) {
    return { questions: params.questions, detected: [], highResPages: {} };
  }

  const nextQuestions = params.questions.map((q) => ({ ...q }));
  const detected: DetectedDiagramItem[] = [];
  const highResPages: Record<number, string> = {};

  for (let i = 0; i < pagesWithQs.length; i++) {
    const pg = pagesWithQs[i];
    const qsOnPage = nextQuestions.filter((q) => q.pageNumber === pg);
    params.onProgress?.(`Scanning page ${pg} for diagrams (${i + 1}/${pagesWithQs.length})...`);

    try {
      const canvas = await renderPdfPageCanvas(params.pdfDoc, pg, 2.0);
      const detectJpeg = canvas.toDataURL('image/jpeg', 0.8);
      highResPages[pg] = detectJpeg;

      const { diagrams } = await detectPageDiagramsWithFallback({
        pageNumber: pg,
        imageDataUrl: detectJpeg,
        questions: qsOnPage.map((q) => ({ qNum: q.qNum, exercise: q.exercise })),
        pool: params.pool,
      });

      for (let dIdx = 0; dIdx < diagrams.length; dIdx++) {
        const d = diagrams[dIdx];
        const cropped = cropBoxFromCanvas(canvas, d.box_2d, {
          paddingPx: 14,
          maxWidth: 900,
          quality: 0.85,
        });
        if (!cropped) continue;

        const targetQ = matchDiagramToQuestion(d, pg, nextQuestions);
        if (!targetQ) continue;

        targetQ.imageDataUri = cropped;
        targetQ.hasDiagram = true;

        detected.push({
          id: `diag-p${pg}-q${targetQ.id}-${dIdx}`,
          pageNumber: pg,
          questionId: targetQ.id,
          questionNumber: targetQ.qNum,
          section: d.section || targetQ.exercise || '',
          label: (d.label || `Q${targetQ.qNum} Diagram`).trim(),
          box_2d: d.box_2d,
          dataUrl: cropped,
        });
      }
    } catch {
      // Gracefully skip page if detection fails or page has no diagrams
    }
  }

  return { questions: nextQuestions, detected, highResPages };
}
