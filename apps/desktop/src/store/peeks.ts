// Spawn peeks on one map (docs/COACHING.md, "Spawn peeks"): the fights of the first PEEK_S (facts.ts, Peek) from the
// player's own matches and from the pros, put together by where the defender stood. Tries and deaths count as well as
// kills: a list of kills alone makes every peek look good.
import { type MatchEntry, type RoundEntry, type Space } from './library';
import type { Peek, RoundFacts } from './facts';

export type PeekHit = {
  pk: Peek; m: MatchEntry; r: RoundEntry; rf: RoundFacts; space: Space;
  /** the player's part in it: the defender who peeked, the attacker who was peeked, or none */
  me: 'peeked' | 'caught' | null;
};
export type PeekSource = 'both' | 'mine' | 'pros';
export type PeekView = 'all' | 'caught' | 'peeked';

/** Defenders this close together (metres on the plan, and in height) stood at the same spot. */
export const SPOT_M = 3, SPOT_UP = 1.8;

export type Spot = {
  at: [number, number, number];
  hits: PeekHit[];
  /** defenders who took a fight there, counted once a round */
  tries: number;
  kills: number; deaths: number;
  pros: number; mine: number;    // tries by source
  caught: number;                // times the player died to it
  dist: [number, number];        // metres, nearest and farthest kill (or fight)
};

/** Whether a fight was a peek: a kill or a hit, or the 3D map says the defender saw the attacker they shot at. Most early
 * shots without either are a defender opening a wall with an attacker far behind it (COACHING.md). */
function isPeek(f: RoundFacts, pk: Peek): boolean {
  if (pk.r !== 'o' || pk.h) return true;
  return (f.players[pk.d]?.du ?? []).some((q) => q.sh > 0 && Math.abs(q.t - pk.t) < 0.11 && !!q.op && q.op.k !== 'w');
}
export const roundPeeks = (f: RoundFacts): Peek[] => (f.pk ?? []).filter((pk) => isPeek(f, pk));

/** Rounds of a map that hold spawn peeks, and those whose facts are too old to. */
export function counted(matches: MatchEntry[], map: string): { rounds: number; of: number } {
  const all = matches.filter((m) => m.map === map).flatMap((m) => m.rounds);
  return { rounds: all.filter((r) => r.facts.pk).length, of: all.length };
}

export function peekHits(matches: { m: MatchEntry; space: Space }[], map: string, me: Set<string>): PeekHit[] {
  const out: PeekHit[] = [];
  for (const { m, space } of matches) if (m.map === map) for (const r of m.rounds) for (const pk of roundPeeks(r.facts)) {
    const d = r.facts.players[pk.d], a = r.facts.players[pk.a];
    if (!d || !a) continue;
    out.push({ pk, m, r, rf: r.facts, space, me: d.p && me.has(d.p) ? 'peeked' : a.p && me.has(a.p) ? 'caught' : null });
  }
  return out;
}

/** The hits a view keeps: `caught` is only what killed the player, `peeked` every fight they took as a defender. */
export const inView = (h: PeekHit, view: PeekView) => view === 'all' || (view === 'caught' ? h.me === 'caught' && h.pk.r === 'k' : h.me === 'peeked');

const tryKey = (h: PeekHit) => `${h.space}:${h.m.key}:${h.r.n}:${h.pk.d}`;
const near = (a: number[], b: number[]) => (Math.abs(a[2] - b[2]) <= SPOT_UP ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Infinity);

/** Hits by where the defender stood: most kills first, then most tries. */
export function spots(hits: PeekHit[]): Spot[] {
  // the crowded places first, so a spot is centred on where defenders really stand
  const left = new Set(hits), out: Spot[] = [];
  const crowd = new Map(hits.map((h) => [h, hits.filter((o) => near(h.pk.dp, o.pk.dp) <= SPOT_M).length]));
  for (const h of [...hits].sort((a, b) => crowd.get(b)! - crowd.get(a)! || +(b.pk.r === 'k') - +(a.pk.r === 'k'))) {
    if (!left.has(h)) continue;
    const group = [...left].filter((o) => near(h.pk.dp, o.pk.dp) <= SPOT_M);
    group.forEach((o) => left.delete(o));
    out.push(spot(group));
  }
  return out.sort((a, b) => b.kills - a.kills || b.tries - a.tries || a.deaths - b.deaths);
}

function spot(hits: PeekHit[]): Spot {
  const mean = (i: number) => hits.reduce((s, h) => s + h.pk.dp[i], 0) / hits.length;
  const tries = (list: PeekHit[]) => new Set(list.map(tryKey)).size;
  const kills = hits.filter((h) => h.pk.r === 'k'), far = (kills.length ? kills : hits).map((h) => h.pk.m);
  const order = { k: 0, d: 1, o: 2 };
  return {
    at: [mean(0), mean(1), mean(2)],
    // the player's own first, then kills, the newest first
    hits: [...hits].sort((a, b) => +!!b.me - +!!a.me || order[a.pk.r] - order[b.pk.r] || b.m.time.localeCompare(a.m.time)),
    tries: tries(hits), kills: kills.length, deaths: hits.filter((h) => h.pk.r === 'd').length,
    pros: tries(hits.filter((h) => h.space === 'tier1')), mine: tries(hits.filter((h) => h.space !== 'tier1')),
    caught: hits.filter((h) => h.me === 'caught' && h.pk.r === 'k').length,
    dist: [Math.min(...far), Math.max(...far)],
  };
}

export type PeekRates = {
  /** attack: rounds, and those in which the player died to a spawn peek */
  me: { n: number; died: number }; others: { n: number; died: number };
  /** the player's own spawn peeks, by how they ended */
  own: { tries: number; kills: number; deaths: number };
};
/** How often attackers die to a spawn peek, the player against everyone else in the rounds; and the player's own peeks. */
export function peekRates(matches: MatchEntry[], map: string, me: Set<string>): PeekRates {
  const out: PeekRates = { me: { n: 0, died: 0 }, others: { n: 0, died: 0 }, own: { tries: 0, kills: 0, deaths: 0 } };
  for (const m of matches) if (m.map === map) for (const { facts: f } of m.rounds) if (f.pk) {
    const pk = roundPeeks(f);
    f.players.forEach((p, i) => {
      const mine = !!p.p && me.has(p.p);
      if (p.side === 'A') { const x = mine ? out.me : out.others; x.n++; if (pk.some((k) => k.a === i && k.r === 'k')) x.died++; }
      else if (mine) {
        const own = pk.filter((k) => k.d === i);
        if (own.length) { out.own.tries++; out.own.kills += own.filter((k) => k.r === 'k').length; if (own.some((k) => k.r === 'd')) out.own.deaths++; }
      }
    });
  }
  return out;
}
