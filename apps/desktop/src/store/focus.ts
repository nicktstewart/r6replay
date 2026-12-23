// Focus areas (docs/COACHING.md "The focus loop"): the coaching measures the app already has (coach.ts METRICS,
// the rules' checks, gunfights.ts) grouped into the areas a coach works on. The player sees every area ranked by how
// far behind the lobby they are, picks one as their focus, and the app follows that area match by match against
// where they started.
//
// Self-contained apart from the stores it reads, like coach.ts.
import { playedAt, t } from '../i18n';
import { idOf, memo, METRIC, stat, zScore, type Row } from './coach';
import { PLANT_FACTS, type CoachEvent } from './facts';
import { duels, engaged, GUN_METRIC, gunStat, type Duel } from './gunfights';
import { CUES, TEACH } from './lessons';
import { isOwn, OWN_FIX } from './ownview';
import { halfOf, rawAim, steadiness, steadyZ, unproven } from './steady';

export type AreaId = 'angles' | 'trading' | 'fights' | 'gunfights' | 'info' | 'utility' | 'roaming' | 'attack' | 'clutch' | 'after' | 'predict' | 'impact';

/** The player's rank, roughly: the replay does not say it, so the player does. */
export type Tier = 'low' | 'mid' | 'high';
export const TIERS: [Tier, string][] = [['low', 'Gold and lower'], ['mid', 'Platinum and Emerald'], ['high', 'Diamond and up']];

/** One number of an area, on any rows: the value, how many rounds or fights it rests on, and the moments that show
 * the problem. */
export type MeasureValue = { v: number; n: number };
export type Measure = {
  id: string; label: string; plain: string;
  better: 'high' | 'low';
  unit: '%' | '/rd' | '°' | '' | 's' | 'm';
  /** fights (duels), rounds, or the times something came up: what n counts */
  per: 'fight' | 'round' | 'time';
  minN: number;
  /** a share of things that can be counted: "2 of 3" says more about one match than "67%" */
  counts?: boolean;
  of: (rows: Row[]) => MeasureValue;
  /** the player against the lobby (and pros): value, baseline, z (positive: better) */
  compare: (me: Row[], lobby: Row[], pros: Row[]) => { me: MeasureValue; lobby: number; pros: number; good: number };
  /** moments to watch: a round (and the time in it) where the problem showed */
  moments: (rows: Row[]) => Moment[];
  /** how to improve this one number, when it needs its own words, and a practice routine */
  advice?: string; drill?: string;
  /** something to know about the player's own rounds that is neither good nor bad */
  /** shown, but neither good nor bad: it never ranks an area or lists moments */
  context?: boolean;
  note?: (rows: Row[]) => { text: string; values: Record<string, string | number> } | null;
};
export type Moment = { row: Row; t: number | null; what: string };

export type Area = {
  id: AreaId; label: string; plain: string;
  /** how much the area decides rounds, from the coaching sources and the prototype numbers (docs/COACHING.md) */
  weight: number;
  /** one thing to do in the next matches, and a practice note */
  todo: string; practice: string;
  /** the todo in a few words, to read just before queuing */
  cue: string;
  /** how much more or less the area matters below Platinum and from Diamond up (Platinum and Emerald: 1) */
  tier?: { low: number; high: number };
  measures: Measure[];
};

const pct = (n: number, d: number) => (d ? n / d : NaN);
const newest = (a: Row, b: Row) => b.m.time.localeCompare(a.m.time) || b.rf.n - a.rf.n;

/** A measure from coach.ts METRICS (per round). */
function metric(id: string, label: string, plain: string, minN = 20, bad?: (r: Row) => boolean, what = ''): Measure {
  const m = METRIC.get(id)!;
  const of = (rows: Row[]) => { const s = stat(rows, m); return { v: s.value, n: s.n }; };
  return {
    id, label, plain, better: m.better === 'low' ? 'low' : 'high', unit: m.unit, per: 'round', minN, of,
    compare: (me, lobby, pros) => {
      const a = stat(me, m), b = stat(lobby, m), p = stat(pros, m), z = zScore(a, b);
      return { me: { v: a.value, n: a.n }, lobby: b.value, pros: p.n ? p.value : NaN, good: m.better === 'low' ? -z : z };
    },
    moments: (rows) => (bad ? rows.filter((r) => (!m.side || r.pf.side === m.side) && bad(r)).sort(newest).map((row) => ({ row, t: row.pf.dt, what })) : []),
  };
}

/** A per-round rate: of the rounds `of` keeps, the share where `hit` holds. */
function rate(id: string, label: string, plain: string, better: 'high' | 'low', of: (r: Row) => boolean, hit: (r: Row) => boolean,
  minN = 15, what = ''): Measure {
  const val = (rows: Row[]) => memo(rows, `rate:${id}`, () => { let n = 0, k = 0; for (const r of rows) if (of(r)) { n++; if (hit(r)) k++; } return { v: pct(k, n), n }; });
  return {
    id, label, plain, better, unit: '%', per: 'round', minN, of: val, counts: true,
    compare: (me, lobby, pros) => {
      const a = val(me), b = val(lobby), p = val(pros);
      const sd = Math.sqrt(Math.max(0, b.v * (1 - b.v)));
      const z = a.n && sd > 0 && Number.isFinite(b.v) ? (a.v - b.v) / (sd / Math.sqrt(a.n)) : 0;
      return { me: a, lobby: b.v, pros: p.n ? p.v : NaN, good: better === 'low' ? -z : z };
    },
    moments: (rows) => rows.filter((r) => of(r) && (better === 'low' ? hit(r) : !hit(r))).sort(newest).map((row) => ({ row, t: row.pf.dt, what })),
  };
}

/** A share of a total over the rounds: events (of the teammates who died, those you could trade) or seconds (of the
 * time on the move, the part with no cover). Compared by how much single rounds differ from the lobby's share. */
