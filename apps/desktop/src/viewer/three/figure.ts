// The players' figures in the 3D view: a plain low-poly operator, posed from what the replay records (stance, lean,
// aiming, gait, aim, reloading, drones and cameras, rappelling, vaulting). Made here from simple shapes; nothing is
// taken from the game.
//
// Every pose is a set of joint positions in the player's own axes (x the way the body faces, y left, z up, from the
// floor under them), so poses blend by blending joints, and elbows and knees follow from hands and feet. Nothing is
// kept between frames: a pose depends only on the time shown, so scrubbing works both ways.
import * as THREE from 'three';
import { actionAt, deathStart, defusingAt, HAND_ACTIONS, eased, sampleAt, shieldAt, statusAt, type At, type Player, type RoundState } from '../model';
import { HOLD, SHAPES } from './guns';
import { zoomFov } from './zoom';
import { armsOf, gunAt, GUNS, type Arms, type Gun } from './weapons';

type V = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = v3(0, 0, 1);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => { const k = clamp01(x); return k * k * (3 - 2 * k); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;

// ---------- the shape ----------

const BONES = ['pelvis', 'torso', 'head', 'armL', 'armR', 'foreL', 'foreR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'gun', 'back', 'item'] as const;
type Bone = typeof BONES[number];
/** The figure is drawn at this size, so a standing player's head is where the game's camera is (EYE in model.ts). */
const SIZE = 0.93;
const LONG = { torso: 0.5, arm: 0.28, fore: 0.27, thigh: 0.44, shin: 0.43 };
/** What each part is painted: cloth in the player's colour, the rest nearly neutral. */
type Paint = 'cloth' | 'gear' | 'dark' | 'skin' | 'gun' | 'steel' | 'wood' | 'glass' | 'screen' | 'case';
/** What is in the hands: a gun, a gadget being set down or thrown, the phone, or nothing. */
type InHand = Gun | 'gadget' | 'phone' | 'case' | 'tablet' | null;

/** One set of corners for everybody: rigid parts, each following one bone. Everything that can be held is in it, and which
 * triangles are drawn says what is (`holding`): a figure costs no more for the guns it does not hold. */
const shape = (() => {
  let made: ReturnType<typeof build> | null = null;
  return () => (made ??= build());
})();

function build() {
  const pos: number[] = [], nor: number[] = [], bone: number[] = [], idx: number[] = [], paints: Paint[] = [];
  const add = (b: Bone, paint: Paint, g: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
    g.translate(x, y, z);
    const p = g.attributes.position, n = g.attributes.normal, at = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i));
      bone.push(BONES.indexOf(b)); paints.push(paint);
    }
    for (const i of g.index!.array) idx.push(i + at);
    g.dispose();
  };
  const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
  // a body part along z: ellipses [z, half depth, half width], closed at both ends
  const loft = (rings: [number, number, number][], n = 12) => {
    const g = new THREE.BufferGeometry(), p: number[] = [], q: number[] = [];
    const all: [number, number, number][] = [[rings[0][0], 0, 0], ...rings, [rings[rings.length - 1][0], 0, 0]];
    for (const [z, a, b] of all) for (let k = 0; k < n; k++) { const w = (k / n) * Math.PI * 2; p.push(Math.cos(w) * a, Math.sin(w) * b, z); }
    for (let r = 0; r + 1 < all.length; r++) for (let k = 0; k < n; k++) {
      const [a, b, c, d] = [r * n + k, r * n + ((k + 1) % n), (r + 1) * n + k, (r + 1) * n + ((k + 1) % n)];
      q.push(a, b, d, a, d, c);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(q);
    g.computeVertexNormals();
    return g;
  };
  // a limb from z = 0 to its length, rounded at both ends
  const limb = (len: number, r0: number, r1: number) => loft([[-r0 * 0.8, r0 * 0.6, r0 * 0.6], [-r0 * 0.3, r0 * 0.95, r0 * 0.95], [len * 0.25, r0 * 1.04, r0 * 1.04], [len * 0.8, r1 * 1.05, r1 * 1.05],
    [len + r1 * 0.3, r1 * 0.95, r1 * 0.95], [len + r1 * 0.8, r1 * 0.6, r1 * 0.6]], 9);
  const ball = (x: number, y: number, z: number, from = 0, to = Math.PI) => { const g = new THREE.SphereGeometry(1, 14, 10, 0, Math.PI * 2, from, to - from); g.rotateX(Math.PI / 2); g.scale(x, y, z); return g; };

  add('pelvis', 'cloth', loft([[-0.12, 0.07, 0.1], [-0.07, 0.105, 0.155], [0.04, 0.105, 0.15], [0.1, 0.095, 0.14]]));
  add('pelvis', 'dark', loft([[0.03, 0.112, 0.158], [0.085, 0.112, 0.156]]));
  add('torso', 'cloth', loft([[0, 0.09, 0.135], [0.18, 0.1, 0.145], [0.34, 0.115, 0.175], [0.44, 0.1, 0.165], [0.5, 0.06, 0.09]]));
  add('torso', 'gear', loft([[0.08, 0.118, 0.158], [0.2, 0.128, 0.166], [0.36, 0.138, 0.172], [0.43, 0.115, 0.135]]));
  for (const y of [-0.085, 0, 0.085]) add('torso', 'dark', box(0.045, 0.07, 0.11), 0.135, y, 0.15); // pouches
  add('torso', 'gear', box(0.09, 0.2, 0.25), -0.15, 0, 0.27);
  add('torso', 'dark', box(0.03, 0.05, 0.13), -0.12, 0.13, 0.38); // the radio
  add('head', 'skin', ball(0.088, 0.075, 0.108));
  add('head', 'cloth', loft([[-0.19, 0.06, 0.062], [-0.1, 0.055, 0.056], [-0.05, 0.075, 0.07]])); // the neck, in cloth
  add('head', 'gear', ball(0.118, 0.102, 0.108, 0, Math.PI * 0.55), -0.008, 0, 0.022);
  add('head', 'cloth', box(0.2, 0.026, 0.014), -0.01, 0, 0.128); // a stripe over the helmet: whose side from above
  add('head', 'glass', loft([[0.005, 0.098, 0.082], [0.045, 0.106, 0.09]]), 0.006);
  for (const s of [-1, 1]) add('head', 'dark', box(0.055, 0.03, 0.07), 0, s * 0.088, -0.012);
  for (const s of ['L', 'R'] as const) {
    add(`arm${s}`, 'cloth', limb(LONG.arm, 0.056, 0.045));
    add(`fore${s}`, 'cloth', limb(LONG.fore * 0.8, 0.045, 0.034));
    add(`fore${s}`, 'dark', ball(0.036, 0.042, 0.055), 0, 0, LONG.fore + 0.01);
    add(`thigh${s}`, 'cloth', limb(LONG.thigh, 0.083, 0.058));
    add(`shin${s}`, 'cloth', limb(LONG.shin * 0.8, 0.058, 0.045));
    add(`shin${s}`, 'gear', box(0.05, 0.085, 0.13), 0.042, 0, 0.0); // the knee pad
    add(`shin${s}`, 'dark', loft([[LONG.shin * 0.66, 0.05, 0.05], [LONG.shin + 0.03, 0.05, 0.047]]));
    const foot = box(0.25, 0.092, 0.075); // x: heel to toe
    add(`foot${s}`, 'dark', foot, 0.065, 0, -0.035);
  }
  // what can be held: each a run of triangles of its own. Long guns are there twice, in the hands and on the back
  const body = idx.length, runs = new Map<string, [number, number]>();
  const run = (key: string, put: () => void) => { const from = idx.length; put(); runs.set(key, [from, idx.length]); };
  for (const gun of GUNS) for (const at of ['gun', 'back'] as const) if (at === 'gun' || gun !== 'pistol') run(`${at} ${gun}`, () => { for (const [paint, g] of SHAPES[gun]()) add(at, paint, g); });
  run('gun gadget', () => { add('item', 'steel', box(0.13, 0.15, 0.07)); add('item', 'dark', new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10).rotateX(Math.PI / 2), 0, 0, 0.05); });
  run('gun phone', () => { add('item', 'gun', box(0.018, 0.24, 0.155)); add('item', 'screen', box(0.006, 0.21, 0.125), -0.011); });
  run('gun case', () => { // the defuser, open on the floor: keys in the bottom, a screen in the lid (x: away from who plants it)
    add('item', 'case', box(0.34, 0.4, 0.1), 0, 0, 0.05);
    add('item', 'gun', box(0.29, 0.35, 0.012), 0, 0, 0.101);
    for (const x of [-0.09, -0.045, 0]) add('item', 'steel', box(0.03, 0.24, 0.01), x, 0, 0.11);
    const lid = (g: THREE.BufferGeometry, out: number) => g.translate(out, 0, 0.17).rotateY(0.3).translate(0.17, 0, 0.1);
    add('item', 'case', lid(box(0.06, 0.4, 0.34), 0.03));
    add('item', 'gun', lid(box(0.01, 0.35, 0.29), -0.004));
    add('item', 'screen', lid(box(0.006, 0.27, 0.19), -0.01));
  });
  run('gun tablet', () => { // what defenders disable it with (z up the screen, x away from them)
    add('item', 'case', box(0.035, 0.34, 0.19)); add('item', 'gun', box(0.01, 0.25, 0.15), -0.017);
    add('item', 'screen', box(0.006, 0.21, 0.06), -0.022, 0, 0.03); add('item', 'gun', box(0.014, 0.014, 0.16), 0, 0.1, 0.17);
  });

  const geo = new THREE.BufferGeometry(), n = pos.length / 3;
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(bone.flatMap((b) => [b, 0, 0, 0]), 4));
  geo.setAttribute('skinWeight', new THREE.Uint8BufferAttribute(new Uint8Array(n * 4).map((_, i) => (i % 4 ? 0 : 255)), 4, true));
  const made = new Map<string, THREE.BufferAttribute>();
  const holding = (hand: InHand, back: Gun | null, bare: boolean) => { // bare: without the body
    const key = `${hand} ${back} ${bare}`;
    let list = made.get(key);
    if (!list) {
      const parts = [bare ? [] : idx.slice(0, body), ...[`gun ${hand}`, `back ${back}`].map((k) => idx.slice(...(runs.get(k) ?? [0, 0])))];
      made.set(key, list = new THREE.Uint16BufferAttribute(parts.flat(), 1));
    }
    return list;
  };
  return { geo, paints, holding };
}

