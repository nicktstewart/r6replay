// Gunfights: aim and duel numbers from the duels in the round facts (facts.ts DuelFact; docs/COACHING.md). Every
// number is pooled over duels, not averaged per round, and compared like for like: the lobby (the other players of
// the same rounds) by weapon class, pros by gun when the Tier 1 pack has enough duels with it, else by class.
// The comparison value is the baseline's rate in each class (or gun) weighted by how often
// the player fought with it, so an SMG player is not measured against rifles.
//
// Self-contained apart from type imports, like coach.ts.
import { PLANT_FACTS, type DuelFact } from './facts';
import { idOf, memo, type Row } from './coach';

/** A pro gun gets its own comparison from this many pro duels with it. */
export const PRO_GUN_MIN = 300;
/** A metric is judged from this many of the player's counted duels. */
export const GUNFIGHT_MIN = 20;

export type Duel = DuelFact & { row: Row };

export type GunMetric = {
  id: string; label: string; hint: string;
  unit: '%' | '°' | 's' | '';
  better: 'high' | 'low' | 'none';
  /** The value of one duel (rate metrics: 0 or 1; null: the duel does not count) and, for ratios, its weight. */
  value: (d: Duel) => number | null;
  weight?: (d: Duel) => number;   // ratio metrics: value is the numerator, weight the denominator (e.g. hits / shots)
  median?: boolean;               // show the median instead of the mean (the z-score still uses the mean)
  cap?: number;                   // values above are counted as the cap (view errors of 90° are not 90 times worse)
  all?: boolean;                  // counts every duel; the others count fights only (engaged)
  group: GunGroup;
  /** One line in plain words: what the number counts. */
  plain: string;
  /** How to improve it, and a short practice routine (only for metrics a player can work on). */
  advice?: string;
  drill?: string;
  /** A duel that shows the problem, for "Watch" examples (counted duels only). */
  bad?: (d: Duel) => boolean;
};

/** Moved into a fight against an enemy holding still (under 1 m/s), not from a held angle of one's own. */
export const peeked = (d: DuelFact) => d.spd >= 1.5 && (d.es ?? 9) < 1 && !d.sg?.hd;

export type GunGroup = 'win' | 'aim' | 'placement' | 'timing' | 'choices';
export const GUN_GROUPS: { id: GunGroup; label: string; plain: string }[] = [
  { id: 'win', label: 'Winning fights', plain: 'How often your fights end with the enemy dead rather than you.' },
  { id: 'aim', label: 'Aim', plain: 'How well your bullets land once you shoot.' },
  { id: 'placement', label: 'Crosshair placement', plain: 'Where your crosshair was before you shot: the less you have to move it, the faster you kill.' },
  { id: 'timing', label: 'Who shoots first', plain: 'Getting the first shot or hit in wins most fights.' },
  { id: 'choices', label: 'Which fights you take', plain: 'Taking easy fights matters as much as aim.' },
];

const decided = (d: Duel) => d.r === 'w' || d.r === 'l';
/** A fight, not just shots in someone's direction: one of the two hit or killed the other. Without line of sight
 * (P1) shots through walls and pre-fire at an enemy look like a duel too; in pro rounds 70 % of those have no hit. */