function ratio(id: string, label: string, plain: string, better: 'high' | 'low', num: (r: Row) => number | null | undefined, den: (r: Row) => number | null | undefined,
  minN: number, what = '', bad?: (r: Row) => boolean, seconds = false): Measure {
  type S = { v: number; n: number; rounds: number; sq: number };
  const st = (rows: Row[]) => memo(rows, `ratio:${id}`, (): S => {
    let a = 0, b = 0, rounds = 0; const ps: [number, number][] = [];
    for (const r of rows) { const x = num(r), y = den(r); if (x == null || !y) continue; a += x; b += y; rounds++; ps.push([x, y]); }
    const v = pct(a, b);
    return { v, n: seconds ? rounds : b, rounds, sq: rounds ? ps.reduce((s, [x, y]) => s + (x - v * y) ** 2, 0) / rounds : 0 };
  });
  const of = (rows: Row[]) => { const s = st(rows); return { v: s.v, n: s.n }; };
  return {
    id, label, plain, better, unit: '%', per: 'round', minN, of,
    compare: (me, lobby, pros) => {
      const a = st(me), b = st(lobby), p = st(pros);
      const total = me.reduce((s, r) => s + (num(r) == null ? 0 : den(r) ?? 0), 0);
      const z = a.rounds && b.sq > 0 && Number.isFinite(b.v) ? ((a.v - b.v) * total) / Math.sqrt(b.sq * a.rounds) : 0;
      return { me: of(me), lobby: b.v, pros: p.n ? p.v : NaN, good: better === 'low' ? -z : z };
    },
    moments: (rows) => (bad ? rows.filter((r) => num(r) != null && den(r) && bad(r)).sort(newest).map((row) => ({ row, t: row.pf.dt, what })) : []),
  };
}

/** A measure from gunfights.ts (per fight), compared like the Gunfights card: lobby by weapon class, pros by gun. */
function gun(id: string, label?: string, plain?: string, what = ''): Measure {
  const m = GUN_METRIC.get(id)!;
  const cache = new WeakMap<Row[], Duel[]>();
  const ds = (rows: Row[]) => { let d = cache.get(rows); if (!d) { d = duels(rows); cache.set(rows, d); } return d; };
  const of = (rows: Row[]) => { const g = gunStat(ds(rows), [], [], m); return { v: g.shown, n: g.duels }; };
  return {
    id, label: label ?? m.label, plain: plain ?? m.plain, better: m.better === 'low' ? 'low' : 'high',
    advice: m.advice, drill: m.drill,
    unit: m.unit === '°' ? '°' : m.unit === '%' ? '%' : m.unit === 's' ? 's' : '', per: 'fight', minN: 20, of,
    compare: (me, lobby, pros) => {
      const g = gunStat(ds(me), ds(lobby), ds(pros), m);
      return { me: { v: g.shown, n: g.duels }, lobby: g.lobby, pros: g.pros, good: m.better === 'low' ? -g.z : g.z };
    },
    moments: (rows) => (m.bad ? ds(rows).filter((d) => (m.all || engaged(d)) && m.bad!(d))
      .sort((a, b) => newest(a.row, b.row) || b.t - a.t).map((d) => ({ row: d.row, t: d.t, what: what || m.label })) : []),
  };
}

/**
 * A per-fight rate from line of sight (DuelFact.sg: the map's 3D level, desktop only): of the decided fights `of`
 * keeps, the share where `hit` holds. Rounds without sight facts (no level built for the map) do not count.
 */
function sightRate(id: string, label: string, plain: string, better: 'high' | 'low', of: (d: Duel) => boolean, hit: (d: Duel) => boolean,
  minN = 20, what = ''): Measure {
  const cache = new WeakMap<Row[], Duel[]>();
  const ds = (rows: Row[]) => {
    let d = cache.get(rows);
    if (!d) { d = duels(rows).filter((x) => x.sg && (x.r === 'w' || x.r === 'l') && of(x)); cache.set(rows, d); }
    return d;
  };
  const val = (rows: Row[]) => memo(rows, `sight:${id}`, () => { const d = ds(rows); return { v: pct(d.filter(hit).length, d.length), n: d.length }; });
  return {
    id, label, plain, better, unit: '%', per: 'fight', minN, of: val, counts: true,
    compare: (me, lobby, pros) => {
      const a = val(me), b = val(lobby), p = val(pros);
      const sd = Math.sqrt(Math.max(0, b.v * (1 - b.v)));
      const z = a.n && sd > 0 && Number.isFinite(b.v) ? (a.v - b.v) / (sd / Math.sqrt(a.n)) : 0;
      return { me: a, lobby: b.v, pros: p.n ? p.v : NaN, good: better === 'low' ? -z : z };
    },
    moments: (rows) => ds(rows).filter((d) => (better === 'low' ? hit(d) : !hit(d)) && d.r === 'l')
      .sort((a, b) => newest(a.row, b.row) || b.t - a.t).map((d) => ({ row: d.row, t: d.t, what })),
  };
}

/** A per-round mean, compared by the spread of rounds. */
function mean(id: string, label: string, plain: string, better: 'high' | 'low', unit: Measure['unit'], of: (r: Row) => boolean,
  value: (r: Row) => number, minN = 12, bad?: (r: Row) => boolean, what = ''): Measure {
  const vals = (rows: Row[]) => rows.filter(of).map(value).filter(Number.isFinite);
  const st = (rows: Row[]) => memo(rows, `mean:${id}`, () => {
    const v = vals(rows), n = v.length, mean = n ? v.reduce((a, b) => a + b, 0) / n : NaN;
    const sd = n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : NaN;
    return { v: mean, n, sd };
  });
  return {
    id, label, plain, better, unit, per: 'round', minN, of: (rows) => { const s = st(rows); return { v: s.v, n: s.n }; },
    compare: (me, lobby, pros) => {
      const a = st(me), b = st(lobby), p = st(pros);
      const z = a.n && b.sd > 0 ? (a.v - b.v) / (b.sd / Math.sqrt(a.n)) : 0;
      return { me: { v: a.v, n: a.n }, lobby: b.v, pros: p.n ? p.v : NaN, good: better === 'low' ? -z : z };
    },
    moments: (rows) => (bad ? rows.filter((r) => of(r) && bad(r)).sort(newest).map((row) => ({ row, t: row.pf.dt, what })) : []),
  };
}

/** A measure over the events of the rounds (facts.ts CoachEvent): of the player's events of a kind, the share where
 * `hit` holds. Its moments open at the event itself, not at the player's death. */
