// Playstyle analytics for one player (a person's accounts, or any account found by name) over a chosen set of
// matches. Every number is measured from the replays; nothing is guessed by a model. Each metric is compared with
// the other players of the same rounds (the lobby: people of about the same level) and, when the Tier 1 pack is
// there, with pro players, and the focus areas (focus.ts) turn clear differences into advice.
import { PLANT_FACTS, type PlayerFacts, type RoundFacts, type Side, noOpponents } from './facts';
import { libraryRev, type Index, type MatchEntry, type RoundEntry, type Space } from './library';

// ------------------------------------------------------------------ caches shared by every screen
// Screens remount on every switch; the selections and the pro baseline (50k+ player-rounds) are computed once per
// library change and handed out as the same arrays, so the per-array caches below (memo) hit across screens.

const memos = new WeakMap<object, Map<string, unknown>>();
const ids = new WeakMap<object, number>();
let nextId = 1;
/** A number for an object, for cache keys made of several arrays. */
export const idOf = (o: object) => { let n = ids.get(o); if (!n) ids.set(o, (n = nextId++)); return n; };
/** A value computed once per array (or other object) and key. The arrays are never changed once made. */
export function memo<T>(of: object, key: string, f: () => T): T {
  let m = memos.get(of);
  if (!m) memos.set(of, (m = new Map()));
  if (m.has(key)) return m.get(key) as T;
  const v = f();
  m.set(key, v);
  return v;
}

export type Row = { pf: PlayerFacts; rf: RoundFacts; m: MatchEntry; r: RoundEntry; space: Space; party: Party };
export type Party = 'solo' | 'duo' | 'stack' | 'pro';

// ------------------------------------------------------------------ match types and filters

export type TypeGroup = 'ranked' | 'soloduo' | 'unranked' | 'quick' | 'custom' | 'deathmatch' | 'arcade' | 'pro' | 'other';
export const TYPE_LABEL: Record<TypeGroup, string> = {
  ranked: 'Ranked', soloduo: 'Ranked solo/duo', unranked: 'Unranked', quick: 'Quick match', custom: 'Custom games',
  deathmatch: 'Team deathmatch', arcade: 'Arcade', pro: 'Pro matches', other: 'Other',
};
export function typeGroup(m: { type: string; mode: string }, space?: Space): TypeGroup {
  const t = m.type.toLowerCase(), g = m.mode.toLowerCase();
  if (space === 'tier1' || space === 'sample') return 'pro';
  // match type 13 is Team Deathmatch (respawns), which the parser names only by number: MatchType(13)
  if (g.includes('deathmatch') || t.includes('deathmatch') || t === 'matchtype(13)') return 'deathmatch';
  if (t.includes('solo')) return 'soloduo';
  if (t.startsWith('ranked')) return 'ranked';
  if (t.startsWith('unranked')) return 'unranked';
  if (t.includes('quick')) return 'quick';
  if (t.includes('custom')) return 'custom';
  if (t.includes('arcade') || t.includes('event')) return 'arcade';
  return 'other';
}

export type Filter = {
  spaces: Space[];
  types: TypeGroup[];          // empty: every type but deathmatch, and no matches without opponents
  party: 'all' | Party;
  side: 'all' | Side;
  maps: string[];              // empty: every map
  tags: string[];              // empty: every match; else matches with any of these groups
  lastMatches: number;         // 0: all
};
export const DEFAULT_FILTER: Filter = { spaces: ['mine'], types: [], party: 'all', side: 'all', maps: [], tags: [], lastMatches: 0 };

// ------------------------------------------------------------------ parties: solo queue or a stack

/** Who the subject played with: a teammate seen in two or more of the subject's matches is a regular mate, so a
 * match with one regular mate was a duo and with two or more a stack (a party of 3 to 5). The replay does not say
 * who queued together; this is the closest it allows. */
