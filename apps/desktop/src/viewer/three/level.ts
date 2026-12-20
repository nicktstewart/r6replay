// The 3D level a desktop user built from their own game install (r6-maps, src-tauri/src/maps.rs): its parts and
// colours, the faces of soft walls and breakable floors, and rays against it (a grid of its triangles).
// Ported from r6-dissect's viewer/viewer3d.js (MIT, nicktstewart; see NOTICE.md).
import * as THREE from 'three';
import type { RoundState } from '../model';
import { floorOf } from '../floors';
import { cutMaterial, type CutUniforms } from './cuts';

/** A breakable wall or floor panel of the level (r6-maps): its entity id, shape and bounds. */
export type Panel = { entity: string | number; shape: string; min: number[]; max: number[]; raised?: boolean };

// hatch panels: shape "hatch" since r6-maps format 5; in older levels, a breakable floor at most 2.4 m across
export const isHatch = (pn: Panel) => !pn.raised && (pn.shape === 'hatch' || (pn.shape === 'floor' && Math.max(pn.max[0] - pn.min[0], pn.max[1] - pn.min[1]) <= 2.4));
export const isSlab = (pn: Panel) => !pn.raised && (pn.shape === 'floor' || pn.shape === 'hatch');

/** Flags the "hatch" panels that are not in a floor: breakable table tops, counters and ledges (Kafe: 1.64 m tops
 * 0.8 m over the floor). A hatch lies flush with the floor around it, so a ray down just outside at least two of
 * its edges meets the floor near its top; the others are left alone (not drawn as hatch faces, not opened as
 * hatches, not slabs). */
export function markRaised(panels: Panel[], grid0: Grid) {
  const down = new THREE.Vector3(0, 0, -1);
  for (const pn of panels) {
    if (pn.shape !== 'hatch' && pn.shape !== 'floor') continue;
    const top = pn.max[2], cx = (pn.min[0] + pn.max[0]) / 2, cy = (pn.min[1] + pn.max[1]) / 2;
    const out = [[pn.min[0] - 0.3, cy], [pn.max[0] + 0.3, cy], [cx, pn.min[1] - 0.3], [cx, pn.max[1] + 0.3]];
    let flush = 0;
    for (const [x, y] of out) {
      const o = new THREE.Vector3(x, y, top + 0.5);
      const d = walkGrid(o, down, 1.5, grid0, 1e6);
      if (d !== null && Math.abs(o.z - d - top) <= 0.15) flush++;
    }
    pn.raised = flush < 2;
  }
}

/** Each floor's height checked against the level: the players' most common height when the level has a floor
 * there, else the height with the most upward-facing area in the floor's band (from the floor plans; 4 m when open
 * above or below). */
export function levelFloors(S: RoundState, g: Grid, floorZ: number[]): number[] {
  const area = new Map<number, number>(); // 10 cm bin -> m²
  // only where the round's players went: the streets and roofs around a building are flat too
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of S.players) for (let k = 0; k < p.samples.length; k += 10) {
    const q = p.samples[k];
    box[0] = Math.min(box[0], q.x); box[1] = Math.min(box[1], q.y); box[2] = Math.max(box[2], q.x); box[3] = Math.max(box[3], q.y);
  }
  for (const { pos, idx } of g.parts) {
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const cx = (pos[a] + pos[b] + pos[c]) / 3, cy = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3;
      if (cx < box[0] || cx > box[2] || cy < box[1] || cy > box[3]) continue;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (!len || Math.abs(nz) / len < 0.95) continue;
      const k = Math.round((pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 / 0.1);
      area.set(k, (area.get(k) || 0) + len / 2);
    }
  }
  return S.floors.map((f, i) => {
    const lo = f.z[0] ?? (f.z[1] !== null ? f.z[1] - 4 : -Infinity);
    const hi = f.z[1] ?? (f.z[0] !== null ? f.z[0] + 4 : Infinity);
    let best: { k: number; m: number } | null = null;
    let near = 0; // area at the players' own height
    for (const [k, m] of area) {
      if (k * 0.1 >= lo && k * 0.1 < hi && (!best || m > best.m)) best = { k, m };
      if (Math.abs(k * 0.1 - floorZ[i]) <= 0.15) near += m;
    }
    // where players stand is right when the level has a real floor there (Kafe 1F: 0.0 m, not the street at
    // 0.5 m); a stair landing has little area (Kafe 3F: 6.8 m, the floor is at 8.8 m)
    if (!best || near >= 0.2 * best.m) return floorZ[i];
    return best.k * 0.1;
  });
}