function events(id: string, label: string, plain: string, better: 'high' | 'low', kind: CoachEvent[0], hit: (v: number) => boolean, minN: number, what: string): Measure {
  const of = (rows: Row[]) => rows.flatMap((row) => (row.pf.ev ?? []).filter((e) => e[0] === kind).map((e) => ({ row, t: e[1], hit: hit(e[2]) })));
  const val = (rows: Row[]) => memo(rows, `events:${id}`, () => { const x = of(rows); return { v: pct(x.filter((e) => e.hit).length, x.length), n: x.length }; });
  return {
    id, label, plain, better, unit: '%', per: 'time', minN, of: val, counts: true,
    compare: (me, lobby, pros) => {
      const a = val(me), b = val(lobby), p = val(pros), sd = Math.sqrt(Math.max(0, b.v * (1 - b.v)));
      const z = a.n && sd > 0 && Number.isFinite(b.v) ? (a.v - b.v) / (sd / Math.sqrt(a.n)) : 0;
      return { me: a, lobby: b.v, pros: p.n ? p.v : NaN, good: better === 'low' ? -z : z };
    },
    moments: (rows) => of(rows).filter((e) => e.hit === (better === 'low')).sort((a, b) => newest(a.row, b.row) || a.t - b.t).map(({ row, t }) => ({ row, t, what })),
  };
}
/** The same measure with its moments at their own time: `times` gives the ones of a round (empty: none). */
const timed = (m: Measure, what: string, times: (r: Row) => number[]): Measure => ({
  ...m, moments: (rows) => [...rows].sort(newest).flatMap((row) => times(row).map((t) => ({ row, t, what }))),
});
const eventsAt = (r: Row, kind: CoachEvent[0], hit: (v: number) => boolean) => (r.pf.ev ?? []).filter((e) => e[0] === kind && hit(e[2])).map((e) => e[1]);

const died = (r: Row) => r.pf.d === 1;
const atk = (r: Row) => r.pf.side === 'A';
const def = (r: Row) => r.pf.side === 'D';
const sight = (r: Row) => r.pf.dth?.sg;

/** Rounds that opened the way an earlier one of the match did: the same site held from the same spot on defence, or
 * the same way in on attack, for the third time or more. Null: nothing to compare. */
function repeated(rows: Row[], kind: 'spot' | 'entry'): Map<Row, boolean> {
  return memo(rows, `repeated:${kind}`, () => {
    const out = new Map<Row, boolean>(), by = new Map<string, Row[]>();
    for (const r of rows) {
      if (kind === 'spot' ? !r.pf.hb?.sp : !r.pf.hs3?.en) continue;
      const k = `${r.m.key}/${r.pf.p}/${kind === 'spot' ? r.rf.site : ''}`;
      const g = by.get(k); if (g) g.push(r); else by.set(k, [r]);
    }
    const at = (r: Row) => (kind === 'spot' ? r.pf.hb!.sp! : r.pf.hs3!.en!);
    for (const g of by.values()) {
      g.sort((a, b) => a.rf.n - b.rf.n);
      g.forEach((r, i) => {
        if (i < (kind === 'spot' ? 1 : 2)) return;
        const p = at(r), same = g.slice(0, i).filter((q) => { const x = at(q); return Math.hypot(x[0] - p[0], x[1] - p[1], (x[2] - p[2]) * 1.5) <= 4; }).length;
        out.set(r, same >= (kind === 'spot' ? 1 : 2));
      });
    }
    return out;
  });
}
function repeats(id: string, kind: 'spot' | 'entry', label: string, plain: string, what: string): Measure {
  const val = (rows: Row[]) => { const m = repeated(rows, kind); let k = 0; for (const x of m.values()) if (x) k++; return { v: pct(k, m.size), n: m.size }; };
  return {
    id, label, plain, better: 'low', unit: '%', per: 'round', minN: 12, of: val, counts: true,
    compare: (me, lobby, pros) => {
      const a = val(me), b = val(lobby), p = val(pros), sd = Math.sqrt(Math.max(0, b.v * (1 - b.v)));
      return { me: a, lobby: b.v, pros: p.n ? p.v : NaN, good: a.n && sd > 0 ? -(a.v - b.v) / (sd / Math.sqrt(a.n)) : 0 };
    },
    moments: (rows) => [...repeated(rows, kind)].filter(([, x]) => x).map(([row]) => ({ row, t: null, what })).sort((a, b) => newest(a.row, b.row)),
  };
}

/** Cameras at the start of a defence round. In a stack where a teammate looked, the round is left out: that is a way to
 * split the work, not a mistake. */
const camRound = (r: Row) => def(r) && r.pf.hb?.cam !== undefined && !(r.party === 'stack' && r.pf.hb.camM && !r.pf.hb.cam);
const cameras: Measure = {
  ...rate('camStart', 'Cameras at round start', 'Defence rounds in which you looked at a camera in the first 15 s of the action phase. Rounds in a stack where a teammate did it for you are left out.', 'high',
    camRound, (r) => !!r.pf.hb!.cam, 15, 'Started the round without a look at a camera'),
  // a note, not a fault (the founder's call): never ranked, no moments to review
  context: true, moments: () => [],
  advice: 'As soon as the action phase starts, take 3 s on the camera nearest their spawn: you learn where the push comes from before you move.',
  note: (rows) => {
    const d = rows.filter((r) => def(r) && r.pf.hb?.cam !== undefined), left = d.filter((r) => !r.pf.hb!.cam && r.pf.hb!.camM).length;
    return d.length >= 15 && left / d.length >= 0.15 ? { text: 'In {p}% of your defence rounds a teammate checked the cameras and you did not. That is fine when you are in a call with them; in solo queue, look yourself.', values: { p: Math.round((left / d.length) * 100) } } : null;
  },
};

const clutchFight = (d: Duel) => d.row.pf.cvT != null && d.t >= d.row.pf.cvT - 0.2;
const clutchOne = sightRate('clutchOne', 'Clutch fights against two at once', 'Of your fights as the last one alive, how often two or more enemies had you in sight when it began (3D maps).',
  'low', clutchFight, (d) => d.sg!.ex >= 2, 10, 'Last alive, and fought in sight of two');

