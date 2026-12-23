// The 3D level a desktop user built from their own game install (r6-maps, src-tauri/src/maps.rs): its parts and
// colours, the faces of soft walls and breakable floors, and rays against it (a grid of its triangles).
// Ported from r6-dissect's viewer/viewer3d.js (MIT, nicktstewart; see NOTICE.md).
import * as THREE from 'three';
import type { RoundState } from '../model';
import { floorOf } from '../floors';
import { cutMaterial, type CutUniforms } from './cuts';
import type { Steps } from './slices';
import { skinColor, wearFlat, type Pictures, type Skin } from './skins';

const REST = 3 * 16384; // corners of triangles worked through between two chances to stop (slices.ts)

/** A breakable wall or floor panel of the level (r6-maps): its entity id, shape and bounds. */
/** `min`, `max`: the panel of studs. `plaster`: how far down and up its plaster goes, often up to a ceiling 0.5 to 1 m
 * over the studs, and `faces`: the ids of its plaster faces, which the replay's cuts name (r6-maps format 14). `sides`: what its two sides wear, a wall's towards the lower and the
 * higher coordinate, a floor's below and above (format 15). */
export type Panel = { entity: string | number; shape: string; min: number[]; max: number[]; raised?: boolean; faces?: (string | number)[]; plaster?: [number, number]; sides?: [Skin | null, Skin | null] };

/** A soft wall as high as its plaster: what is drawn and cut. Reinforcements cover only the studs' height. */
export const plastered = (pn: Panel): Panel => (pn.plaster
  ? { ...pn, min: [pn.min[0], pn.min[1], Math.min(pn.min[2], pn.plaster[0])], max: [pn.max[0], pn.max[1], Math.max(pn.max[2], pn.plaster[1])] } : pn);

// hatch panels: shape "hatch" since r6-maps format 5; in older levels, a breakable floor at most 2.4 m across
export const isHatch = (pn: Panel) => !pn.raised && (pn.shape === 'hatch' || (pn.shape === 'floor' && Math.max(pn.max[0] - pn.min[0], pn.max[1] - pn.min[1]) <= 2.4));
export const isSlab = (pn: Panel) => !pn.raised && (pn.shape === 'floor' || pn.shape === 'hatch');

/** Flags the "hatch" panels that are not in a floor: breakable table tops, counters and ledges (Kafe: 1.64 m tops
 * 0.8 m over the floor). A hatch lies flush with the floor around it, so straight down just outside at least two of
 * its edges the level's first surface is near its top; the others are left alone (not drawn as hatch faces, not
 * opened as hatches, not slabs). One pass over the triangles, each checked only against the points near it. */
export function* markRaised(panels: Panel[], parts: Part[], format = 0): Steps<void> {
  type Probe = { x: number; y: number; from: number; z: number };
  const near = new Map<number, Probe[]>(), key = (ix: number, iy: number) => (ix + 32768) * 65536 + (iy + 32768);
  const all: { pn: Panel; probes: Probe[] }[] = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const pn of panels) {
    if (pn.shape !== 'floor' && (pn.shape !== 'hatch' || format >= 15)) continue; // format 15 knows a hatch by its object
    const cx = (pn.min[0] + pn.max[0]) / 2, cy = (pn.min[1] + pn.max[1]) / 2;
    const probes = [[pn.min[0] - 0.3, cy], [pn.max[0] + 0.3, cy], [cx, pn.min[1] - 0.3], [cx, pn.max[1] + 0.3]].map(([x, y]) => ({ x, y, from: pn.max[2] + 0.5, z: -Infinity }));
    all.push({ pn, probes });
    for (const q of probes) {
      x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y);
      const k = key(Math.floor(q.x), Math.floor(q.y)), l = near.get(k);
      if (l) l.push(q); else near.set(k, [q]);
    }
  }
  if (all.length) for (const { pos, idx } of parts) for (let t = 0; t < idx.length; t += 3) {
    if (t % REST === 0) yield;
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], bx = pos[b], by = pos[b + 1], cx = pos[c], cy = pos[c + 1];
    const lx = Math.max(x0, Math.min(ax, bx, cx)), hx = Math.min(x1, Math.max(ax, bx, cx)); if (lx > hx) continue;
    const ly = Math.max(y0, Math.min(ay, by, cy)), hy = Math.min(y1, Math.max(ay, by, cy)); if (ly > hy) continue;
    const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (det > -1e-9 && det < 1e-9) continue; // upright
    for (let ix = Math.floor(lx); ix <= Math.floor(hx); ix++) for (let iy = Math.floor(ly); iy <= Math.floor(hy); iy++) {
      const list = near.get(key(ix, iy));
      if (list) for (const q of list) {
        const u = ((by - cy) * (q.x - cx) + (cx - bx) * (q.y - cy)) / det, v = ((cy - ay) * (q.x - cx) + (ax - cx) * (q.y - cy)) / det;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = u * pos[a + 2] + v * pos[b + 2] + (1 - u - v) * pos[c + 2];
        if (z <= q.from && z > q.z) q.z = z;
      }
    }
  }
  for (const { pn, probes } of all) pn.raised = probes.filter((q) => Math.abs(q.z - pn.max[2]) <= 0.15).length < 2;
}