/** Floor heights: where players stand most on each floor (a floor's range also holds its stairs, and roofs and
 * basements at other heights: Kafe's 3F range has 2F's roofs at 7 m and the rooms at 8.8 m). */
export function playerFloorZ(S: RoundState): number[] {
  return S.floors.map((f, i) => {
    const bins = new Map<number, number[]>();
    let n = 0;
    for (const p of S.players) for (let k = 0; k < p.samples.length; k += 5) {
      const q = p.samples[k];
      if (floorOf(S, q.z) !== i) continue;
      const b = Math.round(q.z / 0.2);
      if (!bins.has(b)) bins.set(b, []);
      bins.get(b)!.push(q.z);
      n++;
    }
    if (n > 20) {
      const zs = [...bins.values()].sort((a, b) => b.length - a.length)[0].sort((a, b) => a - b);
      return zs[Math.floor(zs.length / 2)];
    }
    if (f.z[0] !== null) return f.z[0] + 0.5;
    if (f.z[1] !== null) return f.z[1] - 3.5;
    return 0;
  });
}

// ---------- parts and colours ----------

/** Names the part from the node's name (r6-maps, docs in its export.rs): soft walls, banisters, hatches, breakable
 * floors, windows (glass), paintings and posters, other breakables (furniture, props), ground plates, ground
 * (walkable), structure. Levels before r6-maps format 5 file hatches under breakable floors. */
export function partOf(o: THREE.Object3D, levelHasHatches: boolean): string {
  // three's glTF loader cleans node names: "breakable:floor ground #0,1" arrives as "breakablefloor_ground_#0,1"
  const n = `${o.name} ${o.parent ? o.parent.name : ''}`.toLowerCase().replace(/[^a-z ]/gu, '');
  if (/breakablewall/u.test(n)) return 'soft';
  if (/breakablerailing/u.test(n)) return 'railing';
  if (/breakablehatch/u.test(n)) return 'hatch';
  if (/breakabledecor/u.test(n) || /^decor/u.test(n)) return 'decor'; // posters on soft walls too (level format 10)
  if (/breakablestairs/u.test(n)) return 'ground'; // breakable stair treads are floor, not furniture
  if (/breakablefloor/u.test(n)) return levelHasHatches ? 'floor' : 'hatch';
  if (/breakablewindow/u.test(n)) return 'window';
  if (/breakableobject/u.test(n)) return 'object';
  if (/^plateboards/u.test(n)) return 'boards'; // the boards r6-maps lays over a floor's joists (level format 8 lifted the whole plate; 9 lays boards only over the joists)
  if (/^plate/u.test(n)) return 'plate';
  if (/^ground/u.test(n)) return 'ground';
  if (/hatch/u.test(n)) return 'hatch';
  if (/soft|wall_d|frac/u.test(n)) return 'soft';
  if (/floor|ground|stair/u.test(n)) return 'ground';
  return 'structure';
}

export const PLATE_LIFT = 0.08;
// One colour, one meaning: destructible walls and banisters orange, hatches yellow, glass light blue, furniture and
// props light brown; reinforcements blue and barricades red (View3D). Everything else, breakable floors included,
// is grey.
const PART_COLORS: Record<string, number> = { soft: 0xe5843f, railing: 0xe5843f, hatch: 0xe3c34a, floor: 0x9aa2ac, window: 0xa9d4ee, object: 0xc4a47c, plate: 0x7d8691, boards: 0x9aa2ac, ground: 0x7a838e, structure: 0xa6aeb8 };

