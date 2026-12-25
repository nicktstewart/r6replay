// Puts r6-dissect's browser parser (MIT) into public/r6-dissect: the WebAssembly build, Go's loader, the worker
// that runs it off the main thread, and the floor-plan calibration the round viewer places plans with. Nothing else
// of r6-dissect is used: R6 Replay draws rounds itself (src/viewer). Runs before dev and build:
//   node scripts/copy-parser.mjs [--out <folder>]   (the web app passes its own public folder)
//
// 1. A checkout of r6-dissect with a built parser (scripts/build-wasm.sh there): R6_DISSECT_DIR, else
//    <projects>/r6-dissect-full, else <projects>/r6-dissect.
// 2. Without one, the parser r6replay.com itself runs is downloaded (about 12 MB, again after a day), so changing the
//    app needs no Go. With R6_DISSECT_DIR set (release builds) nothing is downloaded: a missing parser is an error.
import { copyFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://r6replay.com/app/r6-dissect/';
const FILES = { 'worker.js': 'viewer/worker.js', 'wasm_exec.js': 'viewer/wasm_exec.js', 'r6-dissect.wasm': 'viewer/r6-dissect.wasm', 'calibration.json': 'maps/calibration.json', LICENSE: 'LICENSE' };
const names = Object.keys(FILES);

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(app, '../../..');
const i = process.argv.indexOf('--out');
const out = resolve(i > 0 ? process.argv[i + 1] : resolve(app, 'public/r6-dissect'));
const chosen = process.env.R6_DISSECT_DIR;
const complete = (dir) => names.every((n) => existsSync(resolve(dir, FILES[n])));
const src = (chosen ? [chosen] : [resolve(projects, 'r6-dissect-full'), resolve(projects, 'r6-dissect')]).find(complete);
const marker = resolve(out, 'downloaded.txt');

if (src) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const n of names) copyFileSync(resolve(src, FILES[n]), resolve(out, n));
  console.log(`parser ${src} -> ${out}`);
} else if (chosen) {
  console.error(`copy-parser: no built parser in R6_DISSECT_DIR (${chosen}): run scripts/build-wasm.sh there`);
  process.exit(1);
} else {
  const have = existsSync(marker) && names.every((n) => existsSync(resolve(out, n)));
  if (!have || Date.now() - statSync(marker).mtimeMs > 24 * 3600_000) {
    try {
      const got = await Promise.all(names.map(async (n) => {
        const res = await fetch(SITE + n);
        if (!res.ok) throw new Error(`${SITE + n}: ${res.status}`);
        return [n, new Uint8Array(await res.arrayBuffer())];
      }));
      const wasm = got.find(([n]) => n === 'r6-dissect.wasm')[1];
      if (String(wasm.slice(0, 4)) !== '0,97,115,109') throw new Error('that is not a WebAssembly file');
      rmSync(out, { recursive: true, force: true });
      mkdirSync(out, { recursive: true });
      for (const [n, bytes] of got) writeFileSync(resolve(out, n), bytes);
      writeFileSync(marker, `${SITE}\n${new Date().toISOString()}\n`);
      console.log(`parser ${SITE} -> ${out}`);
    } catch (e) {
      if (!have) {
        console.error(`copy-parser: the replay parser could not be downloaded (${e.message}). Check the internet connection and try again, or build r6-dissect next to this repository (README.md, "Build").`);
        process.exit(1);
      }
      console.warn(`copy-parser: using the parser downloaded earlier (${e.message})`);
    }
  }
}
