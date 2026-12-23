// Destruction in the 3D view: the round's holes, blasts and the game's own cuts, opened in the level's soft walls,
// hatches and floors by a shader.
//
// The replay's holes are discs of hits on a wall's plane (r6-dissect docs/format/destruction.md); blasts that can
// destroy soft walls open a sphere around them, and open a hatch they touch whole. All cuts sit in one float texture,
// sorted by when they open, and the soft-wall and hatch materials discard what falls inside an open cut.
// Ported from r6-dissect's viewer/viewer3d.js (MIT, nicktstewart; see NOTICE.md).
import * as THREE from 'three';
import type { Gadget, RoundState } from '../model';
import { MIRROR } from './props';
import { isHatch, isSlab, type Panel } from './level';
import type { Steps } from './slices';

const CUT_W = 1024;
const GRID_CELL = 4;

export type CutUniforms = ReturnType<typeof makeCutUniforms>;
export function makeCutUniforms() {
  return {
    uCuts: { value: new THREE.DataTexture(new Float32Array(4), 1, 1, THREE.RGBAFormat, THREE.FloatType) },
    uCutCount: { value: 0 },
    uTime: { value: 0 },
    // the cuts are filed under the 4 m squares (across the ground) they reach, so a pixel tests only those near it
    uGridOrigin: { value: new THREE.Vector2() },
    uGridDim: { value: new THREE.Vector2() },
    uGridStart: { value: 0 },
    // plates are drawn only inside breakable floors and hatches (their boxes, min and max): elsewhere the game's
    // untextured plates are blockers it never draws, such as one over Villa's stairwell
    uSlabs: { value: Array.from({ length: 256 }, () => new THREE.Vector4()) },
    uSlabCount: { value: 0 },
    // the over-the-drone camera's peek: everything in a cone from the camera (uPeekA) to the drone (uPeekB) is left
    // out, so furniture and walls in between never hide it. uPeekOn 0 turns it off.
    uPeekOn: { value: 0 },
    uPeekA: { value: new THREE.Vector3() },
    uPeekB: { value: new THREE.Vector3() },
    uPeekFloor: { value: 0 }, // nothing at or below this height is left out: the floor under the drone stays
  };
}

/** Adds the cuts to a material. mode: 0 faces (every cut), 1 reinforcements (hard breaches), 2 studs and joists
 * (breaking cuts), 3 plates (only inside slabs; floor cuts), 4 boards (outside slabs; floor cuts), 5 structure on a
 * damaged soft wall, 9 only the drone camera's peek. */
export function cutMaterial(mat: THREE.Material, mode: number, U: CutUniforms) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U, { uCutMode: { value: mode } });
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'varying vec3 vCutWorld;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vCutWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', `uniform highp sampler2D uCuts; uniform int uCutCount; uniform float uTime; uniform int uCutMode;
uniform vec2 uGridOrigin; uniform vec2 uGridDim; uniform int uGridStart; uniform vec4 uSlabs[256]; uniform int uSlabCount;
uniform float uPeekOn; uniform vec3 uPeekA; uniform vec3 uPeekB; uniform float uPeekFloor;
varying vec3 vCutWorld;
vec4 cutAt(int i) { return texelFetch(uCuts, ivec2(i % ${CUT_W}, i / ${CUT_W}), 0); }
// an integer hash of a cell, the same in cutHash (JavaScript) to the bit
float cutHash(vec2 c, uint k) {
  uint h = uint(int(c.x)) * 0x8da6b343u ^ uint(int(c.y)) * 0xd8163841u ^ k * 0xcb1ab31fu;
  h ^= h >> 16; h *= 0x7feb352du; h ^= h >> 15; h *= 0x846ca68bu; h ^= h >> 16;
  return float(h >> 8) / 16777216.0;
}
// a hole broken into chunks, as the game breaks walls: the wall's plane is split into cells around jittered seeds,
// on one grid per cell size anchored in the world, so holes that overlap take the same cells and merge cleanly. A
// cell falls out when its seed lies inside the hole's radius, which varies from cell to cell: ragged straight edges.
// chunkedJS is the same in JavaScript.
bool chunked(vec2 p, vec2 o, vec2 r, float s) {
  vec2 c = (p + o) / s, ic = floor(c), bq = vec2(0.0), bc = vec2(0.0);
  uint k = uint(s * 100.0 + 0.5) * 4u;
  float best = 1e9;
  for (int a = -1; a <= 1; a++) for (int e = -1; e <= 1; e++) {
    vec2 cc = ic + vec2(float(a), float(e));
    vec2 q = cc + 0.15 + 0.7 * vec2(cutHash(cc, k + 1u), cutHash(cc, k + 2u));
    float dd = dot(q - c, q - c);
    if (dd < best) { best = dd; bq = q; bc = cc; }
  }
  return length((bq * s - o) / r) < 0.72 + 0.4 * cutHash(bc, k + 3u);
}
void applyCuts() {
  if (uPeekOn > 0.5 && vCutWorld.z > uPeekFloor) { // the peek: a cone 0.8 m across at the camera, 0.6 m at the drone,
    // up to the drone; never the floor it is on
    vec3 ab = uPeekB - uPeekA;
    float len = length(ab), t = dot(vCutWorld - uPeekA, ab) / (len * len);
    if (t > -0.05 && t < 1.0) {
      float r = mix(0.4, 0.3, clamp(t, 0.0, 1.0));
      vec3 off = vCutWorld - uPeekA - ab * t;
      if (dot(off, off) < r * r) discard;
    }
  }
  if (uCutMode == 9) return; // parts no cut opens: only the peek
  if (uCutMode == 3) {
    bool under = false;
    for (int i = 0; i < 128; i++) {
      if (i >= uSlabCount) break;
      vec3 lo = uSlabs[2 * i].xyz - vec3(0.2, 0.2, 0.5), hi = uSlabs[2 * i + 1].xyz + vec3(0.2, 0.2, 0.5);
      if (all(greaterThanEqual(vCutWorld, lo)) && all(lessThanEqual(vCutWorld, hi))) { under = true; break; }
    }
    if (!under) discard;
  }
  if (uCutMode == 4) { // board floors leave out hatches and breakable floors, which draw their own boards
    for (int i = 0; i < 128; i++) {
      if (i >= uSlabCount) break;
      vec3 lo = uSlabs[2 * i].xyz - vec3(0.0, 0.0, 0.5), hi = uSlabs[2 * i + 1].xyz + vec3(0.0, 0.0, 0.5);
      if (all(greaterThanEqual(vCutWorld, lo)) && all(lessThanEqual(vCutWorld, hi))) discard;
    }
  }
  if (uCutCount == 0) return;
  vec2 g = floor((vCutWorld.xy - uGridOrigin) / ${GRID_CELL.toFixed(1)});
  if (g.x < 0.0 || g.y < 0.0 || g.x >= uGridDim.x || g.y >= uGridDim.y) return;
  vec4 cell = cutAt(uGridStart + int(g.y * uGridDim.x + g.x));
  int c0 = int(cell.x + 0.5), cn = int(cell.y + 0.5);
  if (uCutMode == 5) { // structure: only what lies on a damaged soft wall (its box, and 12 cm off each face)
    bool on = false;
    int w0 = int(cell.z + 0.5), wn = int(cell.w + 0.5);
    for (int k = 0; k < 64; k++) {
      if (k >= wn) break;
      vec4 a = cutAt(w0 + 2 * k), b = cutAt(w0 + 2 * k + 1);
      if (all(greaterThanEqual(vCutWorld, a.xyz)) && all(lessThanEqual(vCutWorld, b.xyz))) { on = true; break; }
    }
    if (!on) return;
  }
  for (int k = 0; k < 1024; k++) {
    if (k >= cn) break;
    int b = int(cutAt(c0 + k).x + 0.5) * 5;
    vec4 t0 = cutAt(b);
    if (uTime < t0.w) break; // each square's cuts are sorted by when they open
    vec3 d = vCutWorld - t0.xyz;
    vec4 t4 = cutAt(b + 4);
    if (dot(d, d) > t4.w * t4.w) continue; // out of the cut's reach
    vec4 t3 = cutAt(b + 3);
    int kf = int(t3.w + 0.5), kind = kf % 16, flags = kf / 16;
    // what a cut opens: wall and floor faces take every cut; studs and joists (mode 2) only breaking ones; a
    // reinforcement (mode 1) only hard breaches; floor boards over joists (mode 3) only cuts on a floor; structure on a
    // damaged soft wall (mode 5) the wall's own cuts
    if (uCutMode == 1 && (flags & 2) == 0) continue;
    if (uCutMode == 2 && (flags & 1) == 0) continue;
    if ((uCutMode == 3 || uCutMode == 4) && (flags & 4) == 0) continue;
    if (uCutMode == 5 && (flags & 6) != 0) continue; // structure: not floors' or reinforcements' cuts
    if ((uCutMode == 0 || uCutMode >= 3) && (flags & 8) != 0) continue;
    vec4 t1 = cutAt(b + 1);
    if (kind == 1) { if (dot(d, d) < t1.w * t1.w) discard; continue; }
    vec4 t2 = cutAt(b + 2);
    if (kind == 4) { // chunks: on the cut's plane (u, v), within its depth; a ball's section shrinks with depth
      float z = dot(d, t3.xyz);
      if (abs(z) > t2.w) continue;
      vec2 r = vec2(t1.w, t4.y > 0.0 ? t4.y : t1.w); // an ellipse when it has a second radius (along v)
      if (t4.z > 0.5) { float rr = 1.0 - z * z / (t1.w * t1.w); if (rr <= 0.0) continue; r *= sqrt(rr); }
      if (chunked(vec2(dot(d, t1.xyz), dot(d, t2.xyz)), vec2(dot(t0.xyz, t1.xyz), dot(t0.xyz, t2.xyz)), r, t4.x)) discard;
      continue;
    }
    if (kind == 2) { if (abs(dot(d, t1.xyz)) < t1.w && abs(dot(d, t2.xyz)) < t2.w && abs(dot(d, t3.xyz)) < t4.z) discard; continue; } // a box on (u, v, n)
    if (kind == 5) { // a mask: cells of t4.y metres over the box (u, v, n), one bit each, 24 to a float
      vec2 xy = vec2(dot(d, t1.xyz) + t1.w, dot(d, t2.xyz) + t2.w);
      if (abs(dot(d, t3.xyz)) >= t4.z || xy.x < 0.0 || xy.y < 0.0 || xy.x >= 2.0 * t1.w || xy.y >= 2.0 * t2.w) continue;
      int nx = int(2.0 * t1.w / t4.y + 0.5), bit = int(xy.y / t4.y) * nx + int(xy.x / t4.y);
      vec4 m = cutAt(int(t4.x + 0.5) + bit / 96);
      int w = (bit % 96) / 24;
      float f = w == 0 ? m.x : w == 1 ? m.y : w == 2 ? m.z : m.w;
      if (((int(f) >> (bit % 24)) & 1) == 1) discard; // f holds an integer below 2^24 exactly: adding 0.5 to 2^24 - 1 rounds up
      continue;
    }
    if (abs(dot(d, t3.xyz)) > t2.w) continue;
    float x = dot(d, t1.xyz), y = dot(d, t2.xyz);
    if (kind == 3) { if (pow(abs(x) / t1.w, t4.y) + pow(abs(y) / t4.x, t4.y) < 1.0) discard; continue; } // an opening
    if (x * x + y * y > t1.w * t1.w) continue;
    int s0 = int(t4.x + 0.5), n = int(t4.y + 0.5);
    for (int j = 0; j < 256; j++) { if (j >= n) break; vec4 c = cutAt(s0 + j); vec2 q = vec2(x, y) - c.xy; if (dot(q, q) < c.z * c.z) discard; }
  }
}
void main() {`)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  applyCuts();');
  };
  mat.customProgramCacheKey = () => `cut${mode}`;
}