/** The shared shape in one player's colours. */
function dressed(color: THREE.Color): THREE.BufferGeometry {
  const { geo, paints } = shape();
  const tint = (hex: number, k: number) => new THREE.Color(hex).lerp(color, k);
  const by: Record<Paint, THREE.Color> = {
    cloth: tint(0xffffff, 0.94), gear: tint(0x3c4148, 0.3), dark: tint(0x1d2024, 0.1), skin: new THREE.Color(0xc39a7a), gun: new THREE.Color(0x17191c), steel: new THREE.Color(0x474d55), wood: new THREE.Color(0x5b3d26),
    glass: new THREE.Color(0x0b0e12), screen: new THREE.Color(0x9fe4ff), case: new THREE.Color(0xc2b692),
  };
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'skinIndex', 'skinWeight']) g.setAttribute(k, geo.attributes[k]);
  g.setAttribute('color', new THREE.Float32BufferAttribute(paints.flatMap((p) => by[p].toArray()), 3));
  return g;
}

/** Seen through walls: a flat tint with a bright rim, drawn where something hides the player (everywhere for players
 * on a floor that is cut away). */
function ghostMaterial(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: color.clone() } },
    vertexShader: `#include <common>
      #include <skinning_pars_vertex>
      varying vec3 vN; varying vec3 vV;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
        vN = normalize(normalMatrix * objectNormal); vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform vec3 color; varying vec3 vN; varying vec3 vV;
      void main() { float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(color, 0.22 + 0.6 * pow(rim, 1.6)); }`,
    transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth,
  });
}