export const engaged = (d: DuelFact) => d.h > 0 || d.eh > 0 || d.r === 'w' || d.r === 'l';
export const GUN_METRICS: GunMetric[] = [
  { id: 'duelWin', label: 'Fights won', hint: 'Of the duels that ended with one of the two killing the other, the share the player won.', unit: '%', better: 'high', value: (d) => (decided(d) ? +(d.r === 'w') : null), group: 'win', plain: 'Of your fights where someone died, how often it was the enemy.', bad: (d) => d.r === 'l', },
  { id: 'acc', label: 'Accuracy in fights', hint: 'Hits on the enemy per round fired at them, in duels.', unit: '%', better: 'high', value: (d) => d.h, weight: (d) => d.sh, group: 'aim', plain: 'Of the bullets you fired at an enemy in a fight, the share that hit them.', advice: 'Fire in short bursts at range and let the recoil settle between them; spray only up close. Learn how your main gun pulls so you can pull down against it.', drill: 'Shooting range, 10 minutes before you queue: 5 bursts of 5 rounds at a target 20 m away, then a full magazine, keeping every hit on the body.', bad: (d) => d.sh >= 5 && d.h / d.sh < 0.15, },
  { id: 'firstBullet', label: 'First bullet on target', hint: 'Duels whose first shot hit the enemy, counting only first shots fired with the enemy in sight (with a 3D map built). Pre-fires and shots without sight are counted on their own.', unit: '%', better: 'high', value: (d) => (d.sh && (!d.op || d.op.k === 'r' || d.op.k === 'c') ? +d.fb : null), group: 'aim', plain: 'How often your very first shot in a fight hit the enemy.', advice: 'A first shot misses when you fire while the crosshair is still moving. Stop, then shoot: a short pause to let the crosshair settle beats a fast miss.', drill: 'Shooting range or an aim trainer: one tap per target, only once the crosshair is still on the head. Speed up after 9 hits in 10.', bad: (d) => d.sh > 0 && !d.fb && (!d.op || d.op.k === 'r' || d.op.k === 'c'), },
  { id: 'head', label: 'Fights won by a headshot', hint: 'Of the duels the player won with a gun other than a pellet shotgun, the share ended by a headshot (the kill feed). A bullet to the head always kills, so every head hit is a headshot kill.', unit: '%', better: 'high', value: (d) => (d.r === 'w' && d.c !== 'shotgun' ? +d.hs : null), group: 'aim', plain: 'Of the fights you won, the share that ended with a headshot. One bullet to the head always kills.', advice: 'Keep the crosshair at head height all the time, also while walking and checking angles, so your first bullets go to the head and the recoil climbs over it, not into the floor.', drill: 'Custom game, 5 minutes: walk through a map holding the crosshair at head height on every door and window edge before you look past it.', bad: (d) => d.r === 'w' && !d.hs, },
  { id: 'preAim', label: 'Crosshair before the first shot', hint: 'Median degrees between the view and the enemy’s head 0.5 s before the player’s first shot at them. Under 2° is on the head; the replay is accurate to about 1.5°.', unit: '°', better: 'low', value: (d) => d.pa, median: true, cap: 45, group: 'placement', plain: "How far your crosshair was from the enemy's head half a second before you shot, in degrees. Smaller means less flicking.", advice: 'Put the crosshair where a head will appear before you see it: on the edge of the angle you are clearing, at head height. Top players place the crosshair and barely flick.', drill: 'Custom game, 5 minutes: clear each room angle by angle, stopping the crosshair on the edge of each door, window and cover at head height.', bad: (d) => d.pa !== null && d.pa > 10, },
  { id: 'onTarget', label: 'Crosshair within 6° before shooting', hint: 'Duels where the view was within 6° of the enemy’s head 0.5 s before the first shot: little or no flick needed.', unit: '%', better: 'high', value: (d) => (d.pa === null ? null : +(d.pa <= 6)), group: 'placement', plain: "How often your crosshair was already within 6° of the enemy's head just before you shot: little or no flick needed.", advice: 'Same fix as crosshair placement: clear one angle at a time with the crosshair on the edge at head height, so the enemy walks into it.', drill: 'Custom game: clear rooms angle by angle with the crosshair stopped at head height on each edge.', bad: (d) => d.pa !== null && d.pa > 6, },
  { id: 'reaction', label: 'Seeing to shooting', hint: 'Median seconds from the enemy coming into sight to the player’s first shot, in duels where they shot after seeing them (pre-fires and shots fired under 0.15 s after aside; over 1 s left out). From the map’s 3D level.', unit: 's', better: 'low', value: (d) => (d.op?.k === 'r' && d.op.dt !== null && d.op.dt <= 1 ? d.op.dt : null), median: true, group: 'timing', plain: 'How long you took to shoot once an enemy came into sight. The crosshair already on the spot makes it short.', advice: 'A slow first shot is usually a crosshair that has to travel: hold the angle where the head will appear, so seeing them and shooting are one motion.', bad: (d) => d.op?.k === 'r' && d.op.dt !== null && d.op.dt > 0.6 && d.op.dt <= 1, },
  { id: 'prefire', label: 'Pre-fired', hint: 'Of the duels the player fired in, the share where they fired before the enemy came into sight, and the enemy then did within 1 s. From the map’s 3D level.', unit: '%', better: 'none', value: (d) => (d.op ? +(d.op.k === 'p') : null), all: true, group: 'timing', plain: 'How often you fired before the enemy was in sight, at a spot they then appeared in. Neither good nor bad on its own: see the next two.', },
  { id: 'prefireHit', label: 'Pre-fires that hit', hint: 'Of the player’s pre-fires, the share that hit the enemy in that duel.', unit: '%', better: 'high', value: (d) => (d.op?.k === 'p' ? +(d.h > 0) : null), all: true, group: 'timing', plain: 'Of your pre-fires, how often you hit the enemy. A pre-fire on the right spot at head height lands as they appear.', advice: 'Pre-fire where a head will be, not where a body might be: at head height on the edge they have to cross, and only for a short burst.', bad: (d) => d.op?.k === 'p' && d.h === 0, },
  { id: 'prefireInfo', label: 'Pre-fires with information', hint: 'Of the player’s pre-fires, the share made with information first: they saw that enemy in the 5 s before, a teammate had the enemy in sight, or the enemy had fired at them.', unit: '%', better: 'high', value: (d) => (d.op?.k === 'p' ? +d.op.inf : null), all: true, group: 'choices', plain: 'Of your pre-fires, how often you knew the enemy was there: you had just seen them, a teammate had them, or they had shot at you. Pre-firing on a guess gives your position away. Sound and drones count too but are not seen here, so this reads low.', advice: 'Pre-fire when you know: after a drone spot, a call, footsteps or a shot from that spot. Otherwise hold the angle and let them come.', bad: (d) => d.op?.k === 'p' && !d.op.inf, },
  { id: 'noSight', label: 'First shots without sight', hint: 'Of the duels the player fired in, the share whose first shot was fired with the enemy out of sight from a second before to a second after: through soft walls and floors, or at a spot. Not counted in first bullet on target.', unit: '%', better: 'none', value: (d) => (d.op ? +(d.op.k === 'w') : null), all: true, group: 'choices', plain: 'How often your first shot at an enemy was fired without them in sight: through walls and floors, or at a spot. Counted apart from your first-bullet accuracy.', },
  { id: 'shotFirst', label: 'Shot first', hint: 'Duels in which the player fired at the enemy before the enemy fired at them.', unit: '%', better: 'high', value: (d) => +d.sf, group: 'timing', plain: 'How often you fired at the enemy before they fired at you.', advice: 'Make them walk into you: hold angles they have to cross, pre-fire spots where you know someone is, and peek with information from drones, cameras and sound.', bad: (d) => !d.sf && d.sh > 0, },
  { id: 'hitFirst', label: 'Hit first', hint: 'Of the duels with a hit, the share where the player landed the first one.', unit: '%', better: 'high', value: (d) => (d.hf || d.ehf ? +d.hf : null), group: 'timing', plain: 'Of the fights with a hit, how often you landed the first one.', advice: 'Landing first is shooting first plus a first shot that hits: see the advice for those two.', bad: (d) => d.ehf, },
  { id: 'caught', label: 'Caught looking away', hint: 'Duels where the enemy hit first while the player’s view was more than 20° off them.', unit: '%', better: 'low', value: (d) => (d.ve === null ? null : +(d.ehf && d.ve > 20)), group: 'placement', plain: 'How often an enemy hit you first while you were looking more than 20° away from them.', advice: "You are being shot from angles you have not cleared. Clear one angle at a time, don't turn your back on one you have not checked, and let a teammate or a gadget hold the angle you cannot watch.", bad: (d) => d.ve !== null && d.ehf && d.ve > 20, },
  { id: 'adsStart', label: 'Aimed at the start', hint: 'Duels in which the player was aiming down sights when the duel began.', unit: '%', better: 'none', value: (d) => +(d.ads >= 0.9), group: 'choices', plain: 'How often you were aiming down sights when the fight started. Neither good nor bad on its own.', },
  { id: 'hipLost', label: 'Lost while hip-firing', hint: 'Of the duels the player lost, the share they began without aiming down sights.', unit: '%', better: 'low', value: (d) => (d.r === 'l' ? +(d.ads < 0.1) : null), group: 'choices', plain: 'Of the fights you lost, how many you started without aiming down sights.', advice: 'Aim down sights before you peek or turn a corner. Hip-fire only at point-blank range with an SMG or a shotgun.', bad: (d) => d.r === 'l' && d.ads < 0.1, },
  { id: 'isolated', label: 'One fight at a time', hint: 'Duels with no other duel of the player at the same time (isolating fights).', unit: '%', better: 'high', value: (d) => +(d.ot === 0), group: 'choices', plain: 'How often you fought one enemy at a time rather than two or more at once.', advice: 'Before you peek, cut the other angles: use cover, a smoke or flash, or a teammate so only one enemy can see you. Fighting two at once loses most of the time, even for pros.', drill: 'In each round, before a peek, name the angles that can see you and close all but one.', bad: (d) => d.ot > 0 && d.r === 'l', },
  { id: 'winIsolated', label: 'Fights won, one at a time', hint: 'Duel win rate when it was the player’s only fight.', unit: '%', better: 'high', value: (d) => (decided(d) && d.ot === 0 ? +(d.r === 'w') : null), group: 'win', plain: 'Your fight win rate when it was your only fight.', },
  { id: 'winMulti', label: 'Fights won, several at once', hint: 'Duel win rate when the player fought another enemy at the same time.', unit: '%', better: 'high', value: (d) => (decided(d) && d.ot > 0 ? +(d.r === 'w') : null), group: 'win', plain: 'Your fight win rate when you were fighting another enemy at the same time.', },
  { id: 'bulletsToKill', label: 'Rounds fired per fight won', hint: 'Rounds the player fired at the enemy in duels they won.', unit: '', better: 'low', value: (d) => (d.r === 'w' && d.sh ? d.sh : null), cap: 60, group: 'aim', plain: 'Rounds you fired at the enemy in each fight you won. Fewer means cleaner kills, fewer reloads and less time exposed.', advice: 'Aim for the head and shoot in bursts: the head takes one bullet, the body several.', bad: (d) => d.r === 'w' && d.sh > 10, },
  { id: 'spam', label: 'Shooting without a fight', hint: 'Of the player’s shots at enemies, the share in exchanges where neither hit the other (shots through walls, pre-fire, misses at range). Not counted in the other numbers.', unit: '%', better: 'none', value: (d) => (d.sh ? +!engaged(d) : null), all: true, group: 'choices', plain: 'Share of your shots at enemies where neither of you hit the other: pre-fires, shots through walls and misses at range. Not counted in the other numbers.', },
  // health barely decides a fight in a one-shot headshot game, so it is shown but not judged
  { id: 'disadvantage', label: 'Fights taken hurt', hint: 'Duels begun with under 50 health.', unit: '%', better: 'none', value: (d) => (d.hp > 0 ? +(d.hp < 50) : null), group: 'choices', plain: 'How often you took a fight with less than half your health. Shown for context: one headshot kills at any health, so the situation matters far more than your health.', },
  { id: 'needless', label: 'Peeks you did not need', hint: 'Fights taken while ahead in players with time on your side, where you moved into an enemy holding still.', unit: '%', better: 'low', value: (d) => (d.ah !== undefined && d.ah >= 1 && d.clk && (d.row.rf.plant === null || d.row.rf.v >= PLANT_FACTS) ? +peeked(d) : null), group: 'choices', plain: 'Of your fights while your team had more players and the clock was on your side (defending before the plant, attacking after it), how often you walked into an enemy who was holding still. They have to come to you: hold a cross with a teammate and let them.', advice: 'When you are up in players and they must plant or defuse, stop hunting. Hold an angle your teammate can also see, and make them walk into both of you.', bad: (d) => peeked(d), },
];
export const GUN_METRIC = new Map(GUN_METRICS.map((m) => [m.id, m]));

