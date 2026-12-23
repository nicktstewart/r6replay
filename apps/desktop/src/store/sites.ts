// The player's weak sites (docs/COACHING.md "Weak sites"): how they play on each site, attack and defence apart, never
// whether the round was won. A site has too few rounds for that, and four teammates share the result. What counts is
// everything the app measures about the player: the rating, and every measure of the focus areas, against their own usual.
import { memo, type Row } from './coach';
import type { Side } from './facts';
import { AREAS, type Area, type Measure } from './focus';
import { byMatch, rating } from './home';
import { rawAim } from './steady';

export type SiteHabit = { m: Measure; area: Area; now: number; usual: number; n: number; good: number };
export type Site = {
  map: string; site: string; side: Side; rounds: number; matches: number;
  rating: number; usual: number;
  /** all of it together, in the spread of the player's rounds: under 0 is worse than their usual on that side */
  score: number;
  /** what is furthest under their usual there, when something is */
  worst: SiteHabit | null;
  rows: Row[];
};

/** Rounds on a site and side before it is shown. */
export const SITE_MIN = 6;
/** Rounds at which half of a site's difference is believed. Pros' matches split in two (302 players, 2026-12-23): a site's score
 * in one half says nothing about the other half at 3 rounds each, and little at 4 to 5 (r 0.07, 274 sites). */
export const SITE_HALF = 60;
/** A score this far under the usual makes a weak site: about 1 site in 100 of a pro's gets there. */
export const SITE_WEAK = -0.05;

/** One player-round's result as a number (the rating of that round alone). */
const roundRating = (r: Row) => memo(r.pf, 'rating1', () => rating([r]));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Every site the player has enough rounds on, weakest first. */
export function sites(rows: Row[]): Site[] {
  return memo(rows, 'sites', () => {
    const out: Site[] = [];
    for (const side of ['A', 'D'] as Side[]) {
      const all = rows.filter((r) => r.pf.side === side && r.rf.site);
      if (all.length < 30) continue;
      const one = all.map(roundRating), mu = mean(one), sd = Math.sqrt(mean(one.map((x) => (x - mu) ** 2))) || 1;
      // each measure of single rounds: the usual on this side and how much a round differs from it
      const measures = AREAS.flatMap((area) => area.measures.filter((m) => !m.context).map((m) => ({ m, area, ...spread(all, m) }))).filter((x) => x.n >= 20 && x.sd > 0);
      const groups = new Map<string, Row[]>();
      for (const r of all) { const k = `${r.rf.map}\n${r.rf.site}`, g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); }
      for (const g of groups.values()) {
        if (g.length < SITE_MIN) continue;
        const habits = measures.map((x): SiteHabit | null => {
          const v = x.m.of(g);
          if (v.n < 3 || !Number.isFinite(v.v)) return null;
          const d = (v.v - x.mu) / x.sd;
          return { m: x.m, area: x.area, now: v.v, usual: x.mu, n: v.n, good: (x.m.better === 'low' ? -d : d) * Math.sqrt(v.n) };
        }).filter((x): x is SiteHabit => !!x);
        const result = (mean(g.map(roundRating)) - mu) / sd;
        // the habits, by how much their area decides rounds, on the same scale as the result
        const w = habits.reduce((s, h) => s + h.area.weight, 0);
        const how = w ? habits.reduce((s, h) => s + Math.max(-1.5, Math.min(1.5, h.good / Math.sqrt(h.n))) * h.area.weight, 0) / w : 0;
        const worst = habits.filter((h) => h.good <= -1.3 && !rawAim(h.m.id)).sort((a, b) => a.good * a.area.weight - b.good * b.area.weight)[0] ?? null;
        out.push({ map: g[0].rf.map, site: g[0].rf.site, side, rounds: g.length, matches: byMatch(g).size, rating: rating(g), usual: rating(all), score: (0.5 * result + 0.5 * how) * (g.length / (g.length + SITE_HALF)), worst, rows: g });
      }
    }
    return out.sort((a, b) => a.score - b.score);
  });
}

function spread(rows: Row[], m: Measure): { mu: number; sd: number; n: number } {
  const v = rows.map((r) => m.of([r])).filter((x) => x.n > 0 && Number.isFinite(x.v)).map((x) => x.v);
  if (!v.length) return { mu: NaN, sd: NaN, n: 0 };
  const a = mean(v);
  return { mu: a, sd: Math.sqrt(mean(v.map((x) => (x - a) ** 2))), n: v.length };
}
