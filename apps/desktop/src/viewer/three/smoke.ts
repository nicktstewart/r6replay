// Clouds in the 3D view: soft round puffs that face the camera, lit from above. A cloud whose points the replay has is
// drawn at them; one with only a centre spreads through the level from there, so walls and floors stop it.
import * as THREE from 'three';
import type { RoundState } from '../model';
import { CLOUD_COLORS, GROW, thickness, type Cloud, type CloudKind } from '../clouds';

const MAX = 420, EACH = 44, CELL = 0.7, EDGE = 0.6; // EDGE: how far a puff reaches past its middle
type Puff = { x: number; y: number; z: number; r: number; t: number; seed: number };
/** Distance to the level along a unit direction, null when nothing is within `far`. */
export type Ray = (o: THREE.Vector3, d: THREE.Vector3, far: number) => number | null;

/** [puff size, how solid one is, drawn as: 0 smoke, 1 insects, 2 a flame] */
const LOOK: Record<CloudKind, [number, number, number]> = {
  smoke: [1.15, 0.97, 0], extinguisher: [1.05, 0.95, 0], gas: [0.8, 0.5, 0], mask: [0.8, 0.45, 0], fire: [0.34, 0.9, 2], swarm: [0.9, 0.6, 1],
};

const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => new THREE.Vector3(x, y, z));

export class Smoke {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private at = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private tint = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private more = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 2), 2);
  private puffs = new Map<Cloud, Puff[]>();
  private work: { c: Cloud; steps: Generator<void, Puff[]> } | null = null;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [n, a] of [['aAt', this.at], ['aTint', this.tint], ['aMore', this.more]] as const) { a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); }
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      // the picture's alpha keeps how much of the level still shows, so the lines around shapes fade behind smoke (looks.ts)
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 aAt, aTint; attribute vec2 aMore; varying vec2 vQ; varying vec4 vTint; varying vec2 vMore;
void main() {
  vec4 c = viewMatrix * vec4(aAt.xyz, 1.0);
  vQ = position.xy; vMore = aMore; vTint = aTint;
  vTint.a *= smoothstep(0.15, 0.9, -c.z); // one right at the lens would only cover the screen
  gl_Position = projectionMatrix * (c + vec4(position.xy * aAt.w, 0.0, 0.0));
}`,
      fragmentShader: `varying vec2 vQ; varying vec4 vTint; varying vec2 vMore;
