import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const candidates = [
  path.join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
  path.join(root, 'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
  path.join(root, 'node_modules/pdfjs-dist/build/pdf.worker.min.js'),
];

const publicDir = path.join(root, 'public');
fs.mkdirSync(publicDir, { recursive: true });

const found = candidates.find((p) => fs.existsSync(p));
if (found) {
  const dest = path.join(publicDir, 'pdf.worker.min.mjs');
  fs.copyFileSync(found, dest);
  console.log(`[copy-pdf-worker] Copied ${path.relative(root, found)} -> public/pdf.worker.min.mjs`);
} else {
  console.warn('[copy-pdf-worker] pdfjs-dist worker not found yet.');
}
