// Gridlock's pads in 3D. The game keeps a pad folded, 18 cm wide, and opens it by moving its bones, which the levels'
// gadget file does not have: the open pad is made here. Hexagonal rings, each turned a little in the one round it, with a
// spike at every corner; it opens until it meets another pad or a wall, and hangs over the edge of what it lies on.
import * as THREE from 'three';
import type { Gadget } from '../model';
import type { Model } from './models';

/** Corner to corner a full pad is twice this: two of them side by side lie 1.0 m apart in the replays. */
const FULL = 0.577, FOLDED = 0.09, LEAST = 0.18;
const OPENS = 0.55; // seconds it takes to open
const METAL = [0.115, 0.13, 0.14], SPIKE = [0.1, 0.27, 0.3], DARK = [0.03, 0.09, 0.11], LIGHT = [0.42, 0.5, 0.5];

type Shaper = (pos: number[], col: number[], hull: number[]) => Model;

/** A pad of radius 1 (its height in metres), corners on the x axis as the game's lie. */
export function padModel(shape: Shaper): Model {
  const pos: number[] = [], col: number[] = [], hull: number[] = [];
  const tri = (a: number[], b: number[], c: number[], k: number[]) => { pos.push(...a, ...b, ...c); col.push(...k, ...k, ...k); };
  const quad = (a: number[], b: number[], c: number[], d: number[], k: number[]) => { tri(a, b, c, k); tri(a, c, d, k); };
  const at = (r: number, a: number, z: number) => [r * Math.cos(a), r * Math.sin(a), z];
  // a flat bar between two points of a ring, with sides
  const bar = (a: number[], b: number[], w: number, z0: number, z1: number, k: number[]) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l * w / 2, (b[0] - a[0]) / l * w / 2];
    const p = (q: number[], s: number, z: number) => [q[0] + n[0] * s, q[1] + n[1] * s, z];
    quad(p(a, -1, z1), p(b, -1, z1), p(b, 1, z1), p(a, 1, z1), k);
    for (const s of [-1, 1]) quad(p(a, s, z0), p(b, s, z0), p(b, s, z1), p(a, s, z1), k);
  };
  const spike = (c: number[], w: number, h: number) => {
    for (let i = 0; i < 4; i++) {
      const p = (j: number) => [c[0] + w * Math.cos((j * Math.PI) / 2), c[1] + w * Math.sin((j * Math.PI) / 2), 0.012];
      tri(p(i), p(i + 1), [c[0], c[1], h], SPIKE);
    }
  };
  for (let i = 0; i < 6; i++) { // the striped edge
    const a = at(0.985, (i * Math.PI) / 3, 0), b = at(0.985, ((i + 1) * Math.PI) / 3, 0), n = 14;
    for (let j = 0; j < n; j++) {
      const p = (f: number) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 0];
      bar(p(j / n), p((j + 1) / n), 0.038, 0, 0.012, j % 2 ? LIGHT : DARK);
    }
  }
  const rings = [0.88, 0.72, 0.57, 0.43, 0.3];
  rings.forEach((r, k) => {
    const turn = 0.24 + k * 0.26;
    for (let i = 0; i < 6; i++) {
      const a = at(r, turn + (i * Math.PI) / 3, 0), b = at(r, turn + ((i + 1) * Math.PI) / 3, 0);
      bar(a, b, 0.05, 0.004, 0.018, METAL);
      spike(a, 0.03, 0.15);
      if (k < 3) spike([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], 0.026, 0.12);
    }
  });
  for (let i = 0; i < 3; i++) bar(at(0.3, (i * Math.PI) / 3, 0), at(0.3, (i * Math.PI) / 3 + Math.PI, 0), 0.02, 0.004, 0.012, SPIKE);
  // the outline goes round the pad's edge only
  const rim = Array.from({ length: 6 }, (_, i) => [at(1.01, (i * Math.PI) / 3, 0), at(1.01, (i * Math.PI) / 3, 0.02)]);
  const flat = (a: number[], b: number[], c: number[]) => { hull.push(...a, ...b, ...c); };
  for (let i = 0; i < 6; i++) {
    const [a0, a1] = rim[i], [b0, b1] = rim[(i + 1) % 6];
    flat(a0, b0, b1); flat(a0, b1, a1);
  }
  return shape(pos, col, hull);
}