/** The level's flat triangles: the middle (x, y), the height in steps of 10 cm and the area of each. */
export type Flats = { x: Float32Array; y: Float32Array; k: Int16Array; area: Float32Array };
export function* flatsOf(parts: Part[]): Steps<Flats> {
  const x: number[] = [], y: number[] = [], height: number[] = [], area: number[] = [];
  for (const { pos, idx } of parts) for (let t = 0; t < idx.length; t += 3) {
    if (t % REST === 0) yield;
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!len || Math.abs(nz) / len < 0.95) continue;
    x.push((pos[a] + pos[b] + pos[c]) / 3); y.push((pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3);
    height.push(Math.round((pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 / 0.1)); area.push(len / 2);
  }
  return { x: Float32Array.from(x), y: Float32Array.from(y), k: Int16Array.from(height), area: Float32Array.from(area) };
}

/** Each floor's height checked against the level: the players' most common height when the level has a floor
 * there, else the height with the most upward-facing area in the floor's band (from the floor plans; 4 m when open
 * above or below). */
export function levelFloors(S: RoundState, flats: Flats, floorZ: number[]): number[] {
  const area = new Map<number, number>(); // 10 cm bin -> m²
  // only where the round's players went: the streets and roofs around a building are flat too
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of S.players) for (let k = 0; k < p.samples.length; k += 10) {
    const q = p.samples[k];
    box[0] = Math.min(box[0], q.x); box[1] = Math.min(box[1], q.y); box[2] = Math.max(box[2], q.x); box[3] = Math.max(box[3], q.y);
  }
  for (let i = 0; i < flats.k.length; i++) {
    if (flats.x[i] < box[0] || flats.x[i] > box[2] || flats.y[i] < box[1] || flats.y[i] > box[3]) continue;
    area.set(flats.k[i], (area.get(flats.k[i]) || 0) + flats.area[i]);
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
  if (/^decal/u.test(n)) return 'decal'; // signs, cracks and paint on a surface (level format 16)
  if (/^sheet/u.test(n)) return 'sheet'; // upright surfaces the game makes: low walls beside stairs, skirting (level format 16)
  if (/^plateboards/u.test(n)) return 'boards'; // the boards r6-maps lays over a floor's joists (level format 8 lifted the whole plate; 9 lays boards only over the joists)
  if (/^plate/u.test(n)) return 'plate';
  if (/^ground/u.test(n)) return 'ground';
  if (/hatch/u.test(n)) return 'hatch';
  if (/soft|wall_d|frac/u.test(n)) return 'soft';
  if (/floor|ground|stair/u.test(n)) return 'ground';
  return 'structure';
}

export const PLATE_LIFT = 0.08;
// For levels without the game's colours (before r6-maps format 13), and glass.
const PART_COLORS: Record<string, number> = { soft: 0xb8a88f, railing: 0xa08a6c, hatch: 0xa08a6c, floor: 0x9aa2ac, window: 0xa9d4ee, object: 0xc4a47c, plate: 0x7d8691, boards: 0x9aa2ac, ground: 0x7a838e, structure: 0xa6aeb8 };

/** The game's colours lifted for reading: its rooms are lit by lamps the level does not have, so dark wood and paint
 * would be black. Everything moves up into the lighter part of the range and keeps its hue. */
const LIFT = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) t[i] = Math.round(255 * Math.pow(0.17 + 0.79 * Math.pow(i / 255, 1 / 2.2), 2.2));
  return t;
})();
export function liftColors(g: THREE.BufferGeometry): Uint8Array {
  const a = g.attributes.color, out = new Uint8Array(a.count * 4);
  const lift = (v: number) => LIFT[Math.round(v * 255)];
  for (let i = 0; i < a.count; i++) { out[i * 4] = lift(a.getX(i)); out[i * 4 + 1] = lift(a.getY(i)); out[i * 4 + 2] = lift(a.getZ(i)); out[i * 4 + 3] = 255; }
  return out;
}

