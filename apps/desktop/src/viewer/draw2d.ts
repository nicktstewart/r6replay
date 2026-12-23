// The 2D map: every player on the floor plan, with trails, aim lines, kill lines, shots, explosions, pings,
// gadgets and drones, decals and the defuser, drawn on a canvas. Hover targets are collected per draw for the
// tooltip (Map2D.tsx).
// Ported from r6-dissect's viewer/viewer.js (MIT, nicktstewart; see NOTICE.md).
import { cloudColor, GROW, isCloudObject, thickness, type CloudKind } from './clouds';
import { t } from '../i18n';
import { floorOf, floorSize } from './floors';
import { glyphPaths, iconOf, isCommon, type GlyphId, type Look2D } from './gadgets';
import {
  actionAt, colorOf, defusingAt, EFFECT_SECONDS, firstAfter, fmtT, gadgetPos, isCarried, GAITS, HAND_ACTIONS, KILL_LINE_SECONDS, PING_SECONDS, sampleAt,
  facingOf, shieldAt, SHOT_SECONDS, STATE_LABELS, statusAt, TRAIL_SECONDS, viewAt, VIEW_ACTIONS,
  type Action, type At, type Floor, type Gadget, type Player, type RoundState, type Status,
} from './model';
import type { Layers } from './session';
import { earOf, isStep, loudness, SOUND_COLOR, SOUND_SECONDS } from './sounds';

/** Text for tooltips and the feed: plain strings, player names ({n}, in their team's colour) and muted parts ({m}). */
export type Rich = (string | { n: string } | { m: string })[];
export type Hit = { x: number; y: number; r: number; tip: Rich[]; player?: string };

export type View = { scale: number; x: number; y: number };
export type DrawInput = { S: RoundState; t: number; floor: number; follow: string | null; layers: Layers; view: View };

// ---------- geometry ----------

export function worldToImage(floor: Floor, x: number, y: number): [number, number] {
  const m = floor.matrix, o = floor.offset;
  return [m[0][0] * x + m[0][1] * y + o[0], m[1][0] * x + m[1][1] * y + o[1]];
}

/** Yaw is degrees counterclockwise from +X; push the direction through the floor's linear transform. */
function screenAngle(floor: Floor, deg: number) {
  const r = (deg * Math.PI) / 180, m = floor.matrix;
  const dx = Math.cos(r), dy = Math.sin(r);
  return Math.atan2(m[1][0] * dx + m[1][1] * dy, m[0][0] * dx + m[0][1] * dy);
}

/** Where the round was played, in the floor's image: all but the furthest 2 % of positions in the action phase on each
 * side. Plans reach far out to the spawns and the edge of the map. */
const played = new WeakMap<RoundState, { floor: Floor; box: [number, number, number, number] | null }>();
function playedBox(S: RoundState, floor: Floor): [number, number, number, number] | null {
  const had = played.get(S);
  if (had && had.floor === floor) return had.box;
  const xs: number[] = [], ys: number[] = [];
  for (const p of S.players) for (let t = 0; t < S.tMax; t += 2) {
    const q = sampleAt(p, t);
    if (!q || q.dead || q.gone) continue;
    const [x, y] = worldToImage(floor, q.x, q.y);
    xs.push(x); ys.push(y);
  }
  let box: [number, number, number, number] | null = null;
  if (xs.length > 60) {
    xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
    const lo = Math.floor(xs.length * 0.02), hi = xs.length - 1 - lo;
    box = [xs[lo], ys[lo], xs[hi], ys[hi]];
  }
  played.set(S, { floor, box });
  return box;
}

/** Fits the floor in a w × h box (CSS px): where the round was played when that is known, else the whole plan. */
export function fitView(floor: Floor | undefined, w: number, h: number, S?: RoundState | null): View | null {
  if (!floor || !(floor.img || floor.grid || floor.vector)) return null;
  const [fw, fh] = floorSize(floor);
  if (!fw || !fh) return null;
  const all = Math.min(w / fw, h / fh) * 0.95, b = S && playedBox(S, floor);
  if (!b) return { scale: all, x: (w - fw * all) / 2, y: (h - fh * all) / 2 };
  // never closer than a third of the plan: a short round can be played in two rooms
  const bw = Math.max(b[2] - b[0], fw / 3) * 1.16, bh = Math.max(b[3] - b[1], fh / 3) * 1.16, top = 44; // the toolbar covers the top
  const s = Math.max(all, Math.min(w / bw, (h - top) / bh));
  return { scale: s, x: w / 2 - ((b[0] + b[2]) / 2) * s, y: (h + top) / 2 - ((b[1] + b[3]) / 2) * s };
}

// ---------- the clean plan ----------

// The clean plan as shapes (r6-sight's Simple::vector, in its pixel grid), drawn crisp at any zoom: white walls,
// grey low cover, windows, yellow dashed soft walls, steps, and hatches as a dashed square with a marked centre.
const WALL_M = 0.24; // a wall's drawn width, in metres
// R6 Replay's own plan colours: the app's green-black, chalk walls, sand for what can be opened up
const VEC = { bg: '#0f1413', wall: '#e4e9e3', half: '#8d9893', window: '#7fb2cf', obj: '#27302e', objEdge: '#56625e', step: '#6f7c77', soft: '#c9a26b' };
type Paths = { wall: Path2D; wallLines: Path2D; lowLines: Path2D; low: Path2D; window: Path2D; windowLines: Path2D; step: Path2D; objects: Path2D; soft: { x0: number; y0: number; x1: number; y1: number }[] };
function vectorPaths(f: Floor): Paths {
  if (f.paths) return f.paths as Paths;
  const v = f.vector;
  const fill = (list: number[][] | undefined) => { const p = new Path2D(); for (const [x, y, w, h] of list || []) p.rect(x, y, w, h); return p; };
  const line = (list: number[][] | undefined) => { const p = new Path2D(); for (const [x0, y0, x1, y1] of list || []) { p.moveTo(x0, y0); p.lineTo(x1, y1); } return p; };
  const objects = new Path2D();
  for (const q of (v.objects || []) as number[][][]) { objects.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) objects.lineTo(q[i][0], q[i][1]); objects.closePath(); }
  // soft walls: a band along the panel's long side
  const soft = ((v.soft || []) as number[][]).map(([x, y, w, h]) => w >= h ? { x0: x, y0: y + h / 2, x1: x + w, y1: y + h / 2 } : { x0: x + w / 2, y0: y, x1: x + w / 2, y1: y + h });
  const paths: Paths = { wall: fill(v.wall), wallLines: line(v.wallLines), lowLines: line(v.lowLines), low: fill(v.low),
    window: fill(v.window), windowLines: line(v.windowLines), step: fill(v.step), objects, soft };
  f.paths = paths;
  return paths;
}

