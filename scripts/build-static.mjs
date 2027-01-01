import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const apiDir = path.join(root, 'src', 'app', 'api');
const backupDir = path.join(root, '.api-backup');

// Ensure PDF worker exists in public/
spawnSync(process.execPath, [path.join(root, 'scripts', 'copy-pdf-worker.mjs')], {
  stdio: 'inherit',
});

let moved = false;
try {
  if (fs.existsSync(apiDir)) {
    if (fs.existsSync(backupDir)) {
      fs.rmSync(backupDir, { recursive: true, force: true });
    }
    fs.renameSync(apiDir, backupDir);
    moved = true;
    console.log('[build-static] Temporarily excluded src/app/api for static export.');
  }

  const nextBin = path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'next.cmd' : 'next');
  const res = spawnSync(nextBin, ['build'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      STATIC_EXPORT: 'true',
    },
  });

  if (res.status !== 0) {
    process.exitCode = res.status ?? 1;
  } else {
    // GitHub Pages requires .nojekyll so _next/ assets are served properly
    const outDir = path.join(root, 'out');
    if (fs.existsSync(outDir)) {
      fs.writeFileSync(path.join(outDir, '.nojekyll'), '');
      console.log('[build-static] Added out/.nojekyll for GitHub Pages.');
    }
  }
} finally {
  if (moved && fs.existsSync(backupDir)) {
    fs.renameSync(backupDir, apiDir);
    console.log('[build-static] Restored src/app/api.');
  }
}