/** The canister as thrown: an eight-sided drum. */
export function canisterModel(shape: Shaper): Model {
  const pos: number[] = [], col: number[] = [], r = 0.09, h = 0.2;
  const p = (i: number, z: number) => [r * Math.cos(((i + 0.5) * Math.PI) / 4), r * Math.sin(((i + 0.5) * Math.PI) / 4), z];
  const tri = (a: number[], b: number[], c: number[], k: number[]) => { pos.push(...a, ...b, ...c); col.push(...k, ...k, ...k); };
  for (let i = 0; i < 8; i++) {
    for (const [z0, z1, k] of [[0, 0.05, METAL], [0.05, 0.15, SPIKE], [0.15, h, METAL]] as [number, number, number[]][]) { tri(p(i, z0), p(i + 1, z0), p(i + 1, z1), k); tri(p(i, z0), p(i + 1, z1), p(i, z1), k); }
    tri([0, 0, h], p(i, h), p(i + 1, h), METAL);
    tri([0, 0, 0], p(i + 1, 0), p(i, 0), METAL);
  }
  return shape(pos, col, pos);
}

/** The size of a pad at time t, `full` metres once open. */
export function padSize(g: Gadget, full: number, t: number): number {
  const f = Math.min(1, Math.max(0, (t - (g.lands ?? g.start)) / OPENS));
  return FOLDED + (full - FOLDED) * (1 - (1 - f) * (1 - f));
}

const UP = new THREE.Vector3(0, 0, 1);

/** How far each pad opens. `ray`: the distance to the level along a ray, null when nothing is that near (no `ray`: no level). */
export function padRoom(pads: { obj: THREE.Object3D; g: Gadget }[], ray: ((from: THREE.Vector3, d: THREE.Vector3, far: number) => number | null) | null): number[] {
  const done: { p: THREE.Vector3; r: number; until: number }[] = [];
  const order = pads.map((_, i) => i).sort((a, b) => (pads[a].g.lands ?? 0) - (pads[b].g.lands ?? 0)), out: number[] = [];
  for (const i of order) {
    const { obj, g } = pads[i], p = new THREE.Vector3(g.pos.x, g.pos.y, g.pos.z), up = UP.clone().applyQuaternion(obj.quaternion);
    let r = FULL;
    if (ray) {
      for (let k = 0; k < 12; k++) {
        const d = new THREE.Vector3(Math.cos((k * Math.PI) / 6), Math.sin((k * Math.PI) / 6), 0).applyQuaternion(obj.quaternion);
        const reach = k % 2 ? Math.cos(Math.PI / 6) : 1; // a corner or the middle of a side
        const wall = ray(p.clone().addScaledVector(up, 0.12), d, FULL * reach);
        if (wall != null) r = Math.min(r, wall / reach);
      }
    }
    for (const o of done) {
      if (g.start > o.until) continue;
      const v = p.clone().sub(o.p).applyQuaternion(obj.quaternion.clone().invert());
      if (Math.abs(v.z) > 0.15) continue;
      const apart = Math.max(...[30, 90, 150].map((a) => Math.abs(v.x * Math.cos((a * Math.PI) / 180) + v.y * Math.sin((a * Math.PI) / 180)))) / Math.cos(Math.PI / 6);
      r = Math.min(r, apart - o.r);
    }
    r = Math.max(r, LEAST);
    done.push({ p, r, until: g.end });
    out[i] = r;
  }
  return out;
}