export function parties(subject: Set<string>, entries: { m: MatchEntry; space: Space }[]): { party: Map<string, Party>; mates: Map<string, { name: string; matches: number }> } {
  const seen = new Map<string, { name: string; matches: Set<string> }>();
  const mine = new Map<string, Set<string>>(); // match key -> teammates
  for (const { m, space } of entries) {
    if (space === 'tier1') continue;
    const mates = new Set<string>();
    for (const r of m.rounds) {
      const me = r.facts.players.find((p) => subject.has(p.p));
      if (!me) continue;
      for (const p of r.facts.players) if (p.t === me.t && p.p && !subject.has(p.p)) {
        mates.add(p.p);
        const s = seen.get(p.p) ?? { name: p.u, matches: new Set() };
        s.name = p.u; s.matches.add(m.key); seen.set(p.p, s);
      }
    }
    if (mates.size) mine.set(m.key, mates);
  }
  const regular = new Set([...seen.entries()].filter(([, s]) => s.matches.size >= 2).map(([a]) => a));
  const party = new Map<string, Party>();
  for (const { m, space } of entries) {
    if (space === 'tier1') { party.set(m.key, 'pro'); continue; }
    const n = [...(mine.get(m.key) ?? [])].filter((a) => regular.has(a)).length;
    party.set(m.key, n === 0 ? 'solo' : n === 1 ? 'duo' : 'stack');
  }
  const mates = new Map([...seen.entries()].filter(([a]) => regular.has(a)).map(([a, s]) => [a, { name: s.name, matches: s.matches.size }]));
  return { party, mates };
}

// ------------------------------------------------------------------ selecting rounds

export type Selection = { subject: Row[]; lobby: Row[]; matches: MatchEntry[]; mates: Map<string, { name: string; matches: number }> };

let selCache: { rev: number; map: Map<string, Selection> } = { rev: -1, map: new Map() };
const ixIds = new WeakMap<Index, number>();
let ixNext = 1;
const ixId = (ix: Index | null | undefined) => { if (!ix) return 0; let n = ixIds.get(ix); if (!n) ixIds.set(ix, (n = ixNext++)); return n; };

/** The subject's and the lobby's rows of the matches the filter keeps; the same arrays for the same question until
 * the library changes. */
export function select(indexes: Partial<Record<Space, Index | null>>, subjectIn: Set<string>, f: Filter): Selection {
  const rev = libraryRev();
  if (selCache.rev !== rev) selCache = { rev, map: new Map() };
  const key = JSON.stringify([f.spaces.map((s) => ixId(indexes[s])), [...subjectIn].sort(), f]);
  let hit = selCache.map.get(key);
  if (!hit) { hit = selectNow(indexes, subjectIn, f); selCache.map.set(key, hit); }
  return hit;
}

function selectNow(indexes: Partial<Record<Space, Index | null>>, subjectIn: Set<string>, f: Filter): Selection {
  // an empty profile ID is no account (a player the replay gave no ID): never a subject
  const subject = new Set([...subjectIn].filter(Boolean));
  const entries: { m: MatchEntry; space: Space }[] = [];
  for (const space of f.spaces) {
    const ix = indexes[space];
    if (!ix) continue;
    for (const m of ix.matches) {
      if (!m.rounds.some((r) => r.facts.players.some((p) => subject.has(p.p)))) continue;
      const g = typeGroup(m, space);
      if (f.types.length ? !f.types.includes(g) : g === 'deathmatch' || noOpponents(m)) continue;
      if (f.maps.length && !f.maps.includes(m.map)) continue;
      if (f.tags.length && !m.tags.some((t) => f.tags.includes(t))) continue;
      entries.push({ m, space });
    }
  }
  entries.sort((a, b) => b.m.time.localeCompare(a.m.time));
  const { party, mates } = parties(subject, entries);
  let chosen = entries.filter((e) => f.party === 'all' || party.get(e.m.key) === f.party);
  if (f.lastMatches > 0) chosen = chosen.slice(0, f.lastMatches);
  const rows: Row[] = [], lobby: Row[] = [];
  for (const { m, space } of chosen) for (const r of m.rounds) {
    if (r.facts.mode && /deathmatch/i.test(r.facts.mode) || r.facts.type === 'MatchType(13)') continue;
    for (const pf of r.facts.players) {
      if (f.side !== 'all' && pf.side !== f.side) continue;
      const row = { pf, rf: r.facts, m, r, space, party: party.get(m.key) ?? 'solo' };
      (subject.has(pf.p) ? rows : lobby).push(row);
    }
  }
  return { subject: rows, lobby, matches: chosen.map((e) => e.m), mates };
}