export const AREAS: Area[] = [
  {
    id: 'gunfights', label: 'Crosshair placement', weight: 1.0, tier: { low: 1.3, high: 0.9 }, cue: 'Crosshair at head height, always.',
    plain: 'Having the crosshair at head height and on the angle before the enemy is there, so that seeing them and shooting are one motion.',
    todo: 'Keep your crosshair at head height on the edge of each angle you clear, with your gun up before you come round the corner.',
    practice: 'Custom game, 5 minutes: walk through a map holding the crosshair at head height on every door and window edge before you look past it.',
    measures: [
      gun('height', undefined, undefined, 'Crosshair well below head height'),
      gun('preAim', undefined, undefined, 'Crosshair far off before shooting'),
      gun('reaction', undefined, undefined, 'Slow to shoot'),
      gun('firstOn', undefined, undefined, 'First shot off the body'),
      gun('prefireHit', undefined, undefined, 'A pre-fire that hit nobody'),
      ratio('lowView', 'Looking at the floor on the move', 'Of the time you moved with your gun up on level ground, the share with your view more than 10° below level: a head at any distance is then above your crosshair.', 'low',
        (r) => r.pf.hb?.low, (r) => r.pf.hb?.mv, 15, 'Moved with the crosshair low', (r) => (r.pf.hb?.low ?? 0) > 12, true),
    ],
  },
  {
    id: 'angles', label: 'Peeking and holding angles', weight: 1.0, tier: { low: 1.2, high: 1.0 }, cue: 'One angle at a time, and walk the last corner.',
    plain: 'Fighting one angle at a time, looking where the enemy will come from, and not giving them the easy shot. In pro and ranked rounds, a player who holds the angle the enemy uses wins about 6 fights in 10; held on the wrong angle, 1 or 2 in 10.',
    todo: 'Before you peek, cut the other angles so only one enemy can see you. Stop sprinting a corner early, step back from the edge, and do not peek the same spot twice.',
    practice: 'In your next matches, before each fight ask: which angles can see me right now? Close all but one with cover, a teammate or a gadget.',
    measures: [
      sightRate('exposed', 'Seen by two or more', 'Of your fights, how often two or more enemies had you in sight when it began (3D maps).',
        'low', () => true, (d) => d.sg!.ex >= 2, 20, 'Fought in sight of two or more'),
      sightRate('lookThere', 'Looking where they came from', 'Of your fights where the enemy came into sight (not through a wall), how often your crosshair was within 20° of them at that moment (3D maps).',
        'high', (d) => d.sg!.s !== null && d.sg!.lk !== null, (d) => d.sg!.lk! <= 20, 20, 'Enemy came from where you were not looking'),
      gun('sprintFight', undefined, undefined, 'Sprinted into a fight'),
      gun('loudRun', undefined, undefined, 'They could hear you sprinting'),
      gun('hug', undefined, undefined, 'Hugged the corner and was seen first'),
      gun('stillSwung', undefined, undefined, 'Stood still in full view'),
      rate('sameAngle', 'Same peek twice', 'Of your deaths, how often you had peeked your killer just before from the same spot and height (3D maps).', 'low',
        (r) => !!sight(r), (r) => sight(r)!.rp, 15, 'Peeked the same angle again'),
      ratio('noCover', 'Moving with no cover', 'Of the time you moved inside with an enemy within 20 m, the share with nothing to hide behind within 1.5 m (3D maps). Crouch-walking there is worse still: you are slow as well.', 'low',
        (r) => r.pf.hs3?.nc, (r) => r.pf.hs3?.mo, 15, 'Crossed open ground', (r) => (r.pf.hs3?.nc ?? 0) >= 10 && died(r), true),
    ],
  },
  {
    id: 'after', label: 'Right after a fight', weight: 0.8, tier: { low: 1.1, high: 1.0 }, cue: 'Got a kill? Move.',
    plain: 'A fight is usually followed by another one: someone comes to trade the kill, or you follow a hurt enemy into a worse fight.',
    todo: 'After every kill, move before you do anything else, then reload behind cover. Let a hurt enemy go unless you know they are alone.',
    practice: 'For one session, say “move” out loud after every kill.',
    measures: [
      rate('refrag', 'Killed right after your own kill', 'Of your deaths in rounds where you had a kill, how often you died 1.5 to 5 s after it and within 2 m of the spot.', 'low',
        (r) => !!r.pf.dth && r.pf.dth.sk !== null, (r) => !!r.pf.hb?.rf, 12, 'Stayed on the spot after a kill'),
      metric('diedReloading', 'Died reloading', 'Of your deaths, how often you were in the middle of a reload.', 15, (r) => r.pf.dRl, 'Died in the middle of a reload'),
      rate('chase', 'Chasing a hurt enemy', 'Of your deaths, how often you were following an enemy you had just hurt.', 'low', (r) => !!r.pf.dth, (r) => r.pf.dth!.ch, 25, 'Followed a hurt enemy and died'),
    ],
  },
  {
    id: 'fights', label: 'Player count and the clock', weight: 0.9, tier: { low: 0.9, high: 1.2 }, cue: 'Ahead: wait for them. Behind: make something happen.',
    plain: 'Playing the numbers: patient when your team is ahead and time is yours, active when it is not.',
    todo: 'When your team has more players and time is on your side, hold a cross with a teammate and make them come to you. When you are behind and the clock is against you, go and force a one-on-one.',
    practice: 'After every death in the round, say the count (4v3) and whose side the clock is on before you move.',
    measures: [
      rate('advantage', 'Dying when your team is well ahead', 'Rounds your team was 2+ players up in which you died anyway.', 'low', (r) => r.pf.advR, (r) => r.pf.adv, 8, 'Died while well ahead'),
      gun('needless', undefined, undefined, 'Peeked when they had to come to you'),
      timed(rate('passive', 'Too passive when behind', 'Rounds you were alive for 10 s or more with fewer players and the clock against you (under a minute left on attack, the defuser down on defence) in which you took no fight.', 'low',
        (r) => r.pf.hb?.psv != null, (r) => !!r.pf.hb!.psv, 12), 'Behind with the clock running, and took no fight', (r) => eventsAt(r, 'pv', () => true)),
      // shown, never recommended: over 611 ranked rounds it hardly goes with the result, and holding a flank looks the same
      { ...timed(mean('idle', 'Standing still on attack', 'Seconds per attack round, before the plant, that you stood still for 10 s or more off cameras with no enemy within 12 m. Not counted while your team is two or more up. Holding a flank looks the same, so check the moments.', 'low', 's',
        (r) => atk(r) && !!r.pf.ev, (r) => r.pf.ev!.reduce((s, e) => s + (e[0] === 'id' ? e[2] : 0), 0), 15), 'Stood still with no one near and no camera up', (r) => eventsAt(r, 'id', (v) => v >= 15)), context: true },
      rate('clock', 'Attack rounds that ran out of time', 'Attack rounds lost on time with no plant, or planted with under 20 s left.', 'low', atk,
        (r) => (!r.pf.won && r.rf.how === 'Time' && r.rf.plant === null) || (r.rf.plantLeft !== null && r.rf.plantLeft < 20), 15, 'The clock ran down before the plant'),
    ],
  },
  {
    id: 'trading', label: 'Crossfires and trading', weight: 1.0, tier: { low: 0.9, high: 1.2 }, cue: 'Fight where a teammate can trade you.',
    plain: 'Fighting where a teammate can answer, from another angle, and being there to answer for them. Distance alone is not enough: a hard wall between you makes a trade impossible.',
    todo: 'Take your fights with a teammate close enough to swing right after you, from a different angle onto the same spot. When a teammate fights near you, aim where they are aiming and swing the moment the enemy shows.',
    practice: 'Before you peek, tell a teammate where you are going; after a teammate dies near you, look at the spot their killer shot from.',
    measures: [
      rate('tradeable', 'Deaths a teammate could trade', 'Of your deaths with teammates alive, how often one saw your killer, was within 10 m on foot, or had a shot at them through a soft wall (3D maps). Walls that cannot be shot through count as far away.', 'high',
        (r) => !!sight(r) && sight(r)!.mt !== '-', (r) => sight(r)!.mt !== 'x', 15, 'Died where no teammate could trade'),
      sightRate('crossfire', 'Fights in a crossfire', 'Of your fights, how often a teammate also had the enemy in sight from a different angle (40° or more apart; 3D maps).',
        'high', () => true, (d) => d.sg!.cx > 0, 20, 'Fought with no teammate covering'),
      ratio('position', 'In position to trade', 'Of the teammates who died while you were alive, how often you saw their killer, were within 10 m on foot, or had a shot through a soft wall (3D maps).', 'high',
        (r) => r.pf.hs3?.tp[1], (r) => r.pf.hs3?.tp[0], 30),
      timed(ratio('tradeTry', 'Went for the trade', 'Of the teammates you were in position to trade, how often you then fought their killer within 5 s, whether or not you got the kill. Peeking for the refrag and losing is far better than not peeking (3D maps).', 'high',
        (r) => r.pf.hs3?.tp[2], (r) => r.pf.hs3?.tp[1], 15), 'Could have traded a teammate and did not fight', (r) => r.pf.hs3?.ms ?? []),
      metric('traded', 'Deaths traded', 'Of your deaths, how many a teammate traded within 5 s.', 12, (r) => died(r) && !r.pf.tr, 'Death not traded'),
    ],
  },
  {
    id: 'info', label: 'Information', weight: 0.8, cue: 'Know where they are before you fight.',
    plain: 'Knowing where the enemy is before you fight: drones on attack, cameras, footsteps, and shooting drones on defence.',
    todo: 'On attack, leave your prep drone alive near where you will enter, and look through it before you go in. On defence, shoot every drone you see and check a camera before you move.',
    practice: 'This week, name the room your drone is in before each attack round starts.',
    measures: [
      gun('heardFace', undefined, undefined, 'Their footsteps were close, and you looked elsewhere'),
      rate('drone', 'Fights after droning', 'Attack rounds with a fight in which you used a drone or camera before it.', 'high', (r) => atk(r) && r.pf.contact, (r) => r.pf.info, 15, 'Fought without droning first'),
      timed(rate('entryDrone', 'A drone where you go in', 'Attack rounds in which you, or a teammate, had just looked through a drone near the spot where you entered the building (3D maps).', 'high',
        (r) => r.pf.hs3?.ed !== undefined, (r) => r.pf.hs3!.ed! > 0, 15), 'Went in with no drone near the entry', (r) => (r.pf.hs3?.ed === 0 && r.pf.hs3.et !== undefined ? [r.pf.hs3.et] : [])),
      events('droneAct', 'Going where your drone looked', 'Of the times you got off your own drone with it 8 m or more away, how often you went at least 3 m towards it within 20 s. In ranked rounds, players who did got a kill in the next 25 s more often (14% against 10%).', 'high', 'dl', (v) => v > 0, 15, 'Droned a room and did not go there'),
      rate('droneLeft', 'Dying with a drone unused', 'Of your deaths on attack, how often you still had a drone you had not sent out. Everyone attacks with two.', 'low',
        (r) => r.pf.dth?.dl !== undefined, (r) => r.pf.dth!.dl! > 0, 15, 'Died with a drone unused'),
      ratio('dronesLost', 'Drones lost to the enemy', 'Of your drones, the share the defenders destroyed. Picking one up again to use later is as good as leaving it hidden.', 'low',
        (r) => r.pf.hb?.dr && Math.min(r.pf.hb.dr[1], r.pf.hb.dr[0]), (r) => r.pf.hb?.dr?.[0], 20),
      mean('droneHunt', 'Enemy drones destroyed', 'Attacker drones you shot per defence round, in prep and after. Each one is information they no longer have.', 'high', '/rd', (r) => !!r.pf.hb?.dh, (r) => r.pf.hb!.dh![0] - (isOwn(r) ? OWN_FIX.drones() : 0), 15),
      cameras,
      ratio('afterDeath', 'Cameras after you die', 'Of the time after your death with a teammate alive and a camera or drone to look through, the share you spent on those instead of watching a teammate play. From the same position in the round, defenders who stayed on cameras won about 15 points more of their ranked rounds than those who watched a teammate.', 'high',
        (r) => r.pf.hb?.ad?.[1], (r) => r.pf.hb?.ad?.[0], 12, 'Watched a teammate instead of the cameras after dying', (r) => r.pf.hb!.ad![0] >= 15 && r.pf.hb!.ad![1] < 5, true),
    ],
  },
  {
    id: 'utility', label: 'Using your gadgets', weight: 0.6, tier: { low: 0.9, high: 1.2 }, cue: 'Throw first, then go in behind it.',
    plain: 'Using gadgets to win a fight before it starts, and acting on them at once. How many you use matters less than when.',
    todo: 'Throw before you enter, and move the moment it goes off. If you carry grenades or flashes, use them on the first room you have to fight for.',
    practice: 'Look at the end of each round: did you die with a gadget left? Next round, use that one first.',
    measures: [
      gun('gadgetFirst'),
      rate('unused', 'Died with gadgets left', 'Of your deaths while carrying grenades, flashes, smokes or a nitro cell, how often you still had one.', 'low',
        (r) => !!r.pf.dth && r.pf.dth.car > 0, (r) => r.pf.dth!.left.length > 0, 15, 'Died with a gadget unused'),
      timed(ratio('flashAct', 'Acting on your flash', 'Of your flashes that went off within 10 m of an enemy, how often you pushed towards it or fought within the next seconds.', 'high',
        (r) => r.pf.hb?.fl[1], (r) => r.pf.hb?.fl[0], 10), 'Flashed an enemy and did nothing with it', (r) => eventsAt(r, 'fl', (v) => v === 0)),
      timed(ratio('trapAct', 'Acting on your trap', 'Of your traps an enemy set off while you were alive, how often you pushed towards it or fought within the next seconds.', 'high',
        (r) => r.pf.hb?.tp[1], (r) => r.pf.hb?.tp[0], 10), 'Your trap went off and you did not act on it', (r) => eventsAt(r, 'tp', (v) => v === 0)),
    ],
  },
  {
    id: 'roaming', label: 'Roaming and the site', weight: 0.8, cue: 'Waste their time, then get back to site.',
    plain: 'Making the attackers spend their time on you away from the site without dying for nothing, and being back when the site needs you.',
    todo: 'Play where you can fall back to site. Leave a room once you are droned or seen, before they come in, and head back with a minute left.',
    practice: 'On each defence round, decide in prep where you will fall back to, and go there the first time you are spotted.',
    measures: [
      mean('heldOff', 'Attacker time you held up', 'Seconds per defence round that attackers spent on you (you were the nearest defender to them, or in their sight) while you were away from the site. Two attackers on you for 10 s count 20 s (3D maps).',
        'high', 's', (r) => def(r) && !!r.pf.spc, (r) => r.pf.spc!.hlo, 12),
      rate('emptyRoam', 'Roams that cost the team', 'Defence rounds you died away from the site having held the attackers up for under 10 s and won no fight there (3D maps).', 'low',
        (r) => def(r) && !!r.pf.spc, (r) => r.pf.spc!.dOff !== null && r.pf.spc!.kOff === 0 && r.pf.spc!.hlo < 10, 10, 'Died roaming, gave them nothing'),
      rate('earlyNothing', 'Early deaths for nothing', 'Defence rounds you died in the first minute without a kill and without being traded. In ranked rounds, teams won 35% of the rounds in which a defender did this, and 60% of those in which that defender lived longer.', 'low',
        def, (r) => r.pf.dt !== null && r.pf.dt < 60 && r.pf.k === 0 && !r.pf.tr, 15, 'Died in the first minute for nothing'),
      events('quietSide', 'Leaving the quiet side', 'When a teammate died far from you, no attacker was near you and you were not at the site: how often you went back to the site, or towards the push, within 12 s. In ranked rounds, going back to the site went with winning a little more often than staying. Running straight at the push did not clearly help.', 'high', 'qs', (v) => v > 0, 10, 'The push was elsewhere, and you stayed on the quiet side'),
      rate('back', 'Back at the site in time', 'Of the defence rounds you were alive with a minute left (or when the plant began), how often you were at the site within 15 s. Rounds in which you were holding an attacker up elsewhere are left out (3D maps).', 'high',
        (r) => r.pf.hs3?.bk != null, (r) => !!r.pf.hs3!.bk, 12, 'Away from the site when it needed you'),
    ],
  },
  {
    id: 'attack', label: 'The plant', weight: 0.7, cue: 'Everything serves the plant.',
    plain: 'Being with your team when it plants, and playing the plant: let the defenders come to you.',
    todo: 'Start the execute with at least 45 s left and stay near whoever plants. After the plant, hide where you can see the defuser and wait to hear the disable before you swing.',
    practice: 'In attack rounds, note the clock when your team commits to the site. Aim for 1:00 or more.',
    measures: [
      rate('postPlant', 'Pushing after the plant', 'Lost attack rounds where you died after the plant before the disable began.', 'low',
        (r) => atk(r) && r.rf.v >= PLANT_FACTS && r.rf.plant !== null && (r.pf.dt === null || r.pf.dt > r.rf.plant!), (r) => r.pf.ppd && !r.pf.won, 6, 'Pushed after the plant'),
      timed(rate('inside', 'Inside in the first 30 s', 'Attack rounds in which you were in the building within 30 s, of those you got in at all (3D maps). In ranked rounds, 46% of the rounds with an early entry were won, and 38% of the later ones.', 'high',
        (r) => r.pf.hs3?.et !== undefined, (r) => r.pf.hs3!.et! <= 30, 15), 'Got inside late', (r) => ((r.pf.hs3?.et ?? 0) > 30 ? [r.pf.hs3!.et!] : [])),
      rate('carrier', 'Losing the defuser far from your team', 'Of your deaths while carrying the defuser, how often the nearest teammate was 15 m away or more.', 'low',
        (r) => r.pf.dth?.bomb !== undefined, (r) => r.pf.dth!.bomb! >= 15, 8, 'Died far from the team with the defuser'),
      rate('cover', 'Covering the planter', 'When a teammate planted while you were alive, how often you were within 15 m on foot or had them in sight (3D maps).', 'high',
        (r) => r.pf.hs3?.cp != null, (r) => !!r.pf.hs3!.cp, 8, 'Far away while a teammate planted'),
      mean('lostOutA', 'Teammates lost while you were out of it', 'Per attack round, teammates who died while you had no defender near you or in sight, more than 20 m away from them (3D maps).',
        'low', '/rd', (r) => atk(r) && !!r.pf.spc, (r) => r.pf.spc!.lost, 12, (r) => r.pf.spc!.lost >= 2, 'Out of the fight while teammates died'),
    ],
  },
  {
    id: 'impact', label: 'Kills and damage', weight: 0.7, tier: { low: 1.0, high: 1.0 }, cue: 'Win the fights you choose.',
    plain: 'The kills and damage you bring, and how many of your fights you win. This is what the other areas add up to: work on it through crosshair, angles and trading.',
    todo: 'Take the fight you are most likely to win each round, with information and a teammate near, instead of waiting for one to find you.',
    practice: 'After each match, watch one fight you won and one you lost, and name the difference before the first shot.',
    measures: [
      gun('duelWin', undefined, undefined, 'Lost a fight'),
      metric('kpr', 'Kills per round', 'Enemy kills per round.', 20),
      mean('damageDealt', 'Damage dealt', 'Damage you dealt to enemies in fights, per round.', 'high', '', (r) => !!r.pf.hb, (r) => r.pf.hb!.dd, 20),
      gun('head', undefined, undefined, 'Won without a headshot'),
      metric('openingWin', 'Opening duels won', 'Of the round’s first kills you were part of, how many you got.', 20, (r) => r.pf.ed, 'Lost the opening duel'),
    ],
  },
  {
    id: 'predict', label: 'Being unpredictable', weight: 0.5, tier: { low: 0.4, high: 1.8 }, cue: 'Never the same round twice.',
    plain: 'Good opponents remember where you were. The same spot or the same way in is a free pre-fire for them the next time.',
    todo: 'Change one thing every round: the window you enter through, the height you hold at, or the side of the room.',
    practice: 'Before each round, say where they saw you last, and pick somewhere else.',
    measures: [
      events('spotted', 'Moving after you are spotted', 'Of the times an enemy marked you as spotted outside a fight, how often you were 3 m or more from there 8 s later. In ranked rounds, 30% of those who stayed were dead within half a minute, and 23% of those who moved.', 'high', 'sp', (v) => v >= 3, 15, 'They marked you and you stayed'),
      repeats('sameSpot', 'spot', 'Same spot on the same site', 'When you defended a site you had already defended in the match, how often you spent the start of the round within 4 m of an earlier spot.', 'Held the same spot as in an earlier round'),
      repeats('sameEntry', 'entry', 'Same way in, three times', 'From your third attack round of a match, how often you came in within 4 m of where you had entered at least twice before (3D maps).', 'Came in the same way a third time'),
    ],
  },
  {
    id: 'clutch', label: 'Clutches and the end of the round', weight: 0.5, cue: 'Last alive: stop, listen, one at a time.',
    plain: 'Winning the round when you are the last one alive: slow down, use sound and the clock, make them come to you.',
    todo: 'As the last alive, stop sprinting and listen. Quick-peek to bait shots, then take the fight from where they do not expect you. On defence, let the defuser bring them to you.',
    practice: 'In every clutch this week, wait 3 s and listen before your first move.',
    measures: [
      metric('clutch', 'Clutches won', 'Of the rounds you were your team’s last alive, how many you won.', 8, (r) => r.pf.cv > 0 && !r.pf.cw, 'Lost a clutch'),
      clutchOne,
      rate('lastDefender', 'Quick deaths as the last defender', 'As the last defender, how often you died within 10 s.', 'low', (r) => def(r) && r.pf.cv > 0, (r) => r.pf.cvDie, 6, 'Died quickly as the last defender'),
    ],
  },
];
// every measure teaches something: the ones without words of their own take them from lessons.ts
for (const a of AREAS) for (const m of a.measures) { const x = TEACH[m.id]; if (x) { m.advice ??= x.advice; m.drill ??= x.drill; } }
export const AREA = new Map(AREAS.map((a) => [a.id, a]));

