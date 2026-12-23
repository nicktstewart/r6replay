// Gunfights: aim and duel numbers from the duels in the round facts (facts.ts DuelFact; docs/COACHING.md). Every
// number is pooled over duels, not averaged per round, and compared like for like: the lobby (the other players of
// the same rounds) by weapon class, pros by gun when the Tier 1 pack has enough duels with it, else by class.
// The comparison value is the baseline's rate in each class (or gun) weighted by how often
// the player fought with it, so an SMG player is not measured against rifles.
//
// Self-contained apart from type imports, like coach.ts.
import { HABIT_FACTS, HEAR_FACTS, PLANT_FACTS, type DuelFact } from './facts';
import { idOf, memo, type Row } from './coach';
import { isOwn, matchDelay, OWN_FIX } from './ownview';
import { steadyZ } from './steady';

/** A pro gun gets its own comparison from this many pro duels with it. */
export const PRO_GUN_MIN = 300;
/** A metric is judged from this many of the player's counted duels. */
export const GUNFIGHT_MIN = 20;

/** `lag`: the player recorded this round, and their shots are this many ms ahead of what they did (ownview.ts). */
export type Duel = DuelFact & { row: Row; lag?: number };

export type GunMetric = {
  id: string; label: string; hint: string;
  unit: '%' | '°' | 's' | '';
  better: 'high' | 'low' | 'none';
  /** The value of one duel (rate metrics: 0 or 1; null: the duel does not count) and, for ratios, its weight. */
  value: (d: Duel) => number | null;
  weight?: (d: Duel) => number;   // ratio metrics: value is the numerator, weight the denominator (e.g. hits / shots)
  own?: (lag: number) => number;  // taken off the recorder's value in each duel, and off the weight (ownview.ts)
  ownWeight?: (lag: number) => number;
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

/** The first shot was in line with the body: half a body's width and a little. */
const onBody = (d: DuelFact) => d.fo![0] <= 0.25;
const decided = (d: Duel) => d.r === 'w' || d.r === 'l';
/** A fight, not just shots in someone's direction: one of the two hit or killed the other. Without line of sight
 * (P1) shots through walls and pre-fire at an enemy look like a duel too; in pro rounds 70 % of those have no hit. */
export const engaged = (d: DuelFact) => d.h > 0 || d.eh > 0 || d.r === 'w' || d.r === 'l';
export const GUN_METRICS: GunMetric[] = [
  { id: 'duelWin', label: 'Fights won', hint: 'Of the duels that ended with one of the two killing the other, the share the player won.', unit: '%', better: 'high', value: (d) => (decided(d) ? +(d.r === 'w') : null), group: 'win', plain: 'Of your fights where someone died, how often it was the enemy.', bad: (d) => d.r === 'l', },
  { id: 'acc', label: 'Accuracy in fights', hint: 'Hits on the enemy per round fired at them, in duels.', unit: '%', better: 'high', value: (d) => d.h, weight: (d) => d.sh, ownWeight: OWN_FIX.shots, group: 'aim', plain: 'Of the bullets you fired at an enemy in a fight, the share that hit them.', advice: 'Fire in short bursts at range and let the recoil settle between them; spray only up close. Learn how your main gun pulls so you can pull down against it.', drill: 'Shooting range, 10 minutes before you queue: 5 bursts of 5 rounds at a target 20 m away, then a full magazine, keeping every hit on the body.', bad: (d) => d.sh >= 5 && d.h / d.sh < 0.15, },
  { id: 'firstOn', label: 'First shot on the body', hint: 'Fights whose first shot was in line with the enemy’s body (within 25 cm of its middle), counting only first shots fired with the enemy in sight. From the line of the bullet, so what stood in between is not counted. Needs the map’s 3D level. Pre-fires and shots without sight are counted on their own.', unit: '%', better: 'high', value: (d) => (d.fo && (d.op?.k === 'r' || d.op?.k === 'c') ? +onBody(d) : null), own: OWN_FIX.firstOn, group: 'aim', plain: 'How often your crosshair was on the enemy’s body when you fired your first shot at them. Pre-fires do not count.', advice: 'This is mouse control, not game sense: how cleanly you flick onto a target. An aim trainer improves it faster than matches do.', drill: 'Aimlabs, before you queue: Siege Six Shot 1.5x. Aim down sights and flick from target to target; accuracy first, then speed.', bad: (d) => !!d.fo && !onBody(d) && (d.op?.k === 'r' || d.op?.k === 'c'), },
  { id: 'head', label: 'Fights won by a headshot', hint: 'Of the duels the player won with a gun other than a pellet shotgun, the share ended by a headshot (the kill feed). A bullet to the head always kills, so every head hit is a headshot kill.', unit: '%', better: 'high', value: (d) => (d.r === 'w' && d.c !== 'shotgun' ? +d.hs : null), group: 'aim', plain: 'Of the fights you won, the share that ended with a headshot. One bullet to the head always kills.', advice: 'Keep the crosshair at head height all the time, also while walking and checking angles, so your first bullets go to the head and the recoil climbs over it, not into the floor.', drill: 'Custom game, 5 minutes: walk through a map holding the crosshair at head height on every door and window edge before you look past it.', bad: (d) => d.r === 'w' && !d.hs, },
  { id: 'preAim', label: 'Crosshair before the first shot', hint: 'Median degrees between the view and the enemy’s head 0.5 s before the player’s first shot at them. Under 2° is on the head; the replay is accurate to about 1.5°.', unit: '°', better: 'low', value: (d) => d.pa, median: true, cap: 45, group: 'placement', plain: "How far your crosshair was from the enemy's head half a second before you shot, in degrees. Smaller means less flicking.", advice: 'Put the crosshair where a head will appear before you see it: on the edge of the angle you are clearing, at head height. Top players place the crosshair and barely flick.', drill: 'Custom game, 5 minutes: clear each room angle by angle, stopping the crosshair on the edge of each door, window and cover at head height.', bad: (d) => d.pa !== null && d.pa > 10, },
  { id: 'height', label: 'Crosshair height', hint: 'Median degrees the crosshair was above or below the enemy’s head when they came into sight, in fights where the player was looking that way (within 30°). From the map’s 3D level.', unit: '°', better: 'low', value: (d) => (d.sg?.v !== undefined && d.sg.s !== null && (d.sg.lk ?? 99) <= 30 ? Math.abs(d.sg.v) : null), median: true, cap: 30, group: 'placement', plain: 'How far above or below head height your crosshair was when the enemy came into sight. In ranked rounds, fights that start within 2° of the head are won 6 times in 10; 10° or more too low, 4 or 5 in 10.', advice: 'Keep the crosshair at head height all the time, also while walking. The second bar of a barricaded door is about head height; raise or lower it on stairs and when you crouch.', drill: 'Custom game, 5 minutes: walk your main sites without looking at the floor once, the crosshair on head height at every door and corner.', bad: (d) => (d.sg?.v ?? 0) <= -6 && d.sg!.s !== null && (d.sg!.lk ?? 99) <= 30, },
  { id: 'sprintFight', label: 'Sprinting into fights', hint: 'Fights the player was still sprinting into in the half second before they began.', unit: '%', better: 'low', value: (d) => (d.row.rf.v >= HABIT_FACTS ? +!!d.spr : null), group: 'choices', plain: 'How often you were still sprinting when a fight started. In ranked rounds those fights are won about 1 time in 4.', advice: 'Stop sprinting one corner earlier than feels natural. If an enemy could be behind the next door, walk with your gun up.', bad: (d) => !!d.spr, },
  { id: 'loudRun', label: 'Sprinting within earshot', hint: 'Fights in which the enemy could hear at least three of the player’s sprinting steps in the 6 s before: on the same floor, within 15 m, with no gunfire over them. Walls are not counted. 15 m was measured in a live recording.', unit: '%', better: 'low', value: (d) => (d.row.rf.v >= HEAR_FACTS ? +!!d.ld : null), group: 'choices', plain: 'How often the enemy could hear you sprinting just before a fight. In ranked rounds those fights are won about 4 times in 10, the others 5 in 10.', advice: 'Sprinting carries about 15 m, walking about 10. Sprint to cross open ground early, and walk once you are two rooms from anyone.', drill: 'For one session, let go of sprint as soon as you are inside the building.', bad: (d) => !!d.ld, },
  { id: 'heardFace', label: 'Turning to footsteps', hint: 'Of the fights where the player could hear the enemy’s footsteps for 1.5 s or more before (walking within 10 m or sprinting within 15 m on the same floor, at least three steps, no gunfire over them, not on a camera), the share where they were looking within 45° of them when it began. Walls are not counted.', unit: '%', better: 'high', value: (d) => ((d.hr ?? 0) >= 1.5 ? +(d.ha! <= 45) : null), group: 'timing', plain: 'When you could hear an enemy coming, how often you were facing them when the fight began. In ranked rounds, players who were won 57% of those fights; the others 15%.', advice: 'When you hear steps, stop moving: your own steps cover theirs. Turn your crosshair to the door or corner they have to use.', drill: 'For one session, stop for a second every time you hear a step, and say where it came from before you move.', bad: (d) => (d.hr ?? 0) >= 1.5 && d.ha! > 45, },
  { id: 'hug', label: 'Hugging the corner', hint: 'Of the fights that opened round a corner, the share where the player stood within 1 m of it and the enemy more than twice as far back. From the map’s 3D level.', unit: '%', better: 'low', value: (d) => (d.sg?.cn ? +(d.sg.cn[0] < 1 && d.sg.cn[1] > 2 * d.sg.cn[0]) : null), group: 'placement', plain: 'How often you stood right against the corner while the enemy was further back from it. Whoever hugs the corner is seen first.', advice: 'Take a step or two back from the wall before you peek or hold it. You see the same angle, and they have to come further out to see you.', bad: (d) => !!d.sg?.cn && d.sg.cn[0] < 1 && d.sg.cn[1] > 2 * d.sg.cn[0], },
  { id: 'stillSwung', label: 'Standing still when swung', hint: 'Fights where the player held still in full view (head, chest and legs) while the enemy moved into them. From the map’s 3D level.', unit: '%', better: 'low', value: (d) => (d.sg?.vis !== undefined ? +(d.sg.hd && (d.es ?? 0) >= 1.5 && d.sg.vis === 3) : null), group: 'placement', plain: 'How often you stood still in full view while the enemy was the one moving into you.', advice: 'Hold with part of you behind cover, or wait out of sight for a camera or a gadget and be the one who swings.', bad: (d) => !!d.sg?.hd && (d.es ?? 0) >= 1.5 && d.sg.vis === 3, },
  { id: 'gadgetFirst', label: 'Gadget before the fight', hint: 'Attack fights with a gadget thrown or launched by the player in the 6 s before: grenades, flashes, smokes, and operator gadgets that work from a distance. Placed gadgets do not count.', unit: '%', better: 'high', value: (d) => (d.row.pf.side === 'A' && d.row.rf.v >= HABIT_FACTS ? +(d.gb !== undefined && d.gb <= 6) : null), group: 'choices', plain: 'On attack, how often you threw or launched something in the 6 s before a fight: a grenade, a flash, a smoke or an operator gadget that works from a distance.', advice: 'Before you enter a room someone may be in, throw first and go in right behind it.' },
  { id: 'reaction', label: 'Seeing to shooting', hint: 'Median seconds from the enemy coming into sight to the player’s first shot, in duels where they shot after seeing them (pre-fires and shots fired under 0.15 s after aside; over 1 s left out). From the map’s 3D level.', unit: 's', better: 'low', value: (d) => (d.op?.k === 'r' && d.op.dt !== null && d.op.dt <= 1 ? d.op.dt : null), median: true, group: 'timing', plain: 'How long you took to shoot once an enemy came into sight. The crosshair already on the spot makes it short.', advice: 'A slow first shot is usually a crosshair that has to travel: hold the angle where the head will appear, so seeing them and shooting are one motion.', bad: (d) => d.op?.k === 'r' && d.op.dt !== null && d.op.dt > 0.6 && d.op.dt <= 1, },
  { id: 'prefire', label: 'Pre-fired', hint: 'Of the duels the player fired in, the share where they fired before the enemy came into sight, and the enemy then did within 1 s. From the map’s 3D level.', unit: '%', better: 'none', value: (d) => (d.op ? +(d.op.k === 'p') : null), all: true, group: 'timing', plain: 'How often you fired before the enemy was in sight, at a spot they then appeared in. What counts is whether it found them: see the next number.', },
  { id: 'prefireHit', label: 'Early shots that hit', hint: 'Of the duels whose first shot was fired before the enemy was in sight, or through a wall, the share in which the player hit them.', unit: '%', better: 'high', value: (d) => (d.op?.k === 'p' || d.op?.k === 'w' ? +(d.h > 0) : null), all: true, group: 'timing', plain: 'When you fired before you could see the enemy, or through a wall, how often you hit them. A tag counts, not only a kill: a pre-fire that finds someone is a good one.', advice: 'Pre-fire where a head will be, not where a body might be: at head height on the edge they have to cross, and only for a short burst.', bad: (d) => d.op?.k === 'p' && d.h === 0, },
  { id: 'prefireInfo', label: 'Pre-fires with information', hint: 'Of the player’s pre-fires, the share made with information first: they saw that enemy in the 5 s before, a teammate had the enemy in sight, or the enemy had fired at them.', unit: '%', better: 'high', value: (d) => (d.op?.k === 'p' ? +d.op.inf : null), all: true, group: 'choices', plain: 'Of your pre-fires, how often you knew the enemy was there: you had just seen them, a teammate had them, or they had shot at you. Pre-firing on a guess gives your position away. Sound and drones count too but are not seen here, so this reads low.', advice: 'Pre-fire when you know: after a drone spot, a call or a shot from that spot. Otherwise hold the angle and let them come.', bad: (d) => d.op?.k === 'p' && !d.op.inf, },
  { id: 'noSight', label: 'First shots without sight', hint: 'Of the duels the player fired in, the share whose first shot was fired with the enemy out of sight from a second before to a second after: through soft walls and floors, or at a spot. Not counted in first bullet on target.', unit: '%', better: 'none', value: (d) => (d.op ? +(d.op.k === 'w') : null), all: true, group: 'choices', plain: 'How often your first shot at an enemy was fired without them in sight: through walls and floors, or at a spot. Counted apart from your first-bullet accuracy.', },
  { id: 'shotFirst', label: 'Shot first', hint: 'Duels in which the player fired at the enemy before the enemy fired at them.', unit: '%', better: 'high', value: (d) => +d.sf, own: OWN_FIX.shotFirst, group: 'timing', plain: 'How often you fired at the enemy before they fired at you.', advice: 'Make them walk into you: hold angles they have to cross, pre-fire spots where you know someone is, and peek with information from drones, cameras and sound.', bad: (d) => !d.sf && d.sh > 0, },
  { id: 'caught', label: 'Caught looking away', hint: 'Duels where the enemy hit first while the player’s view was more than 20° off them.', unit: '%', better: 'low', value: (d) => (d.ve === null ? null : +(d.ehf && d.ve > 20)), own: OWN_FIX.caught, group: 'placement', plain: 'How often an enemy hit you first while you were looking more than 20° away from them.', advice: "You are being shot from angles you have not cleared. Clear one angle at a time, don't turn your back on one you have not checked, and let a teammate or a gadget hold the angle you cannot watch.", bad: (d) => d.ve !== null && d.ehf && d.ve > 20, },
  { id: 'adsStart', label: 'Aimed at the start', hint: 'Duels in which the player was aiming down sights when the duel began.', unit: '%', better: 'none', value: (d) => +(d.ads >= 0.9), group: 'choices', plain: 'How often you were aiming down sights when the fight started. Neither good nor bad on its own.', },
  { id: 'hipLost', label: 'Lost while hip-firing', hint: 'Of the duels the player lost, the share they began without aiming down sights.', unit: '%', better: 'low', value: (d) => (d.r === 'l' ? +(d.ads < 0.1) : null), group: 'choices', plain: 'Of the fights you lost, how many you started without aiming down sights.', advice: 'Aim down sights before you peek or turn a corner. Hip-fire only at point-blank range with an SMG or a shotgun.', bad: (d) => d.r === 'l' && d.ads < 0.1, },
  { id: 'isolated', label: 'One fight at a time', hint: 'Duels with no other duel of the player at the same time (isolating fights).', unit: '%', better: 'high', value: (d) => +(d.ot === 0), group: 'choices', plain: 'How often you fought one enemy at a time rather than two or more at once.', advice: 'Before you peek, cut the other angles: use cover, a smoke or flash, or a teammate so only one enemy can see you. Fighting two at once loses most of the time, even for pros.', drill: 'In each round, before a peek, name the angles that can see you and close all but one.', bad: (d) => d.ot > 0 && d.r === 'l', },
  { id: 'winIsolated', label: 'Fights won, one at a time', hint: 'Duel win rate when it was the player’s only fight.', unit: '%', better: 'high', value: (d) => (decided(d) && d.ot === 0 ? +(d.r === 'w') : null), group: 'win', plain: 'Your fight win rate when it was your only fight.', },
  { id: 'winMulti', label: 'Fights won, several at once', hint: 'Duel win rate when the player fought another enemy at the same time.', unit: '%', better: 'high', value: (d) => (decided(d) && d.ot > 0 ? +(d.r === 'w') : null), group: 'win', plain: 'Your fight win rate when you were fighting another enemy at the same time.', },
  { id: 'bulletsToKill', label: 'Rounds fired per fight won', hint: 'Rounds the player fired at the enemy in duels they won.', unit: '', better: 'low', value: (d) => (d.r === 'w' && d.sh ? d.sh : null), cap: 60, own: OWN_FIX.shotsWon, group: 'aim', plain: 'Rounds you fired at the enemy in each fight you won. Fewer means cleaner kills, fewer reloads and less time exposed.', advice: 'Aim for the head and shoot in bursts: the head takes one bullet, the body several.', bad: (d) => d.r === 'w' && d.sh > 10, },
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
  for (const row of rows) { const lag = isOwn(row) ? { lag: matchDelay(row.m) } : {}; for (const d of row.pf.du ?? []) out.push({ ...d, row, ...lag }); }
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
    let w = m.weight ? m.weight(d) : 1;
    if (!w) continue;
    if (m.cap !== undefined) v = Math.min(v, m.cap);
    if (d.lag !== undefined) { if (m.own) v -= m.own(d.lag); if (m.ownWeight) w -= m.ownWeight(d.lag); }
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

/** z beyond this is a clear difference from the lobby; the app's other numbers use 2 for "better / worse". */
export const CLEAR_Z = 2;
/** z beyond this (but not CLEAR_Z) is a likely difference: enough to suggest working on it, said as "probably". */
export const LIKELY_Z = 1.5;
/** What the player clearly does better than the lobby. What to work on comes from the focus areas (focus.ts), so the
 * app gives one set of advice. */
export function gunStrengths(subject: Duel[], lobby: Duel[], pros: Duel[]): { m: GunMetric; g: GunStat }[] {
  return memo(subject, `strengths:${idOf(lobby)}:${idOf(pros)}`, () => GUN_METRICS.filter((m) => m.better !== 'none').map((m) => ({ m, g: gunStat(subject, lobby, pros, m) }))
    .map((x) => ({ ...x, good: x.m.better === 'high' ? x.g.z : -x.g.z })).map((x) => ({ ...x, good: steadyZ(x.m.id, x.good, x.g.duels) })).filter((x) => x.g.duels >= GUNFIGHT_MIN && x.good >= CLEAR_Z)
    .sort((a, b) => b.good - a.good).slice(0, 5));
}
