// Copies r6-dissect's browser parser (MIT) into public/r6-dissect: the WebAssembly build, Go's loader, the worker
// that runs it off the main thread, and the floor-plan calibration the round viewer places plans with. Nothing else
// of r6-dissect is used: R6 Replay draws rounds itself (src/viewer).
// r6-dissect comes from R6_DISSECT_DIR, else <projects>/r6-dissect-full, else <projects>/r6-dissect; build its
// WebAssembly parser there first (scripts/build-wasm.sh). Runs before dev and build:
//   node scripts/copy-parser.mjs [--out <folder>]   (the web app passes its own public folder)
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(app, '../../..');
const i = process.argv.indexOf('--out');
const out = resolve(i > 0 ? process.argv[i + 1] : resolve(app, 'public/r6-dissect'));
const src = [process.env.R6_DISSECT_DIR, resolve(projects, 'r6-dissect-full'), resolve(projects, 'r6-dissect')]
  .filter(Boolean).find(d => existsSync(resolve(d, 'viewer/worker.js')));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
if (!src) {
  console.warn('copy-parser: r6-dissect not found next to this repository (or R6_DISSECT_DIR): replays will not open');
  process.exit(0);
}
for (const f of ['worker.js', 'wasm_exec.js', 'r6-dissect.wasm']) {
  if (existsSync(resolve(src, 'viewer', f))) cpSync(resolve(src, 'viewer', f), resolve(out, f));
  else console.warn(`copy-parser: no ${f} in ${src}/viewer (run scripts/build-wasm.sh there): .rec files will not open`);
}
cpSync(resolve(src, 'maps/calibration.json'), resolve(out, 'calibration.json'));
cpSync(resolve(src, 'LICENSE'), resolve(out, 'LICENSE'));
console.log(`parser ${src} -> ${out}`);