// ---------- walking ----------

type Track = { phase: Float64Array };
const tracks = new WeakMap<Player, Track>();
/** Half of how far a foot travels on the ground in one step, by speed (m/s). */
const reachOf = (speed: number) => Math.min(0.55, 0.12 + 0.13 * speed);

/** How far through its walk a player is at each sample, in strides: from the ground covered, so feet hold it. */
function trackOf(p: Player): Track {
  let tr = tracks.get(p);
  if (tr) return tr;
  const s = p.samples, phase = new Float64Array(s.length);
  for (let i = 1; i < s.length; i++) {
    const d = Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y), dt = s[i].time - s[i - 1].time;
    phase[i] = phase[i - 1] + (d < 3 && dt > 0 ? d / SIZE / (4 * reachOf(Math.min(6, d / dt))) : 0);
  }
  tracks.set(p, (tr = { phase }));
  return tr;
}

function strideAt(p: Player, t: number): number {
  const s = p.samples, { phase } = trackOf(p);
  let lo = 0, hi = s.length - 1;
  if (hi < 1 || t <= s[0].time) return 0;
  if (t >= s[hi].time) return phase[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].time <= t) lo = m; else hi = m; }
  return mix(phase[lo], phase[hi], (t - s[lo].time) / Math.max(1e-6, s[hi].time - s[lo].time));
}

// ---------- poses ----------

type Pose = {
  pelvis: V; neck: V; head: V; look: V; // look: the way the face points
  shoulder: [V, V]; hand: [V, V]; elbow: [V, V]; hip: [V, V]; foot: [V, V]; toe: [V, V]; knee: [V, V]; // left, right
  gun: V; gunDir: V; gunUp: V; back: V; backDir: V; backUp: V; item: V; itemDir: V;
};
const POINTS = ['pelvis', 'neck', 'head', 'look', 'gun', 'gunDir', 'gunUp', 'back', 'backDir', 'backUp', 'item', 'itemDir'] as const;
const PAIRS = ['shoulder', 'hand', 'elbow', 'hip', 'foot', 'toe', 'knee'] as const;

function blend(a: Pose, b: Pose, k: number): Pose {
  if (k <= 0) return a;
  if (k >= 1) return b;
  const out = {} as Pose;
  for (const n of POINTS) out[n] = a[n].clone().lerp(b[n], k);
  for (const n of PAIRS) out[n] = [a[n][0].clone().lerp(b[n][0], k), a[n][1].clone().lerp(b[n][1], k)];
  return out;
}

/** The joint between two bones of lengths `l1`, `l2` from `a` to `b`, bent towards `pole`. */
function bend(a: V, b: V, l1: number, l2: number, pole: V): V {
  const ab = b.clone().sub(a), d = Math.max(0.02, ab.length());
  ab.divideScalar(d);
  if (d >= l1 + l2) return a.clone().addScaledVector(ab, (d * l1) / (l1 + l2));
  const x = Math.min(l1, Math.max(-l1, (d * d + l1 * l1 - l2 * l2) / (2 * d))), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const side = pole.clone().addScaledVector(ab, -pole.dot(ab));
  if (side.lengthSq() < 1e-6) side.set(-ab.z, 0, ab.x);
  return a.clone().addScaledVector(ab, x).addScaledVector(side.normalize(), h);
}

/** What the figure is doing, in its own axes. */
type Doing = {
  stance: number; lean: number; ads: number; turn: number; pitch: number; // turn: the aim against the body, radians
  speed: number; way: [number, number]; stride: number; sprint: number; tucked: number;
  defusing: { kind: 'plant' | 'disable'; k: number } | null; t: number;
  downed: number; // 0 up, 1 on the ground; between while falling or getting up
  state: string; reload: number | null; kick: number; shield: boolean;
  hand: InHand; drawing: number; // drawing: 1 as the gun starts to come up, 0 once it is
};

function legs(p: Pose, d: Doing, w: number, rest: [V, V], poles: [V, V]) {
  const A = Math.min(0.4, reachOf(d.speed)), lift = Math.min(0.26, 0.05 + 0.045 * d.speed);
  for (const i of [0, 1] as const) {
    const q = (((d.stride + i * 0.5) % 1) + 1) % 1, k = (q - 0.5) * 2, on = q < 0.5;
    const off = on ? A * (1 - 4 * q) : -A * Math.cos(Math.PI * k), up = on ? 0 : Math.sin(Math.PI * k) * lift;
    const step = v3(d.way[0] * off, d.way[1] * off + (i ? -0.1 : 0.1), 0.08 + up);
    const f = rest[i].clone().lerp(step, w);
    if (d.tucked) f.lerp(v3(i ? -0.18 : 0.22, i ? -0.12 : 0.12, 0.42), d.tucked);
    p.foot[i] = f;
    p.toe[i] = f.clone().add(v3(0.17, i ? -0.03 : 0.03, -0.02 - (on ? 0 : up * 0.55 * (1 - k))));
    p.knee[i] = bend(p.hip[i], f, LONG.thigh, LONG.shin, poles[i]);
  }
}

