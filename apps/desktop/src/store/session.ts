// The session: the matches played back to back up to the newest one. Two clearly bad matches in a row, by how the
// player played and not by who won, are the moment coaches say to stop queuing.
import { playedAt } from '../i18n';
import { typeGroup, type Row } from './coach';
import { byMatch, findingsOf, rating, type Finding } from './home';
import { matchLesson, type MatchLesson } from './notes';
import type { AreaId } from './focus';

/** Longer than this between two matches' starts, and a new session began. */
const GAP_MS = 2 * 3600_000;
/** After this long the session is over and a break has been taken anyway. */
const FRESH_MS = 90 * 60_000;

/** Matches against other players: custom games and arcade say nothing about form. */
const REAL = new Set(['ranked', 'soloduo', 'unranked', 'quick']);

export type Session = { matches: number; bad: number; rating: number; usual: number; /** those matches together are clearly under the usual */ low: boolean };

/** The session in progress, with how many of its last matches in a row were clearly under the player's usual rating
 * (each by half a spread of their matches, together by 0.8 of one). Null when the newest match is not recent. */
export function session(rows: Row[], now = Date.now()): Session | null {
  const ms = [...byMatch(rows).values()].filter((rs) => rs[0].m.over && rs.length >= 3 && REAL.has(typeGroup(rs[0].m)))
    .map((rs) => ({ t: playedAt(rs[0].m.time), r: rating(rs), end: playedAt(rs[rs.length - 1].rf.time || rs[0].m.time) })).sort((a, b) => b.t - a.t);
  if (!ms.length || now - ms[0].end > FRESH_MS) return null;
  let n = 1;
  while (n < ms.length && ms[n - 1].t - ms[n].t < GAP_MS) n++;
  const before = ms.slice(n, n + 40).map((x) => x.r);
  if (before.length < 8) return null;
  const usual = before.reduce((a, b) => a + b, 0) / before.length;
  const sd = Math.sqrt(before.reduce((a, b) => a + (b - usual) ** 2, 0) / (before.length - 1));
  let bad = 0;
  while (bad < n && ms[bad].r < usual - sd / 2) bad++;
  const last = ms.slice(0, Math.max(1, bad)), mean = last.reduce((a, b) => a + b.r, 0) / last.length;
  return { matches: n, bad, usual, rating: mean, low: mean < usual - Math.max(0.15, 0.8 * sd) };
}
export type SessionReport = {
  /** oldest first */
  matches: { key: string; rows: Row[]; rating: number }[];
  rows: Row[]; rating: number; usual: number | null;
  findings: Finding[]; earlier: number;
  /** the habit that came back in the most rounds of the session */
  lesson: MatchLesson | null;
};

/** The newest session of two matches or more, as one: how it went against the matches before it. Null when the newest
 * match was played on its own. */
export function sessionReport(rows: Row[], focus?: AreaId): SessionReport | null {
  const ms = [...byMatch(rows)].filter(([, rs]) => rs.length >= 3 && REAL.has(typeGroup(rs[0].m)))
    .map(([key, rs]) => ({ key, rows: rs, t: playedAt(rs[0].m.time), rating: rating(rs) })).sort((a, b) => b.t - a.t);
  let n = 1;
  while (n < ms.length && ms[n - 1].t - ms[n].t < GAP_MS) n++;
  if (ms.length < 2 || n < 2) return null;
  const now = ms.slice(0, n), before = ms.slice(n, n + 30), all = now.flatMap((x) => x.rows);
  return {
    matches: now.reverse().map(({ key, rows: rs, rating: r }) => ({ key, rows: rs, rating: r })), rows: all, rating: rating(all),
    usual: before.length >= 5 ? before.reduce((s, x) => s + x.rating, 0) / before.length : null,
    findings: findingsOf(all, before.map((x) => x.rows), n), earlier: before.length, lesson: matchLesson(all, focus),
  };
}
/** Time for a break. */
export const tilted = (s: Session | null) => !!s && s.bad >= 2 && s.low;
