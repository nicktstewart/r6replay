// The coach's notes on a match (docs/COACHING.md, "Round notes" and "The lesson"): for each round, the moments worth a
// look besides the death, good ones too, each with what happened, what to do instead and its time; and over the match,
// the one thing that came back most, as a lesson to take into the next one.
import { memo, type Row } from './coach';
import { deathReview, goodShots, type ReasonId } from './deaths';
import { engaged } from './gunfights';
import { AREA, type AreaId, type Measure } from './focus';
import { LESSONS } from './lessons';

export type NoteId = 'risky' | 'stayed' | 'notGone' | 'still' | 'noTrade' | 'flash' | 'trap' | 'passive' | 'plantFar' | 'blind'
  | 'trade' | 'droneKill' | 'flashKill' | 'trapKill' | 'planter' | 'shot' | 'ears' | 'quiet' | 'afterDeath';
/** `good` worth repeating, `fix` to do differently, `risk` it worked, but the choice was poor */
export type Note = {
  id: NoteId; row: Row; t: number; tone: 'good' | 'fix' | 'risk'; weight: number;
  what: string; values?: Record<string, string | number>; fix?: string;
};

function notesOf(row: Row): Note[] {
  const { pf } = row, out: Note[] = [];
  const add = (id: NoteId, t: number, tone: Note['tone'], weight: number, what: string, fix?: string, values?: Note['values']) => out.push({ id, row, t, tone, weight, what, fix, values });
  const wonAfter = (t: number, s: number) => (pf.du ?? []).some((d) => d.r === 'w' && d.t >= t && d.t <= t + s);
  for (const [kind, t, v] of pf.ev ?? []) {
    const dead = pf.dt !== null && pf.dt - t <= 30 && pf.dth ? Math.round(pf.dt - t) : null;
    if (kind === 'sp' && v < 3) {
      if (dead) add('stayed', t, 'fix', 2.2, 'They marked you, you stayed where you were, and {s} s later you were dead.', 'Marked means move: the next room, or at least the other side of this one.', { s: dead });
      else add('stayed', t, 'fix', 1, 'They marked you and you stayed where you were.', 'Marked means move: the next room, or at least the other side of this one.');
    } else if (kind === 'dl' && v === 0) add('notGone', t, 'fix', 0.9, 'You droned ahead and then did not go there.', 'Drone the next room only, put it away, and walk in behind it while it is fresh.');
    else if (kind === 'dl' && wonAfter(t, 25)) add('droneKill', t, 'good', 1.5, 'You droned, went in behind it and won the fight.');
    else if (kind === 'id' && v >= 15) add('still', t, 'fix', v >= 25 ? 1.4 : 1, 'You stood still for {s} s with no enemy near and no camera up.', 'Put a drone in, use a gadget or take the next room. Holding a flank for the team is the exception.', { s: Math.round(v) });
    else if (kind === 'tr') add('trade', t, 'good', 1.6, 'You traded your teammate.');
    else if (kind === 'fl' && v === 0) add('flash', t, 'fix', 1.2, 'Your flash went off next to an enemy and you did not go in.', 'Stand at the door before you throw, and move when it goes off.');
    else if (kind === 'fl' && v === 2) add('flashKill', t, 'good', 1.8, 'You flashed them and got the kill.');
    else if (kind === 'tp' && v === 0) add('trap', t, 'fix', 1, 'An enemy set off your trap and you did nothing with it.', 'Swing or pre-fire that spot at once, or tell the teammate who is closest.');
    else if (kind === 'tp' && v === 2) add('trapKill', t, 'good', 1.6, 'Your trap went off and you got the kill.');
    else if (kind === 'pa' && v === 0) add('plantFar', t, 'fix', 0.8, 'They began to plant and you were not near it.', 'From a minute left, be where you can see or reach the likely plant.');
    else if (kind === 'pa' && v === 2) add('planter', t, 'good', 2.2, 'You killed the planter.');
    else if (kind === 'qs' && v === 0) add('quiet', t, 'fix', 0.7, 'A teammate died on the other side, no one was near you, and you stayed.', 'Fall back to the site, or go to a teammate near the fight. A quiet side is only worth holding until they show where they are.');
    else if (kind === 'pv') add('passive', t, 'fix', 1.6, 'From here your team was behind with the clock against it, and you took no fight.', 'Pick the enemy who is alone and go while there is still time.');
  }
  for (const t of pf.hs3?.ms ?? []) add('noTrade', t, 'fix', 1.7, 'A teammate died where you could have traded them, and you did not fight.', 'Swing within two seconds: the killer is hurt, reloading or looking at your teammate.');
  if (pf.hs3?.ed === 0 && pf.hs3.et !== undefined && pf.dt !== null && pf.dt - pf.hs3.et <= 15 && pf.dt >= pf.hs3.et) {
    add('blind', pf.hs3.et, 'fix', 1.6, 'You went in with no drone near the entry and died {s} s later.', 'Park the prep drone at your way in, and look through it right before you enter.', { s: Math.max(1, Math.round(pf.dt - pf.hs3.et)) });
  }
  const ad = pf.hb?.ad;
  if (ad && pf.dt !== null && ad[0] >= 20 && ad[1] < 3) add('afterDeath', pf.dt, 'fix', 0.7, 'After you died you watched teammates for {s} s and hardly looked through a camera or drone.', 'Your teammate already sees their own screen. Find the enemies they cannot see, and call them.', { s: Math.round(ad[2]) });
  // decisions, not results: fights that were won and should not have been taken that way
  for (const d of pf.du ?? []) {
    if (d.r !== 'w' || !engaged(d)) continue;
    if ((d.hr ?? 0) >= 1.5 && d.ha! <= 30) add('ears', d.t, 'good', 1.3, 'You could hear them coming, were already facing them, and won.');
    if (d.sg && d.sg.ex >= 2) add('risky', d.t, 'risk', 0.8, 'You won this one with {n} enemies able to see you.', 'Next time cut it down to one first: in ranked rounds 43% of these are won, and 51% of the others.', { n: d.sg.ex });
    else if (d.spr) add('risky', d.t, 'risk', 0.8, 'You won this one after sprinting into it.', 'Fights that start in a sprint are won about 1 time in 4. Walk the last corner.');
  }
  for (const g of goodShots([row])) if (g.t !== null) add('shot', g.t, 'good', 1.2, g.what);
  return out.filter((n) => n.t >= 0).sort((a, b) => a.t - b.t);
}