/** Soft walls and hatches can be cut open by the round's holes and blasts; glass is see-through. */
export function levelMaterial(part: string, clipPlanes: THREE.Plane[], U: CutUniforms): THREE.Material {
  const color = PART_COLORS[part] ?? PART_COLORS.structure;
  if (part === 'window') return new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: clipPlanes, flatShading: true });
  const m = new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, clippingPlanes: clipPlanes, flatShading: true });
  if (part === 'soft' || part === 'hatch' || part === 'floor') cutMaterial(m, 2, U); // studs and joists: only what breaks them
  else if (part === 'railing') cutMaterial(m, 0, U); // banisters break under every cut, bullets included
  else if (part === 'plate') cutMaterial(m, 3, U); // the boards of floors over joists
  else if (part === 'structure') cutMaterial(m, 5, U); // panelling and skirting on a soft wall: only inside damaged soft walls
  else if (part === 'boards') cutMaterial(m, 4, U); // the same, drawn wherever they are: r6-maps found the joists under them
  else cutMaterial(m, 9, U); // furniture, ground: only the drone camera's peek
  return m;
}

// panelSurfaces draws the faces of soft walls and of breakable floors. The game makes their plaster and boards
// procedurally (that is what its destruction cuts), so the archives hold only the studs and joists inside: without
// these faces, walls look like bare frames and floors like dark stripes. Each panel is a box over its bounds, all in
// one mesh per kind, with the cut shader so the round's holes open in them.
const SURFACE_COLORS: Record<string, number> = { soft: 0xe5843f, hatch: 0xe3c34a, floor: 0x8a929c };
export function panelSurfaces(panels: Panel[], clipPlanes: THREE.Plane[], U: CutUniforms): THREE.Group {
  const parts: Record<string, { min: number[]; max: number[] }[]> = { soft: [], hatch: [], floor: [] };
  for (const pn of panels) {
    const e = [0, 1, 2].map((k) => pn.max[k] - pn.min[k]);
    let kind: string | null = null;
    const pad = [0.01, 0.01, 0.01];
    if (pn.shape === 'wall' && Math.min(e[0], e[1]) >= 0.05 && e[2] >= 1.5) kind = 'soft';
    else if (isSlab(pn) && e[2] >= 0.2) kind = isHatch(pn) ? 'hatch' : 'floor';
    if (!kind) continue;
    parts[kind].push({ min: pn.min.map((v, k) => v - pad[k]), max: pn.max.map((v, k) => v + pad[k]) });
  }
  const g = new THREE.Group();
  g.name = 'panel surfaces';
  for (const [kind, boxes] of Object.entries(parts)) {
    if (!boxes.length) continue;
    const pos = new Float32Array(boxes.length * 24 * 3), idx = new Uint32Array(boxes.length * 36);
    const unit = new THREE.BoxGeometry(1, 1, 1), up = unit.attributes.position.array, ui = unit.index!.array;
    boxes.forEach((b, n) => {
      for (let i = 0; i < 24; i++) for (let k = 0; k < 3; k++) pos[(n * 24 + i) * 3 + k] = b.min[k] + (up[i * 3 + k] + 0.5) * (b.max[k] - b.min[k]);
      for (let i = 0; i < 36; i++) idx[n * 36 + i] = ui[i] + n * 24;
    });
    unit.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ color: SURFACE_COLORS[kind], side: THREE.DoubleSide, clippingPlanes: clipPlanes, flatShading: true });
    cutMaterial(mat, 0, U);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `surface ${kind}`;
    g.add(mesh);
  }
  return g;
}

// ---------- rays against the level ----------
//
// The level has millions of triangles: a ray tested against all of them would take tens of milliseconds. buildGrid
// files each triangle under the 3 m cells its bounds touch; walkGrid walks only the cells along the ray.

const CELL = 3;
export type Grid = { parts: { pos: Float32Array; idx: ArrayLike<number> }[]; start: Map<number, number>; counts: Map<number, number>; refs: Uint32Array; key: (x: number, y: number, z: number) => number };