/** z past this is a clear difference; past LIKELY a probable one (the Gunfights card uses the same). */
export const CLEAR = 2;
export const LIKELY = 1.5;

export type MeasureResult = { m: Measure; me: MeasureValue; lobby: number; pros: number; good: number; enough: boolean };
export type AreaResult = {
  area: Area; results: MeasureResult[];
  /** the measures with enough data */
  judged: number;
  /** the measure most behind the lobby, of those that go with winning, and the best one */
  worst: MeasureResult | null; best: MeasureResult | null;
  /** larger: more worth working on (how far behind × how much the area decides rounds) */
  score: number;
  tag: 'recommended' | 'strength' | 'thin' | null;
};

/** Every area for the player, against the lobby and pros; the same answer for the same arrays. The tier only changes
 * the order: everyone gets the same measures. */
export function evaluate(me: Row[], lobby: Row[], pros: Row[], tier: Tier = 'mid'): AreaResult[] {
  return memo(me, `eval:${idOf(lobby)}:${idOf(pros)}:${tier}`, () => evaluateNow(me, lobby, pros, tier));
}
/** Whether two values differ enough to matter: 3 points and a tenth of the lobby's value for shares, a tenth for the
 * rest. */
const material = (m: Measure, a: number, b: number) => Math.abs(a - b) >= Math.max(m.unit === '%' ? 0.03 : 0, Math.abs(b) * 0.1);
function evaluateNow(me: Row[], lobby: Row[], pros: Row[], tier: Tier): AreaResult[] {
  const out = AREAS.map((area) => {
    const results = area.measures.map((m) => {
      const c = m.compare(me, lobby, pros);
      // sure is not the same as large: a gap too small to feel in a match is not something to work on
      // and nor is a gap that chance opens between players who are the same (steady.ts)
      const z = steadyZ(m.id, c.good, c.me.n), good = material(m, c.me.v, c.lobby) ? z : Math.max(-0.5, Math.min(0.5, z));
      return { m, ...c, good, enough: c.me.n >= m.minN && Number.isFinite(c.me.v) };
    });
    const judged = results.filter((r) => r.enough && !r.m.context);
    const proven = judged.filter((r) => !unproven(r.m.id));
    const worst = proven.length ? proven.reduce((a, b) => (b.good < a.good ? b : a)) : null;
    const best = judged.length ? judged.reduce((a, b) => (b.good > a.good ? b : a)) : null;
    // behind = how far the worst measure sits below the lobby, with the next worst adding a little
    const behind = proven.map((r) => Math.max(0, -r.good)).sort((a, b) => b - a);
    const score = ((behind[0] ?? 0) + 0.3 * (behind[1] ?? 0)) * area.weight * (tier === 'mid' ? 1 : area.tier?.[tier] ?? 1);
    return { area, results, judged: judged.length, worst, best, score, tag: null as AreaResult['tag'] };
  });
  const ranked = [...out].filter((a) => a.judged && a.worst && a.worst.good <= -LIKELY).sort((a, b) => b.score - a.score);
  for (const a of ranked.slice(0, 3)) a.tag = 'recommended';
  for (const a of out) {
    if (a.tag) continue;
    if (!a.judged) a.tag = 'thin';
    else if (a.best && a.best.good >= CLEAR && (a.worst?.good ?? 0) > -LIKELY) a.tag = 'strength';
  }
  return out.sort((a, b) => order(b) - order(a) || b.score - a.score);
}
const order = (a: AreaResult) => (a.tag === 'recommended' ? 3 : a.tag === 'thin' ? 0 : a.tag === 'strength' ? 1 : 2);