/** Every duel of the rows. */
export function duels(rows: Row[]): Duel[] {
  return memo(rows, 'duels', () => duelsNow(rows));
}
function duelsNow(rows: Row[]): Duel[] {
  const out: Duel[] = [];
  for (const row of rows) for (const d of row.pf.du ?? []) out.push({ ...d, row });
  return out;
}

const classKey = (d: Duel) => d.c || '?';
const gunKey = (d: Duel) => d.w || '?';

type Acc = { n: number; num: number; den: number; sq: number; vals: number[] };
function accumulate(ds: Duel[], m: GunMetric, key: (d: Duel) => string): Map<string, Acc> {
  const by = new Map<string, Acc>();
  for (const d of ds) {
    if (!m.all && !engaged(d)) continue;
    let v = m.value(d);
    if (v === null || !Number.isFinite(v)) continue;
    const w = m.weight ? m.weight(d) : 1;
    if (!w) continue;
    if (m.cap !== undefined) v = Math.min(v, m.cap);
    const k = key(d), a = by.get(k) ?? { n: 0, num: 0, den: 0, sq: 0, vals: [] };
    a.n++; a.num += v; a.den += w; a.sq += m.weight ? 0 : v * v; a.vals.push(v);
    by.set(k, a);
  }
  return by;
}
const merge = (as: Iterable<Acc>): Acc => {
  const t: Acc = { n: 0, num: 0, den: 0, sq: 0, vals: [] };
  for (const a of as) { t.n += a.n; t.num += a.num; t.den += a.den; t.sq += a.sq; t.vals.push(...a.vals); }
  return t;
};
const median = (v: number[]) => { if (!v.length) return NaN; const s = [...v].sort((a, b) => a - b), k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const mean = (a: Acc) => (a.den ? a.num / a.den : NaN);
const isRate = (m: GunMetric) => m.unit === '%';

export type GunStat = {
  n: number;          // counted duels (ratio metrics: the denominator, e.g. rounds fired)
  duels: number;      // counted duels
  value: number;      // the player's value (mean, ratio or median)
  shown: number;      // what to show: the median for median metrics, else value
  lobby: number;      // the lobby's value in the player's weapon mix
  pros: number;       // the pros' value in the player's gun mix (per gun where they have PRO_GUN_MIN duels)
  z: number;          // standard errors from the lobby (positive: higher)
};

/** The player's value of a metric against the lobby (by class) and pros (by gun or class), in the player's mix. */
export function gunStat(subject: Duel[], lobby: Duel[], pros: Duel[], m: GunMetric): GunStat {
  return memo(subject, `stat:${m.id}:${idOf(lobby)}:${idOf(pros)}`, () => gunStatNow(subject, lobby, pros, m));
}
function gunStatNow(subject: Duel[], lobby: Duel[], pros: Duel[], m: GunMetric): GunStat {
  const mine = accumulate(subject, m, classKey), total = merge(mine.values());
  const value = mean(total);
  const shown = m.median ? median(total.vals) : value;
  // the lobby, reweighted to the player's classes
  const lob = memo(lobby, `acc:${m.id}`, () => accumulate(lobby, m, classKey));
  let lv = 0, lw = 0, lsq = 0;
  for (const [k, a] of mine) {
    const b = lob.get(k);
    if (!b || !b.den) continue;
    const bm = mean(b);
    lv += bm * a.den; lw += a.den;
    lsq += (b.sq / b.n - bm * bm) * a.den;
  }
  const lobbyValue = lw ? lv / lw : NaN;
  const lobbyMedian = m.median ? median([...mine.keys()].flatMap((k) => lob.get(k)?.vals ?? [])) : lobbyValue;
  // pros: per gun with enough duels, else per class
  const proGun = memo(pros, `gun:${m.id}`, () => accumulate(pros, m, gunKey)), proClass = memo(pros, `acc:${m.id}`, () => accumulate(pros, m, classKey));
  const proN = memo(pros, 'perGun', () => { const n = new Map<string, number>(); for (const d of pros) n.set(gunKey(d), (n.get(gunKey(d)) ?? 0) + 1); return n; });
  const mineGun = accumulate(subject, m, (d) => `${classKey(d)}|${gunKey(d)}`);
  let pv = 0, pw = 0; const pvals: number[] = [];
  for (const [k, a] of mineGun) {
    const [c, g] = k.split('|');
    const b = (proN.get(g) ?? 0) >= PRO_GUN_MIN ? proGun.get(g) : proClass.get(c);
    if (!b || !b.den) continue;
    pv += mean(b) * a.den; pw += a.den; if (m.median) pvals.push(...b.vals);
  }
  const prosValue = pw ? (m.median ? median(pvals) : pv / pw) : NaN;
  // z: rates by the binomial error, means by the lobby's spread, both at the player's count
  const sd = isRate(m) ? Math.sqrt(Math.max(0, lobbyValue * (1 - lobbyValue))) : Math.sqrt(Math.max(0, lw ? lsq / lw : NaN));
  const n = m.weight ? total.den : total.n;
  const z = n && Number.isFinite(sd) && sd > 0 && Number.isFinite(lobbyValue) ? (value - lobbyValue) / (sd / Math.sqrt(n)) : 0;
  return { n, duels: total.n, value, shown, lobby: m.median ? lobbyMedian : lobbyValue, pros: prosValue, z };
}

export function fmtGun(m: GunMetric, v: number): string {
  if (!Number.isFinite(v)) return '–';
  if (m.unit === '%') return `${Math.round(v * 100)}%`;
  if (m.unit === '°') return `${v.toFixed(1)}°`;
  if (m.unit === 's') return `${v.toFixed(2)} s`;
  return v.toFixed(1);
}

/** Fight types: duel win rate by distance and by how many fights at once, for the player and the lobby. */
export type FightType = { key: string; label: string; n: number; won: number; lobbyN: number; lobbyWon: number };
export function fightTypes(subject: Duel[], lobby: Duel[]): FightType[] {
  const types: { key: string; label: string; test: (d: Duel) => boolean }[] = [
    { key: 'd0', label: 'Close, under 5 m', test: (d) => d.dst < 5 },
    { key: 'd5', label: '5 to 15 m', test: (d) => d.dst >= 5 && d.dst < 15 },
    { key: 'd15', label: '15 to 30 m', test: (d) => d.dst >= 15 && d.dst < 30 },
    { key: 'd30', label: 'Over 30 m', test: (d) => d.dst >= 30 },
    { key: 'sf', label: 'You shot first', test: (d) => d.sf },
    { key: 'esf', label: 'They shot first', test: (d) => !d.sf && d.sh > 0 },
    { key: 'iso', label: 'One fight at a time', test: (d) => d.ot === 0 },
    { key: 'multi', label: 'Several enemies at once', test: (d) => d.ot > 0 },
    { key: 'down', label: 'Your team a player down or more', test: (d) => d.man < 0 },
  ];
  return types.map(({ key, label, test }) => {
    const s = subject.filter((d) => decided(d) && test(d)), l = lobby.filter((d) => decided(d) && test(d));
    return { key, label, n: s.length, won: s.filter((d) => d.r === 'w').length, lobbyN: l.length, lobbyWon: l.filter((d) => d.r === 'w').length };
  });
}

/** A metric as a finding: a strength (clearly better than the lobby) or something to work on (clearly worse than the
 * lobby, or else well behind pros), with up to three duels that show it. */
export type GunFinding = { m: GunMetric; g: GunStat; kind: 'strength' | 'lobby' | 'pros'; examples: Duel[] };

/** z beyond this is a clear difference from the lobby; the app's other numbers use 2 for "better / worse". */
export const CLEAR_Z = 2;
/** z beyond this (but not CLEAR_Z) is a likely difference: enough to suggest working on it, said as "probably". */
export const LIKELY_Z = 1.5;
/** Behind pros by this share of the pro value (rates: points of the rate) counts as a gap worth working on. */
const PRO_GAP = 0.1;

/** How much better than `base` a value is, in the metric's direction, relative to the base (0.1 = 10 % better). */
export function ahead(m: GunMetric, v: number, base: number): number {
  if (!Number.isFinite(v) || !Number.isFinite(base) || m.better === 'none') return 0;
  const d = m.better === 'high' ? v - base : base - v;
  return m.unit === '%' ? d : d / Math.max(Math.abs(base), 1e-9);
}

export function gunFindings(subject: Duel[], lobby: Duel[], pros: Duel[]): { strengths: GunFinding[]; work: GunFinding[] } {
  return memo(subject, `find:${idOf(lobby)}:${idOf(pros)}`, () => gunFindingsNow(subject, lobby, pros));
}
function gunFindingsNow(subject: Duel[], lobby: Duel[], pros: Duel[]): { strengths: GunFinding[]; work: GunFinding[] } {
  const strengths: GunFinding[] = [], lobbyWork: GunFinding[] = [], proWork: GunFinding[] = [];
  for (const m of GUN_METRICS) {
    if (m.better === 'none') continue;
    const g = gunStat(subject, lobby, pros, m);
    if (g.duels < GUNFIGHT_MIN) continue;
    const good = m.better === 'high' ? g.z : -g.z;
    const examples = m.bad ? subject.filter((d) => (m.all || engaged(d)) && m.bad!(d)).sort((a, b) => b.row.m.time.localeCompare(a.row.m.time)).slice(0, 3) : [];
    if (good >= CLEAR_Z) strengths.push({ m, g, kind: 'strength', examples: [] });
    else if (!m.advice) continue;
    else if (good <= -LIKELY_Z) lobbyWork.push({ m, g, kind: 'lobby', examples });
    else if (ahead(m, g.shown, g.pros) <= -PRO_GAP) proWork.push({ m, g, kind: 'pros', examples });
  }
  const zOf = (f: GunFinding) => (f.m.better === 'high' ? f.g.z : -f.g.z);
  strengths.sort((a, b) => zOf(b) - zOf(a));
  lobbyWork.sort((a, b) => zOf(a) - zOf(b));
  proWork.sort((a, b) => ahead(a.m, a.g.shown, a.g.pros) - ahead(b.m, b.g.shown, b.g.pros));
  return { strengths: strengths.slice(0, 3), work: [...lobbyWork, ...proWork].slice(0, 3) };
}