/** Every player-round of the Tier 1 space, the pro baseline. */
const proCache = new WeakMap<Index, { n: number; rows: Row[] }>();
export function proRows(ix: Index | null | undefined): Row[] {
  if (!ix) return [];
  const hit = proCache.get(ix);
  if (hit && hit.n === ix.matches.length) return hit.rows;
  const rows = proRowsNow(ix);
  proCache.set(ix, { n: ix.matches.length, rows });
  return rows;
}
function proRowsNow(ix: Index): Row[] {
  const out: Row[] = [];
  for (const m of ix.matches) for (const r of m.rounds) for (const pf of r.facts.players) out.push({ pf, rf: r.facts, m, r, space: 'tier1', party: 'pro' });
  return out;
}

// ------------------------------------------------------------------ metrics

export type Metric = {
  id: string; label: string; hint: string;
  unit: '%' | 's' | 'm' | '' | '/rd';
  side?: Side;                       // counted on this side only
  better: 'high' | 'low' | 'none';
  kind: 'rate' | 'mean';             // rate: the share of counted rows where value is 1
  value: (r: Row) => number | null;  // null: the row does not count
};

const alive = (r: Row) => r.pf.d === 0;
export const METRICS: Metric[] = [
  { id: 'win', label: 'Rounds won', hint: 'Share of rounds the player’s team won.', unit: '%', better: 'high', kind: 'rate', value: (r) => +r.pf.won },
  { id: 'kpr', label: 'Kills per round', hint: 'Enemy kills per round.', unit: '/rd', better: 'high', kind: 'mean', value: (r) => r.pf.k },
  { id: 'survival', label: 'Survival', hint: 'Share of rounds the player was alive at the end.', unit: '%', better: 'high', kind: 'rate', value: (r) => +alive(r) },
  { id: 'kost', label: 'KOST', hint: 'Share of rounds with a kill, an assist, survival, a trade or the plant.', unit: '%', better: 'high', kind: 'rate', value: (r) => +r.pf.kost },
  { id: 'opening', label: 'In the opening duel', hint: 'Share of rounds in which the player took part in the round’s first kill.', unit: '%', better: 'none', kind: 'rate', value: (r) => +(r.pf.ek || r.pf.ed) },
  { id: 'openingWin', label: 'Opening duels won', hint: 'Of the opening duels the player was in, the share they won.', unit: '%', better: 'high', kind: 'rate', value: (r) => (r.pf.ek || r.pf.ed ? +r.pf.ek : null) },
  { id: 'firstDeath', label: 'First death of the round', hint: 'Share of rounds in which the player died first.', unit: '%', better: 'low', kind: 'rate', value: (r) => +r.pf.ed },
  { id: 'early', label: 'Early deaths', hint: 'Share of rounds the player died in the first 25 s of the action phase.', unit: '%', better: 'low', kind: 'rate', value: (r) => +r.pf.early },
  { id: 'earlyD', label: 'Early deaths on defence', hint: 'Defence rounds the player died in the first 25 s (often a spawn peek or an early roam).', unit: '%', side: 'D', better: 'low', kind: 'rate', value: (r) => +r.pf.early },
  { id: 'deathTime', label: 'Time of death', hint: 'Average seconds into the action phase when the player died.', unit: 's', better: 'high', kind: 'mean', value: (r) => (r.pf.dt !== null && r.pf.dt >= 0 ? r.pf.dt : null) },
  { id: 'traded', label: 'Deaths traded', hint: 'Of the player’s deaths, the share a teammate traded within 5 s.', unit: '%', better: 'high', kind: 'rate', value: (r) => (r.pf.d ? +r.pf.tr : null) },
  { id: 'trades', label: 'Trade kills', hint: 'Kills that traded a teammate’s death within 5 s, per round.', unit: '/rd', better: 'high', kind: 'mean', value: (r) => r.pf.tw },
  { id: 'alone', label: 'Died alone', hint: 'Of the player’s deaths with teammates still alive, the share with none of them within 10 m.', unit: '%', better: 'low', kind: 'rate', value: (r) => (r.pf.iso !== null && r.pf.iso >= 0 ? +(r.pf.iso > 10) : null) },
  { id: 'spacing', label: 'Distance to the nearest teammate', hint: 'Average metres to the nearest living teammate in the action phase.', unit: 'm', better: 'none', kind: 'mean', value: (r) => r.pf.sp },
  { id: 'farD', label: 'Distance from the team on defence', hint: 'Average metres from the defenders’ centre: how far the player roams.', unit: 'm', side: 'D', better: 'none', kind: 'mean', value: (r) => r.pf.far },
  { id: 'clutch', label: 'Clutches won', hint: 'Of the rounds the player was the team’s last one alive against at least one enemy, the share they won.', unit: '%', better: 'high', kind: 'rate', value: (r) => (r.pf.cv ? +r.pf.cw : null) },
  { id: 'hs', label: 'Headshot kills', hint: 'Share of the player’s kills that were headshots.', unit: '%', better: 'high', kind: 'mean', value: (r) => (r.pf.k ? r.pf.hs / r.pf.k : null) },
  { id: 'droneA', label: 'Drones launched on attack', hint: 'Drones launched per attack round (prep and action).', unit: '/rd', side: 'A', better: 'high', kind: 'mean', value: (r) => r.pf.dr },
  { id: 'obsA', label: 'Time on a drone in the action phase', hint: 'Seconds per attack round on a drone or camera while alive, after prep.', unit: 's', side: 'A', better: 'none', kind: 'mean', value: (r) => r.pf.obs },
  { id: 'camsD', label: 'Time on cameras on defence', hint: 'Seconds per defence round on cameras while alive.', unit: 's', side: 'D', better: 'none', kind: 'mean', value: (r) => r.pf.obs },
  { id: 'util', label: 'Gadgets used', hint: 'Gadgets thrown or deployed per round.', unit: '/rd', better: 'high', kind: 'mean', value: (r) => r.pf.gu },
  { id: 'reinforce', label: 'Reinforcements', hint: 'Walls and hatches reinforced per defence round.', unit: '/rd', side: 'D', better: 'high', kind: 'mean', value: (r) => r.pf.rf },
  { id: 'reloadHalf', label: 'Early reloads', hint: 'Of the player’s reloads, the share begun with half the magazine or more.', unit: '%', better: 'none', kind: 'mean', value: (r) => (r.pf.rl ? r.pf.rlHalf / r.pf.rl : null) },
  { id: 'diedReloading', label: 'Died reloading', hint: 'Of the player’s deaths, the share during a reload.', unit: '%', better: 'low', kind: 'rate', value: (r) => (r.pf.d ? +r.pf.dRl : null) },
  { id: 'plant', label: 'Plants', hint: 'Share of attack rounds the player planted the defuser.', unit: '%', side: 'A', better: 'high', kind: 'rate', value: (r) => +r.pf.pl },
  { id: 'late', label: 'Late kills', hint: 'Kills per round in the last 45 s or after the plant.', unit: '/rd', better: 'high', kind: 'mean', value: (r) => (r.rf.v >= PLANT_FACTS ? r.pf.lateK : null) },
  { id: 'damage', label: 'Damage taken', hint: 'Health lost per round.', unit: '', better: 'low', kind: 'mean', value: (r) => r.pf.dmg },
  { id: 'downs', label: 'Downed', hint: 'Times downed per round.', unit: '/rd', better: 'low', kind: 'mean', value: (r) => r.pf.dn },
  { id: 'killDist', label: 'Kill distance', hint: 'Average metres to the players the player killed.', unit: 'm', better: 'none', kind: 'mean', value: (r) => (r.pf.k && r.pf.dist ? r.pf.dist : null) },
  { id: 'moved', label: 'Metres moved', hint: 'Metres moved per round in the action phase.', unit: 'm', better: 'none', kind: 'mean', value: (r) => r.pf.mv },
];
export const METRIC = new Map(METRICS.map((m) => [m.id, m]));

