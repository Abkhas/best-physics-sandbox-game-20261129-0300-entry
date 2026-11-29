// CANTILEVER — capture.mjs
// Serves game/ on localhost and screenshots the four staged shots with
// headless Chrome at 1280x800, then converts each to a JPEG under 256 KiB
// in screenshots/. Usage: node capture.mjs [shot ...]  (default: all four)

import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const gameDir = join(here, 'game');
const shotsDir = join(here, 'screenshots');
const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell';

const SHOTS = [
  { name: 'cover', file: '01-cover.jpg' },
  { name: 'build', file: '02-build.jpg' },
  { name: 'test', file: '03-test.jpg' },
  { name: 'sandbox', file: '04-sandbox.jpg' },
];

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };

function serve() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const path = join(gameDir, url === '/' ? 'index.html' : url);
      if (!path.startsWith(gameDir) || !existsSync(path) || statSync(path).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      const ext = path.slice(path.lastIndexOf('.'));
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(readFileSync(path));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

function runChrome(args) {
  // Async spawn: the HTTP server lives in this same process, so a
  // synchronous execFileSync would block the event loop and deadlock.
  return new Promise((resolve, reject) => {
    const child = spawn(CHROME, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('chrome timed out')); }, 60000);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(out);
      else reject(new Error('chrome exited ' + code));
    });
  });
}

async function chromeShot(url, outPng) {
  await runChrome([
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--window-size=1280,800', '--force-device-scale-factor=1',
    '--virtual-time-budget=15000',
    `--screenshot=${outPng}`, url,
  ]);
}

function toJpeg(pngPath, jpgPath) {
  // PIL is available on this VM; keep quality high, step down until ≤256 KiB.
  const script = `
from PIL import Image
import sys
src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
for q in (92, 85, 78, 70, 60):
    im.save(dst, 'JPEG', quality=q, optimize=True)
    import os
    if os.path.getsize(dst) <= 256 * 1024:
        print(f'{dst} quality={q} bytes={os.path.getsize(dst)}')
        break
else:
    print(f'{dst} STILL OVER 256KiB: {os.path.getsize(dst)}')
`;
  execFileSync('python3', ['-c', script, pngPath, jpgPath], { stdio: 'inherit' });
}

const wanted = process.argv.slice(2);
const shots = SHOTS.filter((s) => wanted.length === 0 || wanted.includes(s.name));
mkdirSync(shotsDir, { recursive: true });

const server = await serve();
const port = server.address().port;
try {
  for (const shot of shots) {
    const png = join(shotsDir, shot.name + '.png');
    const url = `http://127.0.0.1:${port}/index.html?shot=${shot.name}`;
    console.log(`capturing ${shot.name} ...`);
    await chromeShot(url, png);
    toJpeg(png, join(shotsDir, shot.file));
    // The dossier caps screenshots/ at 4 files: the raw PNG must not stay
    // beside the JPG, or buildDossier refuses the entry (8 files > 4).
    unlinkSync(png);
    // Debug readout from the staged page.
    const dom = await runChrome([
      '--headless=new', '--disable-gpu', '--no-sandbox', '--dump-dom',
      '--virtual-time-budget=15000', url,
    ]);
    const m = dom.match(/<div id="debug"[^>]*>(.*?)<\/div>/s);
    console.log(`  debug: ${m ? m[1] : '(no debug node)'}`);
  }
} finally {
  server.close();
}
console.log('done.');
