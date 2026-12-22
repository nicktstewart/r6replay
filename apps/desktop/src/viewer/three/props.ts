// What players put up in a level, drawn as it looks in the game: reinforcements, barricades, Mira's Black Mirrors,
// Azami's Kiba Barriers, deployable shields and Talon-8s. Made here from simple shapes; nothing is taken from the game.
// Each is built in the replay's own axes for that object: x across, y up, z the way it faces (placed shields: y the
// way they face, z up).
import * as THREE from 'three';

type Clip = THREE.Plane[];

/** A small steady random number from a seed. */
const noise = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------- reinforcements ----------

/** A reinforced wall: ribbed dark steel in a red frame, with the red bars and clamps the game's has. */
export function steelTexture(hatch: boolean): THREE.CanvasTexture {
  const w = 512, h = hatch ? 512 : 768;
  return canvasTexture(w, h, (c) => {
    c.fillStyle = '#4b4f53'; c.fillRect(0, 0, w, h);
    const rib = 16;
    for (let y = 0; y < h; y += rib) {
      const g = c.createLinearGradient(0, y, 0, y + rib);
      g.addColorStop(0, '#7d8286'); g.addColorStop(0.25, '#62676b'); g.addColorStop(0.7, '#3f4347'); g.addColorStop(1, '#25282b');
      c.fillStyle = g; c.fillRect(0, y, w, rib);
    }
    const red = '#b03a3f', dark = '#7c2529';
    for (let i = 0; i < (hatch ? 16 : 26); i++) { // clamps
      const x = 40 + Math.floor(noise(i) * 8) * 54, y = 48 + Math.floor(noise(i + 50) * ((h - 96) / 48)) * 48;
      c.fillStyle = dark; c.fillRect(x, y + 3, 34, 11);
      c.fillStyle = red; c.fillRect(x, y, 34, 10);
      c.fillStyle = '#c9a24a'; c.beginPath(); c.arc(x + 46, y + 6, 4, 0, 7); c.fill();
    }
    const bar = (x: number, y: number, ww: number, hh: number) => { c.fillStyle = dark; c.fillRect(x, y, ww + 3, hh + 3); c.fillStyle = red; c.fillRect(x, y, ww, hh); };
    for (const k of hatch ? [0.5] : [0.25, 0.5, 0.75]) bar(0, h * k - 6, w, 11);
    bar(w / 2 - 17, 0, 10, h); bar(w / 2 + 8, 0, 10, h);
    const f = 20; // the frame
    bar(0, 0, w, f + 6); bar(0, h - f, w, f); bar(0, 0, f, h); bar(w - f, 0, f, h);
  });
}

// ---------- barricades ----------

let wood: THREE.CanvasTexture | null = null;
const woodTexture = () => (wood ??= Object.assign(canvasTexture(512, 512, (c) => {
  c.fillStyle = '#b78d5c'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 420; i++) { // grain along the boards
    const y = noise(i) * 512, l = 60 + noise(i + 900) * 380, x = noise(i + 400) * 560 - 50;
    c.strokeStyle = noise(i + 70) > 0.5 ? 'rgba(96,62,32,.28)' : 'rgba(226,190,140,.24)';
    c.lineWidth = 0.6 + noise(i + 30) * 1.8;
    c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + l / 3, y + noise(i + 5) * 8 - 4, x + (2 * l) / 3, y + noise(i + 6) * 8 - 4, x + l, y); c.stroke();
  }
  for (let i = 0; i < 9; i++) {
    const x = noise(i + 11) * 512, y = noise(i + 22) * 512;
    for (let r = 9; r > 1; r -= 2) { c.strokeStyle = 'rgba(84,52,26,.5)'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(x, y, r * 1.7, r, 0, 0, 7); c.stroke(); }
  }
}), { userData: { shared: true } }));

