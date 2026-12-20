// Copies the r6-dissect round viewer (2D and 3D) into public/viewer, where the Replays screen opens it, and adds
// desktop.js, which hands the viewer the 3D levels the app built from the user's own game (src-tauri/src/maps.rs).
// The viewer comes from R6_DISSECT_DIR, else <projects>/r6-dissect-full, else <projects>/r6-dissect; build its
// WebAssembly parser there first (scripts/build-wasm.sh). Runs before dev and build:  node scripts/copy-viewer.mjs
// The web app (apps/web) copies it too: --out <folder> --web leaves out the 3D view and the bridge to the levels.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const projects = resolve(app, '../../..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const out = resolve(arg('--out') ?? resolve(app, 'public/viewer'));
const web = process.argv.includes('--web');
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

// The R6 Replay Stats brand in the viewer (src/app.css has the app's): Geist from the app's own font packages, the
// logo's navy and sky blue, and the app's light or dark theme instead of the system's.
const fonts = resolve(out, 'fonts');
mkdirSync(fonts, { recursive: true });
for (const [pkg, file] of [['geist', 'geist-latin-wght-normal.woff2'], ['geist-mono', 'geist-mono-latin-wght-normal.woff2']]) {
  cpSync(resolve(app, 'node_modules/@fontsource-variable', pkg, 'files', file), resolve(fonts, file));
}
writeFileSync(resolve(out, 'desktop.css'), `/* r6replay desktop: the viewer in the R6 Replay Stats brand (written by scripts/copy-viewer.mjs) */
@font-face { font-family: "Geist Variable"; font-style: normal; font-display: swap; font-weight: 100 900; src: url(fonts/geist-latin-wght-normal.woff2) format("woff2-variations"); }
@font-face { font-family: "Geist Mono Variable"; font-style: normal; font-display: swap; font-weight: 100 900; src: url(fonts/geist-mono-latin-wght-normal.woff2) format("woff2-variations"); }
body { font-family: "Geist Variable", "Segoe UI", "Yu Gothic UI", "Meiryo UI", system-ui, sans-serif; }
code { font-family: "Geist Mono Variable", Consolas, monospace; }
${web ? `/* the web app: 2D only (the 3D view and its levels are in the desktop app) */
.view3d-bar .seg:first-child, .view3d-bar .seg.cams { display: none !important; }
` : ''}:root[data-theme="light"] { --bg: #eef2f6; --panel: #ffffff; --ink: #0d1824; --muted: #4a5a6b; --line: #dbe3eb; --accent: #0a8fc4; --map-bg: #e1e8ef; color-scheme: light; }
:root[data-theme="dark"] { --bg: #07111b; --panel: #0c1926; --ink: #eaf3f8; --muted: #93a6b8; --line: #1a2b3c; --accent: #1bb5e8; --map-bg: #050d15; color-scheme: dark; }
`);

writeFileSync(resolve(out, 'desktop.js'), `// r6replay desktop: the viewer runs in a same-origin frame of the app window. This hands it the 3D levels the app
// built from the user's own game install with r6-maps (maps_level in src-tauri/src/maps.rs).
// The app's theme (src/theme.ts keeps it under this key), followed when it changes.
(function () {
  var KEY = "r6replay-theme";
  function apply() { var t = "dark"; try { if (localStorage.getItem(KEY) === "light") t = "light"; } catch (_) {} document.documentElement.dataset.theme = t; }
  apply();
  addEventListener("storage", function (e) { if (e.key === KEY) apply(); });
})();
${web ? `// the web app: 2D only
try { localStorage.setItem("r6dissect.viewer.mode", "2d"); } catch (_) {}
` : `(function () {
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
`}`);
const index = resolve(out, 'index.html');
const html = readFileSync(index, 'utf8');
if (!html.includes('<script src="viewer.js"></script>')) throw new Error('copy-viewer: viewer/index.html changed; update the desktop.js injection');
if (!html.includes('<link rel="stylesheet" href="viewer.css">')) throw new Error('copy-viewer: viewer/index.html changed; update the desktop.css injection');
writeFileSync(index, html
  .replace('<link rel="stylesheet" href="viewer.css">', '<link rel="stylesheet" href="viewer.css">\n<link rel="stylesheet" href="desktop.css">')
  .replace('<script src="viewer.js"></script>', html.includes('<script src="desktop.js"></script>') ? '<script src="viewer.js"></script>' : '<script src="desktop.js"></script>\n<script src="viewer.js"></script>'));
console.log(`viewer ${src} -> ${out}`);
