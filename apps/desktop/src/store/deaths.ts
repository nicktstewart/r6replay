// The death review (docs/COACHING.md): what a coach would pause on in each of a player's deaths, from the round's
// facts (facts.ts DeathFact) and line of sight (DeathSight, desktop with the 3D maps). Each reason has a weight: how
// often it goes with losing the fight in this data and how much of it is the player's own choice. The heaviest one or
// two are what went wrong; deaths are ranked by the sum, so the most avoidable come first.
import { HABIT_FACTS, REFRAG_MIN, type DeathFact } from './facts';
import { memo, type Row } from './coach';
import { duels } from './gunfights';
import type { Moment } from './focus';

export type ReasonId = 'sprint' | 'heard' | 'away' | 'exposed' | 'refrag' | 'repeek' | 'needless' | 'ahead' | 'reload' | 'chase' | 'low' | 'open' | 'alone' | 'left' | 'spotted' | 'bomb' | 'drone';
export type Reason = {
  id: ReasonId; weight: number;
  /** what happened, with its numbers filled in by `values`; `fix`: what to do instead */
  what: string; values?: Record<string, string | number>; fix: string;
};
export type Death = { row: Row; d: DeathFact; reasons: Reason[]; score: number };

/** Both died at once: nobody was left to trade, and nothing could be done after the kill. */
const mutual = (d: DeathFact) => d.sk !== null && d.sk < 0.5;

/** Could hear the killer coming for 1.5 s or more, and looked elsewhere. */
const unheard = (d: DeathFact) => (d.hr ?? 0) >= 1.5 && (d.ha ?? 0) > 45;

/** Every reason: its short name (for "How you die"), and the test. */
export const REASONS: { id: ReasonId; label: string; sight?: boolean; /** the deaths it can apply to (all when absent) */ of?: (d: DeathFact) => boolean; test: (d: DeathFact, row: Row) => Omit<Reason, 'id'> | null }[] = [
  { id: 'sprint', label: 'Sprinting into the fight', test: (d) => (d.spr ? { weight: 3, what: 'You were sprinting when they shot you.', fix: 'Walk with your gun up from the last corner before a possible enemy.' } : null) },
  { id: 'exposed', label: 'Seen by two or more', sight: true, test: (d) => (d.sg && d.sg.ex >= 2 ? { weight: 2.5, what: '{n} enemies could see you.', values: { n: d.sg.ex }, fix: 'Use cover to cut the angles down to one before you fight.' } : null) },
  { id: 'needless', label: 'Pushing when they had to come', sight: true, test: (d) => (d.man >= 1 && d.clk && d.spd >= 1.5 && d.sg && !d.sg.km ? { weight: 2.5, what: 'Your team was ahead with time on your side, and you walked into an enemy holding still.', fix: 'Hold an angle a teammate can also see, and make them come to you.' } : null) },
  { id: 'refrag', label: 'Killed right after your own kill', test: (d) => (d.sk !== null && d.sk >= REFRAG_MIN && d.sk <= 5 && d.skm !== null && d.skm <= 2 ? { weight: 2.5, what: 'You died {s} s after your own kill, still in the same spot.', values: { s: d.sk.toFixed(1) }, fix: 'Move as soon as you get a kill: someone is coming to trade it.' } : null) },
  { id: 'spotted', label: 'Staying after you were spotted', of: (d) => !!d.spt, test: (d) => (d.spt && d.spt[0] >= 5 && d.spt[1] < 3 ? { weight: 2, what: 'They had marked you {s} s earlier and you were still there.', values: { s: Math.round(d.spt[0]) }, fix: 'Marked means move: the next room, or at least the other side of this one.' } : null) },
  { id: 'heard', label: 'Not turning to footsteps', of: (d) => d.hr !== undefined, test: (d) => (unheard(d) ? { weight: 3, what: 'Their footsteps were close for {s} s, but you were looking {a}° away from them.', values: { s: Math.round(d.hr!), a: d.ha! }, fix: 'When you hear steps, stop and turn your crosshair to where they will appear.' } : null) },
  { id: 'away', label: 'Looking the wrong way', sight: true, test: (d) => (d.sg && d.sg.lk > 45 && !unheard(d) ? { weight: 2, what: 'They came from {a}° away from where you were looking.', values: { a: Math.round(d.sg.lk) }, fix: 'Check or close the angles behind you before you settle on one.' } : null) },
  { id: 'repeek', label: 'Same peek twice', sight: true, test: (d) => (d.sg?.rp ? { weight: 2, what: 'You peeked them again from the same spot and height.', fix: 'Change your height or your angle before a second peek.' } : null) },
  { id: 'reload', label: 'Reloading', test: (d) => (d.rl ? { weight: 2, what: 'You were reloading.', fix: 'Reload behind cover, or switch to your secondary.' } : null) },
  { id: 'chase', label: 'Chasing a hurt enemy', test: (d) => (d.ch ? { weight: 2, what: 'You were chasing an enemy you had hurt.', fix: 'Let them go: hold the angle they left through, or call it for a teammate.' } : null) },
  { id: 'ahead', label: 'Dying while well ahead', test: (d) => (d.man >= 2 && !mutual(d) ? { weight: 1.5, what: 'Your team was {n} players ahead.', values: { n: d.man }, fix: 'When you are this far ahead, stay with a teammate and refuse 1v1s.' } : null) },
  { id: 'low', label: 'Crosshair too low', sight: true, test: (d) => (d.sg && d.sg.s !== null && d.sg.lk <= 30 && d.sg.v <= -6 ? { weight: 1.5, what: 'Your crosshair was {a}° below their head when they came into sight.', values: { a: Math.round(-d.sg.v) }, fix: 'Keep the crosshair at head height, about the second bar of a barricade.' } : null) },
  { id: 'open', label: 'Standing still in the open', sight: true, test: (d) => (d.sg && d.sg.hd && d.sg.km && d.sg.vis === 3 && d.sg.lk > 20 ? { weight: 1.5, what: 'You stood still in full view while they moved.', fix: 'Hold from behind cover, or be the one who swings.' } : null) },
  { id: 'bomb', label: 'Losing the defuser far from the team', of: (d) => d.bomb !== undefined, test: (d) => (d.bomb !== undefined && d.bomb >= 15 ? { weight: 1.4, what: 'You had the defuser, and your nearest teammate was {m} m away.', values: { m: Math.round(d.bomb) }, fix: 'Walk with the group while you carry it, or drop it for someone before you go off alone.' } : null) },
  { id: 'alone', label: 'No one could trade you', sight: true, test: (d, { pf }) => (d.sg?.mt === 'x' && !pf.tr && !mutual(d) ? { weight: 1, what: 'No teammate was in position to trade you.', fix: 'Take fights where a teammate can swing right after you.' } : null) },
  { id: 'drone', label: 'A drone left unused', of: (d) => d.dl !== undefined, test: (d) => (d.dl ? { weight: 0.7, what: d.dl === 1 ? 'You still had a drone you had not used.' : 'You still had both drones.', fix: 'Send it before the first fight you are unsure about.' } : null) },
  { id: 'left', label: 'Gadgets left unused', of: (d) => d.car > 0, test: (d, { pf }) => (d.left.length && pf.dt! >= 15 ? { weight: 0.8, what: 'You still had {n} × {g}.', values: { n: d.left.length, g: d.left[0] }, fix: 'Use one before the fight, not after the next one.' } : null) },
];