// Barricades break plank by plank. Measured on 3,900 barricades hit in 681 rounds (2026-12-22): rows 14.45 cm tall from
// 1.25 cm under the top; across, a stub on each post and three planks between them on single doors and windows, five on
// double ones. Bullets name the plank they hit (a cut's `type`), a knife its point. Checked against a recording of 17
// barricades broken on purpose on Club House (2026-12-22): 14 single ones and both double ones.
const ROW = 0.1445, ROW_TOP = 0.0125;
const EDGES = { window: [-0.45, -0.19, 0.18, 0.45], door: [-0.54, -0.18, 0.19, 0.55], low: [-0.57, -0.11, 0.16, 0.57], last: [-0.57, -0.08, 0.145, 0.56], wide: [-0.94, -0.56, -0.18, 0.2, 0.59, 0.94], widest: [-1.13, -0.71, -0.24, 0.24, 0.71, 1.13] };
/** Where the planks of a row end, across a barricade `w` metres wide. Doors' two lowest rows are cut elsewhere, so a low
 * punch leaves an L. */
export function plankEdges(w: number, row = 0): number[] {
  return w < 1.3 ? EDGES.window : w < 1.8 ? (row >= 13 ? EDGES.last : row === 12 ? EDGES.low : EDGES.door) : w < 2.4 ? EDGES.wide : EDGES.widest;
}
const planksIn = (w: number) => plankEdges(w).length + 1; // the stubs too
/** The planks (row x planks across + place) that a box of half sizes `rx`, `ry` around a point reaches. */
export function planksAt(x: number, y: number, w: number, h: number, rx = 0, ry = 0): number[] {
  const n = planksIn(w), rows = Math.max(1, Math.ceil((h - ROW_TOP) / ROW)), out: number[] = [];
  const row = (v: number) => Math.min(rows - 1, Math.max(0, Math.floor((-v - ROW_TOP) / ROW)));
  for (let r = row(y + ry); r <= row(y - ry); r++) {
    const e = plankEdges(w, r), col = (v: number) => e.filter((k) => v > k).length;
    for (let c = col(x - rx); c <= col(x + rx); c++) out.push(r * n + c);
  }
  return out;
}
const isStub = (plank: number, w: number) => { const c = plank % planksIn(w); return c === 0 || c === planksIn(w) - 1; };

/** One hit on a barricade, on its own boards (x across, y up from the top edge). `plank`: the replay's id of the plank a
 * bullet hit. `reach`: half sizes of what it breaks at once (a knife, a blast); `strong`: one hit takes the plank.
 * `from`: which side it came from (1 or -1), so planks fly the other way. */
export type BoardHit = { t: number; x: number; y: number; plank?: number; strong?: boolean; reach?: [number, number]; from: number };
const PINS = 48;
const LATE = 0.15; // bullets in the air as a plank goes still name it
/** When each plank goes (time, and the way it flies), and the bullet holes in planks still up. A plank goes with its
 * second bullet, or its first from a shotgun or a heavy rifle; a knife takes every plank within its reach. The stubs at the
 * posts stay up whatever hits them. A plank hit again well after that was still up (some pistols need three): it goes then. */
export function breakPlanks(hits: BoardHit[], w: number, h: number): { gone: Map<number, [number, number]>; pins: { x: number; y: number; t: number }[] } {
  const gone = new Map<number, [number, number]>(), once = new Set<string>(), pins: { x: number; y: number; t: number }[] = [];
  const sorted = [...hits].sort((a, b) => a.t - b.t);
  // a plank's place: the middle of the hits that name it (joints are jagged, so one near an end can lie past it)
  const place = new Map<number, [number, number, number]>();
  for (const q of sorted) if (!q.reach && q.plank !== undefined) { const m = place.get(q.plank) ?? [0, 0, 0]; place.set(q.plank, [m[0] + q.x, m[1] + q.y, m[2] + 1]); }
  for (const q of sorted) {
    if (q.reach) {
      for (const p of planksAt(q.x, q.y, w, h, q.reach[0], q.reach[1])) if (!isStub(p, w) && !gone.has(p)) gone.set(p, [q.t, -q.from]);
      continue;
    }
    pins.push({ x: q.x, y: q.y, t: q.t });
    const post = q.plank === 1 || q.plank === 2, m = q.plank === undefined || post ? undefined : place.get(q.plank); // 1 and 2 are single doors' posts, whole
    const p = planksAt(m ? m[0] / m[2] : q.x, m ? m[1] / m[2] : q.y, w, h)[0];
    if (post || isStub(p, w)) continue;
    const key = m ? `#${q.plank}` : `@${p}`, went = gone.get(p)?.[0];
    if (went !== undefined && q.t - went < LATE) continue;
    if (went !== undefined) gone.delete(p);
    if (q.strong || once.has(key)) gone.set(p, [q.t, -q.from]); else once.add(key);
  }
  return { gone, pins };
}