export type RoundNotes = { row: Row; notes: Note[] };
/** A match's rounds with something to say, in order: up to two things to fix and two worth repeating in each. */
export function roundNotes(rows: Row[]): RoundNotes[] {
  return memo(rows, 'notes', () => [...rows].sort((a, b) => a.rf.n - b.rf.n).map((row) => {
    const all = notesOf(row), seen = new Set<string>(), top = (good: boolean) => all.filter((n) => (n.tone === 'good') === good)
      .sort((a, b) => b.weight - a.weight).filter((n) => !seen.has(n.id) && seen.add(n.id)).slice(0, 2);
    return { row, notes: [...top(false), ...top(true)].sort((a, b) => a.t - b.t) };
  }).filter((r) => r.notes.length));
}

// ------------------------------------------------------------------ the lesson of a match

/** What a match can teach: the reasons of its deaths and its notes, joined when they are the same habit. */
export type LessonId = ReasonId | 'quiet' | 'still' | 'notGone' | 'noTrade' | 'act' | 'trap' | 'passive' | 'blind';
/** Its title as an instruction, the measure whose words it uses, and the area to work on it in. `usual`: how much it
 * takes to stand out, as nearly every match has some of the common ones. */
const HABITS: Record<LessonId, { title: string; area: AreaId; measure: string; usual?: number; /** when the area's own does not fit */ why?: string }> = {
  sprint: { title: 'Walk the last corner', area: 'angles', measure: 'sprintFight' },
  exposed: { title: 'Fight where only one of them can see you', area: 'angles', measure: 'exposed' },
  needless: { title: 'Ahead? Let them come to you', area: 'fights', measure: 'needless' },
  refrag: { title: 'Move after every kill', area: 'after', measure: 'refrag' },
  heard: { title: 'Turn to the footsteps', area: 'info', measure: 'heardFace', why: 'You had the warning. Players who were facing the steps when the fight began won 57% of them; those who were not, 15%.' },
  away: { title: 'Close the angle behind you first', area: 'angles', measure: 'lookThere', why: 'An enemy you are not looking at gets the first shots for free. Turning, finding them and aiming takes longer than they need.' },
  spotted: { title: 'Move when they mark you', area: 'predict', measure: 'spotted' },
  repeek: { title: 'Never the same peek twice', area: 'angles', measure: 'sameAngle' },
  reload: { title: 'Move first, reload later', area: 'after', measure: 'diedReloading' },
  chase: { title: 'Let the hurt one go', area: 'after', measure: 'chase' },
  ahead: { title: 'Two up: stay with a teammate', area: 'fights', measure: 'advantage' },
  low: { title: 'Crosshair at head height, always', area: 'gunfights', measure: 'height' },
  open: { title: 'Hold from behind cover', area: 'angles', measure: 'stillSwung' },
  bomb: { title: 'Keep the defuser with the group', area: 'attack', measure: 'carrier' },
  alone: { title: 'Fight where a teammate can trade you', area: 'trading', measure: 'tradeable', usual: 0.6 },
  left: { title: 'Use your gadgets before the fight', area: 'utility', measure: 'unused', usual: 0.8 },
  drone: { title: 'Send your second drone', area: 'info', measure: 'droneLeft', usual: 0.7 },
  still: { title: 'Do something with the time', area: 'fights', measure: 'idle', usual: 0.5 },
  notGone: { title: 'Go where your drone looked', area: 'info', measure: 'droneAct' },
  noTrade: { title: 'Swing when a teammate drops', area: 'trading', measure: 'tradeTry' },
  act: { title: 'Go in right behind your gadget', area: 'utility', measure: 'flashAct' },
  trap: { title: 'Play off your trap', area: 'utility', measure: 'trapAct' },
  quiet: { title: 'Leave a quiet side in time', area: 'roaming', measure: 'quietSide' },
  passive: { title: 'Behind and out of time: go', area: 'fights', measure: 'passive' },
  blind: { title: 'Look before you go in', area: 'info', measure: 'entryDrone' },
};
const FROM_NOTE: Partial<Record<NoteId, LessonId>> = { stayed: 'spotted', notGone: 'notGone', still: 'still', noTrade: 'noTrade', flash: 'act', trap: 'trap', passive: 'passive', blind: 'blind', quiet: 'quiet' };