export function buildGrid(root: THREE.Object3D): Grid {
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry.index) meshes.push(m); });
  const parts = meshes.map((o) => {
    const g = o.geometry, src = g.attributes.position.array, m = o.matrixWorld.elements;
    const pos = new Float32Array(src.length);
    for (let i = 0; i < src.length; i += 3) {
      const x = src[i], y = src[i + 1], z = src[i + 2];
      pos[i] = m[0] * x + m[4] * y + m[8] * z + m[12];
      pos[i + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      pos[i + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    return { pos, idx: g.index!.array };
  });
  const key = (ix: number, iy: number, iz: number) => ((ix + 1024) * 2048 + (iy + 1024)) * 256 + (iz + 128);
  const counts = new Map<number, number>();
  const each = (fn: (k: number, pi: number, t: number) => void) => parts.forEach((pt, pi) => {
    const { pos, idx } = pt;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const x0 = Math.floor(Math.min(pos[a], pos[b], pos[c]) / CELL), x1 = Math.floor(Math.max(pos[a], pos[b], pos[c]) / CELL);
      const y0 = Math.floor(Math.min(pos[a + 1], pos[b + 1], pos[c + 1]) / CELL), y1 = Math.floor(Math.max(pos[a + 1], pos[b + 1], pos[c + 1]) / CELL);
      const z0 = Math.floor(Math.min(pos[a + 2], pos[b + 2], pos[c + 2]) / CELL), z1 = Math.floor(Math.max(pos[a + 2], pos[b + 2], pos[c + 2]) / CELL);
      if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 4096) continue; // a huge sky or terrain sheet: skip
      for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) for (let iz = z0; iz <= z1; iz++) fn(key(ix, iy, iz), pi, t);
    }
  });
  each((k) => counts.set(k, (counts.get(k) || 0) + 1));
  const start = new Map<number, number>();
  let n = 0;
  for (const [k, c] of counts) { start.set(k, n); n += c; }
  const fill = new Map(start);
  const refs = new Uint32Array(n * 2);
  each((k, pi, t) => { const at = fill.get(k)!; refs[at * 2] = pi; refs[at * 2 + 1] = t; fill.set(k, at + 1); });
  return { parts, start, counts, refs, key };
}

/** Distance along a unit ray to the first level triangle at or below clip (null: none within far). */
export function walkGrid(o: THREE.Vector3, d: THREE.Vector3, far: number, g: Grid, clip: number): number | null {
  const { parts, start, counts, refs, key } = g;
  const cut = clip + 0.05;
  let ix = Math.floor(o.x / CELL), iy = Math.floor(o.y / CELL), iz = Math.floor(o.z / CELL);
  const step = [Math.sign(d.x), Math.sign(d.y), Math.sign(d.z)];
  const next = (p: number, i: number, s: number, dd: number) => (dd === 0 ? Infinity : (((i + (s > 0 ? 1 : 0)) * CELL) - p) / dd);
  let tx = next(o.x, ix, step[0], d.x), ty = next(o.y, iy, step[1], d.y), tz = next(o.z, iz, step[2], d.z);
  const dx = d.x ? Math.abs(CELL / d.x) : Infinity, dy = d.y ? Math.abs(CELL / d.y) : Infinity, dz = d.z ? Math.abs(CELL / d.z) : Infinity;
  let best = Infinity, tCell = 0;
  const seen = new Set<number>();
  for (let guard = 0; guard < 2000 && tCell <= far; guard++) {
    const k = key(ix, iy, iz);
    const at = start.get(k);
    if (at !== undefined) {
      const end = at + counts.get(k)!;
      for (let r = at; r < end; r++) {
        const pi = refs[r * 2], t = refs[r * 2 + 1];
        const id = pi * 16777216 + t;
        if (seen.has(id)) continue;
        seen.add(id);
        const hit = triangleHit(parts[pi], t, o, d);
        if (hit > 0 && hit < best && o.z + d.z * hit <= cut) best = hit;
      }
    }
    const tNext = Math.min(tx, ty, tz);
    if (best <= tNext) break; // nothing in a later cell can be nearer
    tCell = tNext;
    if (tx === tNext) { ix += step[0]; tx += dx; } else if (ty === tNext) { iy += step[1]; ty += dy; } else { iz += step[2]; tz += dz; }
  }
  return best <= far ? best : null;
}

/** Möller–Trumbore: distance along the ray to a triangle, or -1. */
function triangleHit(part: Grid['parts'][number], t: number, o: THREE.Vector3, d: THREE.Vector3): number {
  const p = part.pos, idx = part.idx;
  const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
  const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
  const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
  const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (det > -1e-9 && det < 1e-9) return -1;
  const inv = 1 / det;
  const sx = o.x - p[a], sy = o.y - p[a + 1], sz = o.z - p[a + 2];
  const u = (sx * px + sy * py + sz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
  const v = (d.x * qx + d.y * qy + d.z * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}