/** Planks nailed over an opening of `w` by `h` metres, hanging from its top, between two posts. Each vertex has its
 * plank's number, middle and seed (`aPlank`), which `setBreaks` turns into when it goes (`aGone`). */
export function boardsGeometry(w: number, h: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [], plank: number[] = [];
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, shade: number, along: boolean, seed: number, id: number, ends?: [number, number]) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    const p = g.attributes.position, base = pos.length / 3, du = noise(seed) * 3, dv = noise(seed + 9) * 3;
    for (let i = 0; i < p.count; i++) {
      // broken ends: each joint slants its own way
      const x = p.getX(i) + cx + (ends ? ends[p.getX(i) < 0 ? 0 : 1] * (p.getY(i) < 0 ? -1 : 1) : 0), y = p.getY(i) + cy;
      pos.push(x, y, p.getZ(i) + cz);
      const [a, b] = along ? [x, y] : [y, x];
      uv.push(a / 1.2 + du, b / 1.2 + p.getZ(i) + dv);
      col.push(shade, shade * 0.98, shade * 0.95);
      plank.push(id, cx, cy, noise(seed + 61));
    }
    for (const i of g.index!.array) idx.push(i + base);
    g.dispose();
  };
  const n = planksIn(w), rows = Math.max(1, Math.ceil((h - ROW_TOP) / ROW));
  for (let r = 0; r < rows; r++) {
    const top = -ROW_TOP - r * ROW, tall = Math.min(ROW, h + top) - 0.008;
    if (tall < 0.02) continue;
    const ends = [-w / 2 + 0.01, ...plankEdges(w, r), w / 2 - 0.01];
    const joint = (k: number) => (k === 0 || k === n ? 0 : (noise(r * 13 + k * 5) - 0.5) * 0.05), slant = (k: number) => (k === 0 || k === n ? 0 : (noise(r * 17 + k * 3) - 0.5) * 0.03);
    for (let c = 0; c < n; c++) {
      const a = ends[c] + joint(c), b = ends[c + 1] + joint(c + 1);
      box((a + b) / 2, top - tall / 2, (noise(r) - 0.5) * 0.008, b - a - 0.006, tall, 0.03, 0.8 + noise(r + 40) * 0.2 + noise(r * 7 + c) * 0.08, true, r * 7 + c, r * n + c, [slant(c), slant(c + 1)]);
    }
  }
  for (const s of [-1, 1]) box(s * (w / 2 - 0.045), -h / 2, 0.034, 0.09, h * 0.99, 0.036, 0.62, false, s * 7 + 100, -1); // the posts stay up
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aPlank', new THREE.Float32BufferAttribute(plank, 4));
  g.setAttribute('aGone', new THREE.Float32BufferAttribute(new Float32Array(plank.length / 2).map((_, i) => (i % 2 ? 1 : 1e9)), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** The boards' wood. As time passes (`uTime`, shared with the level's cuts) planks fly off, away from what hit them, and
 * bullets leave holes in the ones still up. */
export const boardsMaterial = (clippingPlanes: Clip, uTime: { value: number }, w: number) => {
  const map = woodTexture();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshLambertMaterial({ map, vertexColors: true, clippingPlanes, side: THREE.DoubleSide });
  const uPins = { value: Array.from({ length: PINS }, () => new THREE.Vector3()) }, uPinCount = { value: 0 };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime, uPins, uPinCount, uWidth: { value: w } });
    sh.vertexShader = sh.vertexShader.replace('void main() {', `attribute vec4 aPlank; attribute vec2 aGone; uniform float uTime;
varying vec2 vBoard; varying float vGone; varying float vPost;
void main() {
  vBoard = position.xy; vGone = uTime - aGone.x; vPost = aPlank.x < 0.0 ? 1.0 : 0.0;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  if (vGone > 0.0) {
    float s = aPlank.w * 2.0 - 1.0, a = vGone * (6.0 + 5.0 * s);
    vec3 q = transformed - vec3(aPlank.yz, 0.0);
    q.yz = mat2(cos(a), sin(a), -sin(a), cos(a)) * q.yz;
    q.xy = mat2(cos(a * s), sin(a * s), -sin(a * s), cos(a * s)) * q.xy;
    transformed = q + vec3(aPlank.yz, 0.0) + vec3(s * 0.8 * vGone, 0.9 * vGone - 4.9 * vGone * vGone, aGone.y * (2.2 + s) * vGone);
  }`);
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `varying vec2 vBoard; varying float vGone; varying float vPost;
uniform float uTime; uniform float uWidth; uniform vec3 uPins[${PINS}]; uniform int uPinCount;
void main() {
  if (vGone > 0.55) discard;
  for (int i = 0; i < ${PINS}; i++) {
    if (i >= uPinCount) break;
    vec2 d = vBoard - uPins[i].xy;
    if (uTime >= uPins[i].z && dot(d, d) < 0.0003) discard;
  }`).replace('#include <color_fragment>', `#include <color_fragment>
  if (vPost > 0.5) diffuseColor.rgb = vec3(0.62, 0.36, 0.03) * vColor.rgb;
  else { // a yellow X at chest height, two on a double one
    vec2 x = vec2(uWidth > 1.8 ? abs(vBoard.x) - uWidth * 0.25 : vBoard.x, vBoard.y + 1.0);
    float d = abs(abs(x.x) * 0.6 - abs(x.y)) * 0.857 + 0.005 * sin(x.x * 90.0) * sin(x.y * 70.0);
    if (d < 0.055 && abs(x.x) < 0.38) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.47, 0.03), 0.8);
  }`);
  };
  mat.customProgramCacheKey = () => 'boards';
  mat.userData.setPins = (l: { x: number; y: number; t: number }[]) => { l.slice(0, PINS).forEach((p, i) => uPins.value[i].set(p.x, p.y, p.t)); uPinCount.value = Math.min(PINS, l.length); };
  return mat;
};
/** Sets when each plank of a barricade goes. All that are left go when it comes down (`fell`), but the stubs at its posts. */
export function setBreaks(mesh: THREE.Mesh, hits: BoardHit[], w: number, h: number, fell: number | null) {
  const { gone, pins } = breakPlanks(hits, w, h), way = hits.length ? -hits[hits.length - 1].from : 1;
  const id = mesh.geometry.attributes.aPlank as THREE.BufferAttribute, at = mesh.geometry.attributes.aGone as THREE.BufferAttribute;
  for (let i = 0; i < id.count; i++) {
    const p = id.getX(i), own = p < 0 ? undefined : gone.get(p);
    let [t, d] = own ?? [1e9, 1];
    if (fell !== null && p >= 0 && !isStub(p, w) && fell < t) { t = fell; d = way; }
    at.setXY(i, t, d);
  }
  at.needsUpdate = true;
  (mesh.material as THREE.Material).userData.setPins(pins);
}