/** Soft walls and hatches can be cut open by the round's holes and blasts; glass is see-through. */
export function levelMaterial(part: string, clipPlanes: THREE.Plane[], U: CutUniforms, real = false, flat: { shapes: THREE.CompressedArrayTexture | null } | null = null): THREE.Material {
  const color = real ? 0xffffff : PART_COLORS[part] ?? PART_COLORS.structure;
  if (part === 'window') return new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: clipPlanes, flatShading: true });
  const m = new THREE.MeshLambertMaterial({ color, vertexColors: real, side: THREE.DoubleSide, clippingPlanes: clipPlanes, flatShading: true });
  if (part === 'soft' || part === 'hatch' || part === 'floor') cutMaterial(m, 2, U); // studs and joists: only what breaks them
  else if (part === 'decal' || part === 'sheet') cutMaterial(m, 0, U); // open with whatever they lie on
  else if (part === 'railing') cutMaterial(m, 0, U); // banisters break under every cut, bullets included
  else if (part === 'plate') cutMaterial(m, 3, U); // the boards of floors over joists
  else if (part === 'structure') cutMaterial(m, 5, U); // panelling and skirting on a soft wall: only inside damaged soft walls
  else if (part === 'boards') cutMaterial(m, 4, U); // the same, drawn wherever they are: r6-maps found the joists under them
  else cutMaterial(m, 9, U); // furniture, ground: only the drone camera's peek
  if (part === 'decal') { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -4; }
  if (flat) wearFlat(m, flat.shapes);
  return m;
}