// ------------------------------------------------------------------ the loop: progress since the focus was chosen

/** A chosen focus: the area, when, and the player's numbers at that moment (the baseline). */
export type Focus = {
  area: AreaId; since: string; baseline: Record<string, MeasureValue>;
  /** the measure that put the area first: the number to watch (the area's first one without it) */
  lead?: string;
  /** picked by the app because the player had not chosen one; it may move on by itself (states.ts focusMove) */
  auto?: boolean;
};
export const leadOf = (f: { area: AreaId; lead?: string }): Measure | undefined => { const m = AREA.get(f.area)?.measures; return m?.find((x) => x.id === f.lead && !rawAim(x.id)) ?? m?.[0]; };
export type FocusDone = Focus & { until: string; final: Record<string, MeasureValue> };

export function baselineOf(area: Area, rows: Row[]): Record<string, MeasureValue> {
  return Object.fromEntries(area.measures.map((m) => [m.id, m.of(rows)]));
}

const after = (since: string) => { const t = Date.parse(since); return (r: Row) => playedAt(r.m.time) >= t; };

/** What to hold on to while playing with a focus. */
export const cueOf = (f: { area: AreaId; lead?: string }) => CUES[leadOf(f)?.id ?? ''] ?? AREA.get(f.area)?.cue ?? '';