// Openings by gadget: width across the wall, and the shape's roundness (2 an ellipse, higher squarer). Grenades blow
// round holes, charges and tools square ones. Heights come from the parser's class of the opening.
const OPENING: Record<string, [number, number]> = {
  'Impact Grenade': [1.1, 2.5], 'KS79 Lifeline': [1.1, 2.5], 'Nitro Cell': [1.2, 2.5], 'Frag Grenade': [0.8, 2],
  'Breach Charge': [1.15, 5], 'Hard Breach Charge': [1.2, 5], 'Exothermic Charge': [1.4, 6], 'Breaching Round': [1.1, 4],
  'Breaching Hammer': [1.0, 3], 'X-KAIROS': [1.2, 4], 'S.E.L.M.A.': [1.1, 4], 'RCE-Ratero': [1.0, 3],
};
const HARD = new Set(['Hard Breach Charge', 'Exothermic Charge', 'X-KAIROS', 'S.E.L.M.A.']);
// a blast's sphere where no opening was recorded (a floor, a grenade in the open): radius in metres
const BLAST_RADIUS: Record<string, number> = { 'Impact Grenade': 0.75, 'KS79 Lifeline': 0.75, 'Nitro Cell': 0.9, 'Frag Grenade': 0.4, 'Breach Charge': 0.9,
  'Hard Breach Charge': 0.9, 'Exothermic Charge': 1.0, 'Breaching Hammer': 0.6, Claymore: 0.45, 'Cluster Charge': 0.5, 'Breaching Round': 0.7 };
const CUT_STUDS = 1, CUT_HARD = 2, CUT_SLAB = 4, CUT_FRAME = 8; // CUT_FRAME: a cut on a panel's frame, not its faces
const BREACH_EDGE = 0.03; // how far a hard breach opens past its input
const BREACH_ROUND = 6; // the shape of its opening: a square with rounded corners (2 would be an ellipse)
const BREACH_LIP = 0.2; // the foot of a reinforcement that Thermite's charge leaves standing
const CHUNK_EDGE = 0.2; // how far the game's chunks break past an ellipsoid input's edge

type V3 = { x: number; y: number; z: number };
type Cut = {
  t: number; o: V3; u: V3; v: V3; n: V3; r: number; r2?: number; depth: number; kind: number; flags: number;
  cell?: number; discs: number[][]; half?: number; b?: number; p?: number; ball?: boolean; reach?: number; bits?: Uint8Array;
};
const KNIFE = '34118943362', WHOLE = 4294967295; // a knife's input; the `type` of cuts that name no plank
/** How one of the game's cuts hits a barricade: a bullet's plank, or the half sizes of what breaks at once. A knife takes
 * the planks within 9.5 cm of its point up and down, 11.5 cm sideways (their ends are ragged and overlap): over 2,800 punches, 3 of 1,200 planks nearer than that were hit again later,
 * and 14 to 25 % of those past it. Bullets of strength 500 and more (shotguns, marksman rifles, revolvers) take a plank in one hit: 1 % of planks
 * were hit again, against 16 % after one bullet of 175. Null: a blast too weak to break boards. */
export function boardHit(c: { source: string; type?: number; scale?: number }, inp: Input | undefined): { plank?: number; strong?: boolean; reach?: [number, number] } | null {
  if (c.type !== undefined && c.type < WHOLE) return { plank: c.type, strong: Math.max(0, ...(inp?.strength || [])) >= 500 };
  if (c.source === KNIFE || !inp) return { reach: [0.115, 0.095] };
  if (Math.max(0, ...(inp.strength || [])) < 100) return null;
  const k = c.scale || 1;
  return { reach: inp.box ? [inp.box[0] * k, inp.box[1] * k] : [inp.radius * k, inp.radius * k] };
}

