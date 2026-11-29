// CANTILEVER entrypoint (Node 22, standard library only): copies game/ and
// screenshots/ from beside this file to /output and writes
// /output/dossier.json with the vendored make.fun library, so the sealed
// scorer can gate the entry and the judge can read its dossier.
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: only text_max_bytes shapes the bytes; the rest
// refuse an entry the scorer would refuse, so a local run fails here first.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error('main.ts: no dossier.json written: buildDossier refuses this entry:');
  for (const line of listRefusals(out)) console.error('  ' + line);
  console.error(`(buildDossier stopped at the first it met: ${err.message})`);
  process.exitCode = 1;
}

// Every refusal buildDossier would make of `dir`, one line each, where
// buildDossier itself stops at the first. Reads only directory listings and
// each screenshot's first 8 bytes.
function listRefusals(dir: string): string[] {
  const found: string[] = [];
  const gameDir = join(dir, 'game');
  let entries = 0;
  let bytes = 0;
  const walk = (d: string, rel: string): void => {
    let listing;
    try {
      listing = readdirSync(d, { withFileTypes: true });
    } catch {
      found.push(`dossier: game/${rel} cannot be read`);
      return;
    }
    for (const e of listing) {
      const path = rel === '' ? e.name : `${rel}/${e.name}`;
      entries++;
      if (Buffer.byteLength(path) > 1000) found.push(`dossier cap: game/${path} is over 1000 bytes`);
      const st = lstatSync(join(d, e.name));
      if (st.isDirectory()) walk(join(d, e.name), path);
      else if (st.isFile()) {
        bytes += st.size;
        if (path === 'index.html' && st.size > 1024 * 1024) found.push('dossier cap: game/index.html is over 1 MiB');
      } else found.push(`dossier: game/${path} is a symbolic link or special file`);
    }
  };
  if (!existsSync(gameDir)) found.push('dossier: game/ is missing or not a directory');
  else {
    walk(gameDir, '');
    if (entries > 993) found.push(`dossier cap: game/ has ${entries} files and directories (max 993)`);
    if (bytes > 50331648) found.push(`dossier cap: game/'s files come to ${bytes} bytes (max 50331648)`);
    if (!existsSync(join(gameDir, 'index.html'))) found.push('dossier: game/index.html is missing');
  }
  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir)) found.push('dossier: screenshots/ is missing or not a directory');
  else {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image');
    if (shots.length > 4) found.push(`dossier cap: screenshots/ has ${shots.length} files (max 4)`);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) found.push(`dossier: screenshots/${name}: bad name`);
      const full = join(shotsDir, name);
      if (lstatSync(full).size > 262144) found.push(`dossier cap: screenshots/${name} is over 256 KiB`);
      const head = readFileSync(full).subarray(0, 8);
      if (!head.equals(png) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG`);
      }
    }
  }
  return found;
}
