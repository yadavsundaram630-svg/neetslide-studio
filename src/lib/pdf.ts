import { publicAssetPath } from '@/lib/settings';

type PdfJsLib = typeof import('pdfjs-dist');

let pdfjsPromise: Promise<PdfJsLib> | null = null;

export async function getPdfJs(): Promise<PdfJsLib> {
  if (typeof window === 'undefined') {
    throw new Error('pdfjs-dist can only be loaded in the browser.');
  }
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = publicAssetPath('/pdf.worker.min.mjs');
      return lib;
    });
  }
  return pdfjsPromise;
}

export interface PdfRenderPageResult {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Estimates byte length of a base64 data URI.
 */
export function dataUriByteSize(dataUri: string): number {
  const comma = dataUri.indexOf(',');
  const base64 = comma >= 0 ? dataUri.slice(comma + 1) : dataUri;
  const padding = (base64.match(/=+$/) || [''])[0].length;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * Compresses a cropped canvas region to WebP (with JPEG fallback) under targetMaxBytes (< 45 KB default)
 * so diagrams fit safely inside Firestore subcollection documents without paid Firebase Storage.
 */
export function compressCanvasToDataUri(
  sourceCanvas: HTMLCanvasElement,
  targetMaxBytes = 44 * 1024,
  maxWidth = 780,
): string {
  let scale = Math.min(1, maxWidth / Math.max(sourceCanvas.width, 1));
  let quality = 0.82;

  for (let attempt = 0; attempt < 8; attempt++) {
    const w = Math.max(120, Math.round(sourceCanvas.width * scale));
    const h = Math.max(80, Math.round(sourceCanvas.height * scale));
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const ctx = tmp.getContext('2d');
    if (!ctx) break;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(sourceCanvas, 0, 0, w, h);

    const webp = tmp.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp') && dataUriByteSize(webp) <= targetMaxBytes) {
      return webp;
    }
    const jpeg = tmp.toDataURL('image/jpeg', quality);
    if (dataUriByteSize(jpeg) <= targetMaxBytes) {
      return jpeg;
    }

    if (quality > 0.45) {
      quality -= 0.12;
    } else {
      scale *= 0.78;
    }
  }

  // Final aggressive pass
  const tmp = document.createElement('canvas');
  tmp.width = Math.max(160, Math.round(sourceCanvas.width * 0.45));
  tmp.height = Math.max(100, Math.round(sourceCanvas.height * 0.45));
  const ctx = tmp.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, tmp.width, tmp.height);
    ctx.drawImage(sourceCanvas, 0, 0, tmp.width, tmp.height);
    return tmp.toDataURL('image/webp', 0.42);
  }
  return sourceCanvas.toDataURL('image/jpeg', 0.4);
}

/**
 * Loads a File into a PDFDocumentProxy.
 */
export async function loadPdfDocument(file: File) {
  const pdfjs = await getPdfJs();
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer) });
  return loadingTask.promise;
}

/**
 * Renders a single PDF page to a base64 JPEG data URL (ideal for Gemini Vision batching or OMR pages).
 */
export async function renderPdfPageToDataUrl(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfDoc: any,
  pageNumber: number,
  options?: { scale?: number; quality?: number; maxWidth?: number; format?: 'image/jpeg' | 'image/webp' },
): Promise<PdfRenderPageResult> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const maxWidth = options?.maxWidth ?? 1280;
  const computedScale = Math.min(options?.scale ?? 1.5, maxWidth / Math.max(baseViewport.width, 1));
  const viewport = page.getViewport({ scale: computedScale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;

  const format = options?.format ?? 'image/jpeg';
  const quality = options?.quality ?? 0.76;
  const dataUrl = canvas.toDataURL(format, quality);

  return {
    pageNumber,
    dataUrl,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Crops a rectangle (in natural pixel coordinates) from an image data URL and compresses to < 45 KB WebP.
 */
export function cropDataUrlToWebP(
  imageDataUrl: string,
  rect: { x: number; y: number; width: number; height: number },
  targetMaxBytes = 44 * 1024,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const x = Math.max(0, Math.round(rect.x));
      const y = Math.max(0, Math.round(rect.y));
      const w = Math.max(10, Math.min(img.width - x, Math.round(rect.width)));
      const h = Math.max(10, Math.min(img.height - y, Math.round(rect.height)));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, x, y, w, h, 0, 0, w, h);

      resolve(compressCanvasToDataUri(canvas, targetMaxBytes, 780));
    };
    img.onerror = () => reject(new Error('Failed to load page image for cropping'));
    img.src = imageDataUrl;
  });
}

/**
 * Extracts raw text from PDF pages (helpful for answer key PDFs).
 */
export async function extractTextFromPdf(file: File): Promise<string> {
  const pdfDoc = await loadPdfDocument(file);
  const chunks: string[] = [];
  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const tc = await page.getTextContent();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const text = (tc.items as any[]).map((item) => item.str || '').join(' ');
    chunks.push(`--- Page ${p} ---\n${text}`);
  }
  return chunks.join('\n\n');
}