export type Stat = { n: number; value: number; sd: number };
export function stat(rows: Row[], m: Metric): Stat {
  return memo(rows, `stat:${m.id}`, () => statNow(rows, m));
}
function statNow(rows: Row[], m: Metric): Stat {
  let n = 0, sum = 0, sq = 0;
  for (const r of rows) {
    if (m.side && r.pf.side !== m.side) continue;
    const v = m.value(r);
    if (v === null || !Number.isFinite(v)) continue;
    n++; sum += v; sq += v * v;
  }
  const value = n ? sum / n : NaN;
  const sd = n > 1 ? Math.sqrt(Math.max(0, sq / n - value * value)) : NaN;
  return { n, value, sd: m.kind === 'rate' ? Math.sqrt(value * (1 - value)) : sd };
}

/** How many standard errors the subject sits from the baseline (positive: higher). */
export function zScore(s: Stat, base: Stat): number {
  if (!s.n || !base.n || !Number.isFinite(base.sd) || base.sd === 0) return 0;
  return (s.value - base.value) / (base.sd / Math.sqrt(s.n));
}

export function fmt(m: Metric, v: number): string {
  if (!Number.isFinite(v)) return '–';
  if (m.unit === '%') return `${Math.round(v * 100)}%`;
  if (m.unit === 's') return `${Math.round(v)} s`;
  if (m.unit === 'm') return `${Math.round(v)} m`;
  if (m.unit === '/rd') return v.toFixed(2);
  return v >= 100 ? String(Math.round(v)) : v.toFixed(1);
}

// ------------------------------------------------------------------ breakdowns

export type Breakdown = { key: string; rounds: number; won: number; k: number; d: number; kost: number; ek: number; ed: number };
export function breakdown(rows: Row[], keyOf: (r: Row) => string): Breakdown[] {
  const out = new Map<string, Breakdown>();
  for (const r of rows) {
    const key = keyOf(r);
    const b = out.get(key) ?? { key, rounds: 0, won: 0, k: 0, d: 0, kost: 0, ek: 0, ed: 0 };
    b.rounds++; b.won += +r.pf.won; b.k += r.pf.k; b.d += r.pf.d; b.kost += +r.pf.kost; b.ek += +r.pf.ek; b.ed += +r.pf.ed;
    out.set(key, b);
  }
  return [...out.values()].sort((a, b) => b.rounds - a.rounds);
}

/** The context the subject mostly plays in: solo queue (alone or a duo) or a stack. */
export function mainContext(rows: Row[]): 'solo' | 'stack' | 'pro' {
  const by = { solo: 0, stack: 0, pro: 0 };
  for (const r of rows) by[r.party === 'duo' ? 'solo' : r.party] += 1;
  return by.pro > by.solo + by.stack ? 'pro' : by.stack > by.solo ? 'stack' : 'solo';
}
