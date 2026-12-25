// Imports the map bounds drawn in the bounds editor into sight/bounds.json, straightened: each cut is simplified
// (to within 0.6 m) and its edges within 12° of north-south or east-west are made exactly so, the least change that
// gives straight, square edges.
//
//   node scripts/import-bounds.mjs <editor bounds.json>
//
// sight/bounds.json: { "<Map>": { "grow": [north, east, south, west] metres past the usual frame, "cut": [polygon] } }
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'sight', 'bounds.json');
const drawn = JSON.parse(readFileSync(process.argv[2], 'utf8'));
// the plans the bounds were drawn on (the editor's), for the frame's old north edge
const plans = JSON.parse(readFileSync(join(dirname(process.argv[2]), '..', 'detailed', 'plans.json'), 'utf8')).maps;
// more of the map than the usual frame shows, by hand
const GROW = { Oregon: [6, 0, 0, 5], Lair: [6, 0, 0, 0], 'Calypso-Casino': [0, 9, 0, 0] };

function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const d = (p, a, b) => { const [dx, dy] = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(dx, dy) || 1e-9; return Math.abs(dx * (a[1] - p[1]) - dy * (a[0] - p[0])) / l; };
  let far = 0, at = 0;
  for (let i = 1; i < pts.length - 1; i++) { const v = d(pts[i], pts[0], pts[pts.length - 1]); if (v > far) { far = v; at = i; } }
  if (far <= tol) return [pts[0], pts[pts.length - 1]];
  return [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}
function straighten(poly) {
  // a closed ring: split at the point farthest from the first so both halves simplify well
  let k = 0, far = 0;
  poly.forEach((p, i) => { const v = Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1]); if (v > far) { far = v; k = i; } });
  const ring = [...simplify(poly.slice(0, k + 1), 0.6).slice(0, -1), ...simplify([...poly.slice(k), poly[0]], 0.6).slice(0, -1)].map((p) => [...p]);
  const tan = Math.tan((12 * Math.PI) / 180);
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
      if (dy <= dx * tan) { const y = (a[1] + b[1]) / 2; a[1] = y; b[1] = y; }
      else if (dx <= dy * tan) { const x = (a[0] + b[0]) / 2; a[0] = x; b[0] = x; }
    }
  }
  const r = (v) => Math.round(v * 100) / 100;
  return ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05; }).map(([x, y]) => [r(x), r(y)]);
}

const result = {};
for (const [map, ops] of Object.entries(drawn)) {
  if (ops.some((o) => o.op !== 'cut')) console.warn(`${map}: only cuts are read; its in-bounds areas are skipped`);
  const grow = GROW[map] ?? [0, 0, 0, 0];
  let cut = ops.filter((o) => o.op === 'cut').map((o) => straighten(o.pts)).filter((c) => c.length > 2);
  // a cut that ran to the old north edge runs on to the new one
  if (grow[0] > 0 && plans[map]) {
    const top = plans[map].floors[0].offset[1] / plans[map].floors[0].matrix[0][0];
    cut = cut.map((c) => c.map(([x, y]) => [x, y >= top - 1.5 ? Math.round((top + grow[0] + 1) * 100) / 100 : y]));
  }
  result[map] = { grow, cut };
}
for (const [map, g] of Object.entries(GROW)) result[map] ??= { grow: g, cut: [] };
writeFileSync(out, JSON.stringify(result) + '\n');
for (const [m, v] of Object.entries(result)) console.log(m, v.cut.map((c) => c.length).join(' '));