export type Change = {
  m: Measure; base: MeasureValue; now: MeasureValue;
  /** z of the change, positive: better */
  good: number;
  verdict: 'better' | 'worse' | 'same' | 'early';
};
export type Progress = {
  rows: Row[]; matches: number;
  changes: Change[];
  /** each match since, oldest first, with the headline measure over every match up to it */
  perMatch: { key: string; time: string; map: string; v: number; n: number }[];
  /** the moments of the matches since, newest first, for each measure */
  moments: Moment[];
  verdict: 'better' | 'worse' | 'same' | 'early';
};

/** How the area went since the focus was chosen, against its baseline. */
export function progress(focus: Focus, rows: Row[], lobby: Row[] = []): Progress {
  const area = AREA.get(focus.area)!, head = leadOf(focus)!;
  const since = rows.filter(after(focus.since));
  const matches = new Map<string, Row[]>();
  for (const r of since) matches.set(r.m.key, [...(matches.get(r.m.key) ?? []), r]);
  // matches before the focus, for the spread of measures that are not rates
  const beforeT = Date.parse(focus.since);
  const before = rows.filter((r) => playedAt(r.m.time) < beforeT);
  const earlier = new Map<string, Row[]>();
  for (const r of before) earlier.set(r.m.key, [...(earlier.get(r.m.key) ?? []), r]);
  const changes = [head, ...area.measures.filter((m) => m !== head)].map((m): Change => {
    // a measure the app did not have when the focus was chosen starts from the rounds before it
    const base = focus.baseline[m.id] ?? m.of(before);
    const now = m.of(since);
    // An area becomes the focus when its numbers are at their worst, and part of that is bad luck that goes away by itself.
    // So the player is not measured against that number but against what it says about them: pulled towards the lobby by how
    // unsteady the measure is, and with its own uncertainty.
    const crowd = lobby.length ? m.of(lobby).v : NaN, own = steadiness(m.id, base.n);
    const p = !Number.isFinite(base.v) ? NaN : Number.isFinite(crowd) ? crowd + own * (base.v - crowd) : base.v;
    const spread = Math.sqrt(1 / Math.max(1, now.n) + 1 / (base.n + halfOf(m.id)));
    let z = 0;
    if (m.unit === '%') {
      // rates: the binomial spread at the baseline rate, over the rounds or fights since
      const sd = Math.sqrt(Math.max(0, p * (1 - p)));
      z = now.n && Number.isFinite(p) && sd > 0 ? (now.v - p) / (sd * spread) : 0;
    } else {
      // means and medians: how much one match's value varied before the focus, over the matches since
      const vals = [...earlier.values()].map((rs) => m.of(rs)).filter((x) => x.n > 0 && Number.isFinite(x.v)).map((x) => x.v);
      const mu = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
      const sd = vals.length >= 5 ? Math.sqrt(vals.reduce((a, b) => a + (b - mu) ** 2, 0) / (vals.length - 1)) : NaN;
      z = matches.size && Number.isFinite(p) && sd > 0 ? (now.v - p) / (sd * spread * Math.sqrt(now.n / matches.size)) : 0;
    }
    const good = m.better === 'low' ? -z : z;
    const verdict = m.context || now.n < Math.max(8, Math.round(m.minN * 0.6)) || !Number.isFinite(p) ? 'early' : good >= LIKELY ? 'better' : good <= -LIKELY ? 'worse' : 'same';
    return { m, base, now, good, verdict };
  });
  // the headline measure so far, after each match: one match has too few rounds or fights to read on its own
  const ordered = [...matches.entries()].sort((a, b) => a[1][0].m.time.localeCompare(b[1][0].m.time));
  const sofar: Row[] = [];
  // a new array each time: measures are cached per array
  const perMatch = ordered.map(([key, rs]) => { sofar.push(...rs); return { key, time: rs[0].m.time, map: rs[0].rf.map, ...head.of(sofar.slice()) }; });
  const moments = area.measures.flatMap((m) => m.moments(since)).sort((a, b) => newest(a.row, b.row) || (b.t ?? 0) - (a.t ?? 0));
  // the area's verdict: the measures' changes taken together (their z summed over √k), so one measure moving by
  // chance among four does not call the whole area better
  const judged = changes.filter((c) => c.verdict !== 'early' && !unproven(c.m.id));
  const combined = judged.length ? judged.reduce((s, c) => s + c.good, 0) / Math.sqrt(judged.length) : 0;
  // never against the headline number, which is what the player sees move
  const lead = changes[0], headUp = lead.verdict === 'early' ? 0 : lead.good;
  const verdict = !judged.length ? 'early' : combined >= CLEAR && headUp >= 0 ? 'better' : combined <= -CLEAR && headUp <= 0 ? 'worse' : 'same';
  return { rows: since, matches: matches.size, changes, perMatch, moments, verdict };
}

