// Builds r6-dissect's parser program (Go, MIT) as the desktop app's sidecar: src-tauri/binaries/r6-dissect-<target>,
// the name Tauri's externalBin wants. It ships next to the app and parses rounds about six times faster than the
// WebAssembly build (src-tauri/src/parser.rs). Needs Go 1.23+. Runs before `tauri dev` and `tauri build`:
//   node scripts/build-parser.mjs
// r6-dissect comes from R6_DISSECT_DIR, else <projects>/r6-dissect-full, else <projects>/r6-dissect.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(app, '../../..');
const src = [process.env.R6_DISSECT_DIR, resolve(projects, 'r6-dissect-full'), resolve(projects, 'r6-dissect')]
  .filter(Boolean).find(d => existsSync(resolve(d, 'go.mod')));
if (!src) throw new Error('build-parser: r6-dissect not found next to this repository (or set R6_DISSECT_DIR)');

const target = /host: (\S+)/.exec(execFileSync('rustc', ['-vV'], { encoding: 'utf8' }))[1];
const out = resolve(app, 'src-tauri/binaries', `r6-dissect-${target}${target.includes('windows') ? '.exe' : ''}`);
mkdirSync(dirname(out), { recursive: true });
let version = 'dev';
try { version = execFileSync('git', ['describe', '--always', '--dirty'], { cwd: src, encoding: 'utf8' }).trim(); } catch { /* not a checkout */ }
execFileSync('go', ['build', '-trimpath', '-ldflags', `-s -w -X main.Version=${version}`, '-o', out, '.'], { cwd: src, stdio: 'inherit' });
console.log(`parser ${src} (${version}) -> ${out}`);