export type MatchLesson = {
  id: LessonId; title: string; why: string; area: AreaId; measure: Measure; rounds: number;
  /** each round's moment, in order */
  at: { row: Row; t: number; what: string; values?: Record<string, string | number> }[];
};

/** The one thing to take from these rounds: what came back in the most rounds, weighted by how much it costs, with
 * the player's own focus first when it is close. Null when nothing came back and nothing was serious. */
export function matchLesson(rows: Row[], focus?: AreaId): MatchLesson | null {
  type At = MatchLesson['at'][number] & { w: number };
  const by = new Map<LessonId, At[]>();
  const put = (id: LessonId, x: At) => { const l = by.get(id) ?? []; const same = l.findIndex((q) => q.row === x.row); if (same < 0) l.push(x); else if (x.w > l[same].w) l[same] = x; by.set(id, l); };
  for (const d of deathReview(rows)) for (const r of d.reasons) if (d.row.pf.dt !== null) put(r.id, { row: d.row, t: d.row.pf.dt, what: r.what, values: r.values, w: r.weight });
  for (const row of rows) for (const n of notesOf(row)) { const id = FROM_NOTE[n.id]; if (id && n.tone === 'fix') put(id, { row, t: n.t, what: n.what, values: n.values, w: n.weight }); }
  let best: { id: LessonId; l: At[]; score: number } | null = null;
  for (const [id, l] of by) {
    const h = HABITS[id], sum = l.reduce((s, x) => s + x.w, 0);
    // coming back is what makes it a habit: a second round counts more than a second reason
    const score = sum * (1 + 0.25 * (l.length - 1)) * (h.usual ?? 1) * (h.area === focus ? 1.3 : 1);
    if (!best || score > best.score) best = { id, l, score };
  }
  if (!best || best.score < 2) return null;
  const h = HABITS[best.id], measure = AREA.get(h.area)!.measures.find((m) => m.id === h.measure)!;
  return { id: best.id, title: h.title, why: h.why ?? LESSONS[h.area].why, area: h.area, measure, rounds: best.l.length, at: best.l.sort((a, b) => a.row.rf.n - b.row.rf.n || a.t - b.t).map(({ row, t, what, values }) => ({ row, t, what, values })) };
}