/** Advice has to have been possible: a reason needs the time it takes to react and act, and is left out otherwise. */
export function reasonsOf(d: DeathFact, row: Row): Reason[] {
  return REASONS.flatMap((r) => { const x = r.test(d, row); return x ? [{ id: r.id, ...x }] : []; }).sort((a, b) => b.weight - a.weight);
}

/** The rows' deaths to an enemy, most avoidable first. */
export function deathReview(rows: Row[]): Death[] {
  return memo(rows, 'deaths', () => rows.filter((r) => r.pf.dth).map((row) => {
    const d = row.pf.dth!, reasons = reasonsOf(d, row);
    return { row, d, reasons, score: reasons.reduce((s, r) => s + r.weight, 0) };
  }).sort((a, b) => b.score - a.score || (a.row.rf.n - b.row.rf.n)));
}

/** Whether these rows have the facts the review needs (rounds stored by an older version get them in the background). */
export const reviewable = (rows: Row[]) => rows.some((r) => r.rf.v >= HABIT_FACTS);

/** How the player dies: the share of their deaths with each reason, against the lobby, largest gap first. */
export type Cause = { id: ReasonId; label: string; n: number; of: number; share: number; lobby: number; z: number; latest: Death[] };
export function causes(me: Row[], lobby: Row[]): Cause[] {
  const mine = deathReview(me), theirs = deathReview(lobby);
  return REASONS.map((r): Cause => {
    const has = (x: Death) => x.reasons.some((q) => q.id === r.id), fits = (x: Death) => r.of ? r.of(x.d) : !r.sight || (r.id === 'alone' ? !!x.d.sg && x.d.sg.mt !== '-' : !!x.d.sg);
    const a = mine.filter(fits), b = theirs.filter(fits), hit = a.filter(has);
    const share = a.length ? hit.length / a.length : NaN, base = b.length ? b.filter(has).length / b.length : NaN;
    const sd = Math.sqrt(Math.max(0, base * (1 - base)));
    return { id: r.id, label: r.label, n: hit.length, of: a.length, share, lobby: base, z: sd > 0 && a.length ? (share - base) / (sd / Math.sqrt(a.length)) : 0,
      latest: [...hit].sort((x, y) => y.row.m.time.localeCompare(x.row.m.time) || y.row.rf.n - x.row.rf.n).slice(0, 3) };
  }).filter((c) => c.of >= 10 && Number.isFinite(c.share));
}

/** Shots worth repeating: fired before the enemy was in sight, or through a wall, and they hit (killed or not). */
export function goodShots(rows: Row[]): Moment[] {
  return duels(rows).filter((d) => (d.op?.k === 'p' || d.op?.k === 'w') && d.h > 0).map((d) => ({
    row: d.row, t: d.t,
    what: d.op!.k === 'p' ? (d.r === 'w' ? 'You pre-fired them and got the kill' : 'You pre-fired them and hit before they could see you')
      : d.r === 'w' ? 'You killed them before you could see them' : 'You tagged them without seeing them',
  }));
}
