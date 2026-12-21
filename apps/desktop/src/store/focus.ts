// Focus areas (docs/COACHING.md "The focus loop"): the coaching measures the app already has (coach.ts METRICS,
// the rules' checks, gunfights.ts) grouped into the areas a coach works on. The player sees every area ranked by how
// far behind the lobby they are, picks one as their focus, and the app follows that area match by match against
// where they started.
//
// Self-contained apart from the stores it reads, like coach.ts.
import { playedAt } from '../i18n';
import { idOf, memo, METRIC, stat, zScore, type Row } from './coach';
import { PLANT_FACTS } from './facts';
import { duels, engaged, GUN_METRIC, gunStat, type Duel } from './gunfights';

export type AreaId = 'angles' | 'trading' | 'fights' | 'gunfights' | 'info' | 'utility' | 'roaming' | 'attack' | 'clutch';

/** One number of an area, on any rows: the value, how many rounds or fights it rests on, and the moments that show
 * the problem. */
export type MeasureValue = { v: number; n: number };
export type Measure = {
  id: string; label: string; plain: string;
  better: 'high' | 'low';
  unit: '%' | '/rd' | '°' | '' | 's' | 'm';
  /** fights (duels) or rounds: what n counts */
  per: 'fight' | 'round';
  minN: number;
  of: (rows: Row[]) => MeasureValue;
  /** the player against the lobby (and pros): value, baseline, z (positive: better) */
  compare: (me: Row[], lobby: Row[], pros: Row[]) => { me: MeasureValue; lobby: number; pros: number; good: number };
  /** moments to watch: a round (and the time in it) where the problem showed */
  moments: (rows: Row[]) => Moment[];
};
export type Moment = { row: Row; t: number | null; what: string };

export type Area = {
  id: AreaId; label: string; plain: string;
  /** how much the area decides rounds, from the coaching sources and the prototype numbers (docs/COACHING.md) */
  weight: number;
  /** one thing to do in the next matches, and a practice note */
  todo: string; practice: string;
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
    id, label, plain, better, unit: '%', per: 'round', minN, of: val,
    compare: (me, lobby, pros) => {
      const a = val(me), b = val(lobby), p = val(pros);
      const sd = Math.sqrt(Math.max(0, b.v * (1 - b.v)));
      const z = a.n && sd > 0 && Number.isFinite(b.v) ? (a.v - b.v) / (sd / Math.sqrt(a.n)) : 0;
      return { me: a, lobby: b.v, pros: p.n ? p.v : NaN, good: better === 'low' ? -z : z };
    },
    moments: (rows) => rows.filter((r) => of(r) && (better === 'low' ? hit(r) : !hit(r))).sort(newest).map((row) => ({ row, t: row.pf.dt, what })),
  };
}

/** Teammates killed within 15 m of the player: the share whose killer the player then fought within 5 s, won or
 * lost. Going for the trade is what counts; getting the kill is the separate 'Trade kills'. */