/** The game's destruction inputs by id (r6-maps): strength, box, radius, fragments. */
export type Input = { strength?: number[]; box?: number[]; offset?: number[]; radius: number; fragments?: number; minChunks?: number; pieces?: number[] };
export type CutContext = {
  S: RoundState; hasModel: boolean; panels: Panel[]; objects: Set<string>; sheets: Map<string, number[]>; inputs: Record<string, Input>;
  fortify: Gadget[];
};

/** An opening from the parser's class: [bottom, top] above the floor, and width. */
function openingOf(cls: string, h: number, width: number): [number, number, number] | null {
  switch (cls) {
    case 'walkable': return [-0.05, 1.95, width];
    case 'crouchWalkable': return [-0.05, 1.2, width];
    case 'vaultable': { const sill = Math.min(1.35, Math.max(0.3, h - 0.55)); return [sill, sill + 1.15, width]; }
    case 'foot': return [-0.05, 0.55, Math.min(width, 0.75)];
    case 'crouch': case 'head': return [h - 0.3, h + 0.3, 0.6]; // a peek hole at its height
    default: return null;
  }
}

type ShotHole = { t: number; flags: number; u: V3; v: V3; n: V3; pn: Panel; d: number; depth: number; piece: number; lo: number[]; hi: number[] };

// Plaster left between two shots' holes on a face, or between a hole and the panel's edge, falls when it is narrower
// than the input's largest chunk (pellets: 0.25 m), as a strip beside a charge's box does. On Kafe three shotgun
// shots 15 to 25 cm apart made one 1.8 m hole in game. Each such strip is cut as an ellipse of chunks across the gap,
// 0.8 times as tall as the two holes' overlap, so that it stays inside their round edges.
function bridges(cuts: Cut[], shots: ShotHole[]) {
  const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
  // an ellipse of chunks on the face, centred at (cu, cv) with radii ru, rv along the face's axes
  const strip = (sh: ShotHole, t: number, cu: number, cv: number, ru: number, rv: number) => {
    const { u, v, n } = sh;
    const o = { x: u.x * cu + v.x * cv + n.x * sh.d, y: u.y * cu + v.y * cv + n.y * sh.d, z: u.z * cu + v.z * cv + n.z * sh.d };
    cuts.push({ t, o, u, v, n, r: ru, r2: rv, depth: sh.depth, kind: 4, flags: sh.flags & ~CUT_STUDS, cell: 0.04, discs: [] });
  };
  const put = (sh: ShotHole, t: number, k: number, ck: number, ro: number, rk: number, rw: number) => (k === 0 ? strip(sh, t, ck, ro, rk, rw) : strip(sh, t, ro, ck, rw, rk));
  for (let i = 0; i < shots.length; i++) {
    const a = shots[i];
    // to the panel's edges, along the face's two axes: centred on the edge, so the strip is cut to its end
    const ends = [a.u, a.v].map((ax) => {
      const w = [ax.x, ax.y, ax.z], lo = [0, 1, 2].reduce((acc, k) => acc + Math.min(w[k] * a.pn.min[k], w[k] * a.pn.max[k]), 0);
      return [lo, lo + [0, 1, 2].reduce((acc, k) => acc + Math.abs(w[k]) * (a.pn.max[k] - a.pn.min[k]), 0)];
    });
    for (let k = 0; k < 2; k++) {
      const o = 1 - k, mid = (a.lo[o] + a.hi[o]) / 2, rw = (a.hi[o] - a.lo[o]) * 0.4;
      const [pmin, pmax] = ends[k], reach = (a.hi[k] - a.lo[k]) * 0.3;
      if (a.lo[k] > pmin && a.lo[k] - pmin < a.piece) put(a, a.t, k, pmin, mid, a.lo[k] - pmin + reach, rw);
      if (a.hi[k] < pmax && pmax - a.hi[k] < a.piece) put(a, a.t, k, pmax, mid, pmax - a.hi[k] + reach, rw);
    }
    // to the other shots on the same face
    for (let j = 0; j < i; j++) {
      const b = shots[j];
      if (Math.abs(dot(a.n, b.n)) < 0.99 || Math.abs(a.d - b.d) > 0.05) continue;
      const piece = Math.max(a.piece, b.piece), t = Math.max(a.t, b.t), sh = a.t >= b.t ? a : b;
      for (let k = 0; k < 2; k++) {
        const [p, q] = a.lo[k] > b.hi[k] ? [b, a] : [a, b]; // p before q along this axis
        const gap = q.lo[k] - p.hi[k], o = 1 - k;
        const wlo = Math.max(p.lo[o], q.lo[o]), whi = Math.min(p.hi[o], q.hi[o]);
        if (gap <= 0 || gap >= piece || whi <= wlo) continue;
        const from = (p.lo[k] + p.hi[k]) / 2, to = (q.lo[k] + q.hi[k]) / 2; // between the two holes' middles
        put(sh, t, k, (from + to) / 2, (wlo + whi) / 2, (to - from) / 2, (whi - wlo) * 0.4);
      }
    }
  }
}