/** The edge of an opening's cover, in the colour of everything that breaks. */
export function rim(w: number, h: number, color: THREE.ColorRepresentation, clippingPlanes: Clip): THREE.Mesh {
  const s = new THREE.Shape([[-w / 2, 0], [w / 2, 0], [w / 2, -h], [-w / 2, -h]].map(([x, y]) => new THREE.Vector2(x, y)));
  const t = 0.022;
  s.holes.push(new THREE.Path([[-w / 2 + t, -t], [-w / 2 + t, -h + t], [w / 2 - t, -h + t], [w / 2 - t, -t]].map(([x, y]) => new THREE.Vector2(x, y))));
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.09, bevelEnabled: false }).translate(0, 0, -0.045);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, clippingPlanes }));
}

// ---------- Mira's Black Mirror ----------

/** The opening a Black Mirror cuts, in metres (the game's own destruction input), and its depth through the wall. */
export const MIRROR = { w: 1.34, h: 0.6, back: -0.35, front: 0.03 };

/** The mirror's two sides of glass alone. */
export function mirrorGlass(clippingPlanes: Clip, { w, h, back, front } = MIRROR): THREE.Mesh[] {
  // the outside: black glass with the sky's sheen across it (seen only from outside, so hers stays clear)
  const sheen = canvasTexture(256, 128, (c) => {
    const k = c.createLinearGradient(0, 0, 256, 128);
    k.addColorStop(0, '#0b0f14'); k.addColorStop(0.3, '#1a222b'); k.addColorStop(0.42, '#46535f'); k.addColorStop(0.47, '#5d6c79'); k.addColorStop(0.5, '#27313b'); k.addColorStop(0.62, '#3a4753'); k.addColorStop(0.66, '#161d25'); k.addColorStop(1, '#0a0e13');
    c.fillStyle = k; c.fillRect(0, 0, 256, 128);
  });
  const out = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: sheen, clippingPlanes }));
  out.position.z = back + 0.03;
  out.rotation.y = Math.PI;
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x9fd8d2, transparent: true, opacity: 0.14, depthWrite: false, clippingPlanes }));
  inside.position.z = front - 0.03;
  inside.renderOrder = 6;
  return [out, inside];
}