function tryTrade(): Measure {
  const id = 'tryTrade';
  const val = (rows: Row[]) => memo(rows, `rate:${id}`, () => { let n = 0, k = 0; for (const r of rows) if (r.pf.nearTry !== undefined) { n += r.pf.nearMD; k += r.pf.nearTry; } return { v: pct(k, n), n }; });
  return {
    id, label: 'Went for the trade', better: 'high', unit: '%', per: 'round', minN: 15, of: val,
    plain: 'Of the teammates killed within 15 m of you, how often you then fought their killer within 5 s, whether or not you got the kill. Peeking for the refrag and losing is far better than not peeking.',
    compare: (me, lobby, pros) => {
      const a = val(me), b = val(lobby), p = val(pros);
      const sd = Math.sqrt(Math.max(0, b.v * (1 - b.v)));
      const z = a.n && sd > 0 && Number.isFinite(b.v) ? (a.v - b.v) / (sd / Math.sqrt(a.n)) : 0;
      return { me: a, lobby: b.v, pros: p.n ? p.v : NaN, good: z };
    },
    moments: (rows) => rows.filter((r) => r.pf.nearTry !== undefined && r.pf.nearMD > r.pf.nearTry).sort(newest).map((row) => ({ row, t: null, what: 'A teammate died near you and you did not fight their killer' })),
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
    id, label, plain, better, unit: '%', per: 'fight', minN, of: val,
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

/** A per-round mean from the space facts (PlayerFacts.spc: the map's 3D level), compared by the spread of rounds. */
function spaceMean(id: string, label: string, plain: string, better: 'high' | 'low', unit: Measure['unit'], of: (r: Row) => boolean,
  value: (r: Row) => number, minN = 12, bad?: (r: Row) => boolean, what = ''): Measure {
  const vals = (rows: Row[]) => rows.filter((r) => r.pf.spc && of(r)).map(value).filter(Number.isFinite);
  const st = (rows: Row[]) => memo(rows, `space:${id}`, () => {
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
    moments: (rows) => (bad ? rows.filter((r) => r.pf.spc && of(r) && bad(r)).sort(newest).map((row) => ({ row, t: row.pf.dt, what })) : []),
  };
}

const died = (r: Row) => r.pf.d === 1;
const atk = (r: Row) => r.pf.side === 'A';
const def = (r: Row) => r.pf.side === 'D';

export const AREAS: Area[] = [
  {
    id: 'angles', label: 'Holding and checking angles', weight: 1.0,
    plain: 'Looking where the enemy will come from, and not being caught by an angle you did not check. In pro and ranked rounds, a player who holds the angle the enemy uses wins about 6 fights in 10; held on the wrong angle, 1 or 2 in 10.',
    todo: 'Hold one angle, not two. When you stop, pick the one entry an enemy must use and put your crosshair on it; if you hear them elsewhere, move rather than turning your back on it. After a kill, change spot before you peek again.',
    practice: 'In your next matches, before each fight ask: which angles can see me right now? Close all but one with cover, a teammate or a gadget.',
    measures: [
      sightRate('lookThere', 'Looking where they came from', 'Of your fights where the enemy came into sight (not through a wall), how often your crosshair was within 20° of them at that moment (3D maps).',
        'high', (d) => d.sg!.s !== null && d.sg!.lk !== null, (d) => d.sg!.lk! <= 20, 20, 'Enemy came from where you were not looking'),
      gun('caught', 'Caught looking away', undefined, 'Hit first while looking away'),
      gun('shotFirst', undefined, undefined, 'Shot at first'),
      rate('repeek', 'Peeking again from the same spot', 'Of your deaths after a kill, how often you died within 10 s from the spot of that kill.', 'low',
        (r) => died(r) && r.pf.k > 0, (r) => r.pf.repeek, 8, 'Died re-peeking after a kill'),
    ],
  },
  {
    id: 'trading', label: 'Crossfires and trading', weight: 1.0,
    plain: 'Fighting next to a teammate so that every death can be traded, and trading theirs. Pros fight in a crossfire on a third of their fights and win 5 to 13 points more of them.',
    todo: 'Take your fights with a teammate close enough to swing right after you, from a different angle onto the same spot. When a teammate fights near you, aim where they are aiming and swing the moment the enemy shows.',
    practice: 'Before you peek, tell a teammate where you are going; after a teammate dies near you, look at the spot their killer shot from.',
    measures: [
      sightRate('crossfire', 'Fights in a crossfire', 'Of your fights, how often a teammate also had the enemy in sight from a different angle (40° or more apart; 3D maps).',
        'high', () => true, (d) => d.sg!.cx > 0, 20, 'Fought with no teammate covering'),
      metric('traded', 'Deaths traded', 'Of your deaths, how many a teammate traded within 5 s.', 12, (r) => died(r) && !r.pf.tr, 'Death not traded'),
      metric('alone', 'Died alone', 'Of your deaths with teammates alive, how often none was within 10 m.', 12, (r) => died(r) && (r.pf.iso ?? 0) > 10, 'Died with no one near'),
      tryTrade(),
      metric('trades', 'Trade kills', 'Kills per round that traded a teammate’s death within 5 s.', 20),
      rate('untraded', 'Untraded first deaths', 'Rounds in which you died first and no one traded you.', 'low', () => true, (r) => r.pf.ed && !r.pf.tr, 20, 'First death, not traded'),
    ],
  },
  {
    id: 'fights', label: 'Which fights you take', weight: 0.9,
    plain: 'Taking fights you can win and avoiding the ones you cannot: one enemy at a time, with information, and only when you need to. Fighting two at once loses most of the time, even for pros.',
    todo: 'Before you peek, cut the other angles so only one enemy can see you. When your team has more players and time is on your side, hold a cross with a teammate and make them come to you; when a teammate dies next to you, go for the trade.',
    practice: 'Each round, count how many enemies could shoot you at your next peek. If it is more than one, wait, reposition or use a gadget first.',
    measures: [
      sightRate('exposed', 'Seen by two or more', 'Of your fights, how often two or more enemies had you in sight when it began (3D maps).',
        'low', () => true, (d) => d.sg!.ex >= 2, 20, 'Fought in sight of two or more'),
      gun('isolated', undefined, undefined, 'Fought two at once and lost'),
      metric('openingWin', 'Opening duels won', 'Of the round’s first kills you were part of, how many you got.', 20, (r) => r.pf.ed, 'Lost the opening duel'),
      rate('advantage', 'Dying when your team is well ahead', 'Rounds your team was 2+ players up in which you died anyway.', 'low', (r) => r.pf.advR, (r) => r.pf.adv, 8, 'Died while well ahead'),
      gun('needless', undefined, undefined, 'Peeked when they had to come to you'),
    ],
  },
  {
    id: 'gunfights', label: 'Aim and gunfights', weight: 0.9,
    plain: 'Winning the fight once it starts: crosshair placement, first shot, headshots. The Gunfights card on the Playstyle screen has every number.',
    todo: 'Keep your crosshair at head height on the edge of each angle you clear, and stop moving before your first shot.',
    practice: 'Shooting range, 10 minutes before you queue: one tap per target only once the crosshair is still on the head, then 5 bursts of 5 at 20 m.',
    measures: [
      gun('duelWin', undefined, undefined, 'Lost a fight'),
      gun('head', undefined, undefined, 'Won without a headshot'),
      gun('preAim', undefined, undefined, 'Crosshair far off before shooting'),
      gun('firstBullet', undefined, undefined, 'First shot missed'),
    ],
  },
  {
    id: 'info', label: 'Droning and information', weight: 0.8,
    plain: 'Knowing where the enemy is before you fight: drones and cameras on attack, sound and cameras on defence.',
    todo: 'On attack, drone the room before you walk into it and keep one drone for the plant. Peek only on a drone spot, a sound or a teammate’s call.',
    practice: 'This week, launch both drones every attack round, and say one thing you saw on each.',
    measures: [
      rate('drone', 'Fights after droning', 'Attack rounds with a fight in which you used a drone or camera before it.', 'high', (r) => atk(r) && r.pf.contact, (r) => r.pf.info, 15, 'Fought without droning first'),
      metric('droneA', 'Drones launched on attack', 'Drones you launched per attack round.', 15),
    ],
  },
  {
    id: 'utility', label: 'Using your utility', weight: 0.6,
    plain: 'Using gadgets before they die with you: flashes and grenades to clear, smokes and gadgets to buy time, reinforcements on defence.',
    todo: 'Use one gadget before every planned fight: a flash or a grenade on attack, a gadget or a smoke on defence. Do not save it for a perfect moment.',
    practice: 'Look at the end of each round: did you die with a gadget left? Next round, use that one first.',
    measures: [
      metric('util', 'Gadgets used', 'Gadgets thrown or deployed per round.', 20),
      metric('reinforce', 'Reinforcements', 'Walls and hatches you reinforced per defence round.', 12),
    ],
  },
  {
    id: 'roaming', label: 'Positioning and space on defence', weight: 0.8,
    plain: 'Making the attackers spend their time on you away from the site, without dying early or getting cut off, and not hiding while your team fights. With the 3D maps built, the app counts the seconds attackers spent on you off site and the teammates who died while you were out of the fight.',
    todo: 'Play where you can fall back to site. Leave a room once you are droned or seen, before they come in, and make them clear you again in the next one.',
    practice: 'On each defence round, decide in prep where you will fall back to, and go there the first time you are spotted.',
    measures: [
      spaceMean('heldOff', 'Attacker time you held up', 'Seconds per defence round that attackers spent on you (you were the nearest defender to them, or in their sight) while you were away from the site. Two attackers on you for 10 s count 20 s (3D maps).',
        'high', 's', def, (r) => r.pf.spc!.hlo, 12),
      rate('emptyRoam', 'Roams that cost the team', 'Defence rounds you died away from the site having held the attackers up for under 10 s and won no fight there (3D maps).', 'low',
        (r) => def(r) && !!r.pf.spc, (r) => r.pf.spc!.dOff !== null && r.pf.spc!.kOff === 0 && r.pf.spc!.hlo < 10, 10, 'Died roaming, gave them nothing'),
      spaceMean('lostOutD', 'Teammates lost while you were out of it', 'Per defence round, teammates who died while you had no attacker near you or in sight, more than 20 m away from them: hiding while the team fights (3D maps).',
        'low', '/rd', def, (r) => r.pf.spc!.lost, 12, (r) => r.pf.spc!.lost >= 2, 'Out of the fight while teammates died'),
      metric('earlyD', 'Early deaths on defence', 'Defence rounds you died in the first 25 s.', 15, (r) => r.pf.early, 'Died in the first 25 s'),
      rate('roam', 'Roams that end early', 'Defence rounds you roamed (over 15 m from the team) and died in the first 60 s with no kill and no trade.', 'low',
        (r) => def(r) && (r.pf.far ?? 0) > 15, (r) => r.pf.dt !== null && r.pf.dt < 60 && r.pf.k === 0 && !r.pf.tr, 8, 'Roam ended early'),
      metric('deathTime', 'Time of death', 'Seconds into the round when you died, on average.', 20),
    ],
  },
  {
    id: 'attack', label: 'Attack plans and the plant', weight: 0.7,
    plain: 'Getting the defuser down in time and playing the plant: start the execute early, plant, then let the defenders come to you.',
    todo: 'Start the execute with at least 45 s left. After the plant, hide where you can see the defuser and wait to hear the disable before you swing.',
    practice: 'In attack rounds, note the clock when your team commits to the site. Aim for 1:00 or more.',
    measures: [
      spaceMean('lostOutA', 'Teammates lost while you were out of it', 'Per attack round, teammates who died while you had no defender near you or in sight, more than 20 m away from them (3D maps).',
        'low', '/rd', atk, (r) => r.pf.spc!.lost, 12, (r) => r.pf.spc!.lost >= 2, 'Out of the fight while teammates died'),
      rate('timeout', 'Attack rounds lost on time', 'Attack rounds lost on time with no plant.', 'low', atk, (r) => !r.pf.won && r.rf.how === 'Time' && r.rf.plant === null, 15, 'Lost on time, no plant'),
      rate('postPlant', 'Pushing after the plant', 'Lost attack rounds where you died after the plant before the disable began.', 'low',
        (r) => atk(r) && r.rf.v >= PLANT_FACTS && r.rf.plant !== null && (r.pf.dt === null || r.pf.dt > r.rf.plant!), (r) => r.pf.ppd && !r.pf.won, 6, 'Pushed after the plant'),
      rate('latePlant', 'Late plants', 'Attack rounds where the plant began with under 20 s left.', 'low', (r) => atk(r) && r.rf.plantLeft !== null, (r) => (r.rf.plantLeft ?? 99) < 20, 6, 'Planted with under 20 s left'),
    ],
  },
  {
    id: 'clutch', label: 'Clutches and the end of the round', weight: 0.6,
    plain: 'Winning the round when you are the last one alive: slow down, use sound and the clock, make them come to you.',
    todo: 'As the last alive, stop sprinting and listen. Quick-peek to bait shots, then take the fight from where they do not expect you. On defence, let the defuser bring them to you.',
    practice: 'In every clutch this week, wait 3 s and listen before your first move.',
    measures: [
      metric('clutch', 'Clutches won', 'Of the rounds you were your team’s last alive, how many you won.', 8, (r) => r.pf.cv > 0 && !r.pf.cw, 'Lost a clutch'),
      rate('lastDefender', 'Quick deaths as the last defender', 'As the last defender, how often you died within 10 s.', 'low', (r) => def(r) && r.pf.cv > 0, (r) => r.pf.cvDie, 6, 'Died quickly as the last defender'),
      metric('survival', 'Survival', 'Rounds you were alive at the end.', 20),
    ],
  },
];
export const AREA = new Map(AREAS.map((a) => [a.id, a]));

/** z past this is a clear difference; past LIKELY a probable one (the Gunfights card uses the same). */
export const CLEAR = 2;
export const LIKELY = 1.5;

export type MeasureResult = { m: Measure; me: MeasureValue; lobby: number; pros: number; good: number; enough: boolean };
export type AreaResult = {
  area: Area; results: MeasureResult[];
  /** the measures with enough data */
  judged: number;
  /** the worst measure (most behind the lobby), in z, and the best */
  worst: MeasureResult | null; best: MeasureResult | null;
  /** larger: more worth working on (how far behind × how much the area decides rounds) */
  score: number;
  tag: 'recommended' | 'strength' | 'thin' | null;
};

/** Every area for the player, against the lobby and pros; the same answer for the same arrays. */
export function evaluate(me: Row[], lobby: Row[], pros: Row[]): AreaResult[] {
  return memo(me, `eval:${idOf(lobby)}:${idOf(pros)}`, () => evaluateNow(me, lobby, pros));
}
function evaluateNow(me: Row[], lobby: Row[], pros: Row[]): AreaResult[] {
  const out = AREAS.map((area) => {
    const results = area.measures.map((m) => {
      const c = m.compare(me, lobby, pros);
      return { m, ...c, enough: c.me.n >= m.minN && Number.isFinite(c.me.v) };
    });
    const judged = results.filter((r) => r.enough);
    const worst = judged.length ? judged.reduce((a, b) => (b.good < a.good ? b : a)) : null;
    const best = judged.length ? judged.reduce((a, b) => (b.good > a.good ? b : a)) : null;
    // behind = how far the worst measure sits below the lobby, with the next worst adding a little
    const behind = judged.map((r) => Math.max(0, -r.good)).sort((a, b) => b - a);
    const score = ((behind[0] ?? 0) + 0.3 * (behind[1] ?? 0)) * area.weight;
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
export type Focus = { area: AreaId; since: string; baseline: Record<string, MeasureValue> };
export type FocusDone = Focus & { until: string; final: Record<string, MeasureValue> };

export function baselineOf(area: Area, rows: Row[]): Record<string, MeasureValue> {
  return Object.fromEntries(area.measures.map((m) => [m.id, m.of(rows)]));
}

const after = (since: string) => { const t = Date.parse(since); return (r: Row) => playedAt(r.m.time) >= t; };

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
export function progress(focus: Focus, rows: Row[]): Progress {
  const area = AREA.get(focus.area)!;
  const since = rows.filter(after(focus.since));
  const matches = new Map<string, Row[]>();
  for (const r of since) matches.set(r.m.key, [...(matches.get(r.m.key) ?? []), r]);
  // matches before the focus, for the spread of measures that are not rates
  const beforeT = Date.parse(focus.since);
  const earlier = new Map<string, Row[]>();
  for (const r of rows) if (playedAt(r.m.time) < beforeT) earlier.set(r.m.key, [...(earlier.get(r.m.key) ?? []), r]);
  const changes = area.measures.map((m): Change => {
    const base = focus.baseline[m.id] ?? { v: NaN, n: 0 };
    const now = m.of(since);
    const p = Number.isFinite(base.v) ? base.v : NaN;
    let z = 0;
    if (m.unit === '%') {
      // rates: the binomial spread at the baseline rate, over the rounds or fights since
      const sd = Math.sqrt(Math.max(0, p * (1 - p)));
      z = now.n && Number.isFinite(p) && sd > 0 ? (now.v - p) / (sd / Math.sqrt(now.n)) : 0;
    } else {
      // means and medians: how much one match's value varied before the focus, over the matches since
      const vals = [...earlier.values()].map((rs) => m.of(rs)).filter((x) => x.n > 0 && Number.isFinite(x.v)).map((x) => x.v);
      const mu = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
      const sd = vals.length >= 5 ? Math.sqrt(vals.reduce((a, b) => a + (b - mu) ** 2, 0) / (vals.length - 1)) : NaN;
      z = matches.size && Number.isFinite(p) && sd > 0 ? (now.v - p) / (sd / Math.sqrt(matches.size)) : 0;
    }
    const good = m.better === 'low' ? -z : z;
    const verdict = now.n < Math.max(8, Math.round(m.minN * 0.6)) || !Number.isFinite(p) ? 'early' : good >= LIKELY ? 'better' : good <= -LIKELY ? 'worse' : 'same';
    return { m, base, now, good, verdict };
  });
  const head = area.measures[0];
  // the headline measure so far, after each match: one match has too few rounds or fights to read on its own
  const ordered = [...matches.entries()].sort((a, b) => a[1][0].m.time.localeCompare(b[1][0].m.time));
  const sofar: Row[] = [];
  // a new array each time: measures are cached per array
  const perMatch = ordered.map(([key, rs]) => { sofar.push(...rs); return { key, time: rs[0].m.time, map: rs[0].rf.map, ...head.of(sofar.slice()) }; });
  const moments = area.measures.flatMap((m) => m.moments(since)).sort((a, b) => newest(a.row, b.row) || (b.t ?? 0) - (a.t ?? 0));
  // the area's verdict: the measures' changes taken together (their z summed over √k), so one measure moving by
  // chance among four does not call the whole area better
  const judged = changes.filter((c) => c.verdict !== 'early');
  const combined = judged.length ? judged.reduce((s, c) => s + c.good, 0) / Math.sqrt(judged.length) : 0;
  const verdict = !judged.length ? 'early' : combined >= LIKELY ? 'better' : combined <= -LIKELY ? 'worse' : 'same';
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
