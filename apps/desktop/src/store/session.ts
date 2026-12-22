// The session: the matches played back to back up to the newest one. Two clearly bad matches in a row, by how the
// player played and not by who won, are the moment coaches say to stop queuing.
import { playedAt } from '../i18n';
import { typeGroup, type Row } from './coach';
import { byMatch, rating } from './home';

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
/** Time for a break. */
export const tilted = (s: Session | null) => !!s && s.bad >= 2 && s.low;