/** Hands on the gun (or what they hold instead), elbows from there. */
function arms(p: Pose, d: Doing, right: V, f: V, a: V, eye: V) {
  const up = right.clone().cross(a).normalize(), down = v3(0, 0, -1), one = d.hand === 'pistol'; // one: held out in front, both hands on its grip
  const gun: Gun = d.hand && d.hand in SHAPES ? d.hand as Gun : 'rifle';
  const hipHold = one ? p.shoulder[1].clone().addScaledVector(a, 0.4).addScaledVector(up, -0.12).addScaledVector(right, -0.12)
    : p.shoulder[1].clone().addScaledVector(a, 0.24).addScaledVector(up, -0.13).addScaledVector(right, -0.05);
  const adsHold = eye.clone().addScaledVector(a, one ? 0.46 : 0.24).addScaledVector(up, one ? -0.08 : -0.15).addScaledVector(right, 0.015);
  p.gun = hipHold.lerp(adsHold, d.ads);
  p.gunDir = a.clone(); p.gunUp = up.clone();
  if (d.hand === 'hammer') { p.gunDir.multiplyScalar(0.5).addScaledVector(up, 0.85).normalize(); p.gunUp.copy(a); }
  if (d.sprint > 0) { // across the chest, muzzle down and to the left, swinging with the steps
    const sway = Math.sin(d.stride * Math.PI * 2) * 0.05, chest = p.pelvis.clone().lerp(p.neck, 0.62);
    p.gun.lerp(chest.addScaledVector(f, 0.24).addScaledVector(right, 0.12 + sway).add(v3(0, 0, -0.04)), d.sprint);
    p.gunDir.lerp(f.clone().multiplyScalar(0.45).addScaledVector(right, -0.75).add(v3(0, 0, -0.42)).normalize(), d.sprint).normalize();
    p.gunUp.lerp(UP, d.sprint);
  }
  if (d.drawing > 0) { // coming up from low
    p.gun.addScaledVector(UP, -0.16 * d.drawing);
    p.gunDir.addScaledVector(UP, -1.1 * d.drawing).normalize();
  }
  p.gun.addScaledVector(p.gunDir, -0.025 * d.kick);
  const gunSide = p.gunDir.clone().cross(p.gunUp).normalize();
  p.hand = [p.gun.clone().addScaledVector(p.gunDir, HOLD[gun]).addScaledVector(p.gunUp, one ? -0.05 : 0).addScaledVector(gunSide, one ? -0.045 : -0.02), p.gun.clone().addScaledVector(p.gunUp, -0.02)];
  if (d.reload !== null) { // to the pouch for a magazine, and up to the gun
    const k = Math.sin(Math.PI * clamp01(d.reload)), pouch = p.pelvis.clone().addScaledVector(f, 0.16).addScaledVector(right, -0.12).add(v3(0, 0, 0.1));
    const mag = p.gun.clone().addScaledVector(p.gunDir, one ? 0 : 0.13).addScaledVector(p.gunUp, -0.1);
    p.hand[0] = p.hand[0].lerp(mag.lerp(pouch, 0.5 - 0.5 * Math.cos(d.reload * Math.PI * 4)), smooth(k * 3));
  }
  // slung across the back
  const spine = p.neck.clone().sub(p.pelvis).normalize();
  p.back = p.pelvis.clone().lerp(p.neck, 0.55).addScaledVector(f, -0.24).addScaledVector(right, 0.02);
  p.backDir = spine.clone().multiplyScalar(-0.9).addScaledVector(right, -0.4).normalize();
  p.backUp = f.clone().negate();
  const chest = p.pelvis.clone().lerp(p.neck, 0.7);
  if (d.shield && d.hand !== 'phone') { // a pistol past the shield's edge
    p.hand = [chest.clone().addScaledVector(f, 0.3).addScaledVector(right, -0.08), p.shoulder[1].clone().addScaledVector(a, 0.46).addScaledVector(right, 0.06).add(v3(0, 0, -0.1))];
    p.gun = p.hand[1].clone(); p.gunDir = a.clone(); p.gunUp = UP.clone();
  } else if (d.hand === 'phone' || d.hand === 'gadget') {
    p.item = chest.clone().addScaledVector(f, d.hand === 'phone' ? 0.34 : 0.4).add(v3(0, 0, d.hand === 'phone' ? 0.02 : -0.08));
    const wide = d.hand === 'phone' ? 0.12 : 0.075;
    p.hand = [p.item.clone().addScaledVector(right, -wide), p.item.clone().addScaledVector(right, wide)];
    p.itemDir = d.hand === 'phone' ? p.item.clone().sub(p.head) : f.clone();
  } else if (d.state === 'ladder') {
    const s = Math.sin(d.stride * Math.PI * 2) * 0.12;
    p.hand = [p.shoulder[0].clone().add(v3(0.3, 0, 0.2 + s)), p.shoulder[1].clone().add(v3(0.3, 0, 0.2 - s))];
  } else if (d.state === 'revive') { // both hands down on who lies in front of them
    p.hand = [-0.1, 0.1].map((side) => p.pelvis.clone().addScaledVector(f, 0.5).addScaledVector(right, side).setZ(0.26)) as [V, V];
  } else if (d.hand === null) p.hand = [chest.clone().addScaledVector(f, 0.38).addScaledVector(right, -0.1).add(v3(0, 0, -0.18)), chest.clone().addScaledVector(f, 0.42).addScaledVector(right, 0.08).add(v3(0, 0, -0.16))];
  p.elbow = [0, 1].map((i) => bend(p.shoulder[i], p.hand[i], LONG.arm, LONG.fore, down.clone().addScaledVector(right, i ? 0.55 : -0.3).addScaledVector(f, -0.1))) as [V, V];
}

function blank(): Pose {
  return { pelvis: v3(), neck: v3(), head: v3(), look: v3(1), shoulder: [v3(), v3()], hand: [v3(), v3()], elbow: [v3(), v3()], hip: [v3(), v3()], foot: [v3(), v3()], toe: [v3(), v3()], knee: [v3(), v3()],
    gun: v3(), gunDir: v3(1), gunUp: v3(0, 0, 1), back: v3(), backDir: v3(1), backUp: v3(0, 0, 1), item: v3(), itemDir: v3(1) };
}