function drawVector(ctx: CanvasRenderingContext2D, f: Floor, px: number) {
  const P = vectorPaths(f);
  const ppm = f.matrix ? Math.abs(f.matrix[0][0]) : 16;
  const W = WALL_M * ppm;
  ctx.fillStyle = VEC.bg;
  ctx.fillRect(0, 0, f.width ?? 0, f.height ?? 0);
  ctx.save();
  // furniture: blocks with a fine edge
  ctx.fillStyle = VEC.obj; ctx.fill(P.objects); ctx.fill(P.low);
  ctx.strokeStyle = VEC.objEdge; ctx.lineWidth = Math.max(px, 0.03 * ppm); ctx.stroke(P.objects);
  ctx.fillStyle = VEC.step; ctx.fill(P.step);
  // half walls: thinner and grey; windows: a thin blue line; walls: one width, square ends so corners close
  ctx.lineCap = 'butt';
  ctx.strokeStyle = VEC.half; ctx.lineWidth = 0.6 * W; ctx.stroke(P.lowLines);
  ctx.strokeStyle = VEC.window; ctx.lineWidth = 0.4 * W; ctx.stroke(P.windowLines);
  ctx.fillStyle = VEC.window; ctx.fill(P.window);
  ctx.lineCap = 'square';
  ctx.strokeStyle = VEC.wall; ctx.lineWidth = W; ctx.stroke(P.wallLines);
  ctx.fillStyle = VEC.wall; ctx.fill(P.wall);
  // soft walls: an outlined band with diagonal stripes (breakable)
  ctx.lineCap = 'butt';
  for (const s of P.soft) {
    const len = Math.hypot(s.x1 - s.x0, s.y1 - s.y0);
    if (len < 1) continue;
    const ux = (s.x1 - s.x0) / len, uy = (s.y1 - s.y0) / len, nx = -uy * W / 2, ny = ux * W / 2;
    ctx.beginPath();
    ctx.moveTo(s.x0 + nx, s.y0 + ny); ctx.lineTo(s.x1 + nx, s.y1 + ny); ctx.lineTo(s.x1 - nx, s.y1 - ny); ctx.lineTo(s.x0 - nx, s.y0 - ny); ctx.closePath();
    ctx.fillStyle = VEC.bg; ctx.fill();
    ctx.strokeStyle = VEC.soft; ctx.lineWidth = Math.max(px, 0.035 * ppm); ctx.stroke();
    ctx.save(); ctx.clip();
    ctx.beginPath();
    for (let q = -W; q < len + W; q += 0.28 * ppm) {
      ctx.moveTo(s.x0 + ux * q + nx, s.y0 + uy * q + ny); ctx.lineTo(s.x0 + ux * (q + W) - nx, s.y0 + uy * (q + W) - ny);
    }
    ctx.stroke(); ctx.restore();
  }
  // hatches: the opening's outline and a cross through it
  ctx.strokeStyle = VEC.soft; ctx.lineWidth = Math.max(1.5 * px, 0.06 * ppm);
  for (const [x, y, w, h] of (f.vector.hatch || []) as number[][]) {
    ctx.strokeRect(x, y, w, h);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y + h); ctx.moveTo(x + w, y); ctx.lineTo(x, y + h); ctx.stroke();
  }
  ctx.restore();
}

function drawGrid(ctx: CanvasRenderingContext2D, floor: Floor, px: number) {
  const w = floor.width ?? 0, h = floor.height ?? 0, g = floor.grid ?? 100;
  ctx.fillStyle = '#121918';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(228,233,227,0.08)';
  ctx.lineWidth = px;
  ctx.beginPath();
  for (let x = 0; x <= w; x += g) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = 0; y <= h; y += g) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
}

// ---------- what players are doing ----------

const VERBS: Record<string, string> = { throw: 'throwing', deploy: 'deploying', drone: 'droning', ability: 'using', reinforce: 'reinforcing', plant: 'planting', pickup: 'picking up' };
export function actionText(a: Action | null, at: number): string {
  if (!a) return '';
  if (a.action === 'observe') return t('watching through a drone or camera');
  if (a.action === 'spectate') return t('spectating a teammate');
  const step = a.steps.filter((x) => x.t <= at).pop();
  const verb = VERBS[a.action] ? t(VERBS[a.action]) : a.action;
  return `${verb}${a.item && a.action !== 'reinforce' ? ` ${a.item}` : ''}${step && typeof step.step === 'string' ? ` (${step.step.replace('_', ' ')})` : ''}`;
}
/** Which camera or drone a player looks through, when the replay names it. */
function viewText(p: Player, at: number): string {
  const v = viewAt(p, at);
  if (!v) return '';
  if (!v.gadget) return t('watching through a camera of the map');
  const { drone, owner, type } = v.gadget;
  const text = !owner ? t('watching through a drone or camera')
    : owner === p.name ? (drone ? t('watching through their own drone') : t('watching through their own {gadget}', { gadget: type }))
      : drone ? t("watching through {name}'s drone", { name: owner }) : t("watching through {name}'s {gadget}", { name: owner, gadget: type });
  if (v.inferred) return `${text} (${t('worked out from its movement')})`;
  return v.guess ? `${text} (${t('which way it points is not certain')})` : text;
}
export function doingAt(p: Player, at: number, dead: boolean): string {
  const view = viewText(p, at);
  if (view) return view;
  const bomb = dead ? null : defusingAt(p, at);
  if (bomb?.busy) return bomb.kind === 'plant' ? t('planting the defuser') : t('disabling the defuser');
  return actionText(actionAt(p, at, VIEW_ACTIONS) || (dead ? null : actionAt(p, at, HAND_ACTIONS)), at);
}