/** The panes in the game's own model of it, which stand together in the middle of its frame. */
export const REAL_MIRROR = { w: 1.46, h: 0.48, back: -0.045, front: 0.045 };
/** One-way glass through a wall: from Mira's side (+z) a clear, faintly tinted window; from the other a black mirror.
 * Its steel frame carries its owner's team colour on both sides, and the gas canister sits under the glass on hers. */
export function blackMirror(team: THREE.Color, clippingPlanes: Clip): THREE.Group {
  const g = new THREE.Group(), { w, h, back, front } = MIRROR, deep = front - back, mid = (front + back) / 2;
  const steel = new THREE.MeshLambertMaterial({ color: 0x33383d, clippingPlanes });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const f = 0.06;
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(w + 2 * f, f, deep), steel, 0, s * (h + f) / 2, mid);
    add(new THREE.BoxGeometry(f, h, deep), steel, s * (w + f) / 2, 0, mid);
  }
  const line = new THREE.MeshBasicMaterial({ color: team, clippingPlanes });
  for (const z of [front + 0.004, back - 0.004]) for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(w + 2 * f, 0.016, 0.008), line, 0, s * (h / 2 + f), z);
    add(new THREE.BoxGeometry(0.016, h + 2 * f, 0.008), line, s * (w / 2 + f), 0, z);
  }
  g.add(...mirrorGlass(clippingPlanes));
  const can = add(new THREE.CylinderGeometry(0.045, 0.045, 0.26, 14), new THREE.MeshLambertMaterial({ color: 0xc8452f, clippingPlanes }), 0, -h / 2 - 0.035, front + 0.05);
  can.rotation.z = Math.PI / 2;
  return g;
}

// ---------- Azami's Kiba Barrier ----------

/** Hardened foam: a rough flat disc 2.3 m across and 8 cm thick, facing z (from the bullets that hit them: 32 marks,
 * all within 4 cm of its plane and up to 1.18 m from its middle). */
export const KIBA_RADIUS = 1.15;
export function kibaBarrier(team: THREE.Color, clippingPlanes: Clip): THREE.Group {
  const g = new THREE.Group(), rings = 7, around = 30;
  const pos: number[] = [], idx: number[] = [], edge: THREE.Vector3[] = [];
  const at = (s: number, r: number, a: number) => {
    const k = a % around, q = (k / around) * Math.PI * 2, last = r === rings;
    const radius = (r / rings) * KIBA_RADIUS * (1 + (last ? (noise(k * 3 + 1) - 0.5) * 0.09 : (noise(r * 31 + k) - 0.5) * 0.1));
    return new THREE.Vector3(Math.cos(q) * radius, Math.sin(q) * radius, s * (last ? 0.012 : 0.03 + noise(r * 17 + k * 5 + s * 90) * 0.035));
  };
  for (const s of [-1, 1]) {
    const base = pos.length / 3;
    pos.push(0, 0, s * 0.055);
    for (let r = 1; r <= rings; r++) for (let a = 0; a < around; a++) pos.push(...at(s, r, a).toArray());
    const v = (r: number, a: number) => (r === 0 ? base : base + 1 + (r - 1) * around + (a % around));
    for (let r = 1; r <= rings; r++) for (let a = 0; a < around; a++) {
      const quad = r === 1 ? [[v(0, 0), v(1, a), v(1, a + 1)]] : [[v(r - 1, a), v(r, a), v(r, a + 1)], [v(r - 1, a), v(r, a + 1), v(r - 1, a + 1)]];
      for (const t of quad) idx.push(...(s > 0 ? t : [t[0], t[2], t[1]]));
    }
  }
  for (let a = 0; a < around; a++) edge.push(at(1, rings, a).setZ(0));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  g.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0x82878d, side: THREE.DoubleSide, flatShading: true, clippingPlanes })));
  const rope = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge, true, 'catmullrom', 0.2), 90, 0.016, 5, true);
  g.add(new THREE.Mesh(rope, new THREE.MeshBasicMaterial({ color: team, clippingPlanes })));
  return g;
}