/** Standing (stance 1) to crouched (0). */
function upright(d: Doing): Pose {
  const p = blank(), s = clamp01(d.stance), w = smooth((d.speed - 0.15) / 0.6);
  const rappel = d.state === 'rappel';
  const f = v3(Math.cos(d.turn), Math.sin(d.turn), 0), right = v3(f.y, -f.x, 0);
  const a = f.clone().multiplyScalar(Math.cos(d.pitch)).add(v3(0, 0, Math.sin(d.pitch)));
  const bob = Math.cos(d.stride * Math.PI * 4) * 0.022 * w * Math.min(1, d.speed / 3);
  p.pelvis.set(rappel ? -0.12 : mix(-0.08, 0, s), 0, mix(0.4, 0.93, s) - 0.035 * w * s + bob + 0.12 * d.tucked);
  p.pelvis.addScaledVector(right, d.lean * 0.07);
  const tilt = rappel ? -0.12 : mix(0.42, 0.08, s) + 0.26 * d.sprint + 0.05 * w * Math.min(1, d.speed / 3) + 0.08 * d.ads - 0.12 * d.pitch, roll = d.lean * 0.42;
  const spine = f.clone().multiplyScalar(Math.sin(tilt)).add(v3(0, 0, Math.cos(tilt))).multiplyScalar(Math.cos(roll)).addScaledVector(right, Math.sin(roll)).normalize();
  p.neck = p.pelvis.clone().addScaledVector(spine, LONG.torso);
  p.look = a.clone();
  p.head = p.neck.clone().addScaledVector(spine, 0.11).add(v3(0, 0, 0.045)).addScaledVector(f, 0.03 + 0.03 * d.ads).addScaledVector(right, 0.03 * d.ads);
  // the left shoulder leads when a long gun is up
  const blade = (d.hand === 'pistol' ? 0.1 : 0.42) * (1 - d.sprint), across = right.clone().multiplyScalar(Math.cos(blade)).addScaledVector(f, -Math.sin(blade));
  across.addScaledVector(spine, -across.dot(spine)).normalize();
  const top = p.neck.clone().addScaledVector(spine, -0.07);
  p.shoulder = [top.clone().addScaledVector(across, -0.185), top.clone().addScaledVector(across, 0.185)];
  p.hip = [p.pelvis.clone().add(v3(0, 0.095, -0.05)), p.pelvis.clone().add(v3(0, -0.095, -0.05))];
  const rest: [V, V] = rappel ? [v3(0.42, 0.17, 0.42), v3(0.42, -0.17, 0.22)]
    : [v3(mix(0.24, 0.1, s), mix(0.15, 0.13, s), 0.08), v3(mix(-0.3, -0.12, s), mix(-0.13, -0.14, s), mix(0.12, 0.08, s))];
  legs(p, d, rappel ? 0 : w, rest, [v3(1, 0.25, 0.2), v3(1, -0.3, mix(-0.4, 0.2, s))]);
  if (rappel) for (const i of [0, 1] as const) p.toe[i] = p.foot[i].clone().add(v3(0.05, 0, 0.17)); // soles on the wall
  arms(p, d, right, f, a, p.head.clone().add(v3(0, 0, 0.02)));
  return p;
}

/** Lying on the front. */
function prone(d: Doing): Pose {
  const p = blank(), w = smooth((d.speed - 0.1) / 0.4);
  const f = v3(Math.cos(d.turn), Math.sin(d.turn), 0), right = v3(f.y, -f.x, 0);
  const a = f.clone().multiplyScalar(Math.cos(d.pitch)).add(v3(0, 0, Math.sin(d.pitch)));
  p.pelvis.set(-0.3, 0, 0.14);
  p.neck.set(0.18, 0, 0.29).addScaledVector(right, d.lean * 0.06);
  p.look = a.clone();
  p.head = p.neck.clone().addScaledVector(f, 0.13).add(v3(0, 0, 0.06));
  p.shoulder = [p.neck.clone().add(v3(-0.07, 0.18, -0.02)), p.neck.clone().add(v3(-0.07, -0.18, -0.02))];
  p.hip = [v3(-0.34, 0.09, 0.12), v3(-0.34, -0.09, 0.12)];
  for (const i of [0, 1] as const) {
    const side = i ? -1 : 1, k = w * (0.5 + 0.5 * Math.sin((d.stride * 2 + i * 0.5) * Math.PI * 2)); // one knee drawn up at a time
    p.foot[i] = v3(-1.12 + 0.3 * k, side * (0.2 + 0.16 * k), 0.1);
    p.toe[i] = p.foot[i].clone().add(v3(-0.14, side * 0.06, -0.06));
    p.knee[i] = bend(p.hip[i], p.foot[i], LONG.thigh, LONG.shin, v3(0.2, side, -0.1));
    p.knee[i].z = Math.max(0.07, p.knee[i].z);
  }
  arms(p, { ...d, sprint: 0 }, right, f, a, p.head.clone());
  for (const e of p.elbow) e.z = Math.max(0.05, e.z);
  return p;
}

/** At the defuser, lower than a crouch: the left foot flat with its knee up, the right knee on the floor, bent far over.
 * Planting, the case lies open where the replay has the player, so the body is behind it and both hands type; disabling,
 * they hold a tablet up between themselves and the case. */