function playerTip(S: RoundState, p: Player, st: Status, s: At, at: number): Rich[] {
  const lines: Rich[] = [[{ n: p.name }, p.op ? ` · ${p.op}` : '']];
  if (s.dead) {
    const k = S.events.filter((e) => e.kind === 'kill' && e.target === p.name && e.t <= at + 0.5).pop();
    lines.push(k && k.actor ? [{ m: `${t('killed by')} ` }, { n: k.actor }, { m: `${k.weapon ? ` · ${k.weapon}` : ''}${k.headshot ? ` · ${t('headshot')}` : ''}${k.bled ? ` · ${t('bled out')}` : ''}` }] : [{ m: t('dead') }]);
  } else {
    lines.push([{ m: `${Math.round(st.hp)} / ${st.max} HP${st.downed ? ` · ${t('downed')}` : ''}` }]);
    const po = st.posture;
    const doing = [STATE_LABELS[po.state] ? t(STATE_LABELS[po.state]) : po.state, po.gait ? t(GAITS[po.gait]) : '', po.ads ? t('aiming') : '', po.lean ? t('leaning') : '',
      st.reload ? t('reloading {weapon}', { weapon: st.reload.weapon }) : ''].filter(Boolean);
    if (doing.length) lines.push([{ m: doing.join(' · ') }]);
  }
  const act = doingAt(p, at, !!s.dead);
  if (act) lines.push([{ m: act }]);
  return lines;
}

// ---------- the map ----------