// ---------- shields ----------

/** A deployable shield: a dark ballistic plate on two feet, with the clear strip players look and shoot over. */
export function deployableShield(w: number, h: number, team: THREE.Color, clippingPlanes: Clip): THREE.Group {
  const g = new THREE.Group();
  const plate = new THREE.MeshLambertMaterial({ color: 0x3a4046, clippingPlanes }), rib = new THREE.MeshLambertMaterial({ color: 0x565e66, clippingPlanes });
  const line = new THREE.MeshBasicMaterial({ color: team, clippingPlanes });
  const add = (sx: number, sy: number, sz: number, mat: THREE.Material, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); g.add(m); return m; };
  const low = h * 0.66, bar = 0.05;
  add(w, 0.045, low, plate, 0, 0, low / 2);
  for (const s of [-1, 1]) {
    add(bar, 0.06, h - low, rib, s * (w - bar) / 2, 0, (h + low) / 2);
    add(0.07, 0.075, low * 0.9, rib, s * w * 0.27, 0, low / 2);
    add(0.06, 0.42, 0.045, rib, s * w * 0.36, -0.14, 0.022); // feet, behind it
  }
  add(w, 0.06, bar, rib, 0, 0, h - bar / 2);
  add(w * 0.5, 0.07, 0.1, rib, 0, 0, low * 0.5);
  const glass = add(w - 2 * bar, 0.02, h - low - bar, new THREE.MeshLambertMaterial({ color: 0xa9d4ee, transparent: true, opacity: 0.3, depthWrite: false, clippingPlanes }), 0, 0, (h + low - bar) / 2);
  glass.renderOrder = 6;
  frame(g, w, h, 0.07, line);
  return g;
}

/** Osa's Talon-8: clear bulletproof glass in a steel frame. */
export function talonShield(w: number, h: number, team: THREE.Color, clippingPlanes: Clip): THREE.Group {
  const g = new THREE.Group();
  const steel = new THREE.MeshLambertMaterial({ color: 0x4c545c, clippingPlanes });
  const add = (sx: number, sy: number, sz: number, mat: THREE.Material, x: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, 0, z); g.add(m); return m; };
  for (const s of [-1, 1]) add(0.05, 0.05, h, steel, s * (w - 0.05) / 2, h / 2);
  add(w, 0.05, 0.05, steel, 0, h - 0.025);
  add(w, 0.07, 0.16, steel, 0, 0.08);
  add(w - 0.1, 0.03, h - 0.2, new THREE.MeshLambertMaterial({ color: 0xa9d4ee, transparent: true, opacity: 0.28, depthWrite: false, clippingPlanes }), 0, h / 2 + 0.05).renderOrder = 6;
  frame(g, w, h, 0.06, new THREE.MeshBasicMaterial({ color: team, clippingPlanes }));
  return g;
}

/** A thin line around an upright plate standing on z = 0. */
function frame(g: THREE.Group, w: number, h: number, d: number, mat: THREE.Material) {
  const t = 0.018;
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.BoxGeometry(t, d, h), mat);
    side.position.set(s * w / 2, 0, h / 2);
    const level = new THREE.Mesh(new THREE.BoxGeometry(w + t, d, t), mat);
    level.position.set(0, 0, s < 0 ? t / 2 : h);
    g.add(side, level);
  }
}
