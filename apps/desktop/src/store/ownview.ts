// The player whose game made the recording is seen differently in it: their own shots are logged the moment they fire,
// and what those shots did comes back from the server later (the delay: 20 to 160 ms, mostly their ping). Everyone else's
// shots and hits arrive together. So a few of the recorder's numbers cannot be compared with the others' as they are.
//
// How far each number is off was measured on rounds that two of the players recorded: the same player, the same fights,
// once from their own recording and once from another's (docs/COACHING.md "Your own recording"). Here the recorder's numbers are brought to what
// another recording would say. Numbers not listed came out the same both ways.
import { memo, type Row } from './coach';
import type { MatchEntry } from './library';

/** Whether the row's player made the recording. */
export const isOwn = (r: Row) => !!r.pf.p && r.pf.p === r.rf.rec;

/** The delay where a match has too little to tell (ms): the usual one. */
export const USUAL_DELAY = 55;
const STEP = 5, MAX = 300, WIDTH = 18;

/** The recorder's delay (ms) from the hits they made: `lg` holds, for each, how long before it each of their shots in reach was
 * fired. One hit fits several shots of a burst, but only the true delay fits all of them. */
export function delayOf(hits: number[][]): number {
  if (hits.length < 6) return USUAL_DELAY;
  const ll: number[] = [];
  for (let d = -10; d < MAX; d += STEP) {
    let s = -((Math.log((d + 30) / 90) / 0.8) ** 2) / 2; // before looking: 60 ms, give or take a lot
    for (const c of hits) if (c.length) s += Math.log(0.08 + Math.max(...c.map((x) => Math.exp(-(((d - x) / WIDTH) ** 2) / 2))) / Math.sqrt(c.length));
    ll.push(s);
  }
  const top = Math.max(...ll), w = ll.map((x) => Math.exp(x - top)), sum = w.reduce((a, b) => a + b, 0);
  return Math.max(0, w.reduce((a, x, i) => a + x * (i * STEP - 10), 0) / sum);
}
export const matchDelay = (m: MatchEntry): number => memo(m, 'delay', () => delayOf(m.rounds.flatMap((r) => r.facts.lg ?? [])));

/** Checked up to about 100 ms; longer delays are taken as this one, not guessed at. */
const far = (d: number) => Math.min(d, 120);
/** What to take off the recorder's number in one fight (or round), at a delay in ms. */
export const OWN_FIX = {
  shotFirst: (d: number) => 0.025 + 0.00032 * far(d),
  caught: () => -0.014,
  /** bullets fired after the hit that counted, before the recorder's game heard of it: per fight, and per fight won */
  shots: (d: number) => 0.33 + 0.0021 * far(d),
  shotsWon: (d: number) => 0.38 + 0.0045 * far(d),
  firstOn: () => 0.061,
  drones: () => 0.035,
};