/** Draws the round at time t; returns the hover targets, in image px. */
export function drawMap(ctx: CanvasRenderingContext2D, dpr: number, w: number, h: number, inp: DrawInput): Hit[] {
  const { S, floor: fi, layers: o, view: v } = inp;
  const at = inp.t;
  const hits: Hit[] = [];
  const hit = (x: number, y: number, r: number, tip: Rich[], player?: string) => hits.push({ x, y, r, tip, player });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w * dpr, h * dpr);
  const floor = S.floors[fi];
  if (!floor) return hits;
  ctx.setTransform(dpr * v.scale, 0, 0, dpr * v.scale, dpr * v.x, dpr * v.y);
  if (floor.img) ctx.drawImage(floor.img, 0, 0);
  const px = 1 / v.scale; // one screen pixel in image units
  if (floor.vector) drawVector(ctx, floor, px);
  if (floor.grid) drawGrid(ctx, floor, px);
  const color = (n: string) => colorOf(S, n);

  // the heatmap: where players stood over the whole round on this floor (the followed player only when one is
  // followed), from a cached offscreen canvas
  if (o.heatmap) {
    const key = `${fi}|${inp.follow || ''}`;
    if (!S.heat || S.heat.key !== key) S.heat = { key, canvas: buildHeatmap(S, floor, fi, inp.follow) };
    ctx.globalAlpha = 0.85;
    ctx.drawImage(S.heat.canvas, 0, 0);
    ctx.globalAlpha = 1;
  }

  // decals: bullet holes and blood
  if (o.bullets || o.blood) {
    for (const d of S.decals) {
      if (d.t > at) break;
      if (d.floor !== fi) continue;
      const blood = d.type !== 'bullet';
      if (blood ? !o.blood : !o.bullets) continue;
      const [x, y] = worldToImage(floor, d.pos.x, d.pos.y);
      if (blood) {
        ctx.fillStyle = d.type === 'bloodTrail' ? 'rgba(150,20,20,.45)' : 'rgba(190,25,25,.7)';
        ctx.beginPath(); ctx.arc(x, y, (d.type === 'bloodTrail' ? 2.5 : 3.5) * px, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(40,40,40,.55)';
        ctx.fillRect(x - px, y - px, 2 * px, 2 * px);
      }
    }
  }

  // reinforcements and barricades, then gadgets and drones
  if (o.fortify) drawFortify(ctx, S, floor, fi, px, at, hit);
  if (o.gadgets) drawGadgets(ctx, S, floor, fi, px, at, hit);

  // the defuser: where it was planted or disabled, or tried
  for (const a of S.round.defuserActions || []) {
    if (!a.position || at < a.start.time) continue;
    if (floorOf(S, a.position.z) !== fi) continue;
    const [x, y] = worldToImage(floor, a.position.x, a.position.y);
    ctx.globalAlpha = a.completed ? 1 : 0.5;
    badge(ctx, x, y, 12 * px, a.kind === 'plant' ? '#f2b53a' : '#33aa99', 'defuser', true);
    ctx.globalAlpha = 1;
    const what = a.kind === 'plant' ? (a.completed ? t('Plant completed') : t('Plant attempt')) : (a.completed ? t('Disable completed') : t('Disable attempt'));
    hit(x, y, 9 * px, [[what, ...(a.player ? [' · ', { n: a.player }] : [])], [{ m: `${fmtT(a.start.time)} – ${fmtT(a.end.time)}` }]]);
  }


  if (o.effects) drawClouds(ctx, S, floor, fi, px, at, hit);

  // explosions and breaches from the FX channel, as an expanding burst
  if (o.effects) {
    const ppm = Math.hypot(floor.matrix ? floor.matrix[0][0] : 20, floor.matrix ? floor.matrix[1][0] : 0) || 20;
    for (let i = firstAfter(S.effects, at - EFFECT_SECONDS); i < S.effects.length; i++) {
      const e = S.effects[i];
      if (e.t > at) break;
      if (e.floor !== fi) continue;
      const age = (at - e.t) / EFFECT_SECONDS;
      const [x, y] = worldToImage(floor, e.pos.x, e.pos.y);
      const r = (0.5 + 2.5 * Math.sqrt(age)) * ppm;
      ctx.globalAlpha = 0.55 * (1 - age);
      ctx.fillStyle = e.kind === 'breach' ? '#ffcf4a' : '#ff6a2b';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1 - age; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 * px; ctx.stroke();
      ctx.globalAlpha = 1;
      hit(x, y, Math.max(r, 8 * px), [[e.name, ' ', { m: e.kind === 'breach' ? t('breach') : t('explosion') }, ...(e.player ? [' · ', { n: e.player }] : [])], [{ m: fmtT(e.t) }]]);
    }
  }

  // kill lines: killer to victim, fading over a few seconds
  if (o.killLines) {
    for (const e of S.events) {
      if (e.kind !== 'kill' || !e.actor) continue;
      const age = at - e.t;
      if (age < 0 || age > KILL_LINE_SECONDS) continue;
      const k = S.byName.get(e.actor), vic = S.byName.get(e.target ?? '');
      if (!k || !vic) continue;
      const a = sampleAt(k, e.t - 0.01), b = sampleAt(vic, e.t - 0.01);
      if (!a || !b) continue;
      if (floorOf(S, a.z) !== fi && floorOf(S, b.z) !== fi) continue;
      const [x1, y1] = worldToImage(floor, a.x, a.y), [x2, y2] = worldToImage(floor, b.x, b.y);
      ctx.globalAlpha = 1 - age / KILL_LINE_SECONDS;
      ctx.strokeStyle = k.color;
      ctx.lineWidth = 2.5 * px;
      ctx.setLineDash([6 * px, 4 * px]);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }

  // what the followed player could hear: a ring where it was, and a mark around them that points to it from any floor
  const ear = o.sounds ? earOf(S, inp.follow, at) : null;
  if (ear) {
    const [ex, ey] = worldToImage(floor, ear.x, ear.y);
    for (let i = firstAfter(S.sounds, at - SOUND_SECONDS); i < S.sounds.length; i++) {
      const q = S.sounds[i];
      if (q.t > at) break;
      const l = q.player === inp.follow ? null : loudness(ear, q);
      if (!l) continue;
      const age = (at - q.t) / SOUND_SECONDS, step = isStep(q.kind), [x, y] = worldToImage(floor, q.pos.x, q.pos.y);
      ctx.strokeStyle = q.player ? color(q.player) : SOUND_COLOR;
      ctx.globalAlpha = (1 - age) * (0.35 + 0.65 * l.near);
      if (q.floor === fi) { ctx.lineWidth = 1.6 * px; ctx.beginPath(); ctx.arc(x, y, (4 + age * (step ? 13 : 30)) * px, 0, Math.PI * 2); ctx.stroke(); }
      if (l.dist > 0.6) { const a = Math.atan2(y - ey, x - ex), w = step ? 0.22 : 0.36; ctx.lineWidth = 3 * px; ctx.beginPath(); ctx.arc(ex, ey, 24 * px, a - w, a + w); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }

  // shots: each shot's trace for a moment, from the muzzle along its direction to its range
  if (o.shots) {
    for (let i = firstAfter(S.shots, at - SHOT_SECONDS); i < S.shots.length; i++) {
      const q = S.shots[i];
      if (q.t > at) break;
      if (q.floor !== fi) continue;
      const p = S.byName.get(q.player);
      const [x1, y1] = worldToImage(floor, q.o.x, q.o.y);
      const [x2, y2] = worldToImage(floor, q.o.x + q.d.x * q.r, q.o.y + q.d.y * q.r);
      const g = ctx.createLinearGradient(x1, y1, x2, y2);
      g.addColorStop(0, p ? p.color : '#ffd27a'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = 1 - (at - q.t) / SHOT_SECONDS;
      ctx.strokeStyle = g; ctx.lineWidth = 1.6 * px;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // pings: a pin, with a ripple as it is placed
  if (o.pings) {
    for (const p of S.pings) {
      const age = at - p.t;
      if (age < 0 || age > PING_SECONDS || p.floor !== fi) continue;
      const [x, y] = worldToImage(floor, p.pos.x, p.pos.y);
      const fade = 1 - age / PING_SECONDS;
      ctx.globalAlpha = 0.35 + 0.65 * fade;
      ctx.fillStyle = '#f5c518'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 1.2 * px;
      const r = 5 * px;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - r * 0.8, y - r * 1.6);
      ctx.arc(x, y - r * 2, r, Math.PI * 0.8, Math.PI * 0.2);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      if (p.kind === 'smart') { ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(x, y - r * 2, r * 0.4, 0, Math.PI * 2); ctx.fill(); }
      if (age < 1) {
        ctx.strokeStyle = '#f5c518'; ctx.globalAlpha = 1 - age;
        ctx.beginPath(); ctx.arc(x, y, (4 + age * 14) * px, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.globalAlpha = 1;
      hit(x, y - r * 2, 7 * px, [[p.kind === 'smart' ? t('Smart ping') : t('Ping'), ' · ', { n: p.player }], [{ m: fmtT(p.t) }]]);
    }
  }

  drawCovers(ctx, S, floor, fi, px, at, hit);
  drawPlayers(ctx, S, floor, fi, px, o, at, inp.follow, hit);
  return hits;
}

// ---------- gadgets, drones and what is boarded up ----------

const INK = '#0d1314';
/** Screen pixels per metre on this floor at this zoom. */
const metre = (floor: Floor, px: number) => (Math.hypot(floor.matrix?.[0][0] ?? 20, floor.matrix?.[1][0] ?? 0) || 20) / px;
/** How much bigger icons get as the map is zoomed in, from their smallest size. */
const grown = (floor: Floor, px: number) => Math.max(1, Math.min(1.9, metre(floor, px) / 26));

/** An icon from the set, `size` across, centred on (x, y). */
function glyph(ctx: CanvasRenderingContext2D, id: GlyphId, x: number, y: number, size: number, color: string, edge?: string) {
  const p = glyphPaths(id), k = size / 24;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2); ctx.scale(k, k);
  ctx.lineCap = ctx.lineJoin = 'round';
  if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = 7; if (p.s) ctx.stroke(p.s); if (p.f) ctx.stroke(p.f); }
  ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = 2.2;
  if (p.s) ctx.stroke(p.s);
  if (p.f) ctx.fill(p.f);
  ctx.restore();
}
/** A placed gadget: a square badge, filled with the team's colour for an operator's own, outlined in it for what anyone can bring. */
function badge(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, id: GlyphId, filled: boolean) {
  ctx.beginPath(); ctx.roundRect(x - r, y - r, 2 * r, 2 * r, r * 0.42);
  ctx.strokeStyle = INK; ctx.lineWidth = r * 0.5; ctx.stroke();
  ctx.fillStyle = filled ? color : INK; ctx.fill();
  if (!filled) { ctx.strokeStyle = color; ctx.lineWidth = r * 0.2; ctx.stroke(); }
  glyph(ctx, id, x, y, r * 1.62, filled ? INK : '#f2f5f0');
}
/** A drone seen from above: a body between two wheels, its camera to the front. About half a player's size. */
function drawDrone(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, r: number, color: string) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(a);
  const body = new Path2D();
  body.roundRect(-r * 0.6, -r * 0.55, r * 1.2, r * 1.1, r * 0.3);
  body.roundRect(-r, -r * 1.05, r * 1.7, r * 0.5, r * 0.2);
  body.roundRect(-r, r * 0.55, r * 1.7, r * 0.5, r * 0.2);
  body.moveTo(r * 0.6, -r * 0.4); body.lineTo(r * 1.45, 0); body.lineTo(r * 0.6, r * 0.4); body.closePath();
  ctx.lineJoin = 'round'; ctx.strokeStyle = INK; ctx.lineWidth = r * 0.55; ctx.stroke(body);
  ctx.fillStyle = color; ctx.fill(body);
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(r * 0.35, 0, r * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

const gadgetLabel = (type: string) => (isCommon(type) ? t(type) : type);
const placedLine = (g: Gadget): Rich => [{ m: `${t('placed {t}', { t: fmtT(g.start) })}${g.end !== Infinity ? ` · ${g.broken ? t('broken {t}', { t: fmtT(g.end) }) : g.removed ? t('removed {t}', { t: fmtT(g.end) }) : t('last seen {t}', { t: fmtT(g.end) })}` : ''}` }];
const CLOUD_GLYPH: Record<CloudKind, GlyphId> = { smoke: 'smoke', extinguisher: 'smoke', gas: 'gas', fire: 'fire', swarm: 'bug', mask: 'mask' };

type HitFn = (x: number, y: number, r: number, tip: Rich[], player?: string) => void;
function drawGadgets(ctx: CanvasRenderingContext2D, S: RoundState, floor: Floor, fi: number, px: number, at: number, hit: HitFn) {
  const k = grown(floor, px) * px;
  // several of a kind set down together (spikes, shells, a canister's fires) share one icon with their number
  type Pile = { g: Gadget; x: number; y: number; yaw: number; n: number; id: GlyphId; look: Look2D };
  const piles: Pile[] = [], order: Record<Look2D, number> = { area: 0, mark: 1, badge: 2, drone: 3 };
  for (const g of S.gadgets) {
    if (g.shield || g.fortify || isCloudObject(g.type) || at < g.start || at > g.end || isCarried(g, at)) continue;
    const pos = gadgetPos(g, at);
    if (floorOf(S, pos.z) !== fi) continue;
    const [x, y] = worldToImage(floor, pos.x, pos.y);
    const { glyph: id, look } = g.drone ? { glyph: 'other' as GlyphId, look: 'drone' as Look2D } : iconOf(g.type);
    const near = look === 'drone' ? undefined : piles.find((q) => q.id === id && q.look === look && q.g.owner === g.owner && Math.hypot(q.x - x, q.y - y) < (look === 'mark' ? 9 : 17) * k);
    if (near) near.n++; else piles.push({ g, x, y, yaw: pos.yaw, n: 1, id, look });
  }
  piles.sort((a, b) => order[a.look] - order[b.look]);
  for (const { g, x, y, yaw, n, id, look } of piles) {
    const c = colorOf(S, g.owner);
    const r = (look === 'badge' ? 9.5 : look === 'drone' ? 5.5 : 6) * k;
    if (look === 'drone') drawDrone(ctx, x, y, screenAngle(floor, yaw), r, c);
    else if (look === 'badge') badge(ctx, x, y, r, c, id, !isCommon(g.type));
    else glyph(ctx, id, x, y, 11 * k, c, INK);
    if (n > 1 && look === 'badge') {
      ctx.font = `700 ${9 * k}px "Geist Variable", system-ui, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.beginPath(); ctx.arc(x + r, y - r, 6 * k, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(String(n), x + r, y - r + 0.5 * k);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    }
    hit(x, y, r + 2 * px, [[gadgetLabel(g.type), ...(n > 1 ? [` ×${n}`] : []), ...(g.owner ? [' · ', { n: g.owner }] : [])], placedLine(g)]);
  }
}

/** Smoke, gas, fires and swarms: the floor they cover, one flat shape however many points make it. */
function drawClouds(ctx: CanvasRenderingContext2D, S: RoundState, floor: Floor, fi: number, px: number, at: number, hit: HitFn) {
  const ppm = metre(floor, px) * px, k = grown(floor, px) * px;
  for (const c of S.clouds) {
    if (c.t0 > at) break;
    const thick = thickness(c, at);
    if (!thick || c.floor !== fi) continue;
    // (white and grey would vanish on a light plan: a darker rim there)
    const rgb = cloudColor(S, c).join(','), dark = c.kind === 'smoke' || c.kind === 'extinguisher' ? '70,76,84' : rgb, shape = new Path2D(), rim = new Path2D();
    const add = (p: { x: number; y: number }, r: number) => {
      const [x, y] = worldToImage(floor, p.x, p.y);
      shape.moveTo(x + r, y); shape.arc(x, y, r, 0, Math.PI * 2);
      rim.moveTo(x + r + 1.5 * px, y); rim.arc(x, y, r + 1.5 * px, 0, Math.PI * 2);
    };
    if (c.points) { for (const p of c.points) if (p.t <= at) add(p, 0.6 * ppm); }
    else add(c.pos, c.reach * (0.4 + 0.6 * Math.min(1, (at - c.t0) / GROW[c.kind])) * ppm);
    ctx.fillStyle = `rgba(${dark},${(dark === rgb ? 0.35 : 0.4) * thick})`; ctx.fill(rim);
    ctx.fillStyle = `rgba(${rgb},${0.45 * thick})`; ctx.fill(shape);
    const [x, y] = worldToImage(floor, c.pos.x, c.pos.y);
    ctx.globalAlpha = thick;
    glyph(ctx, CLOUD_GLYPH[c.kind], x, y, 13 * k, `rgb(${rgb})`, INK);
    ctx.globalAlpha = 1;
    hit(x, y, 9 * k, [[c.name === 'Fire extinguisher' ? t('Fire extinguisher') : c.name === 'Fire' ? t('Fire') : gadgetLabel(c.name), ...(c.player ? [' · ', { n: c.player }] : [])], [{ m: `${fmtT(c.t0)} – ${fmtT(c.t1)}` }]]);
  }
}

/** Reinforced walls as steel bars along the wall, boarded doorways and windows as wooden ones, hatches as squares. */
function drawFortify(ctx: CanvasRenderingContext2D, S: RoundState, floor: Floor, fi: number, px: number, at: number, hit: HitFn) {
  const ppm = metre(floor, px) * px;
  for (const g of S.gadgets) {
    if (!g.fortify || at < g.start || at > g.end || floorOf(S, g.pos.z) !== fi) continue;
    const steel = /reinforcement/u.test(g.type), color = steel ? '#b9c8d6' : '#c08a4e';
    const [x, y] = worldToImage(floor, g.pos.x, g.pos.y);
    if (/hatch/u.test(g.type)) {
      const h = 0.75 * ppm;
      ctx.fillStyle = steel ? 'rgba(169,183,196,.55)' : 'rgba(192,138,78,.35)'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5 * px, 0.08 * ppm);
      ctx.fillRect(x - h, y - h, 2 * h, 2 * h); ctx.strokeRect(x - h, y - h, 2 * h, 2 * h);
    } else {
      const out = facingOf(g.rotation);
      if (!out || Math.hypot(out[0], out[1]) < 0.5) continue;
      const yaw = (Math.atan2(out[1], out[0]) * 180) / Math.PI + 90;
      shieldBar(ctx, floor, g.pos.x, g.pos.y, yaw, steel ? 2.2 : (g.width ?? 1.2) - 0.15, color, Math.max(3 * px, (steel ? 0.34 : 0.22) * ppm), 1.5 * px);
    }
    hit(x, y, 7 * px, [[t(FORTIFY_NAMES[g.type] ?? g.type), ...(g.owner ? [' · ', { n: g.owner }] : [])], placedLine(g)]);
  }
}
const FORTIFY_NAMES: Record<string, string> = { reinforcement: 'Reinforced wall', 'hatch reinforcement': 'Reinforced hatch', barricade: 'Barricade', 'hatch cover': 'Hatch' };

/** Metres across of placed cover (as in the 3D view) and of a carried shield, up or extended. */
const COVER_WIDTH = { deployable: 1.05, talon: 1.0, kiba: 2.3, mirror: 1.46 };
const CARRIED_WIDTH = { up: 0.62, extended: 0.8 };
const COVER_NAMES = { deployable: 'Deployable Shield', talon: 'Talon-8 Shield', kiba: 'Kiba Barrier', mirror: 'Black Mirror' };

/** A bar across a point: the shields' faces, seen from above, in their owner's team colour over a dark edge. */
function shieldBar(ctx: CanvasRenderingContext2D, floor: Floor, x: number, y: number, yawDeg: number, width: number, color: string, thick: number, edge = 3) {
  const a = (yawDeg * Math.PI) / 180, h = width / 2;
  const [x0, y0] = worldToImage(floor, x - Math.cos(a) * h, y - Math.sin(a) * h);
  const [x1, y1] = worldToImage(floor, x + Math.cos(a) * h, y + Math.sin(a) * h);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(10,14,20,.9)'; ctx.lineWidth = thick + edge;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = thick;
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
  ctx.lineCap = 'butt';
}

/** Cover players fight from: deployable shields, Talon-8s, Kiba Barriers and Black Mirrors, always on (they decide gunfights). */
function drawCovers(ctx: CanvasRenderingContext2D, S: RoundState, floor: Floor, fi: number, px: number, at: number,
  hit: (x: number, y: number, r: number, tip: Rich[], player?: string) => void) {
  for (const g of S.gadgets as Gadget[]) {
    if (!g.shield || at < g.start || at > g.end || floorOf(S, g.pos.z) !== fi) continue;
    const c = colorOf(S, g.owner);
    const [x, y] = worldToImage(floor, g.pos.x, g.pos.y);
    const out = g.shield === 'kiba' || g.shield === 'mirror' ? facingOf(g.rotation) : null;
    if (out && Math.hypot(out[0], out[1]) > 0.5) { // upright, on a wall: seen from above, a bar along it
      const yaw = (Math.atan2(out[1], out[0]) * 180) / Math.PI;
      shieldBar(ctx, floor, g.pos.x, g.pos.y, yaw + 90, COVER_WIDTH[g.shield], c, (g.shield === 'mirror' ? 5 : 7) * px);
      if (g.shield === 'mirror') { // black glass between its team-coloured ends, and a tick on the side it is looked through from
        shieldBar(ctx, floor, g.pos.x, g.pos.y, yaw + 90, COVER_WIDTH.mirror * 0.7, '#0b0f14', 3 * px);
        const [x1, y1] = worldToImage(floor, g.pos.x + out[0] * 0.6, g.pos.y + out[1] * 0.6);
        ctx.strokeStyle = c; ctx.lineWidth = 2 * px; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x1, y1); ctx.stroke();
      }
    } else if (g.shield === 'kiba') {
      const [x1] = worldToImage(floor, g.pos.x + COVER_WIDTH.kiba / 2, g.pos.y);
      const r = Math.max(5 * px, Math.abs(x1 - x));
      ctx.fillStyle = 'rgba(228,237,247,.85)'; ctx.strokeStyle = c; ctx.lineWidth = 2.5 * px;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    } else {
      // it faces its owner's view (its yaw), so it runs across that
      shieldBar(ctx, floor, g.pos.x, g.pos.y, g.pos.yaw - 90, COVER_WIDTH[g.shield], c, (g.shield === 'talon' ? 5 : 7) * px);
    }
    hit(x, y, 8 * px, [[t(COVER_NAMES[g.shield]), ...(g.owner ? [' · ', { n: g.owner }] : [])],
      placedLine(g)]);
  }
}

function drawPlayers(ctx: CanvasRenderingContext2D, S: RoundState, floor: Floor, fi: number, px: number, o: Layers, at: number, follow: string | null,
  hit: (x: number, y: number, r: number, tip: Rich[], player?: string) => void) {
  for (const p of S.players) {
    const s = sampleAt(p, at);
    if (!s || s.gone) continue;
    const onFloor = floorOf(S, s.z) === fi;
    if (!onFloor && !o.others) continue;
    const alpha = onFloor ? 1 : 0.25;
    const st = statusAt(p, at);

    if (o.trails && !s.dead) {
      ctx.strokeStyle = p.color;
      ctx.globalAlpha = 0.5 * alpha;
      ctx.lineWidth = 2 * px;
      ctx.beginPath();
      let started = false, life: number | undefined = undefined;
      for (const q of p.samples) {
        if (q.time < at - TRAIL_SECONDS) continue;
        if (q.time > at) break;
        if (q.life !== life) { started = false; life = q.life; }
        if (floorOf(S, q.z) !== fi) { started = false; continue; }
        const [x, y] = worldToImage(floor, q.x, q.y);
        if (started) ctx.lineTo(x, y); else { ctx.moveTo(x, y); started = true; }
      }
      ctx.stroke();
    }

    const [x, y] = worldToImage(floor, s.x, s.y);
    ctx.globalAlpha = alpha;
    if (s.dead) {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3 * px;
      const d = 5 * px;
      ctx.globalAlpha = 0.6 * alpha;
      ctx.beginPath();
      ctx.moveTo(x - d, y - d); ctx.lineTo(x + d, y + d);
      ctx.moveTo(x + d, y - d); ctx.lineTo(x - d, y + d);
      ctx.stroke();
    } else {
      const po = st.posture, k = grown(floor, px) * px, a = screenAngle(floor, s.aimYaw || s.yaw), watching = po.state === 'phone';
      const r = (s.stance < -0.5 ? 7 : s.stance < 0.5 ? 8.2 : 10) * k; // prone, crouched, standing
      const c = p.color;
      if (!st.downed && !watching) { // what they look at: a cone, long and narrow when aiming down sights
        const half = ((po.ads ? 13 : 32) * Math.PI) / 180, len = Math.max((po.ads ? 95 : 48) * px, (po.ads ? 7 : 3.4) * metre(floor, px) * px);
        const g = ctx.createRadialGradient(x, y, r * 0.8, x, y, len);
        g.addColorStop(0, `rgba(${hexRgb(c)},${po.ads ? 0.6 : 0.5})`); g.addColorStop(1, `rgba(${hexRgb(c)},0)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, len, a - half, a + half); ctx.closePath(); ctx.fill();
      }
      if (o.aim && !st.downed && !watching) {
        ctx.strokeStyle = c; ctx.lineWidth = (po.ads ? 2 : 1.2) * px;
        const len = (po.ads ? 95 : 48) * px;
        ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); ctx.stroke();
        if (po.lean) { // a short tick on the leaning side of the aim line
          const side = a + (po.lean > 0 ? Math.PI / 2 : -Math.PI / 2), d = r * 1.9;
          ctx.lineWidth = 2 * px;
          ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
          ctx.lineTo(x + Math.cos(a) * d + Math.cos(side) * 7 * px, y + Math.sin(a) * d + Math.sin(side) * 7 * px); ctx.stroke();
        }
      }
      const up = st.downed || s.stance < -0.5 ? null : shieldAt(p, at);
      if (up) { // a carried shield: a bar in front, across the aim
        const w = (((s.aimYaw || s.yaw) || 0) * Math.PI) / 180, d = Math.max(0.45, (r * 1.7) / (metre(floor, px) * px));
        shieldBar(ctx, floor, s.x + Math.cos(w) * d, s.y + Math.sin(w) * d, (s.aimYaw || s.yaw) + 90, CARRIED_WIDTH[up], c, (up === 'extended' ? 7 : 5) * px);
      }
      if (st.downed) {
        ctx.strokeStyle = c; ctx.lineWidth = 2.5 * px;
        ctx.setLineDash([3 * px, 2 * px]);
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // a round body drawn out to a point where they look; lying down, it has a tail
        const me = p.name === follow, body = new Path2D(), tip = r * 1.75, open = 0.72;
        if (s.stance < -0.5) { ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.lineWidth = r * 1.3; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - Math.cos(a) * r * 2.3, y - Math.sin(a) * r * 2.3); ctx.stroke(); ctx.strokeStyle = c; ctx.lineWidth = r * 0.8; ctx.stroke(); ctx.lineCap = 'butt'; }
        body.moveTo(x + Math.cos(a) * tip, y + Math.sin(a) * tip);
        body.arc(x, y, r, a + open, a - open + Math.PI * 2);
        body.closePath();
        ctx.lineJoin = 'round';
        ctx.strokeStyle = me ? '#fff' : INK; ctx.lineWidth = (me ? 5 : 3.5) * px; ctx.stroke(body);
        ctx.fillStyle = c; ctx.fill(body);
        if (watching) glyph(ctx, 'phone', x, y, r * 1.5, INK); // on a drone or camera: they see nothing around them
        else { // a white chevron at the front
          ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1.6 * px, r * 0.24); ctx.lineCap = 'round';
          const e = r * 0.62, at2 = (q: number, d: number): [number, number] => [x + Math.cos(a + q) * d, y + Math.sin(a + q) * d];
          ctx.beginPath(); ctx.moveTo(...at2(0.85, e)); ctx.lineTo(...at2(0, r * 1.12)); ctx.lineTo(...at2(-0.85, e)); ctx.stroke(); ctx.lineCap = 'butt';
        }
      }
      // health ring: the missing part shows red
      if (!st.downed && st.max && st.hp < st.max) {
        ctx.lineWidth = 2 * px;
        ctx.strokeStyle = 'rgba(220,40,40,.9)';
        const f = Math.max(0, st.hp / st.max);
        ctx.beginPath(); ctx.arc(x, y, r + 3 * px, -Math.PI / 2 + f * Math.PI * 2, Math.PI * 1.5); ctx.stroke();
      }
      if (st.reload) { // a white arc that fills during the reload
        const f = st.reload.t1 === Infinity ? 0.5 : Math.min(1, (at - st.reload.t0) / (st.reload.t1 - st.reload.t0));
        ctx.lineWidth = 1.5 * px; ctx.strokeStyle = '#fff';
        ctx.beginPath(); ctx.arc(x, y, r + 6 * px, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
      }
    }
    // spotted marker on this player
    const spot = S.spotted.find((sp) => sp.target === p.name && sp.t <= at && at < (p.deathTime ?? Infinity));
    if (spot && !s.dead) {
      ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 1.5 * px;
      const d = 12 * px;
      ctx.beginPath(); ctx.moveTo(x, y - d - 6 * px); ctx.lineTo(x - 4 * px, y - d - 12 * px); ctx.lineTo(x + 4 * px, y - d - 12 * px); ctx.closePath(); ctx.stroke();
    }
    if (o.names) {
      ctx.font = `600 ${12 * px}px "Geist Variable", system-ui, sans-serif`;
      ctx.lineWidth = 3 * px;
      ctx.strokeStyle = 'rgba(0,0,0,.7)';
      ctx.fillStyle = '#fff';
      const label = p.op ? `${p.name} · ${p.op}` : p.name;
      ctx.strokeText(label, x + 14 * px, y - 11 * px);
      ctx.fillText(label, x + 14 * px, y - 11 * px);
    }
    ctx.globalAlpha = 1;
    if (onFloor) hit(x, y, 12 * px, playerTip(S, p, st, s, at), p.name);
  }
}

function buildHeatmap(S: RoundState, floor: Floor, fi: number, follow: string | null): HTMLCanvasElement {
  const [w, h] = floorSize(floor);
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'lighter';
  const ppm = Math.hypot(floor.matrix[0][0], floor.matrix[1][0]) || 20; // image px per metre
  const r = 1.2 * ppm;
  const players = follow ? S.players.filter((p) => p.name === follow) : S.players;
  for (const p of players) {
    const rgb = hexRgb(p.color);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
    grad.addColorStop(0, `rgba(${rgb},${follow ? 0.22 : 0.12})`);
    grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    let lastT = -1e9;
    for (const q of p.samples) {
      if (q.time - lastT < 0.25) continue; // about 4 per second, so standing still and moving weigh by time
      if (p.deathTime !== null && q.time > p.deathTime) break;
      lastT = q.time;
      if (floorOf(S, q.z) !== fi) continue;
      const [x, y] = worldToImage(floor, q.x, q.y);
      g.setTransform(1, 0, 0, 1, x, y);
      g.fillRect(-r, -r, 2 * r, 2 * r);
    }
  }
  return c;
}

const hexRgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`; };

/** The hover target nearest to (cx, cy) in CSS px, within its radius. */
export function hitAt(hits: Hit[], v: View, cx: number, cy: number): Hit | null {
  const ix = (cx - v.x) / v.scale, iy = (cy - v.y) / v.scale;
  let best: Hit | null = null, bd = Infinity;
  for (const h of hits) {
    const d = Math.hypot(h.x - ix, h.y - iy);
    if (d <= h.r && d < bd) { best = h; bd = d; }
  }
  return best;
}
