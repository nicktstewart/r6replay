// Home: what the player's last match said. Every focus-area measure is taken on the last match and set against the
// player's own usual (the spread of that measure over their earlier matches), so "good" and "bad" mean good or bad
// for this player, not against the lobby. The two clearest misses and the clearest win become the three findings.
import type { Row } from './coach';
import { AREAS, type Area, type Measure, type Moment } from './focus';
import { playerRating } from './rating';
import { unproven } from './steady';
import { matchOver, TRADE_S } from './facts';
import type { MatchEntry } from './library';

export type Finding = {
  kind: 'good' | 'bad';
  m: Measure; area: Area;
  /** the match's value and the player's usual (mean of their earlier matches) */
  now: number; usual: number; n: number;
  /** how unusual, in match-to-match spreads; positive: better than usual */
  good: number;
  moments: Moment[];
};

export type LastMatch = {
  match: MatchEntry; rows: Row[];
  won: number; lost: number;
  /** null: the match did not reach a result (still on, or left early) */
  win: boolean | null; live: boolean;
  kills: number; deaths: number; ops: string[];
  rating: number; usualRating: number | null;
  findings: Finding[];
  /** earlier matches compared against */
  earlier: number;
};

/** Rating inputs from the player's rows. Traded kills and untraded opening kills are approximated from the
 * player's own death time (a kill the enemy answered within TRADE_S by killing the player). */
export function rating(rows: Row[]): number {
  let kills = 0, deaths = 0, surv = 0, kost = 0, uek = 0, ued = 0, obj = 0, tk = 0, pairs = 0, cw = 0, cv2 = 0, trD = 0, trK = 0;
  for (const { pf } of rows) {
    kills += pf.k; deaths += pf.d; surv += pf.d ? 0 : 1; kost += +pf.kost; tk += pf.tk;
    const killedBack = pf.d === 1 && pf.fk !== null && pf.dt !== null && pf.dt - pf.fk <= TRADE_S;
    if (pf.ek && !killedBack) uek++;
    if (pf.ed && !pf.tr) ued++;
    if (pf.pl || pf.df) obj++;
    pairs += (pf.k * (pf.k - 1)) / 2;
    if (pf.cw) { cw++; cv2 += pf.cv ** 2; }
    if (pf.tr) trD++;
    if (killedBack) trK++;
  }
  return playerRating({
    rounds: rows.length, kills, deaths, survivalRounds: surv, kostRounds: kost, untradedEntryKillRounds: uek,
    untradedEntryDeathRounds: ued, objectiveRounds: obj, teamKills: tk, multiKillPairs: pairs, clutchRounds: cw,
    clutchOpponentsSq: cv2, tradedDeaths: trD, tradedKills: trK,
  });
}

export const byMatch = (rows: Row[]) => {
  const out = new Map<string, Row[]>();
  for (const r of rows) out.set(r.m.key, [...(out.get(r.m.key) ?? []), r]);
  return out;
};

/** The last match of the player's rows (newest first, as select() returns them), against their earlier matches. */
export function lastMatch(rows: Row[], matches: MatchEntry[]): LastMatch | null {
  return matches[0] ? matchReport(rows, matches, matches[0].key) : null;
}

/** One match of the player's rows against their usual: the 30 matches before it (any 30 others when fewer than five
 * came before). */
export function matchReport(rows: Row[], matches: MatchEntry[], key: string): LastMatch | null {
  const match = matches.find((m) => m.key === key);
  if (!match) return null;
  const mine = rows.filter((r) => r.m.key === match.key);
  if (!mine.length) return null;
  const others = [...byMatch(rows.filter((r) => r.m.key !== match.key)).values()];
  const older = others.filter((rs) => rs[0].m.time < match.time);
  const earlierMatches = (older.length >= 5 ? older : others).slice(0, 30);
  const won = mine.filter((r) => r.pf.won).length;
  const lost = mine.length - won;
  const last = match.rounds[match.rounds.length - 1]?.facts;
  const team = mine[0].pf.t;
  const done = !!last && matchOver(last);
  const win = done ? last.win === team : null;
  const ops = [...new Set(mine.map((r) => r.pf.op).filter(Boolean))];
  const ratings = earlierMatches.map(rating);

  return {
    match, rows: mine, won, lost, win, live: !match.over,
    kills: mine.reduce((s, r) => s + r.pf.k, 0), deaths: mine.reduce((s, r) => s + r.pf.d, 0), ops,
    rating: rating(mine), usualRating: ratings.length ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null,
    findings: findingsOf(mine, earlierMatches), earlier: earlierMatches.length,
  };
}

/** What stood out in `mine` (rounds of `k` matches) against the matches before: at most one measure per area, two misses
 * and as many wins as make three. The more matches, the smaller a difference that stands out. */
export function findingsOf(mine: Row[], earlierMatches: Row[][], k = 1): Finding[] {
  const findings: Finding[] = [];
  for (const area of AREAS) for (const m of area.measures) {
    if (m.context) continue;
    const now = m.of(mine);
    if (!now.n || !Number.isFinite(now.v) || now.n < Math.max(3, Math.round(m.minN / 6))) continue;
    const vals = earlierMatches.map((rs) => m.of(rs)).filter((x) => x.n > 0 && Number.isFinite(x.v)).map((x) => x.v);
    if (vals.length < 5) continue;
    const mu = vals.reduce((a, b) => a + b, 0) / vals.length;
    const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mu) ** 2, 0) / (vals.length - 1));
    if (!(sd > 0)) continue;
    const z = ((now.v - mu) / sd) * Math.sqrt(k);
    const good = m.better === 'low' ? -z : z;
    if (Math.abs(good) < 1 || (good < 0 && unproven(m.id))) continue;
    findings.push({ kind: good > 0 ? 'good' : 'bad', m, area, now: now.v, usual: mu, n: now.n, good, moments: good < 0 ? m.moments(mine).slice(0, 3) : [] });
  }
  // one measure per area, the clearest
  const best = new Map<string, Finding>();
  for (const f of findings) { const k = `${f.kind}:${f.area.id}`; const b = best.get(k); if (!b || Math.abs(f.good) > Math.abs(b.good)) best.set(k, f); }
  const all = [...best.values()];
  const bad = all.filter((f) => f.kind === 'bad').sort((a, b) => a.good - b.good).slice(0, 2);
  const good = all.filter((f) => f.kind === 'good').sort((a, b) => b.good - a.good).slice(0, 3 - bad.length);
  return [...good, ...bad];
}

/** The player's recent matches, newest first, with result and rating. */
export function recent(rows: Row[], matches: MatchEntry[], n = 8) {
  const g = byMatch(rows);
  return matches.slice(0, n).map((m) => {
    const rs = g.get(m.key) ?? [];
    const won = rs.filter((r) => r.pf.won).length;
    return { m, acc: rs[0]?.pf.p, won, lost: rs.length - won, rating: rs.length ? rating(rs) : NaN, k: rs.reduce((s, r) => s + r.pf.k, 0), d: rs.reduce((s, r) => s + r.pf.d, 0) };
  });
}