// The game's own cuts (r6-dissect `cuts`, decoded from the replay's RealBlast records), each sized by the input
// that made it (r6-maps `inputs`, read from the player's game files):
// - bullets and pellets break fragments around the hit: a disc of `fragments` times the cut's scale, along the shot;
// - box inputs cut a box of their half sizes on the cut's axes, moved by their offset; other inputs a sphere of
//   their radius; both times the scale;
// - inputs weaker than 100 only break glass and barricades, and cuts on furniture and glass are left out;
// - studs and joists break only under inputs of strength 1000 and more (shotguns, grenades, charges);
// - an object the replay marks collapsed opens whole: the panel it is, or the panel it lies in.
// Cuts of hard breaches (strength 1000000 and more) open reinforcements; a hard breach the replay has no cut for
// still opens by the rules.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function recordCuts(cuts: Cut[], r: any, low: number, C: CutContext) {
  const X = { x: 1, y: 0, z: 0 }, Y = { x: 0, y: 1, z: 0 }, Z = { x: 0, y: 0, z: 1 };
  const byId = new Map(C.panels.map((pn) => [String(pn.entity), pn]));
  const inside = (pn: Panel, p: V3, m: number) => p.x >= pn.min[0] - m && p.x <= pn.max[0] + m && p.y >= pn.min[1] - m && p.y <= pn.max[1] + m && p.z >= pn.min[2] - m && p.z <= pn.max[2] + m;
  const vol = (pn: Panel) => (pn.max[0] - pn.min[0] + 0.01) * (pn.max[1] - pn.min[1] + 0.01) * (pn.max[2] - pn.min[2] + 0.01);
  // the panel a cut or object is on: by its id, else the smallest panel around its position
  // (a plaster face can span two panels of studs side by side: the one the position is on)
  const byFace = new Map<string, Panel[]>();
  for (const pn of C.panels) for (const f of pn.faces || []) { const l = byFace.get(String(f)); if (l) l.push(pn); else byFace.set(String(f), [pn]); }
  const off = (pn: Panel, p: V3) => [p.x, p.y, p.z].reduce((a, v, k) => a + Math.max(pn.min[k] - v, 0, v - pn.max[k]) ** 2, 0);
  const panelOf = (id: unknown, p: V3): Panel | null => {
    if (byId.has(String(id))) return byId.get(String(id))!;
    const own = byFace.get(String(id));
    if (own) return own.reduce((a, b) => (off(b, p) < off(a, p) ? b : a));
    if (C.objects.has(String(id))) return null;
    let best: Panel | null = null;
    for (const pn of C.panels) if (inside(pn, p, 0.12) && (!best || vol(pn) < vol(best))) best = pn;
    return best;
  };
  const isObject = (id: unknown) => C.objects.has(String(id));
  // the wall panel a box cut overlaps most
  const wallUnder = (o: V3, axes: V3[], hs: number[]) => {
    const ext = [0, 1, 2].map((k) => axes.reduce((acc, a, i) => acc + Math.abs([a.x, a.y, a.z][k]) * hs[i], 0));
    const oc = [o.x, o.y, o.z];
    let best: Panel | null = null, bestV = 0;
    for (const pn of C.panels) {
      if (pn.shape !== 'wall') continue;
      let v = 1;
      for (let k = 0; k < 3 && v > 0; k++) v *= Math.max(0, Math.min(pn.max[k], oc[k] + ext[k]) - Math.max(pn.min[k], oc[k] - ext[k]));
      if (v > bestV) { bestV = v; best = pn; }
    }
    return best;
  };
  const basis = (d: V3) => {
    const n = Math.hypot(d.x, d.y, d.z) > 0.5 ? d : Z;
    const a = Math.abs(n.z) < 0.9 ? Z : X;
    let u = { x: a.y * n.z - a.z * n.y, y: a.z * n.x - a.x * n.z, z: a.x * n.y - a.y * n.x };
    const l = Math.hypot(u.x, u.y, u.z);
    u = { x: u.x / l, y: u.y / l, z: u.z / l };
    return { n, u, v: { x: n.y * u.z - n.z * u.y, y: n.z * u.x - n.x * u.z, z: n.x * u.y - n.y * u.x } };
  };
  // the normal of a panel: a wall's thin axis across the ground, up for floors
  const normalOf = (pn: Panel | null, slab: boolean, p: V3) => {
    if (slab) return Z;
    if (!pn) { // the nearest wall within 1 m
      let best = 1;
      for (const w of C.panels) {
        if (w.shape !== 'wall') continue;
        const out = Math.sqrt([0, 1, 2].reduce((a, k) => a + Math.max(w.min[k] - [p.x, p.y, p.z][k], 0, [p.x, p.y, p.z][k] - w.max[k]) ** 2, 0));
        if (out < best) { best = out; pn = w; }
      }
      if (!pn) return X;
    }
    return pn.max[0] - pn.min[0] < pn.max[1] - pn.min[1] ? X : Y;
  };
  const reinforced: V3[] = []; // where the game cut reinforcements
  const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
  const shots = new Map<string, ShotHole>(); // each shot's hole on each face: its extent on the face's plane, for bridges()
  // The game cuts a soft wall's plaster faces as objects of their own (the far face at half scale), and the panel
  // itself for its frame: a shotgun pellet's 0.4 m cut on the panel breaks studs only. On panels whose faces take
  // cuts, the panel's own cuts open only the frame. A face's cut still opens both faces: in game a shotgun's hole
  // goes through as wide as the near face's.
  const layered = new Set<Panel>();
  for (const c of r.cuts) {
    if (c.on !== 'map' || byId.has(String(c.object)) || isObject(c.object)) continue;
    const pn = panelOf(c.object, c.position);
    if (pn && pn.shape === 'wall') layered.add(pn); // a hatch's or floor's own cuts are its boards
  }
  // The game picks a shotgun pellet's input by range: point-blank and near (to about 6 m, strength 1850) or far
  // (strength 150, smaller fragments). Strong hits (1000 and more: near pellets, slugs) break their chunk at once:
  // in a custom game one M590A1 shot from 4 to 5 m opened see-through holes in Clubhouse's gym, plank and shutter
  // walls. Weaker hits (bullets, far pellets) mark the face they hit (a dark mark, not through the wall), and their
  // damage adds up: once the strength times scale of the hits within GIVE_REACH of a hit comes to 1000 as well, the
  // plaster around it falls out. Two Keratos shots (500 each) or six rifle hits (175) do it. The replays show when a
  // face is open: a bullet then marks the far face at full scale and not the near one. On such points from 338 rounds
  // this rule opens 9 of 10, and 1 in 7 of the points hit later, which were still closed. Each pellet's hit is
  // listed once per layer it reached; repeats 3 cm apart in one tick count once. openAt gives the time each weak
  // hit's plaster falls, or none.
  const STRONG = 1000, FACE = 0.05, GIVE_REACH = 0.35, GIVE = 0.2; // FACE: the depth of a cut that opens only the face it is on; GIVE: how far around a hit the plaster falls
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const openAt = new Map<any, number>();
  {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const byObj = new Map<string, any[]>();
    for (const c of r.cuts) {
      const inp = C.inputs[c.source];
      if (!inp || !inp.fragments || !inp.minChunks || Math.max(...(inp.strength || [0])) >= STRONG) continue;
      const k = String(c.object);
      if (!byObj.has(k)) byObj.set(k, []);
      byObj.get(k)!.push(c);
    }
    const far = (a: V3, b: V3, m: number) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > m;
    for (const list of byObj.values()) {
      list.sort((a, b) => a.time.time - b.time.time);
      const hits: typeof list = [];
      for (const c of list) if (!hits.some((h) => h.time.tick === c.time.tick && !far(h.position, c.position, 0.03))) hits.push(c);
      const harm = hits.map((h) => Math.max(...(C.inputs[h.source].strength || [0])) * (h.scale || 1)); // in time order, as hits is
      for (const c of list) {
        let sum = 0;
        for (let i = 0; i < hits.length; i++) {
          if (far(hits[i].position, c.position, GIVE_REACH) || (sum += harm[i]) < STRONG) continue;
          openAt.set(c, Math.max(hits[i].time.time, c.time.time));
          break;
        }
      }
    }
  }
  for (const c of r.cuts) {
    const onReinforcement = /reinforc/iu.test(c.on || '');
    if ((c.on !== 'map' && !onReinforcement) || isObject(c.object)) continue;
    const inp = C.inputs[c.source];
    if (!inp) continue;
    const strength = Math.max(...(inp.strength || [0]));
    if (strength < 100) continue;
    // reinforcements take cuts from bullets and impact grenades too (strength 100000 at most), but only hard
    // breaches (1000000 and more: Exothermic, Hard Breach) open them
    if (onReinforcement && strength < 1e6) continue;
    if (onReinforcement) reinforced.push(c.position);
    const pn = onReinforcement ? null : panelOf(c.object, c.position);
    if (pn && (pn.shape === 'window' || pn.shape === 'decor')) continue;
    // a floor, ceiling or low wall the game makes (r6-maps format 16) says which way it faces
    const faces = byId.has(String(c.object)) || byFace.has(String(c.object)) ? undefined : C.sheets.get(String(c.object));
    const slab = faces ? Math.abs(faces[2]) > 0.7 : pn ? isSlab(pn) : Math.abs(c.direction.z) > 0.8;
    if (slab && c.position.z <= low) continue; // the ground outside: nothing to break
    const s = c.scale || 1;
    const frame = !!pn && layered.has(pn) && byId.has(String(c.object)); // on a layered panel's frame
    const flags = onReinforcement ? CUT_HARD : (strength >= 1000 ? CUT_STUDS : 0) | (slab ? CUT_SLAB : 0) | (frame ? CUT_FRAME : 0);
    const t = c.time.time;
    // chunk size: two grids only, so that holes overlapping on a wall take the same cells and leave no slivers:
    // 4 cm chunks for bullet and pellet holes, 20 cm chunks for blasts (an impact grenade's 0.7 m hole in about 40)
    const cellOf = (R: number) => (R < 0.3 ? 0.04 : 0.2);
    const plane = basis(faces && !slab ? { x: faces[0], y: faces[1], z: faces[2] } : normalOf(pn, slab, c.position)); // the wall's or floor's plane, so all its holes share one grid
    if (inp.fragments) {
      const { n, u, v } = plane;
      const strong = strength >= STRONG || !inp.minChunks; // levels before minChunks: every hit opens
      const through = slab ? 0.6 : 0.32;
      if (!strong && !openAt.has(c)) { // a mark: a pinhole in the face it is on
        cuts.push({ t, o: c.position, u, v, n, r: inp.radius, depth: slab ? through : FACE, kind: 4, flags, cell: 0.04, discs: [] });
        continue;
      }
      const t2 = openAt.get(c) ?? t;
      const R = Math.max(inp.fragments * s, strong ? inp.radius : GIVE);
      cuts.push({ t: t2, o: c.position, u, v, n, r: R, depth: strong || slab ? through : FACE, kind: 4, flags, cell: cellOf(R), discs: [] });
      if (pn && inp.pieces && !frame && strength >= 1000) { // shotguns: rifle sprays leave plaster between holes
        const key = `${c.source} ${c.time.tick} ${c.object}`, pu = dot(c.position, u), pv = dot(c.position, v);
        let sh = shots.get(key);
        if (!sh) shots.set(key, (sh = { t: t2, flags, u, v, n, pn, d: dot(c.position, n), depth: slab ? 0.6 : 0.32, piece: inp.pieces[1], lo: [pu, pv], hi: [pu, pv] }));
        sh.lo = [Math.min(sh.lo[0], pu - R), Math.min(sh.lo[1], pv - R)];
        sh.hi = [Math.max(sh.hi[0], pu + R), Math.max(sh.hi[1], pv + R)];
      }
    } else if (inp.box) {
      // a box of the input's half sizes on the cut's axes (the rows of its rotation), moved by the input's offset:
      // Exothermic's box (2.2 by 3.2 m) sits 0.5 m below the charge and goes 1.08 m into the wall
      const h = inp.box, off = inp.offset || [0, 0, 0], m = c.rotation;
      const [ax, ay, az]: V3[] = m ? [0, 3, 6].map((i) => ({ x: m[i], y: m[i + 1], z: m[i + 2] })) : [X, Y, Z];
      const o = { x: c.position.x, y: c.position.y, z: c.position.z };
      for (const [k, a] of [[0, ax], [1, ay], [2, az]] as [number, V3][]) { o.x += off[k] * s * a.x; o.y += off[k] * s * a.y; o.z += off[k] * s * a.z; }
      const hs = h.map((v) => v * s);
      // (Exothermic is a box whichever radius it has: 1.22 once, the distance to its corner since)
      const breach = strength >= 1e6 && strength < 1e8;
      if (inp.radius >= Math.hypot(...h) - 0.01 && !(breach && Math.max(h[0], h[1]) > 1)) {
        // an ellipsoid: its radius is the distance to the box's corner where a box input's is its largest half size
        // (Hard Breach, S.E.L.M.A., Ram's BU-GI), drawn as its extents on the wall's or floor's plane. A hard breach
        // opens the square around it with rounded corners, centred on the charge: after 254 Hard Breach Charges the 756
        // hits that later landed on the same reinforcement begin 0.53 m from the charge straight across and up, and
        // 0.67 m from it along the diagonals (2026-12-23). S.E.L.M.A.'s holes have the same corners (1.05 and 1.49
        // times its half sizes).
        // Weaker ones break into chunks that reach past it, by about the game's smallest chunk.
        const { n, u, v } = pn || slab ? plane : basis(az); // on a reinforcement: the charge's z, out of the wall
        const ext = (d: V3) => Math.hypot(...[ax, ay, az].map((a, i) => hs[i] * (a.x * d.x + a.y * d.y + a.z * d.z)));
        if (strength >= 1e6) {
          cuts.push({ t, o, u, v, n, r: ext(u) + BREACH_EDGE, b: ext(v) + BREACH_EDGE, p: BREACH_ROUND, depth: Math.max(ext(n), 0.32), kind: 3, flags, discs: [] });
          continue;
        }
        cuts.push({ t, o, u, v, n, r: ext(u) + CHUNK_EDGE, r2: ext(v) + CHUNK_EDGE, depth: Math.max(ext(n), 0.32), kind: 4, flags, cell: 0.2, discs: [] });
        continue;
      }
      // a strip of the wall narrower than the input's largest chunk (Exothermic: 0.4 m) falls too: in game Thermite
      // opened a 2.3 by 3 m reinforced panel to its edges where its box left 17 cm at the side and 41 cm at the top
      const wall = wallUnder(o, [ax, ay, az], hs);
      const minPiece = inp.pieces ? inp.pieces[1] + 0.02 : 0;
      if (wall && minPiece > 0) {
        const pc = [0, 1, 2].map((k) => (wall.min[k] + wall.max[k]) / 2), ph = [0, 1, 2].map((k) => (wall.max[k] - wall.min[k]) / 2);
        const thin = [0, 1, 2].reduce((mm, k) => (ph[k] < ph[mm] ? k : mm), 0);
        [ax, ay, az].forEach((a, i) => {
          const av = [a.x, a.y, a.z];
          if (Math.abs(av[thin]) > 0.5 || 2 * hs[i] < minPiece) return; // through the wall, or a box thinner than a chunk
          const pcA = av.reduce((acc, v, k) => acc + v * pc[k], 0), pr = av.reduce((acc, v, k) => acc + Math.abs(v) * ph[k], 0);
          const oc = a.x * o.x + a.y * o.y + a.z * o.z;
          let lo = oc - hs[i], hi = oc + hs[i];
          if (lo > pcA - pr && lo - (pcA - pr) < minPiece) lo = pcA - pr - 0.02;
          if (hi < pcA + pr && pcA + pr - hi < minPiece) hi = pcA + pr + 0.02;
          const shift = (lo + hi) / 2 - oc;
          o.x += a.x * shift; o.y += a.y * shift; o.z += a.z * shift;
          hs[i] = (hi - lo) / 2;
        });
      }
      if (breach) {
        // Thermite's opening has rounded corners too, and leaves the foot of the reinforcement: of the 989 hits on
        // reinforcements after 358 charges, those inside the box are all in its corners or within 0.25 m of the floor
        const sheet = onReinforcement ? C.fortify.find((g) => String(g.entity) === String(c.object)) : undefined;
        if (sheet && Math.abs(ay.z) > 0.9) {
          const up = Math.sign(ay.z), top = o.z + hs[1], bottom = Math.max(o.z - hs[1], sheet.pos.z + BREACH_LIP);
          if (top - bottom > 0.5) { o.y += ((top + bottom) / 2 - o.z) * up * ay.y; o.x += ((top + bottom) / 2 - o.z) * up * ay.x; o.z = (top + bottom) / 2; hs[1] = (top - bottom) / 2; }
        }
        cuts.push({ t, o, u: ax, v: ay, n: az, r: hs[0], b: hs[1], p: BREACH_ROUND, depth: hs[2], kind: 3, flags, discs: [] });
        continue;
      }
      cuts.push({ t, o, u: ax, v: ay, n: az, r: hs[0], depth: hs[1], kind: 2, half: hs[2], flags, discs: [] });
    } else if (inp.radius > 0) {
      // a ball, broken into chunks on the plane of the wall or floor it is on
      const { n, u, v } = plane;
      const R = inp.radius * s;
      cuts.push({ t, o: c.position, u, v, n, r: R, depth: R, kind: 4, ball: true, flags, cell: cellOf(R), discs: [] });
    }
  }
  bridges(cuts, [...shots.values()]);
  for (const ob of r.cutObjects || []) {
    if (!ob.collapsed || ob.on !== 'map' || isObject(ob.object)) continue;
    const pn = panelOf(ob.object, ob.position);
    if (!pn || pn.shape === 'window' || pn.shape === 'decor') continue;
    const c = [0, 1, 2].map((k) => (pn.min[k] + pn.max[k]) / 2), h = [0, 1, 2].map((k) => (pn.max[k] - pn.min[k]) / 2 + 0.05);
    cuts.push({ t: ob.collapsed.time, o: { x: c[0], y: c[1], z: c[2] }, u: X, v: Y, n: Z, r: h[0], depth: h[1], kind: 2, half: h[2] + 0.1,
      flags: CUT_STUDS | CUT_SLAB, discs: [] });
  }
  // reinforcements: hard breaches by the rules
  for (const hl of r.holes || []) {
    if (!hl.gadget || !HARD.has(hl.gadget) || !hl.origin || !hl.normal || !hl.opened) continue;
    if (reinforced.some((p) => Math.hypot(p.x - hl.origin.x, p.y - hl.origin.y, p.z - hl.origin.z) < 2)) continue; // the game's cut is drawn
    const geo = hl.geometry || {}, [width, round] = OPENING[hl.gadget] || [1.0, 3];
    const h = geo.chargeHeight ?? 1.0, op = openingOf(geo.fits || geo.class, h, width);
    if (!op) continue;
    const u = hl.u || { x: -hl.normal.y, y: hl.normal.x, z: 0 };
    cuts.push({ t: hl.opened.time, o: { x: hl.origin.x, y: hl.origin.y, z: hl.origin.z - h + (op[0] + op[1]) / 2 }, u, v: Z, n: hl.normal,
      r: op[2] / 2, depth: 0.4, kind: 3, b: (op[1] - op[0]) / 2, p: round, flags: CUT_HARD | CUT_STUDS, discs: [] });
  }
}