// panelSurfaces draws the faces of soft walls and of breakable floors. The game makes their plaster and boards
// procedurally (that is what its destruction cuts), so the archives hold only the studs and joists inside: without
// these faces, walls look like bare frames and floors like dark stripes. Each panel is a box over its bounds, all in
// one mesh per kind, with the cut shader so the round's holes open in them.
// They wear the colour of the game's picture and paint for that wall or floor, and an outline marks what can be broken open.
const BARE: Skin = { layer: null, paint: [186, 186, 186], color: [196, 190, 178], repeats: [1, 1] }; // plaster
const BOARDS: Skin = { ...BARE, color: [134, 112, 88] };
export const BREAKS = 0xf2a83b; // the outline's colour
export function panelSurfaces(panels: Panel[], clipPlanes: THREE.Plane[], U: CutUniforms, pictures: Pictures | null = null): THREE.Group {
  const parts: Record<string, { min: number[]; max: number[]; open: number[]; thin: number; sides: [Skin, Skin] }[]> = { soft: [], hatch: [], floor: [] };
  // two panels of studs side by side behind one plaster face: no end walls between them, which would show in its holes
  const faceOf = new Map<string, Panel[]>();
  for (const pn of panels) for (const f of pn.faces || []) { const l = faceOf.get(String(f)); if (l) l.push(pn); else faceOf.set(String(f), [pn]); }
  for (const pn of panels) {
    const e = [0, 1, 2].map((k) => pn.max[k] - pn.min[k]);
    let kind: string | null = null;
    const pad = [0.01, 0.01, 0.01];
    if (pn.shape === 'wall' && Math.min(e[0], e[1]) >= 0.05 && e[2] >= 1.5) kind = 'soft';
    else if (isSlab(pn) && e[2] >= 0.2) kind = isHatch(pn) ? 'hatch' : 'floor';
    if (!kind) continue;
    const open: number[] = []; // the box's sides left out, as BoxGeometry orders them: +x, -x, +y, -y
    const a = e[0] < e[1] ? 1 : 0; // along the wall
    for (const o of new Set((pn.faces || []).flatMap((f) => faceOf.get(String(f))!))) {
      if (o === pn) continue;
      if (Math.abs(o.min[a] - pn.max[a]) < 0.05) open.push(2 * a);
      if (Math.abs(o.max[a] - pn.min[a]) < 0.05) open.push(2 * a + 1);
    }
    const plain = kind === 'soft' ? BARE : BOARDS, [below, above] = pn.sides ?? [null, null];
    // a wall painted on one side only has the same plaster on the other; a ceiling says nothing of the floor over it
    const sides: [Skin, Skin] = kind === 'soft' ? [below ?? above ?? plain, above ?? below ?? plain] : [below ?? plain, above ?? plain];
    parts[kind].push({ min: pn.min.map((v, k) => v - pad[k]), max: pn.max.map((v, k) => v + pad[k]), open, thin: kind === 'soft' ? 1 - a : 2, sides });
  }
  const g = new THREE.Group();
  g.name = 'panel surfaces';
  for (const [kind, boxes] of Object.entries(parts)) {
    if (!boxes.length) continue;
    const pos = new Float32Array(boxes.length * 24 * 3), idx = new Uint32Array(boxes.length * 36);
    const color = new Uint8Array(boxes.length * 24 * 4), edge = new Float32Array(boxes.length * 24 * 4);
    const unit = new THREE.BoxGeometry(1, 1, 1), up = unit.attributes.position.array, ui = unit.index!.array;
    boxes.forEach((b, n) => {
      for (let i = 0; i < 24; i++) for (let k = 0; k < 3; k++) pos[(n * 24 + i) * 3 + k] = b.min[k] + (up[i * 3 + k] + 0.5) * (b.max[k] - b.min[k]);
      const [p, q] = [0, 1, 2].filter((k) => k !== b.thin); // the axes across the panel
      const hue = b.sides.map((s) => skinColor(s, pictures)), rim = skinColor({ ...b.sides[1], layer: null }, null);
      for (let i = 0; i < 24; i++) {
        const v = (n * 24 + i) * 3, f = Math.floor(i / 4), face = Math.floor(f / 2) === b.thin; // its broad faces, or the rim
        color.set([...(face ? hue[f % 2 === 0 ? 1 : 0] : rim), 255], (n * 24 + i) * 4);
        const [x, y] = [pos[v + p], pos[v + q]];
        edge.set(face ? [x - b.min[p], b.max[p] - x, y - b.min[q], b.max[q] - y] : [-1, -1, -1, -1], (n * 24 + i) * 4);
      }
      for (let i = 0; i < 36; i++) idx[n * 36 + i] = b.open.includes(Math.floor(i / 6)) ? n * 24 : ui[i] + n * 24;
    });
    unit.dispose();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 4, true));
    geo.setAttribute('_edge', new THREE.BufferAttribute(edge, 4));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, clippingPlanes: clipPlanes, flatShading: true });
    cutMaterial(mat, 0, U);
    wearFlat(mat, null, BREAKS);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `surface ${kind}`;
    g.add(mesh);
  }
  return g;
}

// ---------- pieces ----------