function defusing(d: Doing, kind: 'plant' | 'disable'): Pose {
  const p = blank(), plant = kind === 'plant', x = plant ? -0.56 : -0.2;
  p.pelvis.set(x, 0, 0.37);
  p.neck.set(x + (plant ? 0.37 : 0.29), 0, plant ? 0.71 : 0.78);
  p.head = p.neck.clone().add(plant ? v3(0.12, 0, 0.06) : v3(0.09, 0, 0.1));
  p.look = v3(plant ? 0.4 : 0.75, 0, plant ? -0.92 : -0.66).normalize();
  p.shoulder = [p.neck.clone().add(v3(0, 0.18, -0.06)), p.neck.clone().add(v3(0, -0.18, -0.06))];
  p.hip = [v3(x + 0.02, 0.095, 0.33), v3(x + 0.02, -0.095, 0.33)];
  p.foot = [v3(x + 0.36, 0.27, 0.08), v3(x - 0.08, -0.16, 0.1)];
  p.toe = [v3(x + 0.53, 0.31, 0.06), v3(x - 0.16, -0.16, -0.05)]; // the back foot stands on its toes
  p.knee = [bend(p.hip[0], p.foot[0], LONG.thigh, LONG.shin, v3(0.5, 0.35, 1)), v3(x + 0.33, -0.17, 0.07)];
  if (plant) {
    const tap = (i: number) => 0.02 * Math.max(0, Math.sin(d.t * 17 + i * 2.3)) * (0.6 + 0.4 * Math.sin(d.t * 5.1 + i));
    p.item.set(0, 0, 0); p.itemDir.set(1, 0, 0);
    p.hand = [v3(-0.06 + 0.02 * Math.sin(d.t * 3.7), 0.09, 0.16 + tap(0)), v3(-0.04 + 0.02 * Math.sin(d.t * 4.3 + 1), -0.08, 0.16 + tap(1))];
  } else {
    p.item.set(x + 0.49, 0, 0.43);
    p.itemDir = p.item.clone().sub(p.head);
    p.hand = [p.item.clone().add(v3(0, 0.17, -0.03)), p.item.clone().add(v3(0, -0.17, -0.03))];
  }
  p.elbow = [0, 1].map((i) => bend(p.shoulder[i], p.hand[i], LONG.arm, LONG.fore, v3(-0.35, i ? -0.8 : 0.8, -0.4))) as [V, V];
  const spine = p.neck.clone().sub(p.pelvis).normalize();
  p.back = p.pelvis.clone().lerp(p.neck, 0.55).add(v3(-0.13, 0, 0.2));
  p.backDir = spine.clone().multiplyScalar(-0.9).add(v3(0, 0.4, 0)).normalize();
  p.backUp = v3(-0.7, 0, 0.7);
  return p;
}

/** Downed: on the back, belly up, propped on the left arm with the feet towards where they look, the other hand on the
 * wound; they drag themselves along on that arm and push with the right leg. */
function downed(d: Doing): Pose {
  const p = blank(), w = smooth((d.speed - 0.1) / 0.3);
  const beat = d.stride * 4 * Math.PI, pull = Math.sin(beat) * w, push = (0.5 - 0.5 * Math.cos(beat)) * w;
  const f = v3(Math.cos(d.turn), Math.sin(d.turn), 0), hip = 0.13 + 0.04 * push;
  p.pelvis.set(0.2, 0, hip);
  p.neck.set(-0.2, 0.02 * pull, 0.41 + 0.02 * push);
  p.look = f.clone().multiplyScalar(Math.cos(d.pitch)).add(v3(0, 0, Math.sin(d.pitch))).normalize();
  p.head = p.neck.clone().add(v3(0.01, 0, 0.14));
  p.shoulder = [p.neck.clone().add(v3(0.03, 0.18, -0.06)), p.neck.clone().add(v3(0.03, -0.18, -0.06))];
  p.hip = [v3(0.24, 0.095, hip), v3(0.24, -0.095, hip)];
  p.hand = [v3(-0.44 + 0.08 * pull, 0.4, 0.04), v3(0.09, -0.03, hip + 0.2)];
  p.elbow = [v3(-0.36 + 0.05 * pull, 0.38, 0.24), v3(-0.02, -0.33, 0.25)];
  p.foot = [v3(1.0, 0.17, 0.08), v3(0.72 - 0.16 * push, -0.17, 0.08)];
  p.knee = [bend(p.hip[0], p.foot[0], LONG.thigh, LONG.shin, v3(0, 0.35, 1)), bend(p.hip[1], p.foot[1], LONG.thigh, LONG.shin, v3(0, -0.2, 1))];
  p.toe = [v3(1.07, 0.24, 0.23), p.foot[1].clone().add(v3(0.17, -0.03, -0.02))];
  return p;
}

/** Where a player fell: on the back, their gun beside them. */
function fallen(): Pose {
  const p = blank();
  p.pelvis.set(0, 0, 0.12); p.neck.set(-0.49, 0.04, 0.13); p.head.set(-0.66, 0.09, 0.12); p.look.set(-0.1, 0.45, 0.89);
  p.shoulder = [v3(-0.43, 0.22, 0.11), v3(-0.41, -0.15, 0.11)];
  p.elbow = [v3(-0.3, 0.46, 0.06), v3(-0.18, -0.29, 0.06)];
  p.hand = [v3(-0.44, 0.69, 0.05), v3(0.02, -0.44, 0.05)];
  p.hip = [v3(0.05, 0.1, 0.11), v3(0.05, -0.09, 0.11)];
  p.knee = [v3(0.42, 0.29, 0.22), v3(0.49, -0.13, 0.09)];
  p.foot = [v3(0.73, 0.18, 0.07), v3(0.91, -0.2, 0.07)];
  p.toe = [v3(0.82, 0.3, 0.14), v3(0.98, -0.29, 0.19)];
  p.gun.set(0.18, -0.6, 0.04); p.gunDir.set(0.8, -0.35, 0).normalize(); p.gunUp.set(-0.4, -0.9, 0.12).normalize();
  return p;
}

// ---------- a player at a time ----------

const FALL = 0.5; // seconds from the hit to the ground