float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  float d = length(vQ);
  if (d >= 1.0) discard;
  float a, light = 0.9 + 0.13 * vQ.y;
  if (vMore.y > 1.5) { // a flame: a wavering drop, yellow at its foot
    float y = vQ.y * 0.5 + 0.5, x = vQ.x + (n(vec2(vQ.y * 2.5 - vMore.x * 5.0, vMore.x)) - 0.5) * 0.9 * y;
    float w = 0.62 * sqrt(max(0.0, 1.0 - y)) * smoothstep(0.0, 0.25, y + 0.05);
    a = smoothstep(w, w * 0.6, abs(x)); light = mix(1.35, 0.85, y);
  } else if (vMore.y > 0.5) { // insects: a few specks, no haze
    vec2 q = (vQ + fract(vMore.x)) * 16.0; vec2 c = floor(q);
    a = step(0.93, h(c)) * smoothstep(0.3, 0.16, length(fract(q) - 0.5)) * smoothstep(1.0, 0.7, d); light = 0.8;
  } else {
    float k = n(vQ * 1.7 + vMore.x * 17.0) * 0.6 + n(vQ * 4.1 - vMore.x * 9.0) * 0.4;
    a = smoothstep(0.98, 0.62, d + (k - 0.5) * 0.7) * smoothstep(1.0, 0.85, d); light = 0.97 + 0.05 * vQ.y + (k - 0.5) * 0.08;
  }
  gl_FragColor = vec4(vTint.rgb * light, a * vTint.a);
  #include <colorspace_fragment>
}`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10; // after the level and its glass, before the players seen through walls
  }

  /** `clear`: players are seen through things, so smoke stays thin enough to see them too. */
  update(S: RoundState, t: number, on: boolean, clipZ: number, clear: boolean, ray: Ray | null) {
    let n = 0;
    if (on && ray) this.ahead(S, t, ray);
    if (on) for (const c of S.clouds) {
      if (c.t0 > t) break;
      const thick = thickness(c, t);
      if (!thick || c.pos.z > clipZ) continue;
      const [, solid, specks] = LOOK[c.kind], [r, g, b] = CLOUD_COLORS[c.kind];
      for (const p of this.of(c, ray)) {
        if (n >= MAX) break;
        const age = t - p.t;
        if (age < 0 || p.z > clipZ) continue;
        const grown = Math.min(1, age / 0.6), flick = c.kind === 'fire' ? 0.8 + 0.2 * Math.sin(t * 11 + p.seed * 40) : 1;
        const sway = c.kind === 'fire' ? 0.03 : 0.1;
        this.at.setXYZW(n, p.x + Math.sin(t * 0.7 + p.seed * 50) * sway, p.y + Math.cos(t * 0.6 + p.seed * 70) * sway, p.z + (c.kind === 'fire' ? 0.12 * flick : 0), p.r * (0.45 + 0.55 * Math.sqrt(grown)) * flick * (2 - thick) ** 0.3);
        const hot = c.kind === 'fire' ? 0.75 + 0.35 * p.seed : 1;
        color.setRGB(Math.min(1, (r / 255) * hot), Math.min(1, (g / 255) * hot), Math.min(1, (b / 255) * hot), THREE.SRGBColorSpace);
        this.tint.setXYZW(n, color.r, color.g, color.b, solid * thick * grown * (clear && c.kind !== 'fire' && c.kind !== 'swarm' ? 0.35 : 1));
        this.more.setXY(n, c.kind === 'fire' ? p.seed * 9 + t * 0.9 : p.seed, specks);
        n++;
      }
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n) for (const a of [this.at, this.tint, this.more]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * a.itemSize); a.needsUpdate = true; }
  }

  private of(c: Cloud, ray: Ray | null): Puff[] {
    const had = this.puffs.get(c);
    if (had) return had;
    const steps = this.work?.c === c ? this.work.steps : lay(c, ray);
    let s = steps.next();
    while (!s.done) s = steps.next();
    if (ray) this.puffs.set(c, s.value); // (without the level yet: again next time)
    return s.value;
  }

  /** Works out the clouds to come, a little each frame: one takes long enough to be seen as a stutter. */
  private ahead(S: RoundState, t: number, ray: Ray) {
    if (!this.work) {
      const c = S.clouds.find((x) => x.t1 > t && !this.puffs.has(x));
      if (!c) return;
      this.work = { c, steps: lay(c, ray) };
    }
    for (const until = performance.now() + 2; performance.now() < until;) {
      const s = this.work.steps.next();
      if (s.done) { this.puffs.set(this.work.c, s.value); this.work = null; return; }
    }
  }

  /** Another round, or its level: the clouds spread anew. */
  reset() { this.puffs.clear(); this.work = null; }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
const color = new THREE.Color();

/** A cloud's puffs, in small steps. */
function* lay(c: Cloud, ray: Ray | null): Generator<void, Puff[]> {
  const size = LOOK[c.kind][0], list: Puff[] = [], o = new THREE.Vector3();
  for (const p of thin(c.points ?? (yield* spread(c, ray)), EACH)) {
    const seed = ((list.length * 0.6180339887) + Math.abs(c.t0) * 0.37) % 1;
    let r = size * (0.85 + 0.3 * seed);
    // against a wall a puff is no bigger than would just touch the far side
    if (ray) for (const d of DIRS) { const w = ray(o.set(p.x, p.y, p.z), d, r); if (w !== null) r = Math.min(r, Math.max(0.4, w * 1.5 + 0.2)); }
    list.push({ ...p, r, seed });
    yield;
  }
  return list;
}

/** The places a cloud reaches from its centre, step by step to the side and up, around corners but not through walls. */
function* spread(c: Cloud, ray: Ray | null): Generator<void, { x: number; y: number; z: number; t: number }[]> {
  const from = new THREE.Vector3(c.pos.x, c.pos.y, c.pos.z + 0.35), out: { x: number; y: number; z: number; t: number }[] = [];
  const reach = c.reach - EDGE, tall = c.tall - EDGE;
  const seen = new Set(['0,0,0']), queue: [number, number, number, number][] = [[0, 0, 0, 0]], o = new THREE.Vector3();
  while (queue.length && out.length < 400) {
    const [i, j, k, steps] = queue.shift()!;
    o.set(from.x + i * CELL, from.y + j * CELL, from.z + k * CELL);
    out.push({ x: o.x, y: o.y, z: o.z, t: c.t0 + (GROW[c.kind] * steps * CELL) / (reach + tall) });
    for (const d of DIRS) {
      const a = i + d.x, b = j + d.y, e = k + d.z, id = `${a},${b},${e}`;
      if (seen.has(id) || Math.hypot(a, b) * CELL > reach || e * CELL < -1.7 || (steps + 1) * CELL > reach * 1.7 + tall) continue;
      if (Math.hypot(Math.hypot(a, b) * CELL / reach, Math.max(0, e) * CELL / tall) > 1.08) continue;
      if (ray && ray(o, d, CELL) !== null) continue;
      if (!ray && e < 0) continue; // without a level nothing says where the floor is
      seen.add(id);
      queue.push([a, b, e, steps + 1]);
    }
    yield;
  }
  return out;
}

/** At most `n` of the places, spread evenly: each next one is the farthest from those taken. */
function thin<T extends { x: number; y: number; z: number }>(all: T[], n: number): T[] {
  if (all.length <= n) return all;
  const out = [all[0]], far = all.map((p) => Math.hypot(p.x - all[0].x, p.y - all[0].y, p.z - all[0].z));
  while (out.length < n) {
    let k = 0;
    for (let i = 1; i < all.length; i++) if (far[i] > far[k]) k = i;
    const q = all[k];
    out.push(q);
    all.forEach((p, i) => { far[i] = Math.min(far[i], Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)); });
  }
  return out;
}