export function fmtMeasure(m: Measure, v: number): string {
  if (!Number.isFinite(v)) return '–';
  if (m.unit === '%') return `${Math.round(v * 100)}%`;
  if (m.unit === '°') return `${v.toFixed(1)}°`;
  if (m.unit === 's') return `${Math.round(v)} s`;
  if (m.unit === 'm') return `${Math.round(v)} m`;
  if (m.unit === '/rd') return v.toFixed(2);
  return v.toFixed(1);
}

/** A match's value: "2 of 3" where the things can be counted. */
export const fmtMatch = (m: Measure, x: MeasureValue): string => (m.counts && Number.isFinite(x.v) ? t('{k} of {n}', { k: Math.round(x.v * x.n), n: x.n }) : fmtMeasure(m, x.v));

/** What to work on, as single numbers: the clearest gap of each area that is behind the lobby, worst first. */
export type Work = { area: Area; r: MeasureResult; moments: Moment[] };
export function toWorkOn(areas: AreaResult[], rows: Row[], max = 5): Work[] {
  return [...areas].filter((a) => a.worst && a.worst.good <= -LIKELY).sort((a, b) => b.score - a.score).slice(0, max)
    .map((a) => ({ area: a.area, r: a.worst!, moments: a.worst!.m.moments(rows).slice(0, 4) }));
}