// cutHash and chunkedJS: the shader's cutHash and chunked(), to the bit
function cutHash(x: number, y: number, k: number) {
  let h = (Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(k, 0xcb1ab31f)) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0; h = Math.imul(h, 0x7feb352d) >>> 0; h = (h ^ (h >>> 15)) >>> 0; h = Math.imul(h, 0x846ca68b) >>> 0; h = (h ^ (h >>> 16)) >>> 0;
  return (h >>> 8) / 16777216;
}
function chunkedJS(px: number, py: number, ox: number, oy: number, rx: number, ry: number, s: number) {
  const cx = (px + ox) / s, cy = (py + oy) / s, ix = Math.floor(cx), iy = Math.floor(cy), k = Math.round(s * 100) * 4;
  let best = Infinity, bx = 0, by = 0, qx = 0, qy = 0;
  for (let a = -1; a <= 1; a++) for (let e = -1; e <= 1; e++) {
    const x = ix + a, y = iy + e;
    const sx = x + 0.15 + 0.7 * cutHash(x, y, k + 1), sy = y + 0.15 + 0.7 * cutHash(x, y, k + 2);
    const dd = (sx - cx) ** 2 + (sy - cy) ** 2;
    if (dd < best) { best = dd; bx = x; by = y; qx = sx; qy = sy; }
  }
  return Math.hypot((qx * s - ox) / rx, (qy * s - oy) / ry) < 0.72 + 0.4 * cutHash(bx, by, k + 3);
}