/** What is in a player's hands at time t, and the long gun on their back meanwhile. */
type Held = { hand: InHand; back: Gun | null; drawing: number };
const DRAW = 0.45; // seconds a gun takes to come up (the replay's draws last 0.3 to 0.8)
function heldAt(p: Player, arms: Arms, t: number, state: string, downed: boolean, shield: boolean): Held {
  const { gun, since } = gunAt(arms, t);
  const doing = actionAt(p, t, HAND_ACTIONS)?.action, busy = state === 'interact' || state === 'revive' || state === 'ladder' || doing === 'reinforce' || doing === 'plant' || doing === 'pickup';
  const at = defusingAt(p, t);
  const hand: InHand = downed ? null : at?.busy ? at.kind === 'plant' ? 'case' : 'tablet' : state === 'phone' ? 'phone' : shield ? (p.shield!.primary ? arms.secondary ?? 'pistol' : null) : busy ? null : doing ? 'gadget' : gun;
  return { hand, back: downed || hand === arms.primary ? null : arms.primary, // (a downed player lies on it)
    drawing: hand === gun ? smooth(1 - since / DRAW) : 0 };
}

function doingAt(p: Player, t: number, s: At, yaw: number, arms: Arms): Doing & Held {
  // where they are going, over a quarter of a second
  const a = sampleAt(p, t - 0.12), b = sampleAt(p, t + 0.12);
  let vx = 0, vy = 0;
  if (a && b && !a.dead && !b.dead) { vx = (b.x - a.x) / 0.24; vy = (b.y - a.y) / 0.24; }
  let speed = Math.hypot(vx, vy);
  if (speed > 9) speed = 0; // a new life elsewhere
  const c = Math.cos(yaw), n = Math.sin(yaw), l = Math.max(speed, 1e-3);
  const st = statusAt(p, t), po = st.posture, shield = shieldAt(p, t) !== null;
  const ease = (f: (x: Player['postures'][number]) => number) => eased(p, t, f);
  let turn = (((s.aimYaw * Math.PI) / 180 - yaw) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI;
  turn = Math.max(-1.3, Math.min(1.3, turn));
  const shot = p.shotTimes.length ? lastBefore(p.shotTimes, t) : -Infinity;
  return {
    stance: s.stance, lean: ease((q) => q.lean), ads: ease((q) => (q.ads ? 1 : 0)), turn, pitch: ((s.aimPitch || 0) * Math.PI) / 180,
    speed, way: [(vx * c + vy * n) / l, (-vx * n + vy * c) / l], stride: strideAt(p, t),
    sprint: ease((q) => (q.gait === 4 ? 1 : 0)) * smooth((speed - 2) / 1.5) * clamp01(s.stance * 2), tucked: ease((q) => (q.state === 'vault' || q.gait === 5 ? 1 : 0)),
    state: po.state, defusing: defusingAt(p, t), t, downed: downedAt(p, t), reload: st.reload ? clamp01((t - st.reload.t0) / Math.max(0.1, st.reload.t1 - st.reload.t0)) : null,
    kick: clamp01(1 - (t - shot) / 0.09), shield,
    ...heldAt(p, arms, t, po.state, st.downed, shield),
  };
}

function lastBefore(l: number[], t: number) {
  let lo = -1, hi = l.length;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (l[m] <= t) lo = m; else hi = m; }
  return lo < 0 ? -Infinity : l[lo];
}

/** The body's own facing, turned further when the aim swings past what a waist can. */
function facing(s: At) {
  const off = ((s.aimYaw - s.yaw + 540) % 360) - 180, over = Math.max(0, Math.abs(off) - 60) * Math.sign(off);
  return ((s.yaw + over) * Math.PI) / 180;
}

const DROP = 0.6, RISE = 0.9; // seconds to fall when downed, and to get up again when revived

/** How far a player is on the ground, 0 to 1. */
function downedAt(p: Player, t: number): number {
  const on = (i: number) => p.health[i].state === 'downed';
  let i = p.health.length - 1;
  while (i >= 0 && p.health[i].t > t) i--;
  if (i < 0) return 0;
  const now = on(i);
  while (i > 0 && on(i - 1) === now) i--;
  if (now) return smooth((t - p.health[i].t) / DROP);
  return i > 0 ? 1 - smooth((t - p.health[i].t) / RISE) : 0;
}

function living(d: Doing): Pose {
  if (d.downed >= 1) return downed(d);
  const low = smooth(-d.stance);
  let up = low >= 1 ? prone(d) : low > 0 ? blend(upright(d), prone(d), low) : upright(d);
  if (d.defusing) up = blend(up, defusing(d, d.defusing.kind), d.defusing.k);
  return d.downed > 0 ? blend(up, downed(d), d.downed) : up;
}

export class PlayerBody {
  private arms: Arms;
  private holds = '';
  /** Seen through their own eyes: only what is before them at the defuser (the open case, the tablet) is drawn. */
  within = false;
  /** Whether anything is left to draw then. */
  get handsFull() { return /^(?:case|tablet) /u.test(this.holds); }
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  private ghost: THREE.ShaderMaterial;
  private geo: THREE.BufferGeometry;
  private mesh: THREE.SkinnedMesh;
  private through: THREE.SkinnedMesh;
  private bones: THREE.Bone[] = [];
  /** The head's middle and the chest, in the player's group (their yaw applied). */
  readonly head = new THREE.Vector3();
  readonly chest = new THREE.Vector3();

