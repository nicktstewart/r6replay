// Copies the r6-dissect round viewer (2D and 3D) into public/viewer, where the Replays screen opens it, and adds
// desktop.js, which hands the viewer the 3D levels the app built from the user's own game (src-tauri/src/maps.rs).
// The viewer comes from R6_DISSECT_DIR, else <projects>/r6-dissect-full, else <projects>/r6-dissect; build its
// WebAssembly parser there first (scripts/build-wasm.sh). Runs before dev and build:  node scripts/copy-viewer.mjs
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(app, '../../..');
const out = resolve(app, 'public/viewer');
const src = [process.env.R6_DISSECT_DIR, resolve(projects, 'r6-dissect-full'), resolve(projects, 'r6-dissect')]
  .filter(Boolean).find(d => existsSync(resolve(d, 'viewer/viewer3d.js')));

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
if (!src) {
  writeFileSync(resolve(out, 'index.html'), '<!doctype html><meta charset="utf-8"><body style="font:14px system-ui;padding:24px">' +
    'The round viewer is not bundled in this build: check out r6-dissect next to this repository (or set R6_DISSECT_DIR) and build again.</body>');
  console.warn('copy-viewer: r6-dissect with the 3D viewer not found; Replays shows a notice');
  process.exit(0);
}
cpSync(resolve(src, 'viewer'), out, { recursive: true, filter: p => !/calibrate\.html$/.test(p) });
cpSync(resolve(src, 'maps/calibration.json'), resolve(out, 'calibration.json'));
if (!existsSync(resolve(out, 'r6-dissect.wasm'))) console.warn('copy-viewer: no r6-dissect.wasm (run scripts/build-wasm.sh in r6-dissect): .rec files will not open');

writeFileSync(resolve(out, 'desktop.js'), `// r6replay desktop: the viewer runs in a same-origin frame of the app window. This hands it the 3D levels the app
// built from the user's own game install with r6-maps (maps_level in src-tauri/src/maps.rs).
(function () {
  var ipc = (window.parent && window.parent.__TAURI_INTERNALS__) || window.__TAURI_INTERNALS__;
  if (!ipc) return;
  window.R6V_DESKTOP = true;
  // floor plans drawn from that level (maps_plans): { floors: [{ name, z, matrix, offset, url }] } or null
  window.R6V_PLANS = async function (map, floors) {
    var r = await ipc.invoke("maps_plans", { map: map, floors: floors || null });
    if (!r || !r.floors || !r.floors.length) return null;
    for (var i = 0; i < r.floors.length; i++) {
      var b = await ipc.invoke("maps_plan_image", { file: r.floors[i].file });
      r.floors[i].url = URL.createObjectURL(new Blob([new Uint8Array(b)], { type: "image/png" }));
    }
    return r;
  };
  window.R6V_LEVEL = async function (map) {
    var r = await ipc.invoke("maps_level", { map: map });
    if (!r || !(r.byteLength || r.length)) return null;
    return new Uint8Array(r).slice().buffer; // a copy made in this frame, so the loader sees an ArrayBuffer of its own
  };
})();
`);
const index = resolve(out, 'index.html');
const html = readFileSync(index, 'utf8');
if (!html.includes('<script src="viewer.js"></script>')) throw new Error('copy-viewer: viewer/index.html changed; update the desktop.js injection');
writeFileSync(index, html.replace('<script src="viewer.js"></script>', '<script src="desktop.js"></script>\n<script src="viewer.js"></script>'));
console.log(`viewer ${src} -> ${out}`);