/** Whether cut c, once open, removes the point p, as the shader does. */
function opensAt(c: Cut, p: V3) {
  const d = { x: p.x - c.o.x, y: p.y - c.o.y, z: p.z - c.o.z };
  const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
  if (dot(d, d) > c.reach! * c.reach!) return false;
  if (c.kind === 1) return dot(d, d) < c.r * c.r;
  if (c.kind === 2) return Math.abs(dot(d, c.u)) < c.r && Math.abs(dot(d, c.v)) < c.depth && Math.abs(dot(d, c.n)) < c.half!;
  const z = dot(d, c.n), x = dot(d, c.u), y = dot(d, c.v);
  if (c.kind !== 5 && Math.abs(z) > c.depth) return false;
  if (c.kind === 4) {
    let ru = c.r, rv = c.r2 || c.r;
    if (c.ball) { const rr = 1 - (z * z) / (c.r * c.r); if (rr <= 0) return false; ru *= Math.sqrt(rr); rv *= Math.sqrt(rr); }
    if (x * x / (ru * ru) + y * y / (rv * rv) > 1.12 * 1.12 * 1.0001) return false;
    return chunkedJS(x, y, dot(c.o, c.u), dot(c.o, c.v), ru, rv, c.cell!);
  }
  if (c.kind === 5) {
    const gx = x + c.r, gy = y + c.depth;
    if (Math.abs(z) >= c.half! || gx < 0 || gy < 0 || gx >= 2 * c.r || gy >= 2 * c.depth) return false;
    const nx = Math.round((2 * c.r) / c.cell!), bit = Math.floor(gy / c.cell!) * nx + Math.floor(gx / c.cell!);
    return c.bits![bit] === 1;
  }
  if (c.kind === 3) return (Math.abs(x) / c.r) ** c.p! + (Math.abs(y) / c.b!) ** c.p! < 1;
  if (x * x + y * y > c.r * c.r) return false;
  return c.discs.some((q) => (x - q[0]) ** 2 + (y - q[1]) ** 2 < q[2] * q[2]);
}

const cutReach = (c: Cut) => c.kind === 2 || c.kind === 5 ? Math.hypot(c.r, c.depth, c.half!) : c.kind === 1 ? c.r : c.kind === 3 ? Math.hypot(c.r, c.b!, c.depth)
  : c.kind === 4 ? Math.hypot(Math.max(c.r, c.r2 || 0) * 1.15, c.depth) : Math.hypot(c.r, c.depth);