  constructor(S: RoundState, private p: Player, clippingPlanes: THREE.Plane[]) {
    this.group.scale.setScalar(SIZE);
    this.arms = armsOf(S, p);
    const color = new THREE.Color(p.color), geo = dressed(color);
    this.geo = geo;
    this.hold('rifle', null);
    for (const name of BONES) {
      const b = new THREE.Bone();
      b.name = name; b.matrixAutoUpdate = false;
      this.bones.push(b);
      this.group.add(b);
    }
    // the ghost goes first and only where something is in front; the body then covers its own ghost
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, clippingPlanes, transparent: true });
    this.ghost = ghostMaterial(color);
    const skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.through = new THREE.SkinnedMesh(geo, this.ghost);
    this.mesh = new THREE.SkinnedMesh(geo, this.material);
    for (const m of [this.through, this.mesh]) {
      m.bind(skeleton, new THREE.Matrix4());
      m.frustumCulled = false;
      this.group.add(m);
    }
    this.through.renderOrder = 19;
    this.mesh.renderOrder = 20;
  }

  /** How much of the usual field of view they see: 1, less while they aim (zoom.ts). */
  lens = 1;

  /** Poses the player as they are at time t. `xray`: shown through walls; `away`: on a floor that is cut away. */
  update(t: number, s: At, dead: boolean, xray: boolean, away: boolean) {
    const p = this.p;
    this.lens = 1;
    let yaw = facing(s), pose: Pose;
    if (dead) {
      const from = deathStart(p, t), before = from === null ? null : sampleAt(p, from - 0.05);
      const k = from === null ? 1 : clamp01((t - from) / FALL);
      if (before) yaw = facing(before);
      pose = k < 1 && before && !before.dead ? blend(living(doingAt(p, from! - 0.05, before, facing(before), this.arms)), fallen(), k * k) : fallen();
      this.hold(gunAt(this.arms, from ?? t).gun, null);
    } else {
      const at = defusingAt(p, t); // the body faces the case, as the look does; its own heading is not sent meanwhile
      if (at) yaw += (((((s.aimYaw * Math.PI) / 180 - yaw) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI) * at.k;
      const d = doingAt(p, t, s, yaw, this.arms);
      pose = living(d);
      this.hold(d.hand, d.back);
      const g = gunAt(this.arms, t);
      if (d.hand === g.gun && g.gun) this.lens = 1 + (zoomFov(g.zoom) - 1) * d.ads;
    }
    this.group.rotation.z = yaw;
    this.set(pose);
    this.through.visible = xray && !dead;
    this.ghost.depthFunc = away ? THREE.AlwaysDepth : THREE.GreaterDepth;
    this.material.color.setHex(dead ? 0x6d747d : 0xffffff);
    const c = Math.cos(yaw), n = Math.sin(yaw);
    this.head.set(pose.head.x * c - pose.head.y * n, pose.head.x * n + pose.head.y * c, pose.head.z).multiplyScalar(SIZE);
    const m = pose.pelvis.clone().lerp(pose.neck, 0.6);
    this.chest.set(m.x * c - m.y * n, m.x * n + m.y * c, m.z).multiplyScalar(SIZE);
  }

  /** Puts something else in the player's hands and on their back. */
  private hold(hand: InHand, back: Gun | null) {
    const key = `${hand} ${back} ${this.within}`;
    if (this.holds === key) return;
    this.holds = key;
    this.geo.setIndex(shape().holding(hand, this.within ? null : back, this.within));
  }

  fade(opacity: number) { this.material.opacity = opacity; this.material.depthWrite = opacity === 1; }

  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); this.ghost.dispose(); this.mesh.skeleton.dispose(); }

  private set(p: Pose) {
    const at = (b: Bone, o: V, x: V, y: V, z: V) => { this.bones[BONES.indexOf(b)].matrix.makeBasis(x, y, z).setPosition(o); };
    // a bone along z from `a` to `b`, stretched to reach, its front towards `front`
    const along = (n: Bone, a: V, b: V, front: V, len: number | null) => {
      const z = b.clone().sub(a), l = Math.max(1e-4, z.length());
      z.divideScalar(l);
      const x = front.clone().addScaledVector(z, -front.dot(z));
      if (x.lengthSq() < 1e-6) x.set(z.z, 0, -z.x);
      if (x.lengthSq() < 1e-6) x.set(0, 1, 0);
      x.normalize();
      at(n, a, x, z.clone().cross(x), len === null ? z : z.multiplyScalar(l / len));
    };
    const cross = (l: V, r: V, up: V) => l.clone().sub(r).cross(up); // forward from the left-right line
    const spine = p.neck.clone().sub(p.pelvis);
    along('torso', p.pelvis, p.neck, cross(p.shoulder[0], p.shoulder[1], spine), LONG.torso);
    along('pelvis', p.pelvis, p.neck, cross(p.hip[0], p.hip[1], spine), null);
    const frame = (n: Bone, o: V, dir: V, up: V) => {
      const x = dir.clone().normalize(), z = up.clone().addScaledVector(x, -up.dot(x));
      if (z.lengthSq() < 1e-6) z.set(-x.z, 0, x.x);
      z.normalize();
      const y = z.clone().cross(x);
      at(n, o, x, y, z);
    };
    frame('head', p.head, p.look, spine.clone().normalize().add(UP));
    for (const i of [0, 1] as const) {
      const s = i ? 'R' : 'L';
      const front = p.knee[i].clone().sub(p.hip[i].clone().add(p.foot[i]).multiplyScalar(0.5)); // kneecaps point where the knee does
      if (front.lengthSq() < 4e-4) front.copy(p.toe[i]).sub(p.foot[i]);
      along(`arm${s}`, p.shoulder[i], p.elbow[i], UP, LONG.arm);
      along(`fore${s}`, p.elbow[i], p.hand[i], UP, LONG.fore);
      along(`thigh${s}`, p.hip[i], p.knee[i], front, LONG.thigh);
      along(`shin${s}`, p.knee[i], p.foot[i], front, LONG.shin);
      frame(`foot${s}`, p.foot[i], p.toe[i].clone().sub(p.foot[i]).add(v3(0, 0, 0.02)), p.knee[i].clone().sub(p.foot[i]));
    }
    frame('gun', p.gun, p.gunDir, p.gunUp);
    frame('back', p.back, p.backDir, p.backUp);
    frame('item', p.item, p.itemDir, UP);
  }
}