const PIECE = 12000, PIECE_SPAN = 6;
export type Block = { pos: Float32Array; idx: ArrayLike<number>; color: Uint8Array | null; tex: Uint16Array | null };

/** The triangles of a block whose corners are `holed` (true) or not, with only the corners they use. */
export function half(b: Block, holed: Uint8Array, which: boolean): Block | null {
  const at = new Int32Array(b.pos.length / 3).fill(-1), from: number[] = [], idx: number[] = [];
  for (let t = 0; t < b.idx.length; t += 3) {
    if (!!holed[b.idx[t]] !== which) continue;
    for (let k = 0; k < 3; k++) { const v = b.idx[t + k]; if (at[v] < 0) { at[v] = from.length; from.push(v); } idx.push(at[v]); }
  }
  if (!idx.length) return null;
  const pos = new Float32Array(from.length * 3), color = b.color && new Uint8Array(from.length * 4), tex = which && b.tex ? new Uint16Array(from.length * 4) : null;
  from.forEach((v, i) => {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = b.pos[v * 3 + k];
    for (let k = 0; k < 4; k++) { if (color) color[i * 4 + k] = b.color![v * 4 + k]; if (tex) tex[i * 4 + k] = b.tex![v * 4 + k]; }
  });
  return { pos, idx, color, tex };
}

/** Joins the blocks drawn with one material, which overlap each other and reach some 70 m across, and cuts the whole into
 * pieces of about PIECE triangles that lie close together, so that what is behind the camera is not drawn. The pieces
 * share one set of corners and one list of triangles. */