// Pieces of a soft wall left with nothing holding them fall: in game no plaster hangs in the air between shotgun
// holes. Each damaged wall panel is laid out in 2 cm cells on its middle plane; a cell is open once a cut that goes
// through the wall opens it (cuts that open one face only stop short of the middle plane). What still stands holds
// only through necks at least ISLAND_NECK wide back to the panel's edges (the floor, the ceiling and the frame at the
// sides): narrower necks break, like the strips narrower than a chunk that bridges() opens. What no longer holds
// falls when the cut that freed it opens, drawn as a mask (kind 5) through the wall of the cells that fell and of
// those the cuts opened.
const ISLAND_CELL = 0.02, ISLAND_NECK = 0.15;
/** Returns the soft walls a cut went through, for structure on them (mode 5). */
function* dropIslands(cuts: Cut[], panels: Panel[]): Steps<{ min: number[]; max: number[] }[]> {
  const damaged: { min: number[]; max: number[] }[] = [];
  const strong = cuts.filter((c) => !(c.flags & CUT_FRAME) && !(c.flags & CUT_SLAB) && !(c.flags & CUT_HARD && !(c.flags & CUT_STUDS)));
  if (!strong.length) return damaged;
  for (const c of strong) c.reach = cutReach(c);
  const g = ISLAND_CELL, e = Math.max(1, Math.round((ISLAND_NECK / g - 1) / 2)); // erosion radius, in cells
  const added: Cut[] = [];
  for (const pn of panels) {
    if (pn.shape !== 'wall') continue;
    const k = pn.max[0] - pn.min[0] < pn.max[1] - pn.min[1] ? 0 : 1, a = 1 - k; // k: through the wall, a: along it
    const lo = [pn.min[a], pn.min[2]], hi = [pn.max[a], pn.max[2]];
    const mid = (pn.min[k] + pn.max[k]) / 2, half = (pn.max[k] - pn.min[k]) / 2;
    if (hi[0] - lo[0] < 0.3 || hi[1] - lo[1] < 0.5 || half > 0.3) continue;
    const near = strong.filter((c) => {
      const o = [c.o.x, c.o.y, c.o.z];
      return [0, 1, 2].every((q) => o[q] > pn.min[q] - c.reach! && o[q] < pn.max[q] + c.reach!);
    });
    if (!near.length) continue;
    yield;
    const nx = Math.ceil((hi[0] - lo[0]) / g), nz = Math.ceil((hi[1] - lo[1]) / g);
    const at = (i: number, j: number) => { const p = [0, 0, 0]; p[a] = lo[0] + (i + 0.5) * g; p[2] = lo[1] + (j + 0.5) * g; p[k] = mid; return { x: p[0], y: p[1], z: p[2] }; };
    const n = nx * nz, openT = new Float64Array(n).fill(Infinity); // when each cell opens (Infinity: never)
    for (const c of near.sort((x, y) => x.t - y.t)) { // the first to open a cell counts; only the cells it can reach
      const o = [c.o.x, c.o.y, c.o.z], r = c.reach!, first = (v: number) => Math.max(0, Math.floor(v / g - 0.5)), last = (v: number, m: number) => Math.min(m - 1, Math.ceil(v / g - 0.5));
      if (Math.abs(o[k] - mid) > r) continue;
      const iTo = last(o[a] + r - lo[0], nx), jTo = last(o[2] + r - lo[1], nz);
      for (let j = first(o[2] - r - lo[1]); j <= jTo; j++) for (let i = first(o[a] - r - lo[0]); i <= iTo; i++) if (openT[j * nx + i] === Infinity && opensAt(c, at(i, j))) openT[j * nx + i] = c.t;
    }
    const opening = Array.from(openT.keys()).filter((q) => openT[q] < Infinity).sort((x, y) => openT[x] - openT[y]);
    if (!opening.length) continue;
    // panelling and skirting stand up to 12 cm off the wall's faces
    damaged.push({ min: pn.min.map((v, q) => v - (q === k ? 0.12 : 0.005)), max: pn.max.map((v, q) => v + (q === k ? 0.12 : 0.005)) });
    const gone = new Uint8Array(n), beside = new Uint8Array(n); // open or fallen, and how many such cells lie within e of each
    const held = new Uint8Array(n), stack = new Int32Array(n), rim: number[] = [];
    const isRim = (i: number, j: number) => i < e || j < e || i >= nx - e || j >= nz - e;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (isRim(i, j)) rim.push(j * nx + i);
    const drop = (q: number) => {
      if (gone[q]) return;
      gone[q] = 1;
      const i = q % nx, j = (q - i) / nx;
      for (let y = Math.max(0, j - e); y <= Math.min(nz - 1, j + e); y++) for (let x = Math.max(0, i - e); x <= Math.min(nx - 1, i + e); x++) beside[y * nx + x]++;
    };
    const heldNear = (i: number, j: number) => {
      for (let y = Math.max(0, j - e); y <= Math.min(nz - 1, j + e); y++) for (let x = Math.max(0, i - e); x <= Math.min(nx - 1, i + e); x++) if (held[y * nx + x]) return true;
      return false;
    };
    for (let from = 0; from < opening.length;) {
      const T = openT[opening[from]], now: number[] = [];
      for (; from < opening.length && openT[opening[from]] === T; from++) { now.push(opening[from]); drop(opening[from]); }
      // solid cells (nothing gone within e of them; cells past the panel's edges hold) joined to the panel's edges are held
      held.fill(0);
      let top = 0;
      for (const q of rim) if (!beside[q]) { held[q] = 1; stack[top++] = q; }
      while (top) {
        const q = stack[--top], i = q % nx;
        if (i > 0 && !held[q - 1] && !beside[q - 1]) { held[q - 1] = 1; stack[top++] = q - 1; }
        if (i < nx - 1 && !held[q + 1] && !beside[q + 1]) { held[q + 1] = 1; stack[top++] = q + 1; }
        if (q >= nx && !held[q - nx] && !beside[q - nx]) { held[q - nx] = 1; stack[top++] = q - nx; }
        if (q < n - nx && !held[q + nx] && !beside[q + nx]) { held[q + nx] = 1; stack[top++] = q + nx; }
      }
      // what falls: neither held nor within e of what is (a thin rim along the panel's edge holds on the edge itself).
      // The mask takes it and every cell a cut through the wall opened now: masking the open cells too clears the slivers
      // the chunks of a hole's edge leave against the 2 cm squares of what fell (specks inside holes)
      const falls: number[] = [];
      for (let q = 0; q < n; q++) {
        if (held[q] || gone[q]) continue;
        const i = q % nx, j = (q - i) / nx;
        if (!isRim(i, j) && !heldNear(i, j)) falls.push(q);
      }
      for (const q of falls) { drop(q); now.push(q); }
      let i0 = nx, i1 = -1, j0 = nz, j1 = -1;
      for (const q of now) { const i = q % nx, j = (q - i) / nx; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
      const mx = i1 - i0 + 1, mz = j1 - j0 + 1, bits = new Uint8Array(mx * mz);
      for (const q of now) { const i = q % nx; bits[((q - i) / nx - j0) * mx + i - i0] = 1; }
      const axis = (q: number) => ({ x: q === 0 ? 1 : 0, y: q === 1 ? 1 : 0, z: q === 2 ? 1 : 0 }), p = [0, 0, 0];
      p[a] = lo[0] + ((i0 + i1 + 1) * g) / 2; p[2] = lo[1] + ((j0 + j1 + 1) * g) / 2; p[k] = mid;
      const packed: number[][] = [];
      for (let w = 0; w < bits.length; w += 96) {
        const tt = [0, 0, 0, 0];
        for (let c = 0; c < 96 && w + c < bits.length; c++) if (bits[w + c]) tt[(c / 24) | 0] += 2 ** (c % 24);
        packed.push(tt);
      }
      added.push({ t: T, o: { x: p[0], y: p[1], z: p[2] }, u: axis(a), v: axis(2), n: axis(k), r: (mx * g) / 2, depth: (mz * g) / 2,
        kind: 5, half: half + 0.06, cell: g, flags: CUT_STUDS, bits, discs: packed });
    }
  }
  for (const c of added) cuts.push(c);
  return damaged;
}

/** Computes the round's cuts and puts them in the shader's texture. */
export function* buildCuts(C: CutContext, U: CutUniforms): Steps<void> {
  const cuts: Cut[] = [];
  const S = C.S, r = S.round;
  // the lowest ground players stood on: floor hits within 1 m of it are on the ground, which does not break
  const zs: number[] = [];
  for (const p of S.players) for (let k = 0; k < p.samples.length; k += 10) zs.push(p.samples[k].z);
  zs.sort((a, b) => a - b);
  const low = (zs.length ? zs[Math.floor(zs.length * 0.02)] : 0) + 1;
  const X = { x: 1, y: 0, z: 0 }, Y = { x: 0, y: 1, z: 0 }, Z = { x: 0, y: 0, z: 1 };
  if (C.hasModel && r && (r.cuts || []).length && Object.keys(C.inputs).length) {
    recordCuts(cuts, r, low, C);
    yield;
  } else if (C.hasModel && r) {
    const opened: { t: number; o: V3 }[] = []; // blasts that have an opening, by time and place
    for (const hl of r.holes || []) {
      if (!hl.origin || !hl.normal || !hl.opened) continue;
      const slab = hl.surface === 'floor' || hl.surface === 'ceiling';
      const geo = hl.geometry || {};
      if (hl.gadget) {
        const [width, round] = OPENING[hl.gadget] || [1.0, 3];
        const flags = (geo.studsBroken !== false ? CUT_STUDS : 0) | (HARD.has(hl.gadget) ? CUT_HARD : 0);
        if (slab) {
          if (hl.origin.z > low) cuts.push({ t: hl.opened.time, o: hl.origin, u: X, v: Y, n: Z, r: width * 0.7, depth: 0.6, kind: 1, flags: CUT_SLAB | (flags & CUT_HARD), discs: [] });
        } else {
          const h = geo.chargeHeight ?? 1.0;
          const op = openingOf(geo.fits || geo.class, h, width);
          if (!op) continue;
          const floor = hl.origin.z - h, mid = floor + (op[0] + op[1]) / 2;
          const u = hl.u || { x: -hl.normal.y, y: hl.normal.x, z: 0 };
          cuts.push({ t: hl.opened.time, o: { x: hl.origin.x, y: hl.origin.y, z: mid }, u, v: Z, n: hl.normal, r: op[2] / 2, depth: 0.4, kind: 3,
            b: (op[1] - op[0]) / 2, p: round, flags, discs: [] });
        }
        opened.push({ t: hl.opened.time, o: hl.origin });
        continue;
      }
      if (!hl.u || !hl.v || !(hl.discs || []).length) continue;
      if (slab && hl.origin.z <= low) continue; // the ground outside: nothing to break
      const discs: number[][] = hl.discs.slice(0, 256);
      const R = discs.reduce((a, d) => Math.max(a, Math.hypot(d[0], d[1]) + d[2]), 0);
      const flags = (geo.studsBroken ? CUT_STUDS : 0) | (slab ? CUT_SLAB : 0);
      cuts.push({ t: hl.opened.time, o: hl.origin, u: hl.u, v: hl.v, n: hl.normal, r: R, depth: slab ? 0.6 : 0.32, kind: 0, flags, discs });
    }
    for (const b of S.blasts) {
      const hard = b.destroys === 'hard';
      const slab = b.surface === 'floor' || b.surface === 'ceiling';
      const done = opened.some((o) => Math.abs(o.t - b.t) < 0.2 && Math.hypot(o.o.x - b.pos.x, o.o.y - b.pos.y, o.o.z - b.pos.z) < 0.6);
      if (!done && !(slab && b.pos.z <= low)) {
        const flags = (slab ? CUT_SLAB : CUT_STUDS) | (hard ? CUT_HARD : 0);
        cuts.push({ t: b.t, o: b.pos, u: X, v: Y, n: Z, r: BLAST_RADIUS[b.gadget] ?? 0.6, depth: 0, kind: 1, flags, discs: [] });
      }
      // a blast on or under a hatch opens all of it, unless a reinforcement lay on it and the blast is soft
      for (const pn of C.panels) {
        if (!isHatch(pn)) continue;
        const p = [b.pos.x, b.pos.y, b.pos.z];
        const out = [0, 1, 2].reduce((a, k) => a + Math.max(pn.min[k] - p[k], 0, p[k] - pn.max[k]) ** 2, 0);
        if (out > 0.7 * 0.7) continue;
        const covered = C.fortify.some((g) => g.type === 'hatch reinforcement' && g.start <= b.t && g.end > b.t &&
          g.pos.x >= pn.min[0] - 0.3 && g.pos.x <= pn.max[0] + 0.3 && g.pos.y >= pn.min[1] - 0.3 && g.pos.y <= pn.max[1] + 0.3);
        if (covered && !hard) continue;
        const c = [0, 1, 2].map((k) => (pn.min[k] + pn.max[k]) / 2), h = [0, 1, 2].map((k) => (pn.max[k] - pn.min[k]) / 2 + 0.05);
        cuts.push({ t: b.t, o: { x: c[0], y: c[1], z: c[2] }, u: X, v: Y, n: Z, r: h[0], depth: h[1], kind: 2, half: h[2] + 0.1,
          flags: CUT_STUDS | CUT_SLAB | (hard ? CUT_HARD : 0), discs: [] });
      }
    }
  }
  // a Black Mirror's opening goes clean through its wall, straight-edged, 4 s after it is set (the replay's own cut
  // there breaks in chunks and leaves the far face's edges standing in the glass)
  for (const g of S.gadgets) {
    if (g.shield !== 'mirror' || !g.rotation) continue;
    const q = new THREE.Quaternion(g.rotation[0], g.rotation[1], g.rotation[2], g.rotation[3]);
    const [u, v, n] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(([x, y, z]) => new THREE.Vector3(x, y, z).applyQuaternion(q));
    const mid = (MIRROR.front + MIRROR.back) / 2;
    cuts.push({ t: g.start + 4.2, o: { x: g.pos.x + n.x * mid, y: g.pos.y + n.y * mid, z: g.pos.z + n.z * mid }, u, v, n, r: MIRROR.w / 2 + 0.03, depth: MIRROR.h / 2 + 0.03, kind: 2, half: 0.35,
      flags: CUT_STUDS | CUT_HARD, discs: [] });
  }
  const damagedWalls = C.hasModel && r ? yield* dropIslands(cuts, C.panels) : [];
  cuts.sort((a, b) => a.t - b.t);
  const list = cuts.slice(0, 4096);
  const nDiscs = list.reduce((a, c) => a + c.discs.length, 0);
  // how far each cut reaches from its origin, and the squares that covers
  for (const c of list) c.reach = cutReach(c);
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const c of list) { lo = [Math.min(lo[0], c.o.x - c.reach!), Math.min(lo[1], c.o.y - c.reach!)]; hi = [Math.max(hi[0], c.o.x + c.reach!), Math.max(hi[1], c.o.y + c.reach!)]; }
  const dim = list.length ? [0, 1].map((k) => Math.min(256, Math.max(1, Math.ceil((hi[k] - lo[k]) / GRID_CELL)))) : [1, 1];
  const cells: number[][] = Array.from({ length: dim[0] * dim[1] }, () => []);
  list.forEach((c, i) => {
    const a = [0, 1].map((k) => Math.max(0, Math.floor(([c.o.x, c.o.y][k] - c.reach! - lo[k]) / GRID_CELL)));
    const z = [0, 1].map((k) => Math.min(dim[k] - 1, Math.floor(([c.o.x, c.o.y][k] + c.reach! - lo[k]) / GRID_CELL)));
    for (let y = a[1]; y <= z[1]; y++) for (let x = a[0]; x <= z[0]; x++) cells[y * dim[0] + x].push(i); // in time order
  });
  const wallCells: { min: number[]; max: number[] }[][] = cells.map(() => []);
  for (const w of damagedWalls) {
    const a = [0, 1].map((k) => Math.max(0, Math.floor((w.min[k] - lo[k]) / GRID_CELL)));
    const z = [0, 1].map((k) => Math.min(dim[k] - 1, Math.floor((w.max[k] - lo[k]) / GRID_CELL)));
    for (let y = a[1]; y <= z[1]; y++) for (let x = a[0]; x <= z[0]; x++) wallCells[y * dim[0] + x].push(w);
  }
  const gridStart = list.length * 5 + nDiscs, listStart = gridStart + cells.length;
  const wallStart = listStart + cells.reduce((a, l) => a + l.length, 0);
  const texels = wallStart + wallCells.reduce((a, l) => a + 2 * Math.min(l.length, 64), 0);
  const h = Math.max(1, Math.ceil(texels / CUT_W));
  const data = new Float32Array(CUT_W * h * 4);
  let disc = list.length * 5;
  list.forEach((c, i) => {
    const b = i * 20;
    data.set([c.o.x, c.o.y, c.o.z, c.t], b);
    data.set([c.u.x, c.u.y, c.u.z, c.r], b + 4);
    data.set([c.v.x, c.v.y, c.v.z, c.depth], b + 8);
    data.set([c.n.x, c.n.y, c.n.z, c.kind + 16 * (c.flags || 0)], b + 12);
    data.set(c.kind === 3 ? [c.b!, c.p!, 0, c.reach!] : c.kind === 4 ? [c.cell!, c.r2 || 0, c.ball ? 1 : 0, c.reach!]
      : [disc, c.kind === 5 ? c.cell! : c.discs.length, c.half || 0, c.reach!], b + 16);
    for (const d of c.discs) { data.set([d[0], d[1], d[2], d[3] ?? 0], disc * 4); disc++; }
  });
  let at = listStart, wat = wallStart;
  cells.forEach((l, j) => {
    const ws = wallCells[j].slice(0, 64);
    data.set([at, l.length, wat, ws.length], (gridStart + j) * 4);
    for (const i of l) { data[at * 4] = i; at++; }
    for (const w of ws) { data.set([...w.min, 0], wat * 4); data.set([...w.max, 0], (wat + 1) * 4); wat += 2; }
  });
  U.uGridOrigin.value.set(list.length ? lo[0] : 0, list.length ? lo[1] : 0);
  U.uGridDim.value.set(dim[0], dim[1]);
  U.uGridStart.value = gridStart;
  U.uCuts.value.dispose();
  const tex = new THREE.DataTexture(data, CUT_W, h, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  U.uCuts.value = tex;
  U.uCutCount.value = list.length;
}
