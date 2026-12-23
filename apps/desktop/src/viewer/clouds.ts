// Smoke, gas, fire and swarms: what fills a room for a while. The replay's effects channel says when each starts and
// ends, and for gas, fires and Grim's swarms every point it spreads to (r6-dissect docs/format/effects.md). A smoke
// grenade, an extinguisher and Capitão's smoke bolt have only a centre. How they look, how far those reach and how long
// all of them stay is measured on a recording made for it (2026-12-23, Club House).
import { colorOf, type Gadget, type Pos, type Raw, type RoundState } from './model';

export type CloudKind = 'smoke' | 'extinguisher' | 'gas' | 'fire' | 'swarm' | 'mask';
export type Cloud = {
  kind: CloudKind; name: string; t0: number; t1: number; pos: Pos; player: string; floor?: number;
  /** Where it spreads to and when, from the replay; null: only its centre is known. */
  points: (Pos & { t: number })[] | null;
  /** Metres from the centre across the ground, and up. */
  reach: number; tall: number;
};

const CLASSES: Record<string, [CloudKind, string]> = {
  '4A0CF417': ['smoke', 'Smoke Grenade'], FF9550EA: ['smoke', 'Smoke Bolt'], '8C5FE994': ['extinguisher', 'Fire extinguisher'],
  '3DE44DE3': ['gas', 'Remote Gas Grenade'], '5C924FEE': ['swarm', 'Kawan Hive swarm'], '09CC27C9': ['fire', 'Fire'],
};
/** [metres across, metres up, seconds when the replay has no end] */
const REACH: Record<CloudKind, [number, number, number]> = {
  smoke: [2.4, 2.6, 13.8], extinguisher: [3, 1.8, 7], gas: [2.5, 2, 10], swarm: [3.5, 1.2, 15], fire: [3, 0.6, 4], mask: [1.6, 1.8, 13],
};
/** Placed objects that are a cloud themselves, for rounds whose effects do not have it. */
const PLACED: Record<string, CloudKind> = {
  'Remote Gas Grenade cloud': 'gas', 'F-NATT Dread Mine gas': 'mask', 'Kawan Hive swarm': 'swarm', 'Volcán fire': 'fire', 'Shumikha fire': 'fire', 'Asphyxiating fire': 'fire',
};
/** Seconds a cloud takes to fill out, and to thin at its end. */
export const GROW: Record<CloudKind, number> = { smoke: 1, extinguisher: 0.2, gas: 0.5, fire: 0.3, swarm: 0.6, mask: 0.6 };
const FADE: Record<CloudKind, number> = { smoke: 1, extinguisher: 0.45, gas: 0.8, fire: 0.7, swarm: 1, mask: 1 };
/** What the eye sees ends before or after the effect does, by so many seconds. */
const AFTER: Partial<Record<CloudKind, number>> = { smoke: -0.7, gas: 1, fire: 0.7 };
const EXTINGUISHER = 4.9; // seconds; its effect goes on to 7 with nothing left to see
/** Red, green, blue. Smoke's gas is always yellow, as in the game; Grim's bees take the colour of his team. */
const CLOUD_COLORS: Record<CloudKind, [number, number, number]> = {
  smoke: [138, 141, 145], extinguisher: [214, 217, 219], gas: [196, 170, 52], fire: [255, 122, 40], swarm: [150, 200, 90], mask: [178, 120, 230],
};

/** A cloud's colour on the 2D map and in the 3D view. */
export function cloudColor(S: RoundState, c: Cloud): [number, number, number] {
  if (c.kind !== 'swarm') return CLOUD_COLORS[c.kind];
  const n = parseInt(colorOf(S, c.player || (S.players.find((p) => p.op === 'Grim')?.name ?? '')).slice(1), 16);
  return Number.isNaN(n) ? CLOUD_COLORS.swarm : [n >> 16, (n >> 8) & 255, n & 255];
}

const near = (a: Pos, b: Pos, d: number) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < d;

export function buildClouds(round: Raw, gadgets: Gadget[], tickTime: (tick: number) => number): Cloud[] {
  const out: Cloud[] = [];
  for (const e of round.effects || []) {
    const c = CLASSES[e.class];
    if (!c || !e.position) continue;
    const [reach, tall, long] = REACH[c[0]], t0 = tickTime(e.tick), end = e.end ? tickTime(e.end) : 0;
    const t1 = c[0] === 'extinguisher' ? t0 + EXTINGUISHER : (end > t0 ? end : t0 + long) + (AFTER[c[0]] ?? 0);
    const points = e.points?.length > 1 ? e.points.map((p: Raw) => ({ ...p.position, t: tickTime(p.tick) })) : null;
    out.push({ kind: c[0], name: c[1], t0, t1, pos: e.position, player: e.player || '', points, reach, tall });
  }
  for (const g of gadgets) {
    const kind = PLACED[g.type];
    if (!kind) continue;
    const [, tall, long] = REACH[kind];
    // the same cloud from the effects: it has the points, the object its owner
    const same = out.find((c) => c.kind === kind && Math.abs(c.t0 - g.start) < 1.5 && near(c.pos, g.pos, 2.5));
    if (same) { same.player ||= g.owner; if (kind !== 'fire') same.name = g.type.replace(/ (cloud|gas)$/u, ''); continue; }
    out.push({ kind, name: g.type.replace(/ (cloud|gas)$/u, ''), t0: g.start, t1: Math.min(g.end, g.start + long * 2), pos: g.pos, player: g.owner, points: null, reach: 1.6, tall });
  }
  return out.sort((a, b) => a.t0 - b.t0);
}

/** Whether a placed object is drawn as a cloud instead. */
export const isCloudObject = (type: string) => type in PLACED;

/** How thick a cloud is at a time: 0 (not there) to 1. */
export function thickness(c: Cloud, t: number): number {
  if (t < c.t0 || t > c.t1) return 0;
  return Math.min(1, (c.t1 - t) / Math.min(FADE[c.kind], (c.t1 - c.t0) / 2));
}
