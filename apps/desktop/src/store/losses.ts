// How the player's rounds are lost (docs/COACHING.md "How you lose rounds"): each lost round gets the one story that
// decided it, read from who was alive when, the plant and the clock. The same stories of the rounds their opponents lost
// in the same matches are the comparison, so a common way to lose does not look like a fault of this team.
import { memo, type Row } from './coach';
import { PLANT_FACTS, type RoundFacts } from './facts';

export type LossId = 'thrown' | 'postplant' | 'retake' | 'clock' | 'behind' | 'gaveBack' | 'late';
export const LOSS: Record<LossId, { label: string; plain: string; todo: string }> = {
  thrown: { label: 'Two up, and still lost', plain: 'Your team was two or more players ahead at some point.',
    todo: 'When you are two up, stop looking for kills. Pair up, hold together, and make them come to you.' },
  postplant: { label: 'Lost after your plant', plain: 'Your team planted the defuser and the round still went to the defenders.',
    todo: 'After the plant, everyone picks one spot that sees the defuser and stays alive there until the disable starts.' },
  retake: { label: 'Lost after their plant', plain: 'They planted, and your team did not get it back.',
    todo: 'Be back at the site with a minute left, so that the plant has to happen in front of you.' },
  clock: { label: 'Out of time', plain: 'The clock ran out on attack with no plant.',
    todo: 'Be in the room next to the site with a minute and a half left, and commit with a minute left.' },
  behind: { label: 'Behind from the first kill', plain: 'They got the first kill and your team was never level again.',
    todo: 'The first fight decides these. Take it with a drone, a flash or a teammate next to you, or do not take it yet.' },
  gaveBack: { label: 'First kill, then gave it back', plain: 'Your team got the first kill and lost the fights after it.',
    todo: 'After the first kill, do not go looking for the second. Hold where a teammate can trade you, and let them take the risk.' },
  late: { label: 'Got level, then lost the end', plain: 'They got the first kill, your team got level again, and the last fights went their way.',
    todo: 'Late in the round, fight in pairs and one enemy at a time. Watch these from the first death after it was level.' },
};

/** Players alive ahead of the other team (positive: `team` is up) after each death, in order. */
export function manCount(f: RoundFacts, team: number): { t: number; up: number; us: boolean }[] {
  let up = f.players.reduce((s, p) => s + (p.t === team ? 1 : -1), 0);
  return f.players.filter((p) => p.dt !== null).sort((a, b) => a.dt! - b.dt!).map((p) => { up += p.t === team ? -1 : 1; return { t: p.dt!, up, us: p.t === team }; });
}

/** The story of a lost round and the time it turned. Null: the round has no story to tell (someone left, a team kill
 * count that does not add up). */
export function lossOf(f: RoundFacts, team: number, side: 'A' | 'D'): { id: LossId; t: number } | null {
  if (f.win < 0 || f.win === team || f.players.length !== 10 || f.v < PLANT_FACTS) return null;
  const c = manCount(f, team);
  const lead = c.findIndex((x) => x.up >= 2);
  if (lead >= 0) return { id: 'thrown', t: c[lead + 1]?.t ?? c[lead].t };
  if (f.plant !== null) return { id: side === 'A' ? 'postplant' : 'retake', t: f.plant };
  if (side === 'A' && f.how === 'Time') return { id: 'clock', t: 135 };
  if (!c.length) return null;
  const level = c.map((x) => x.up).lastIndexOf(0);
  if (c[0].us && level < 0) return { id: 'behind', t: c[0].t };
  return { id: c[0].us ? 'late' : 'gaveBack', t: c[level + 1]?.t ?? c[c.length - 1].t };
}

export type Loss = {
  id: LossId; n: number; share: number;
  /** the same share of the rounds the opponents lost in the same matches */
  usual: number;
  /** how sure the difference is, in standard errors (positive: more often than the opponents) */
  z: number;
  /** of these rounds, how often the player was the first of the team to die */
  first: number;
  rounds: { row: Row; t: number }[];
};

/** Fewer lost rounds than this say nothing about a habit. */
export const LOSS_MIN = 15;

/** The player's lost rounds by story, the most common first. Empty under LOSS_MIN lost rounds. */
export function losses(rows: Row[]): Loss[] {
  return memo(rows, 'losses', () => {
    const mine = new Map<LossId, { row: Row; t: number }[]>(), theirs = new Map<LossId, number>();
    let n = 0, m = 0;
    for (const row of rows) {
      const { pf, rf } = row;
      if (pf.won) { const x = lossOf(rf, 1 - pf.t, pf.side === 'A' ? 'D' : 'A'); if (x) { m++; theirs.set(x.id, (theirs.get(x.id) ?? 0) + 1); } continue; }
      const x = lossOf(rf, pf.t, pf.side);
      if (!x) continue;
      n++; const l = mine.get(x.id); if (l) l.push({ row, t: x.t }); else mine.set(x.id, [{ row, t: x.t }]);
    }
    if (n < LOSS_MIN) return [];
    return [...mine].map(([id, rounds]): Loss => {
      const share = rounds.length / n, usual = m ? (theirs.get(id) ?? 0) / m : NaN, p = (rounds.length + (theirs.get(id) ?? 0)) / (n + m);
      const first = rounds.filter(({ row: { pf, rf } }) => pf.dt !== null && !rf.players.some((q) => q.t === pf.t && q.dt !== null && q.dt < pf.dt!)).length;
      return { id, n: rounds.length, share, usual, z: m && p > 0 && p < 1 ? (share - usual) / Math.sqrt(p * (1 - p) * (1 / n + 1 / m)) : 0, first: first / rounds.length, rounds };
    }).sort((a, b) => b.n - a.n);
  });
}
