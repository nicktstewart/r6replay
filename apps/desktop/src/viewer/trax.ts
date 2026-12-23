// Gridlock's Trax Stingers. The thrown canister lands and opens as the first pad; then a pad flies out of it about every
// 0.45 s for 8 s, folded, and opens where it lands (recorded beside a replay, 2026-12-23). The replay gives each pad's
// object, when it left and where it landed, and for some the way there.
import type { Gadget } from './model';

const PAD = '50FB7BA8', CANISTER = '802D1B7C';
/** The pieces in flight, three objects used over and over: the pads' own flights show the same. */
const HOPPER = '50FB6C54';
/** An object at the last throw's place, of the canister's asset. */
const HELPER = 138;
const FLIGHT = 0.4, ARC = 0.2, THROW = 10; // seconds, metres, seconds from the first pad to the last at most

export const isPad = (g: Gadget) => g.asset === PAD;
export const isCanister = (g: Gadget) => g.asset === CANISTER;
/** Objects of the replay that are not things of their own. */
export const helper = (asset: string | undefined, kind: number | undefined) => asset === HOPPER || (asset === CANISTER && kind === HELPER);

/** Gives every pad its flight and when it lands (`lands`), and ends each canister where its first pad opens. `ways`: the
 * replay's positions of each pad, in time order. */
export function layTrax(gadgets: Gadget[], ways: Map<Gadget, { t: number; x: number; y: number; z: number }[]>) {
  const pads = gadgets.filter(isPad).sort((a, b) => a.start - b.start);
  if (!pads.length) return;
  const far = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const canisters = gadgets.filter(isCanister), firsts: Gadget[] = [];
  for (const c of canisters) {
    const at = c.samples ? c.samples[c.samples.length - 1] : c.pos;
    const first = pads.find((p) => p.start >= c.start && !firsts.includes(p) && far(p.pos, at) < 0.6);
    if (first) { firsts.push(first); c.end = Math.min(c.end, first.start); }
  }
  for (const g of pads) {
    if (firsts.includes(g)) { g.lands = g.start; g.samples = null; continue; }
    const way = ways.get(g) ?? [], left = way[0];
    let from = left && far(left, g.pos) > 0.3 ? left : null, lands = g.start + FLIGHT;
    if (from) lands = Math.min(Math.max(way[way.length - 1].t, g.start + 0.2), g.start + 1);
    else {
      const f = firsts.filter((p) => p.start < g.start && g.start - p.start < THROW).sort((a, b) => far(a.pos, g.pos) - far(b.pos, g.pos))[0];
      if (f) from = { t: g.start, ...f.pos };
    }
    g.lands = from ? lands : g.start;
    if (!from) { g.samples = null; continue; }
    const s = from;
    g.samples = [0, 1, 2, 3, 4, 5, 6].map((k) => {
      const f = k / 6, run = 1 - (1 - f) ** 1.6; // fast off the canister, slower as it lands
      return { t: g.start + (lands - g.start) * f, x: s.x + (g.pos.x - s.x) * run, y: s.y + (g.pos.y - s.y) * run, z: s.z + (g.pos.z - s.z) * run + 4 * ARC * run * (1 - run), yaw: 0 };
    });
  }
}
