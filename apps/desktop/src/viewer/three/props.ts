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

/** A hole in a barricade: its middle on the boards (x across, y up from their top edge), half sizes and when it opens. */
export type BoardHole = { x: number; y: number; rx: number; ry: number; t: number };
const BOARD_HOLES = 96;

/** Boards nailed over an opening of `w` by `h` metres, hanging from its top: uneven boards, gaps between them, and two
 * battens on each side. */
export function boardsGeometry(w: number, h: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const box = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, shade: number, along: boolean, seed: number, tilt = 0) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (tilt) g.rotateZ(tilt);
    g.translate(cx, cy, cz);
    const p = g.attributes.position, base = pos.length / 3, du = noise(seed) * 3, dv = noise(seed + 9) * 3;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      const [a, b] = along ? [p.getX(i), p.getY(i)] : [p.getY(i), p.getX(i)];
      uv.push(a / 1.2 + du, b / 1.2 + p.getZ(i) + dv);
      col.push(shade, shade * 0.98, shade * 0.95);
    }
    for (const i of g.index!.array) idx.push(i + base);
    g.dispose();
  };
  const n = Math.max(3, Math.round(h / 0.21)), each = h / n;
  for (let i = 0; i < n; i++) {
    box(0, -each * (i + 0.5), (noise(i) - 0.5) * 0.008, w - noise(i + 3) * 0.02, each - 0.016, 0.03, 0.78 + noise(i + 40) * 0.3, true, i, (noise(i + 80) - 0.5) * 0.012);
  }
  for (const s of [-1, 1]) for (const z of [-0.028, 0.028]) box(s * w * 0.32, -h / 2, z, 0.09, h * 0.97, 0.024, 0.66, false, s * 7 + z * 100);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** The boards' wood, with holes that open as time passes (`uTime`, shared with the level's cuts). Wood splits along
 * its grain: a hole takes whole splinters, long across the boards and a third of a board high. */
export const boardsMaterial = (clippingPlanes: Clip, uTime: { value: number }) => {
  const map = woodTexture();
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshLambertMaterial({ map, vertexColors: true, clippingPlanes, side: THREE.DoubleSide });
  const uHoles = { value: Array.from({ length: BOARD_HOLES }, () => new THREE.Vector4()) }, uOpen = { value: new Array<number>(BOARD_HOLES).fill(1e9) }, uHoleCount = { value: 0 }, uFall = { value: new THREE.Vector2(1e9, 1) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime, uHoles, uOpen, uHoleCount, uFall });
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec2 vBoard;\nvoid main() {\n  vBoard = position.xy;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `varying vec2 vBoard;
uniform float uTime; uniform vec4 uHoles[${BOARD_HOLES}]; uniform float uOpen[${BOARD_HOLES}]; uniform int uHoleCount; uniform vec2 uFall;
float splinter(vec2 c) { return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  // broken down: only stubs stay on the nails at the sides
  if (uTime >= uFall.x && uFall.y - abs(vBoard.x) > 0.03 + 0.11 * splinter(vec2(floor(vBoard.y / 0.035), sign(vBoard.x) + 3.0))) discard;
  if (uHoleCount > 0) {
    float row = floor(vBoard.y / 0.035), x = vBoard.x / 0.16 + splinter(vec2(row, 7.0)) * 5.0;
    float ragged = 0.74 + 0.5 * splinter(vec2(row, floor(x))) - 0.12 * abs(fract(x) - 0.5);
    for (int i = 0; i < ${BOARD_HOLES}; i++) {
      if (i >= uHoleCount) break;
      if (uTime < uOpen[i]) continue;
      vec2 d = (vec2(vBoard.x, (row + 0.5) * 0.035) - uHoles[i].xy) / uHoles[i].zw;
      if (uHoles[i].z < 0.07) d = (vBoard - uHoles[i].xy) / uHoles[i].zw; // a bullet's: round
      if (dot(d, d) < ragged * ragged) discard;
    }
  }`);
  };
  mat.customProgramCacheKey = () => 'boards';
  /** When they come down, and half their width. */
  mat.userData.setFall = (t: number, half: number) => { uFall.value.set(t, half); };
  mat.userData.setHoles = (list: BoardHole[]) => {
    // the largest when there are too many: small ones lie inside them or matter least
    const l = [...list].sort((a, b) => b.rx * b.ry - a.rx * a.ry).slice(0, BOARD_HOLES);
    l.forEach((h, i) => { uHoles.value[i].set(h.x, h.y, h.rx, h.ry); uOpen.value[i] = h.t; });
    uHoleCount.value = l.length;
  };
  return mat;
};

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
  // the outside: black glass with the sky's sheen across it (seen only from outside, so hers stays clear)
  const sheen = canvasTexture(256, 128, (c) => {
    const k = c.createLinearGradient(0, 0, 256, 128);
    k.addColorStop(0, '#0b0f14'); k.addColorStop(0.3, '#1a222b'); k.addColorStop(0.42, '#46535f'); k.addColorStop(0.47, '#5d6c79'); k.addColorStop(0.5, '#27313b'); k.addColorStop(0.62, '#3a4753'); k.addColorStop(0.66, '#161d25'); k.addColorStop(1, '#0a0e13');
    c.fillStyle = k; c.fillRect(0, 0, 256, 128);
  });
  const out = add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: sheen, clippingPlanes }), 0, 0, back + 0.03);
  out.rotation.y = Math.PI;
  const inside = add(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x9fd8d2, transparent: true, opacity: 0.14, depthWrite: false, clippingPlanes }), 0, 0, front - 0.03);
  inside.renderOrder = 6;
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
