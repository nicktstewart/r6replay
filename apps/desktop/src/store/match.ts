// One match, for its page: the scoreboard (every player's numbers over the match) and the rounds in order, each
// from the side of a chosen team. Read from the facts stored in the index; nothing is reopened.
import type { Row } from './coach';
import type { PlayerFacts, RoundFacts } from './facts';
import { matchOver } from './facts';
import { rating } from './home';
import type { MatchEntry } from './library';

export type Line = {
  p: string; u: string; t: number; ops: string[];
  rounds: number; k: number; d: number; a: number; hs: number;
  kost: number; entryK: number; entryD: number; clutches: number; plants: number;
  rating: number;
};

export type Board = { teams: [Line[], Line[]]; names: [string, string]; score: [number, number]; over: boolean };

const asRows = (pfs: PlayerFacts[]) => pfs.map((pf) => ({ pf }) as Row);

export function scoreboard(m: MatchEntry): Board {
  const by = new Map<string, PlayerFacts[]>();
  for (const r of m.rounds) for (const pf of r.facts.players) by.set(pf.p, [...(by.get(pf.p) ?? []), pf]);
  const lines: Line[] = [...by.values()].map((pfs) => {
    const last = pfs[pfs.length - 1];
    const sum = (f: (x: PlayerFacts) => number) => pfs.reduce((s, x) => s + f(x), 0);
    return {
      p: last.p, u: last.u, t: last.t, ops: [...new Set(pfs.map((x) => x.op).filter(Boolean))],
      rounds: pfs.length, k: sum((x) => x.k), d: sum((x) => x.d), a: sum((x) => x.a), hs: sum((x) => x.hs),
      kost: sum((x) => +x.kost) / pfs.length, entryK: sum((x) => +x.ek), entryD: sum((x) => +x.ed),
      clutches: sum((x) => +x.cw), plants: sum((x) => +x.pl), rating: rating(asRows(pfs)),
    };
  });
  const lastF = m.rounds[m.rounds.length - 1]?.facts;
  const teams: [Line[], Line[]] = [[], []];
  for (const l of lines.sort((a, b) => b.rating - a.rating)) teams[l.t === 1 ? 1 : 0].push(l);
  const name = (i: number) => lastF?.teams[i]?.name ?? '';
  return {
    teams, names: [name(0), name(1)],
    score: [lastF?.teams[0]?.score ?? 0, lastF?.teams[1]?.score ?? 0],
    over: !!lastF && matchOver(lastF),
  };
}

export type RoundCell = {
  n: number; ot: boolean;
  /** from the chosen team's side: won the round; their side (attack or defence) */
  won: boolean | null; side: 'A' | 'D' | null;
  how: 'elim' | 'plant' | 'defuse' | 'time' | 'other';
  /** the chosen player's round, when they played it */
  me: PlayerFacts | null;
  len: number; site: string;
  f: RoundFacts;
};

const HOW = (how: string, plant: number | null): RoundCell['how'] => {
  const h = how.toLowerCase();
  if (h.includes('defus') || h.includes('disabled')) return 'defuse';
  if (h.includes('bomb') || h.includes('secur')) return plant !== null ? 'plant' : 'other';
  if (h.includes('time')) return 'time';
  if (h.includes('kill') || h.includes('elim')) return 'elim';
  return plant !== null ? 'plant' : 'other';
};

/** The match's rounds in order, from the side of `account` (else the recorder, else team 0). */
export function roundCells(m: MatchEntry, account?: string): RoundCell[] {
  const who = account ?? m.rec;
  return m.rounds.map((r) => {
    const f = r.facts;
    const me = f.players.find((p) => p.p === who) ?? null;
    const team = me?.t ?? f.players.find((p) => p.p === m.rec)?.t ?? 0;
    const side = f.players.find((p) => p.t === team)?.side ?? null;
    return { n: f.n, ot: f.ot, won: f.win < 0 ? null : f.win === team, side, how: HOW(f.how, f.plant), me, len: f.len, site: f.site, f };
  });
}

/** The team index of an account in a match (the recorder's when the account did not play it). */
export function teamOf(m: MatchEntry, account?: string): number {
  for (const r of m.rounds) {
    const p = r.facts.players.find((x) => x.p === (account ?? m.rec));
    if (p) return p.t;
  }
  return 0;
}

export type Result = 'win' | 'loss' | 'draw' | 'unfinished' | 'live';
/** The same quiet time as the watcher's (watcher.ts QUIET_S): a match whose last round file is older is not being
 * played, even when no scan has marked it over yet (the app was closed). */
const LIVE_QUIET_S = 25 * 60;
const recent = (m: MatchEntry) => {
  const newest = Math.max(0, ...m.rounds.map((r) => r.rec?.mtime ?? 0));
  return newest > 0 && Date.now() / 1000 - newest < LIVE_QUIET_S;
};
/** The match's result from the side of `account` (else the recorder): live while the watcher still waits for rounds,
 * unfinished when it ended before a team reached the winning score (a leave, a crash, a remake). */
export function matchResult(m: MatchEntry, account?: string): { result: Result; us: number; them: number } {
  const last = m.rounds[m.rounds.length - 1]?.facts;
  if (!last || last.teams.length !== 2) return { result: m.over ? 'unfinished' : 'live', us: 0, them: 0 };
  const team = teamOf(m, account) === 1 ? 1 : 0;
  const us = last.teams[team].score, them = last.teams[1 - team].score;
  if (/deathmatch/iu.test(last.mode)) return { result: !m.over && recent(m) ? 'live' : last.teams[team].won ? 'win' : 'loss', us, them };
  const result: Result = !matchOver(last) ? (m.over || !recent(m) ? 'unfinished' : 'live') : us > them ? 'win' : us < them ? 'loss' : 'draw';
  return { result, us, them };
}

/** The newest match played on this computer (any account), else the newest of the library. */
export function latestPlayed(matches: MatchEntry[] | undefined): MatchEntry | null {
  let best: MatchEntry | null = null, here: MatchEntry | null = null;
  for (const m of matches ?? []) {
    if (!best || m.time > best.time) best = m;
    if (m.fromThisPC && (!here || m.time > here.time)) here = m;
  }
  return here ?? best;
}

/** Whose match it is: the user when one of their accounts played it, else the person of the recording account, else
 * the user. So a match on a second account shows as that account's, until the user says the account is theirs. */
export function playerOf<P extends { accounts: string[]; me?: boolean }>(people: P[], m: MatchEntry | null | undefined): P | undefined {
  const me = people.find((p) => p.me) ?? people[0];
  if (!m) return me;
  const inMatch = (p: P) => m.rounds.some((r) => r.facts.players.some((x) => p.accounts.includes(x.p)));
  if (me && inMatch(me)) return me;
  return people.find((p) => m.rec && p.accounts.includes(m.rec)) ?? me;
}

const SEEN_KEY = 'r6replay.lastPlayer';
/** The player whose match was opened last (Home, a match page): My focus starts on them. */
export const rememberPlayer = (id: string | undefined) => { if (id) localStorage.setItem(SEEN_KEY, id); };
export const recentPlayer = () => localStorage.getItem(SEEN_KEY);