export function* pieces(blocks: Block[]): Steps<{ part: Part; geometries: THREE.BufferGeometry[] }> {
  const nv = blocks.reduce((a, b) => a + b.pos.length / 3, 0), nt = blocks.reduce((a, b) => a + b.idx.length / 3, 0);
  const pos = new Float32Array(nv * 3), all = new Uint32Array(nt * 3);
  const color = blocks.every((b) => b.color) ? new Uint8Array(nv * 4) : null, tex = blocks.every((b) => b.tex) ? new Uint16Array(nv * 4) : null;
  let v0 = 0, i0 = 0;
  for (const b of blocks) {
    yield;
    pos.set(b.pos, v0 * 3);
    if (color) color.set(b.color!, v0 * 4);
    if (tex) tex.set(b.tex!, v0 * 4);
    for (let i = 0; i < b.idx.length; i++) all[i0++] = b.idx[i] + v0;
    v0 += b.pos.length / 3;
  }
  const mid = new Float32Array(nt * 3), order = new Uint32Array(nt);
  for (let t = 0; t < nt; t++) {
    if (t * 3 % REST === 0) yield;
    order[t] = t;
    const a = all[t * 3] * 3, b = all[t * 3 + 1] * 3, c = all[t * 3 + 2] * 3;
    for (let k = 0; k < 3; k++) mid[t * 3 + k] = (pos[a + k] + pos[b + k] + pos[c + k]) / 3;
  }
  const ranges: [number, number][] = [];
  const cut = function* (from: number, to: number): Steps<void> {
    yield;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) { const v = mid[order[i] * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    const span = [0, 1, 2].map((k) => hi[k] - lo[k]), axis = span.indexOf(Math.max(...span));
    if (to - from > PIECE && span[axis] > PIECE_SPAN) {
      const middle = (lo[axis] + hi[axis]) / 2;
      let i = from, j = to - 1;
      while (i <= j) { if (mid[order[i] * 3 + axis] < middle) i++; else { const q = order[i]; order[i] = order[j]; order[j--] = q; } }
      if (i > from && i < to) { yield* cut(from, i); yield* cut(i, to); return; }
    }
    ranges.push([from, to]);
  };
  if (nt) yield* cut(0, nt);
  const idx = new Uint32Array(nt * 3);
  for (let i = 0; i < nt; i++) {
    if (i * 3 % REST === 0) yield;
    for (let k = 0; k < 3; k++) idx[i * 3 + k] = all[order[i] * 3 + k];
  }
  const at = { position: new THREE.BufferAttribute(pos, 3), index: new THREE.BufferAttribute(idx, 1), color: color && new THREE.BufferAttribute(color, 4, true), tex: tex && new THREE.BufferAttribute(tex, 4) };
  const geometries: THREE.BufferGeometry[] = [];
  for (const [from, to] of ranges) {
    yield;
    const g = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3();
    g.setAttribute('position', at.position);
    if (at.color) g.setAttribute('color', at.color);
    if (at.tex) g.setAttribute('_tex', at.tex);
    g.setIndex(at.index);
    g.setDrawRange(from * 3, (to - from) * 3);
    for (let i = from * 3; i < to * 3; i++) box.expandByPoint(v.fromArray(pos, idx[i] * 3));
    g.boundingBox = box;
    g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    geometries.push(g);
  }
  return { part: { pos, idx }, geometries };
}

// ---------- rays against the level ----------
//
// The level has millions of triangles: a ray tested against all of them would take tens of milliseconds. buildGrid
// files each triangle under the 3 m cells its bounds touch; walkGrid walks only the cells along the ray. The cells
// are a flat array over the building and 60 m around it (nothing asks for rays farther out), so filing them takes a
// fraction of a second.

/** A mesh's triangles in the replay's frame. */
export type Part = { pos: Float32Array; idx: ArrayLike<number> };

export function* levelParts(root: THREE.Object3D): Steps<Part[]> {
  const out: Part[] = [], meshes: THREE.Mesh[] = [];
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry.index) meshes.push(m); });
  for (const mesh of meshes) {
    yield;
    const g = mesh.geometry, at = g.attributes.position as THREE.BufferAttribute, m = mesh.matrixWorld.elements;
    const src = at.array, pos = new Float32Array(at.count * 3);
    // levels from r6-maps format 13 store positions as whole numbers scaled by the node (KHR_mesh_quantization)
    const step = (at as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (at as unknown as THREE.InterleavedBufferAttribute).data.stride : at.itemSize;
    const f = at.normalized ? (src instanceof Uint16Array ? 1 / 65535 : src instanceof Int16Array ? 1 / 32767 : 1) : 1;
    for (let i = 0, k = 0; k < pos.length; i += step, k += 3) {
      const x = src[i] * f, y = src[i + 1] * f, z = src[i + 2] * f;
      pos[k] = m[0] * x + m[4] * y + m[8] * z + m[12];
      pos[k + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      pos[k + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
    out.push({ pos, idx: g.index!.array });
  }
  return out;
}

const CELL = 3, AROUND = 60;
export type Grid = { parts: Part[]; at: Uint32Array; refs: Uint32Array; lo: number[]; n: number[]; seen: Uint32Array[]; stamp: number };

/** `core`: the building's bounds, [min, max] (null: the whole level). */
export function* buildGrid(parts: Part[], core: [number[], number[]] | null): Steps<Grid> {
  let min = core ? core[0].map((v) => v - AROUND) : [Infinity, Infinity, Infinity], max = core ? core[1].map((v) => v + AROUND) : [-Infinity, -Infinity, -Infinity];
  if (!core) for (const { pos } of parts) for (let i = 0; i < pos.length; i++) { const k = i % 3; if (pos[i] < min[k]) min[k] = pos[i]; if (pos[i] > max[k]) max[k] = pos[i]; }
  if (!core) { min = min.map((v) => Math.max(v, -600)); max = max.map((v) => Math.min(v, 600)); }
  const lo = min.map((v) => Math.floor(v / CELL)), n = max.map((v, k) => Math.max(1, Math.floor(v / CELL) - lo[k] + 1));
  const at = new Uint32Array(n[0] * n[1] * n[2] + 1);
  const cells = function* (fn: (k: number, pi: number, t: number) => void): Steps<void> {
    for (let pi = 0; pi < parts.length; pi++) {
      const { pos, idx } = parts[pi];
      for (let t = 0; t < idx.length; t += 3) {
        if (t % REST === 0) yield;
        const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
        let l = pos[a], h = l, v = pos[b]; if (v < l) l = v; else if (v > h) h = v; v = pos[c]; if (v < l) l = v; else if (v > h) h = v;
        const x0 = Math.max(0, Math.floor(l / CELL) - lo[0]), x1 = Math.min(n[0] - 1, Math.floor(h / CELL) - lo[0]); if (x0 > x1) continue;
        l = pos[a + 1]; h = l; v = pos[b + 1]; if (v < l) l = v; else if (v > h) h = v; v = pos[c + 1]; if (v < l) l = v; else if (v > h) h = v;
        const y0 = Math.max(0, Math.floor(l / CELL) - lo[1]), y1 = Math.min(n[1] - 1, Math.floor(h / CELL) - lo[1]); if (y0 > y1) continue;
        l = pos[a + 2]; h = l; v = pos[b + 2]; if (v < l) l = v; else if (v > h) h = v; v = pos[c + 2]; if (v < l) l = v; else if (v > h) h = v;
        const z0 = Math.max(0, Math.floor(l / CELL) - lo[2]), z1 = Math.min(n[2] - 1, Math.floor(h / CELL) - lo[2]); if (z0 > z1) continue;
        if ((x1 - x0 + 1) * (y1 - y0 + 1) * (z1 - z0 + 1) > 4096) continue; // a huge sky or terrain sheet: skip
        for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) { const row = (ix * n[1] + iy) * n[2]; for (let iz = z0; iz <= z1; iz++) fn(row + iz, pi, t); }
      }
    }
  };
  // counts, then where each cell's list starts, then the lists
  yield* cells((k) => { at[k + 1]++; });
  for (let k = 1; k < at.length; k++) at[k] += at[k - 1];
  const fill = at.slice(0, -1), refs = new Uint32Array(at[at.length - 1] * 2);
  yield* cells((k, pi, t) => { const r = fill[k]++ * 2; refs[r] = pi; refs[r + 1] = t; });
  return { parts, at, refs, lo, n, seen: parts.map((p) => new Uint32Array(p.idx.length / 3)), stamp: 0 };
}

/** Distance along a unit ray to the first level triangle at or below clip (null: none within far). */
export function walkGrid(o: THREE.Vector3, d: THREE.Vector3, far: number, g: Grid, clip: number): number | null {
  const { parts, at, refs, lo, n, seen } = g;
  const cut = clip + 0.05, stamp = ++g.stamp;
  let ix = Math.floor(o.x / CELL), iy = Math.floor(o.y / CELL), iz = Math.floor(o.z / CELL);
  const step = [Math.sign(d.x), Math.sign(d.y), Math.sign(d.z)];
  const next = (p: number, i: number, s: number, dd: number) => (dd === 0 ? Infinity : (((i + (s > 0 ? 1 : 0)) * CELL) - p) / dd);
  let tx = next(o.x, ix, step[0], d.x), ty = next(o.y, iy, step[1], d.y), tz = next(o.z, iz, step[2], d.z);
  const dx = d.x ? Math.abs(CELL / d.x) : Infinity, dy = d.y ? Math.abs(CELL / d.y) : Infinity, dz = d.z ? Math.abs(CELL / d.z) : Infinity;
  let best = Infinity, tCell = 0;
  for (let guard = 0; guard < 2000 && tCell <= far; guard++) {
    const jx = ix - lo[0], jy = iy - lo[1], jz = iz - lo[2];
    if (jx >= 0 && jy >= 0 && jz >= 0 && jx < n[0] && jy < n[1] && jz < n[2]) {
      const k = (jx * n[1] + jy) * n[2] + jz;
      for (let r = at[k]; r < at[k + 1]; r++) {
        const pi = refs[r * 2], t = refs[r * 2 + 1];
        if (seen[pi][t / 3] === stamp) continue;
        seen[pi][t / 3] = stamp;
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
function triangleHit(part: Part, t: number, o: THREE.Vector3, d: THREE.Vector3): number {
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
