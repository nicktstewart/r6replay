// Facts: the compact numbers the analytics need from one round export (r6-dissect -m), per player. Computed once
// when a round is stored and kept in the space's index, so the analytics never reopen the big round files.
//
// Self-contained and erasable TypeScript only (no imports, enums or namespaces): the Tier 1 pack builder
// (scripts/build-tier1-pack.mjs) imports this file directly with Node's type stripping.

/** Bump when a fact's definition changes: stored rounds then get their facts again from their stored export. */
export const FACTS_VERSION = 16;
/** From this version rounds say what players could hear (footsteps, docs/COACHING.md "Hearing"). */
export const HEAR_FACTS = 10;
/** From this version the plant's time is right (before it, every plant read as the start of prep, and with it late
 * kills, deaths after the plant, late plants and whose side the clock was on). */
export const PLANT_FACTS = 7;

/** From this version a round has the habits (PlayerFacts.hb) and the death review (PlayerFacts.dth). */
export const HABIT_FACTS = 8;

export type Side = 'A' | 'D';

/** One player in one round. Times are seconds into the action phase (negative in prep). */
export type PlayerFacts = {
  p: string;            // profile ID (the account; stable across name changes)
  u: string;            // username at the time
  t: number;            // team index
  side: Side;
  op: string;           // operator
  won: boolean;         // the player's team won the round
  k: number;            // kills of enemies
  d: 0 | 1;             // died
  a: number;            // assists
  hs: number;           // headshot kills
  tk: number;           // team kills
  ek: boolean;          // made the round's first kill
  ed: boolean;          // was the round's first death
  dt: number | null;    // time of death
  fk: number | null;    // time of the first kill
  tr: boolean;          // died and was traded (a teammate killed the killer within TRADE_S)
  tw: number;           // kills that traded a teammate's death within TRADE_S
  kost: boolean;        // kill, assist, survived, traded or planted
  cv: number;           // clutch: enemies alive when the player became the team's last one alive (0: none)
  cw: boolean;          // won that clutch
  iso: number | null;   // at death: metres to the nearest living teammate (-1: none alive; null: survived)
  sp: number | null;    // average metres to the nearest living teammate in the action phase
  mv: number;           // metres moved in the action phase
  far: number | null;   // average metres from the own team's centre in the action phase
  obs: number;          // seconds on cameras or a drone in the action phase
  obsPrep: number;      // seconds on cameras or a drone in prep
  dr: number;           // drones launched
  gu: number;           // gadgets thrown or deployed
  rf: number;           // reinforcements placed
  dmg: number;          // damage taken
  dn: number;           // times downed
  rv: number;           // revives given
  sh: number;           // shots fired
  rl: number;           // reloads
  rlHalf: number;       // reloads begun with half the magazine or more left
  dRl: boolean;         // died while reloading
  pl: boolean;          // planted the defuser
  df: boolean;          // disabled the defuser
  early: boolean;       // died in the first EARLY_S of the action phase
  lateK: number;        // kills in the last LATE_S of the round or after the plant
  dist: number;         // average metres of the player's kills
  cvT: number | null;   // time the player became the team's last one alive
  cvDie: boolean;       // died within 10 s of becoming the last one alive
  advR: boolean;        // was alive while the team was 2+ players up and the enemy had 2 or fewer alive
  adv: boolean;         // died in that state
  info: boolean;        // launched a drone or watched a drone or camera in the action phase before the first fight
  contact: boolean;     // took part in a fight (a kill, a death or damage taken in the action phase)
  ppd: boolean;         // attacker who died after the plant, before any disable began
  repeek: boolean;      // died within 10 s of an own kill, within 2 m of where that kill was made
  nearMD: number;       // teammates who died within 15 m of the player while the player was alive
  nearTr: number;       // of those, the ones the player traded within TRADE_S
  nearTry?: number;     // of those, the ones whose killer the player fought (shot at, was shot by, or killed) within TRADE_S: went for the trade, won or not
  du?: DuelFact[];      // the player's duels (exports with duels only; docs/COACHING.md, "The duel")
  spc?: SpaceFact;      // space over the round, from the map's 3D level (desktop, withSight)
  dth?: DeathFact;      // the player's death, for the death review (killed by an enemy)
  hb?: HabitFact;       // habits over the round (docs/COACHING.md, "Habits")
  hs3?: SightHabit;     // habits that need the map's 3D level (desktop, withSight)
  ev?: CoachEvent[];    // moments a coach would point at, with their time (docs/COACHING.md, "Coaching events")
};

/**
 * One moment of a player's round: its kind, when (seconds into the action phase), and what came of it.
 * - `sp` marked as spotted outside a fight: metres from there 8 s later
 * - `dl` got off their own drone, 8 m or more from it: 1 went to the space it had shown within 20 s, 0 did not
 * - `id` attack, before the plant: stood still off cameras with no enemy within 12 m, for this many seconds
 * - `tr` traded a teammate (killed their killer within TRADE_S)
 * - `fl` / `tp` own flash near an enemy / own trap set off: 0 did nothing, 1 pushed or fought, 2 got a kill off it
 * - `pa` defence, an enemy began to plant: 0 nowhere near, 1 near or fighting, 2 killed the planter
 * - `qs` defence, a teammate died 15 m or more away with no attacker within 15 m of the player, who was not at the site:
 *   0 stayed on the quiet side, 1 went towards the push, 2 went back to the site within 12 s (left out when attackers came first)
 * - `pv` behind in players with the clock against the team, and took no fight from here on
 */
export type CoachEvent = [kind: 'sp' | 'dl' | 'id' | 'tr' | 'fl' | 'tp' | 'pa' | 'pv' | 'qs', t: number, v: number];

/** Seconds between an own kill and the death from which staying on the spot was a choice: react, then clear 2 m. */
export const REFRAG_MIN = 1.5;

/** What a coach would ask about a death. Times in seconds, distances in metres. */
export type DeathFact = {
  by: string;           // the killer
  bo: string;           // their operator
  bw: string;           // their weapon
  hs: boolean;          // a headshot
  bl?: true;            // downed and never finished off: bled out
  dst: number;          // metres between the two
  spr: boolean;         // the player was sprinting in the half second before
  st: number;           // stance: 1 standing, 0 crouched, -1 prone
  spd: number;          // m/s
  man: number;          // own team minus enemies alive just before
  clk: boolean;         // time was on the player's side
  sk: number | null;    // seconds since the player's own last kill
  skm: number | null;   // metres moved since it
  rl: boolean;          // reloading
  car: number;          // throwables carried at the start of the round (0: none, or placed gadgets only)
  left: string[];       // of those, the ones still in hand, one entry each
  ch: boolean;          // chasing an enemy they had hurt
  shot: boolean;        // the player fired at the killer in the 5 s before
  dl?: number;          // attack, from 30 s in: drones not used yet (0 to 2)
  bomb?: number;        // carrying the defuser: metres to the nearest living teammate
  hr?: number;          // the killer's footsteps were audible: seconds from the first of them to the last fight with them
  ha?: number;          // then: degrees between where the player looked and the killer
  spt?: [number, number]; // marked as spotted in the 30 s before: seconds since, and metres moved since
  sg?: DeathSight;      // line of sight (desktop, withSight)
};

/** Line of sight around a death (r6-sight, habits.rs). */
export type DeathSight = {
  s: number | null;     // seconds the killer had been in the player's sight (null: never)
  lk: number;           // degrees from the player's view to the killer when they came into sight (at the death: never)
  v: number;            // of that, how far the crosshair was below (-) or above (+) the head
  hd: boolean;          // held still in the 1.5 s before
  ex: number;           // enemies with the player in sight
  vis: number;          // how much of the player the killer saw: 0 to 3 (head, chest, legs)
  km: boolean;          // the killer was moving (over 1.5 m/s)
  mt: 's' | 'n' | 'w' | 'x' | '-'; // a teammate could trade: saw the killer, was within 10 m on foot, could shoot through soft walls; x nobody, - none alive
  rp: boolean;          // peeked the killer again from the same spot and height
};

export type HabitFact = {
  mv: number;           // seconds on the move with the gun up in the action phase (level ground, not sprinting)
  low: number;          // of those, with the view more than 10° below level
  dd: number;           // damage dealt to enemies
  cam?: boolean;        // defence: watched a camera in the first 15 s
  camM?: boolean;       // defence: a teammate did
  dr?: [number, number, number, number]; // attack: own drones, destroyed by enemies, of those in prep, picked up again
  dh?: [number, number]; // defence: enemy drones destroyed, of those in prep
  fl: [number, number]; // own flashes near an enemy, and those followed by a push or a fight
  tp: [number, number]; // own traps an enemy set off, and those followed by a push or a fight
  psv: boolean | null;  // behind in players with the clock against the team, for 15 s or more: took no fight (null: did not happen)
  rf: boolean;          // killed 1.5 to 5 s after an own kill (sooner there was no time to leave), still within 2 m of the spot
  sp?: [number, number, number]; // defence: where the player spent most of the first 90 s
  ad?: [number, number, number]; // after dying, while a teammate was alive and a camera or drone was there to look through: seconds, of those on one, of those watching a teammate
};

export type SightHabit = {
  mo: number;           // seconds moving inside with an enemy within 20 m
  nc: number;           // of those, with no cover within 1.5 m
  ncc: number;          // of those, crouched
  tp: [number, number, number]; // teammates' deaths while alive, those the player was in position to trade, and of those fought the killer
  bk: boolean | null;   // defence: at the site when it was needed (null: not needed, or holding attackers up)
  cp: boolean | null;   // attack: close to the teammate who planted, or watching them
  en?: [number, number, number]; // attack: where the player first came inside
  ed?: 0 | 1 | 2;       // attack: a drone watched near that spot first: none, own, a teammate's
  et?: number;          // attack: when that was
  ms?: number[];        // when a teammate died whom the player was in position to trade, and they did not fight the killer
};

/** Line of sight in one duel, from the map's 3D level (r6-sight, apps/desktop/sight/src/duels.rs). */
export type SightDuel = {
  s: number | null;     // seconds the enemy was in sight before the duel's start (negative: came into sight after it; null: never within 1 s)
  lk: number | null;    // degrees from the player's view to the enemy's head when the enemy came into sight
  hd: boolean;          // held still (under 0.75 m in the 1.5 s before)
  ex: number;           // enemies with the player in sight at the start
  cv: number;           // teammates with the enemy in sight at the start
  cx: number;           // of those, from a line 40° or more off the player's (a crossfire)
  v?: number;           // degrees the crosshair was below (-) or above (+) the enemy's head at first sight
  vis?: number;         // how much of the player the enemy saw at the start: 0 to 3
  cn?: [number, number]; // the corner between them just before first sight: metres from the player, and from the enemy
};

/** How the first shot of a duel opened, from the map's 3D level (r6-sight duels.rs `open`). */
export type Opening = {
  k: 'p' | 'c' | 'r' | 'w'; // pre-fire (before the enemy came into sight), committed (under 0.15 s after: aimed there before), reactive, no sight (through a wall or at a spot)
  dt: number | null;    // seconds from the enemy coming into sight to the shot (negative: a pre-fire)
  inf: boolean;         // information first: saw that enemy in the 5 s before, a teammate had them in sight, or they fired first
};

/** Space over the action phase, from the 3D level's walkable grid (r6-sight, apps/desktop/sight/src/space.rs). */
export type SpaceFact = {
  al: number;           // seconds alive
  off: number;          // seconds more than 15 m walk from the site
  hl: number;           // enemy-seconds spent on the player (enemies whose nearest opponent they were)
  hlo: number;          // of those, while the player was off site
  ct: number;           // seconds with an enemy on them
  out: number;          // seconds out of the fight (no enemy within 30 m walk, none in sight)
  lost: number;         // teammates who died while the player was out of the fight, more than 20 m away
  away: number;         // seconds more than 15 m walk from every living teammate
  own: number;          // mean share of the building nearest to them
  dOff: number | null;  // time of death, when it was off site
  kOff: number;         // fights won off site
};

/** One duel of one player against one enemy (the export's duels, r6-dissect), from the player's side. */
export type DuelFact = { // ads: 0 to 1, or 0 / 1 from parsers that send a flag
  w: string;            // the player's weapon (of their first shot in the duel, else the one they used most in the round)
  c: string;            // its class: AR, SMG, DMR, LMG, shotgun, slug shotgun, machine pistol, pistol, hand cannon, sniper ('' unknown)
  ew: string;           // the enemy's weapon
  r: 'w' | 'l' | 't' | 'o'; // won, lost, traded (a third player killed one of them, or both killed each other), open
  t: number;            // start, seconds into the action phase
  ob: 's' | 'h' | 'k';  // opened by a shot, a hit or a kill
  dst: number;          // metres between the two at the start
  sh: number;           // rounds fired at the enemy
  h: number;            // hits on the enemy
  eh: number;           // the enemy's hits on the player
  hs: boolean;          // won by a headshot kill (the kill feed: a bullet to the head always kills, shotgun pellets aside)
  dmg: number;          // damage dealt to the enemy
  fb: boolean;          // the first shot hit (wrong for the recorder: ownview.ts; use fo)
  fo?: [number, number]; // the player's first shot: metres its line passed the enemy's body axis, degrees off the head
  sf: boolean;          // shot first
  hf: boolean;          // hit first
  ehf: boolean;         // the enemy hit first
  ve: number | null;    // degrees from the view to the enemy's head at the start
  sg?: SightDuel;       // line of sight from the map's 3D level (desktop, withSight; fights with a hit or a kill)
  op?: Opening;         // how the player's first shot opened (desktop, withSight; every duel the player fired in)
  spr?: boolean;        // sprinting in the half second before the start
  gb?: number;          // seconds since the player last threw or launched a gadget (up to 10)
  pa: number | null;    // degrees from the view to the enemy's head 0.5 s before the player's first shot
  ads: number;          // aimed down sights at the start (0 to 1)
  st: number;           // stance at the start: 1 standing, 0 crouched, -1 prone
  spd: number;          // m/s at the start
  hp: number;           // health at the start
  ot: number;           // the player's other duels at the same time
  man: number;          // players alive: own team minus the enemy team, at the start
  ah?: number;          // the same just before the duel (the export counts a death that opened it)
  clk?: boolean;        // time was on the player's side: defending before the plant, attacking after it
  es?: number;          // the enemy's m/s at the start (holding an angle: under 1)
  hr?: number;          // the player could hear the enemy's footsteps: seconds from the first of them to the start
  ha?: number;          // then: degrees between where the player looked at the start and the enemy (heading only)
  ld?: boolean;         // the enemy could hear the player sprinting in the 6 s before the start
};

export type RoundFacts = {
  v: number;            // FACTS_VERSION
  n: number;            // round number, from 1
  ot: boolean;          // overtime
  map: string;
  site: string;
  mode: string;         // game mode (Bomb, TeamDeathmatch…)
  type: string;         // match type (Ranked, RankedSoloDuo, Unranked, QuickMatch, CustomGameLocal…)
  matchID: string;
  time: string;         // timestamp (ISO)
  rec: string;          // recording player's profile ID
  recName: string;
  rpm: number;          // rounds per match
  rpmOT: number;        // rounds per overtime
  teams: { name: string; role: string; score: number; start: number; won: boolean }[];
  win: number;          // winning team index (-1: unknown)
  how: string;          // win condition
  len: number;          // seconds of the action phase
  plant: number | null; // time of the plant
  plantLeft: number | null; // seconds left on the clock when the first plant began
  players: PlayerFacts[];
  pk?: Peek[];          // fights between a defender and an attacker in the first PEEK_S (spawn peeks); absent before facts 16
  lg?: number[][];      // each hit by the recorder: ms since each of their shots in the 0.36 s before (ownview.ts)
  sv?: number;          // the r6-sight version whose facts were added (withSight); 0: its map has no 3D map; absent: not tried
  ctl?: number[];       // attackers' share of the building every 10 s of the action phase (r6-sight)
};

/** A match nobody played against: alone (or with one's own team) in a custom game, to practise or look around. Left out of
 * Home, the averages and the coaching unless custom games are chosen. */
export const noOpponents = (m: { rounds: { facts: RoundFacts }[] }) => m.rounds.length > 0 && m.rounds.every((r) => new Set(r.facts.players.map((p) => p.t)).size < 2);

/**
 * One defender against one attacker in the first PEEK_S of the action phase, when attackers are still outside: a spawn
 * peek. A fight without a kill is here when the defender fired; without a hit it may be a shot at a wall with an attacker
 * somewhere behind it (peeks.ts, isPeek). Places are where the two were at the kill, or at the start of the fight.
 */
export type Peek = {
  t: number;            // seconds into the action phase
  d: number;            // the defender, as an index into players
  a: number;            // the attacker
  r: 'k' | 'd' | 'o';   // the defender got the kill, the defender died, neither
  w: string;            // the weapon of the kill; without one, the defender's
  m: number;            // metres between them
  hs?: true;            // a headshot
  h?: true;             // no kill, but one of them was hit
  dp: [number, number, number];
  ap: [number, number, number];
};

/** The first seconds in which a fight is a spawn peek: hardly any attacker is in the building before (COACHING.md). */
export const PEEK_S = 15;
export const TRADE_S = 5;
export const EARLY_S = 25;
export const LATE_S = 45;

type Vec = { x: number; y: number; z: number };
type Sample = { tick: number; time?: number; x: number; y: number; z: number };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const clean = (s: unknown) => String(s ?? '').replace(/​/g, '').trim();
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 1.5); // floors count more than metres apart
const typeName = (u: Any) => (typeof u.type === 'string' ? u.type : u.type?.name) ?? '';

/** Position of a track at a tick: the last sample at or before it (null before the first or half a minute after the
 * last). A player who stands still sends no position, so one holding an angle is where they last moved to; ask only
 * about players who are alive (or dying) at the tick. */
function at(track: Sample[], tick: number, maxGap = 6700): Sample | null {
  let lo = 0, hi = track.length - 1, best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (track[mid].tick <= tick) { best = mid; lo = mid + 1; } else hi = mid - 1;
  }
  if (best < 0) return null;
  return tick - track[best].tick > maxGap ? null : track[best];
}

/** Whether a round export looks like a played round of a match (not a menu or an empty file). */
export function isRound(r: Any): boolean {
  return !!r && Array.isArray(r.players) && Array.isArray(r.teams);
}

/** The down each player who died never got up from, by player. */
export function lastDowns(r: Any): Map<string, Any> {
  const out = new Map<string, Any>();
  for (const h of (r.health ?? []) as Any[]) for (const d of (h.downs ?? []) as Any[]) if (d.end === 'finished' || d.end === 'bledOut') out.set(clean(h.username), d);
  return out;
}

export type ScoredKill = { k: string; v: string; hs: boolean; tick: number; w: string; downed: boolean; bled: boolean };
/** The round's kills as the scoreboard counts them: a player who was downed first is the kill of who downed them, at
 * that moment, whoever finished them off and even when the downer has died since. In order. */
export function scoredKills(r: Any): ScoredKill[] {
  const downs = /deathmatch/i.test(r.matchType?.name ?? '') ? new Map<string, Any>() : lastDowns(r);
  return ((r.matchFeedback ?? []) as Any[]).filter((u) => typeName(u) === 'Kill').map((u) => {
    const v = clean(u.target), d = downs.get(v);
    return { k: clean(u.creditedTo || u.username), v, hs: !!u.headshot, tick: d ? d.tick : u.tick ?? 0, w: (d && d.weaponName) || (u.weaponName ?? ''), downed: !!d, bled: d?.end === 'bledOut' };
  }).sort((a, b) => a.tick - b.tick);
}

export function roundFacts(r: Any): RoundFacts {
  const present = (r.players ?? []).filter((p: Any) => !p.replacedBy);
  const name = (p: Any) => clean(p.username);
  const team = new Map<string, number>(present.map((p: Any) => [name(p), p.teamIndex]));
  const teams = (r.teams ?? []).map((t: Any) => ({ name: clean(t.name), role: t.role ?? '', score: t.score ?? 0, start: t.startingScore ?? 0, won: !!t.won }));
  const win = teams.findIndex((t: { won: boolean }) => t.won);

  // ticks to seconds into the action phase, from the movement samples (dense pairs of tick and time)
  const pairs: [number, number][] = [];
  for (const m of r.movement ?? []) for (const s of m.samples ?? []) if (typeof s.time === 'number') pairs.push([s.tick, s.time]);
  for (const e of r.timeline ?? []) if (typeof e.time === 'number') pairs.push([e.tick, e.time]);
  pairs.sort((a, b) => a[0] - b[0]);
  const actionTick = (r.timeline ?? []).find((e: Any) => e.type === 'phase' && e.phase === 'action')?.tick
    ?? pairs.find((p) => p[1] >= 0)?.[0] ?? 0;
  const tps = (() => {
    if (pairs.length < 2) return 200;
    const a = pairs[0], b = pairs[pairs.length - 1];
    return b[1] > a[1] ? (b[0] - a[0]) / (b[1] - a[1]) : 200;
  })();
  const aim = Array.isArray(r.duels) ? aimOf(r, tps) : undefined;
  const timeOf = (tick: number): number => {
    if (!pairs.length) return (tick - actionTick) / tps;
    let lo = 0, hi = pairs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pairs[mid][0] <= tick) lo = mid; else hi = mid - 1; }
    const p = pairs[lo];
    return p[1] + (tick - p[0]) / tps;
  };
  const lastTick = pairs.length ? pairs[pairs.length - 1][0] : actionTick;
  const len = Math.max(0, timeOf(lastTick));

  const tracks = new Map<string, Sample[]>();
  for (const m of r.movement ?? []) tracks.set(clean(m.username), (m.samples ?? []).filter((s: Any) => typeof s.x === 'number'));

  // kills, in order
  const feed = (r.matchFeedback ?? []) as Any[];
  const kills = scoredKills(r);
  const enemy = kills.filter((x) => team.has(x.k) && team.has(x.v) && team.get(x.k) !== team.get(x.v));
  const plantU = feed.find((u) => typeName(u) === 'DefuserPlantComplete');
  const disableU = feed.find((u) => typeName(u) === 'DefuserDisableComplete');
  // the feed names the plant and the disable but gives them no tick; the defuser's own actions have the exact ones
  const acts = (r.defuserActions ?? []) as Any[];
  const doneTick = (u: Any, kind: string): number | null => u?.tick ?? acts.find((a) => a.kind === kind && a.completed)?.end?.tick ?? null;
  const plantTick = plantU ? doneTick(plantU, 'plant') : null;
  const plant = plantTick === null ? null : timeOf(plantTick);
  const plantStart = acts.find((a) => a.kind === 'plant')?.start;
  const disableStart = acts.find((a) => a.kind === 'disable')?.start;
  const disableT = typeof disableStart?.tick === 'number' ? timeOf(disableStart.tick) : Infinity;

  // deaths: the final ones (a downed player who was revived did not die), from the moment of the down: on the ground
  // there is little left to decide
  const deathTick = new Map<string, number>();
  for (const d of r.deaths ?? []) if (team.has(clean(d.username))) deathTick.set(clean(d.username), d.tick ?? 0);
  for (const x of kills) if (!deathTick.has(x.v) && team.has(x.v)) deathTick.set(x.v, x.tick);
  for (const [n, d] of lastDowns(r)) if (deathTick.has(n)) deathTick.set(n, d.tick);
  const aliveAt = (n: string, tick: number) => { const d = deathTick.get(n); return d === undefined || d > tick; };

  // clutches: the moment a team is down to one player with enemies alive
  const clutch = new Map<string, number>(), clutchTick = new Map<string, number>();
  const order = [...deathTick.entries()].sort((a, b) => a[1] - b[1]);
  for (const [, tick] of order) {
    for (const ti of [0, 1]) {
      const mine = present.filter((p: Any) => p.teamIndex === ti && aliveAt(name(p), tick));
      const them = present.filter((p: Any) => p.teamIndex !== ti && aliveAt(name(p), tick));
      if (mine.length === 1 && them.length >= 1 && !clutch.has(name(mine[0]))) { clutch.set(name(mine[0]), them.length); clutchTick.set(name(mine[0]), tick); }
    }
  }

  // advantage: after a death, a team 2+ players up with the enemy at 2 or fewer alive
  const advFrom = new Map<number, number>(); // team -> first tick of that state
  for (const [, tick] of order) for (const ti of [0, 1]) {
    const a = present.filter((p: Any) => p.teamIndex === ti && aliveAt(name(p), tick)).length;
    const b = present.filter((p: Any) => p.teamIndex !== ti && aliveAt(name(p), tick)).length;
    if (a - b >= 2 && b <= 2 && b > 0 && !advFrom.has(ti)) advFrom.set(ti, tick);
  }

  // spacing: sampled every 2 s of the action phase
  const spacing = new Map<string, { near: number; nn: number; far: number; fn: number }>();
  const step = Math.max(1, Math.round(tps * 2));
  for (let tick = actionTick; tick <= lastTick; tick += step) {
    const pos = new Map<string, Sample>();
    for (const p of present) {
      const n = name(p);
      if (!aliveAt(n, tick)) continue;
      const s = at(tracks.get(n) ?? [], tick);
      if (s) pos.set(n, s);
    }
    for (const ti of [0, 1]) {
      const mates = [...pos.entries()].filter(([n]) => team.get(n) === ti);
      if (mates.length < 2) continue;
      const c = mates.reduce((a, [, s]) => ({ x: a.x + s.x / mates.length, y: a.y + s.y / mates.length, z: a.z + s.z / mates.length }), { x: 0, y: 0, z: 0 });
      for (const [n, s] of mates) {
        let near = Infinity;
        for (const [m, o] of mates) if (m !== n) near = Math.min(near, dist(s, o));
        const e = spacing.get(n) ?? { near: 0, nn: 0, far: 0, fn: 0 };
        e.near += near; e.nn++; e.far += dist(s, c); e.fn++;
        spacing.set(n, e);
      }
    }
  }

  const hear = hearing(r, timeOf);
  const habits = habitFacts(r, { present, name, team, tracks, timeOf, enemy, deathTick, plant, len, hear });
  const board = new Map<string, Any>((r.scoreboard ?? []).map((b: Any) => [clean(b.username), b]));
  const health = new Map<string, Any>((r.health ?? []).map((h: Any) => [clean(h.username), h]));
  const timeline = (r.timeline ?? []) as Any[];
  const actions = (r.actions ?? []) as Any[];
  const reloads = (r.reloads ?? []) as Any[];
  const shots = (r.shots ?? []) as Any[];
  const first = enemy[0];

  const players: PlayerFacts[] = present.map((p: Any): PlayerFacts => {
    const n = name(p);
    const ti = p.teamIndex as number;
    const track = tracks.get(n) ?? [];
    const mine = enemy.filter((x) => x.k === n);
    const dTick = deathTick.get(n);
    const died = dTick !== undefined;
    const dt = died ? timeOf(dTick) : null;
    const death = enemy.find((x) => x.v === n);
    const tradeOf = (x: { k: string; v: string; tick: number }) =>
      enemy.find((y) => y.v === x.k && team.get(y.k) === team.get(x.v) && y.tick >= x.tick && timeOf(y.tick) - timeOf(x.tick) <= TRADE_S);
    const traded = !!death && !!tradeOf(death);
    const tw = mine.filter((x) => enemy.some((y) => y.k === x.v && team.get(y.v) === ti && y.tick <= x.tick && timeOf(x.tick) - timeOf(y.tick) <= TRADE_S)).length;
    const b = board.get(n);
    const assists = b ? Math.max(0, (b.end?.assists ?? 0) - (b.start?.assists ?? 0)) : 0;
    const planted = !!plantU && clean(plantU.username) === n;
    const disabled = !!disableU && clean(disableU.username) === n;

    // isolation at death
    let iso: number | null = null;
    if (died) {
      const me = at(track, dTick);
      let near = Infinity;
      for (const q of present) {
        const m = name(q);
        if (m === n || q.teamIndex !== ti || !aliveAt(m, dTick)) continue;
        const s = at(tracks.get(m) ?? [], dTick);
        if (s && me) near = Math.min(near, dist(me, s));
      }
      iso = near === Infinity ? -1 : Math.round(near * 10) / 10;
    }

    // movement in the action phase
    let mv = 0;
    for (let i = 1; i < track.length; i++) {
      if (track[i].tick < actionTick) continue;
      const step = dist(track[i - 1], track[i]);
      if (step < 5) mv += step; // a jump of more than 5 m between samples is a teleport (rappel snap, respawn)
    }

    // cameras and drones (the HUD's observe action), split at the action phase
    let obs = 0, obsPrep = 0;
    for (const x of actions) {
      if (clean(x.username) !== n || x.action !== 'observe' || x.source !== 'hud') continue;
      // only while alive: after death the HUD's observe is spectating
      const s = x.start?.time ?? 0, e = Math.min(x.end?.time ?? s, dt ?? Infinity);
      if (e <= s) continue;
      obsPrep += Math.max(0, Math.min(e, 0) - Math.min(s, 0));
      obs += Math.max(0, e - Math.max(s, 0));
    }
    const count = (kind: string) => actions.filter((x) => clean(x.username) === n && x.action === kind).length;

    // reloads: begun with half the magazine or more, and dying in one
    const mag = (slot: string) => p.loadout?.[slot]?.magazine ?? 0;
    const myReloads = reloads.filter((x) => clean(x.username) === n);
    const rlHalf = myReloads.filter((x) => mag(x.slot) > 0 && (x.before ?? 0) >= mag(x.slot) / 2).length;
    const dRl = died && myReloads.some((x) => (x.start?.tick ?? 0) <= dTick && (x.end?.tick ?? 0) >= dTick - 10);

    const sp = spacing.get(n);
    const killDist = mine.map((x) => {
      const a = at(track, x.tick), v = at(tracks.get(x.v) ?? [], x.tick);
      return a && v ? dist(a, v) : NaN;
    }).filter(Number.isFinite);
    const h = health.get(n);
    const kost = mine.length > 0 || assists > 0 || !died || traded || planted;

    // the first fight: the first kill, death or damage taken in the action phase
    const hurt = (h?.timeline ?? []).find((e: Any) => (e.tick ?? 0) >= actionTick && (e.health ?? 999) < (h?.spawn ?? 0));
    const fights = [mine[0]?.tick, dTick, hurt?.tick].filter((x): x is number => typeof x === 'number');
    const contactTick = fights.length ? Math.min(...fights) : null;
    const info = actions.some((x) => clean(x.username) === n && (x.action === 'drone' || (x.action === 'observe' && x.source === 'hud'))
      && (x.end?.time ?? -1) >= 0 && (contactTick === null || (x.start?.tick ?? Infinity) < contactTick));

    // a re-peek: died soon after an own kill, from where that kill was made
    const repeek = died && mine.some((x) => {
      const gap = timeOf(dTick) - timeOf(x.tick);
      if (gap < 0 || gap > 10) return false;
      const a = at(track, x.tick), b = at(track, dTick);
      return !!a && !!b && dist(a, b) <= 2;
    });

    // teammates dying near the player, and the trades the player made for them
    let nearMD = 0, nearTr = 0, nearTry = 0;
    for (const x of enemy) {
      if (team.get(x.v) !== ti || x.v === n || !aliveAt(n, x.tick)) continue;
      const a = at(track, x.tick), b = at(tracks.get(x.v) ?? [], x.tick);
      if (!a || !b || dist(a, b) > 15) continue;
      nearMD++;
      const tr = tradeOf(x);
      if (tr && tr.k === n) nearTr++;
      // went for the trade: a fight with the killer soon after, whatever its result
      const fought = (r.duels ?? []).some((d: Any) => {
        const us = (d.sides ?? []).map((q: Any) => clean(q.username));
        const t0 = d.start?.tick ?? -1;
        return us.includes(n) && us.includes(x.k) && t0 >= x.tick - 20 && timeOf(t0) - timeOf(x.tick) <= TRADE_S;
      });
      if (fought || (tr && tr.k === n)) nearTry++;
    }
    const advT = advFrom.get(ti);
    const cT = clutchTick.get(n);
    const endT = plant ?? len - LATE_S;

    return {
      p: String(p.profileID ?? ''), u: n, t: ti, side: p.role === 'Attack' ? 'A' : 'D', op: p.operator?.name ?? '',
      won: win >= 0 && win === ti,
      k: mine.length, d: died ? 1 : 0, a: assists, hs: mine.filter((x) => x.hs).length,
      tk: kills.filter((x) => x.k === n && team.get(x.v) === ti && x.v !== n).length,
      ek: !!first && first.k === n, ed: !!first && first.v === n,
      dt: dt === null ? null : Math.round(dt * 10) / 10,
      fk: mine.length ? Math.round(timeOf(mine[0].tick) * 10) / 10 : null,
      tr: traded, tw, kost,
      cv: clutch.get(n) ?? 0, cw: clutch.has(n) && win === ti,
      iso,
      sp: sp && sp.nn ? Math.round((sp.near / sp.nn) * 10) / 10 : null,
      far: sp && sp.fn ? Math.round((sp.far / sp.fn) * 10) / 10 : null,
      mv: Math.round(mv),
      obs: Math.round(obs), obsPrep: Math.round(obsPrep),
      dr: count('drone'), gu: count('throw') + count('deploy'), rf: count('reinforce'),
      dmg: h?.damageTaken ?? 0,
      dn: timeline.filter((e) => e.type === 'down' && clean(e.target) === n).length,
      rv: timeline.filter((e) => e.type === 'revive' && clean(e.actor) === n && clean(e.target) !== n).length,
      sh: shots.filter((x) => clean(x.username) === n).length,
      rl: myReloads.length, rlHalf, dRl,
      pl: planted, df: disabled,
      early: dt !== null && dt >= 0 && dt < EARLY_S,
      lateK: mine.filter((x) => timeOf(x.tick) >= endT).length,
      dist: killDist.length ? Math.round(killDist.reduce((a, b) => a + b, 0) / killDist.length) : 0,
      cvT: cT === undefined ? null : Math.round(timeOf(cT) * 10) / 10,
      cvDie: cT !== undefined && died && timeOf(dTick) - timeOf(cT) <= 10,
      advR: advT !== undefined && aliveAt(n, advT),
      adv: advT !== undefined && died && dTick > advT,
      info, contact: contactTick !== null,
      ppd: p.role === 'Attack' && plant !== null && dt !== null && dt > plant && dt < disableT,
      repeek, nearMD, nearTr, nearTry,
      ...habits.get(n),
      ...(Array.isArray(r.duels) ? { du: duelFacts(r, n, timeOf, { team, deathTick, side: p.role === 'Attack' ? 'A' : 'D', plantTick, sprint: sprinting(r, n), used: throwTimes(r, n), hear, aim }) } : {}),
    };
  });
  const pk = peeks(r, players, { tracks, timeOf, enemy });
  const lg = hitLags(r, clean(present.find((p: Any) => String(p.profileID) === String(r.recordingProfileID))?.username), tps);

  return {
    v: FACTS_VERSION,
    n: (r.roundNumber ?? 0) + 1,
    ot: (r.overtimeRoundNumber ?? 0) > 0,
    map: r.map?.name ?? '',
    site: clean(r.site),
    mode: r.gamemode?.name ?? '',
    type: r.matchType?.name ?? '',
    matchID: r.matchID ?? '',
    time: r.timestamp ?? '',
    rec: String(r.recordingProfileID ?? ''),
    recName: clean(present.find((p: Any) => String(p.profileID) === String(r.recordingProfileID))?.username),
    rpm: r.roundsPerMatch ?? 0,
    rpmOT: r.roundsPerMatchOvertime ?? 0,
    teams, win, how: win >= 0 ? (r.teams[win].winCondition ?? '') : '',
    len: Math.round(len),
    plant: plant === null ? null : Math.round(plant * 10) / 10,
    plantLeft: plantStart && plantStart.phase === 'action' && typeof plantStart.clock === 'number' ? Math.round(plantStart.clock) : null,
    players,
    ...(/deathmatch/i.test(r.matchType?.name ?? '') || /deathmatch/i.test(r.gamemode?.name ?? '') ? {} : { pk }),
    ...(lg.length ? { lg } : {}),
  };
}

/** The spawn peeks of a round: every kill between the sides in the first PEEK_S, and the fights in which a defender fired
 * and nobody of the two died in that time. */
function peeks(r: Any, players: PlayerFacts[], c: { tracks: Map<string, Sample[]>; timeOf: (tick: number) => number; enemy: ScoredKill[] }): Peek[] {
  const idx = new Map(players.map((p, i) => [p.u, i])), out: Peek[] = [], seen = new Set<string>();
  const r1 = (v: number) => Math.round(v * 10) / 10, early = (t: number) => t >= 0 && t <= PEEK_S;
  const add = (x: string, y: string, tick: number, res: (xDefends: boolean) => Peek['r'], w: (defender: string) => string, more: Pick<Peek, 'hs' | 'h'>, key2 = '') => {
    const i = idx.get(x), j = idx.get(y);
    if (i === undefined || j === undefined || players[i].side === players[j].side) return;
    const xd = players[i].side === 'D', d = xd ? i : j, a = xd ? j : i, key = `${d}-${a}`, id = key + key2;
    const dp = at(c.tracks.get(players[d].u) ?? [], tick), ap = at(c.tracks.get(players[a].u) ?? [], tick);
    if (!dp || !ap || seen.has(key) || seen.has(id)) return;
    seen.add(id);
    out.push({ t: r1(c.timeOf(tick)), d, a, r: res(xd), w: w(players[d].u), m: r1(Math.hypot(dp.x - ap.x, dp.y - ap.y, dp.z - ap.z)), ...more,
      dp: [r1(dp.x), r1(dp.y), r1(dp.z)], ap: [r1(ap.x), r1(ap.y), r1(ap.z)] });
  };
  for (const k of c.enemy) if (early(c.timeOf(k.tick))) add(k.k, k.v, k.tick, (kd) => (kd ? 'k' : 'd'), () => k.w, k.hs && !k.downed ? { hs: true } : {});
  // the first fight with a hit stands for the pair; without one, each fight is kept, as some are only shots at a wall
  const hit = (q: Any) => ((q.sides ?? []) as Any[]).some((s) => (s.hits ?? 0) > 0);
  for (const q of [...((r.duels ?? []) as Any[])].sort((a, b) => +hit(b) - +hit(a))) {
    const [x, y] = ((q.sides ?? []) as Any[]), tick = q.start?.tick;
    if (!x || !y || typeof tick !== 'number' || !early(c.timeOf(tick))) continue;
    const def = [x, y].find((s) => players[idx.get(clean(s.username)) ?? -1]?.side === 'D');
    if (def && (def.shots ?? 0) > 0) add(clean(x.username), clean(y.username), tick, () => 'o', () => def.weapon ?? '', hit(q) ? { h: true } : {}, hit(q) ? '' : `@${tick}`);
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Whether a match is over after this round: a team reached the score that wins (overtime included), or the mode
 * plays a single round. Unknown rules: false (the watcher then waits for the folder to go quiet). */
export function matchOver(f: RoundFacts): boolean {
  if (/deathmatch/i.test(f.mode) || /deathmatch/i.test(f.type)) return true;
  if (f.teams.length !== 2 || !f.rpm) return false;
  const half = Math.floor(f.rpm / 2);
  const [a, b] = [f.teams[0].score, f.teams[1].score];
  if (Math.max(a, b) <= half) return false;
  if (Math.min(a, b) < half) return true; // reached half + 1 before overtime
  // overtime from half–half: the first to win more than half of the overtime rounds
  const ot = Math.floor((f.rpmOT || 3) / 2) + 1;
  return Math.max(a, b) >= half + ot || Math.abs(a - b) >= 2;
}

/** Adds the sight facts of r6-sight (computed in the desktop backend from the map's 3D level) to a round's facts. */
export function withSight(f: RoundFacts, r: Any, sight: Any): RoundFacts {
  if (!sight || typeof sight.v !== 'number') return f;
  const byDuel = new Map<number, Any>((sight.duels ?? []).map((x: Any) => [x.i, x.sides]));
  const sp = new Map<string, Any>((sight.space?.players ?? []).map((x: Any) => [clean(x.u), x]));
  const r1 = (v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : null);
  for (const p of f.players) {
    const n = p.u;
    if (p.du) {
      // du follows the export's two-sided duels with the player in them, in order
      let j = 0;
      (r.duels ?? []).forEach((d: Any, k: number) => {
        const sides: Any[] = d.sides ?? [];
        const i = sides.findIndex((x) => clean(x.username) === n);
        if (i < 0 || sides.length !== 2) return;
        const du = p.du![j++];
        const g = byDuel.get(k)?.[i];
        if (du && g && g.held !== undefined) du.sg = { s: r1(g.seen), lk: r1(g.look), hd: !!g.held, ex: g.exposed ?? 0, cv: g.cover ?? 0, cx: g.cross ?? 0,
          ...(typeof g.high === 'number' ? { v: g.high } : {}), ...(typeof g.vis === 'number' ? { vis: g.vis } : {}), ...(g.corner ? { cn: g.corner } : {}) };
        if (du && g?.open) du.op = { k: g.open.k, dt: typeof g.open.dt === 'number' ? Math.round(g.open.dt * 100) / 100 : null, inf: !!g.open.inf };
      });
    }
    const x = sp.get(n);
    if (x) p.spc = { al: x.alive, off: x.off, hl: x.held, hlo: x.heldOff, ct: x.contact, out: x.out, lost: x.lost, away: x.away, own: x.own, dOff: x.diedOff ?? null, kOff: x.killsOff ?? 0 };
  }
  withHabitSight(f, r, sight.habits);
  const share: [number, number][] = (sight.space?.share ?? []).filter((s: Any) => s[1] >= 0 && s[0] % 10 === 0).map((s: Any) => [s[0], s[1]]);
  f.ctl = share.map((s) => Math.round(s[1] * 100) / 100);
  f.sv = sight.v;
  return f;
}

/** How far footsteps carry on one floor, metres, by the first of the three sounds each step starts (r6-rec-reverse's ids,
 * MIT): walking and sprinting, measured in a live recording lined up with its replay (docs/VIEWER.md, "Sound").
 * Crouched steps are not counted. The viewer's sounds.ts has the same numbers. */
const STEP_REACH: Record<string, number> = { '61AC2AD309': 10, '61AC2AD20B': 15 };
const SPRINT_REACH = 15;
/** Steps looked back over, and how many make something to act on. */
const LISTEN_S = 6, LISTEN_STEPS = 3;

/** Who could hear whose footsteps before a moment. */
export type Hearing = {
  /** seconds from the first audible step of `en` to t, and how many were sprinted; null when there were under three */
  of: (me: string, en: string, t: number) => { s: number; sprint: number } | null;
  /** degrees between the heading of `me` and the way to `en` at t */
  off: (me: string, en: string, t: number) => number | null;
};
export function hearing(r: Any, timeOf: (tick: number) => number): Hearing {
  type P = { t: number; x: number; y: number; z: number; a: number };
  const tracks = new Map<string, P[]>(), steps = new Map<string, { t: number; reach: number; x: number; y: number; z: number }[]>(), away = new Map<string, [number, number][]>();
  for (const m of (r.movement ?? []) as Any[]) tracks.set(clean(m.username), ((m.samples ?? []) as Any[]).filter((q) => typeof q.time === 'number').map((q) => ({ t: q.time, x: q.x, y: q.y, z: q.z, a: q.aimYaw ?? 0 })).sort((a, b) => a.t - b.t));
  // where they look: at each position, and between them while they stand still (r6-dissect's `look`)
  const looks = new Map<string, { t: number; a: number }[]>();
  for (const m of (r.movement ?? []) as Any[]) looks.set(clean(m.username), [...(tracks.get(clean(m.username)) ?? []), ...((m.look ?? []) as number[][]).map((q) => ({ t: q[0], a: q[1] }))].sort((a, b) => a.t - b.t));
  for (const s of (r.sounds ?? []) as Any[]) {
    const reach = STEP_REACH[s[3]];
    if (!reach || !s[4] || s[5] == null) continue;
    const n = clean(s[4]), l = steps.get(n) ?? [];
    if (!l.length) steps.set(n, l);
    l.push({ t: timeOf(s[0]), reach, x: s[5], y: s[6], z: s[7] });
  }
  for (const l of steps.values()) l.sort((a, b) => a.t - b.t);
  // on a camera or drone the player hears from there
  for (const v of (r.views ?? (r.actions ?? []).filter((a: Any) => a.action === 'observe')) as Any[]) {
    const n = clean(v.username), l = away.get(n) ?? [];
    if (!l.length) away.set(n, l);
    if (typeof v.start?.time === 'number') l.push([v.start.time, v.end?.time ?? Infinity]);
  }
  const guns = ((r.shots ?? []) as Any[]).map((q) => q.time as number).filter((x) => typeof x === 'number').sort((a, b) => a - b);
  const after = (l: number[], x: number) => { let lo = 0, hi = l.length; while (lo < hi) { const m = (lo + hi) >> 1; if (l[m] < x) lo = m + 1; else hi = m; } return lo; };
  const last = <T extends { t: number }>(l: T[] | undefined, t: number): T | null => {
    if (!l?.length) return null;
    let lo = 0, hi = l.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (l[m].t <= t) lo = m; else hi = m - 1; }
    return l[lo];
  };
  const at = (n: string, t: number) => last(tracks.get(n), t);
  return {
    of: (me, en, t) => {
      let first = NaN, n = 0, sprint = 0;
      for (const s of steps.get(en) ?? []) {
        if (s.t < t - LISTEN_S || s.t > t - 0.3) continue;
        const p = at(me, s.t);
        if (!p || Math.abs(s.z - p.z) > 2.2 || Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) > s.reach || (away.get(me) ?? []).some((w) => s.t >= w[0] && s.t <= w[1])) continue;
        // gunfire anywhere drowns a step
        const g = guns[after(guns, s.t - 0.4)];
        if (g !== undefined && g < s.t + 0.05) continue;
        if (!n++) first = s.t;
        if (s.reach === SPRINT_REACH) sprint++;
      }
      return n >= LISTEN_STEPS ? { s: Math.round((t - first) * 10) / 10, sprint } : null;
    },
    off: (me, en, t) => {
      const a = at(me, t), b = at(en, t), v = last(looks.get(me), t);
      return a && b && v ? Math.round(Math.abs(((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI - v.a + 540) % 360 - 180)) : null;
    },
  };
}

// ------------------------------------------------------------------ where the first shot went

type Shot = { tick: number; origin?: Vec; direction?: Vec; slot?: string };
type Body = Sample & { stance?: number };
type Aim = { shots: Map<string, Shot[]>; bodies: Map<string, Body[]>; tps: number };
function aimOf(r: Any, tps: number): Aim {
  const shots = new Map<string, Shot[]>(), bodies = new Map<string, Body[]>();
  for (const s of (r.shots ?? []) as Any[]) {
    if (!s.origin || !s.direction || (s.slot !== 'primary' && s.slot !== 'secondary')) continue;
    const u = clean(s.username); (shots.get(u) ?? shots.set(u, []).get(u)!).push(s);
  }
  for (const v of shots.values()) v.sort((a, b) => a.tick - b.tick);
  for (const m of (r.movement ?? []) as Any[]) bodies.set(clean(m.username), (m.samples ?? []).filter((s: Any) => typeof s.x === 'number'));
  return { shots, bodies, tps };
}
/** How far the line of the player's first shot in a duel passed the enemy's body (metres from its axis, feet to eyes) and
 * head (degrees). From the bullet's line, not from which bullet a hit belongs to: that is off for the recorder. */
function firstOn(aim: Aim | undefined, n: string, en: string, d: Any, me: Any): { fo?: [number, number] } {
  if (!aim || !me.shots || typeof me.firstShot !== 'number' || typeof d.start?.tick !== 'number') return {};
  const from = d.start.tick + me.firstShot * aim.tps - 3, s = aim.shots.get(n)?.find((x) => x.tick >= from);
  if (!s || s.tick > (d.end?.tick ?? s.tick) + 3) return {};
  const track = aim.bodies.get(en) ?? [], a = at(track, s.tick, 120 * aim.tps) as Body | null;
  if (!a) return {};
  const b = track[track.indexOf(a) + 1], f = b && b.tick - a.tick < 0.3 * aim.tps ? (s.tick - a.tick) / Math.max(1, b.tick - a.tick) : 0;
  const p = f ? { x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: a.z + f * (b.z - a.z) } : a;
  const o = s.origin!, l = Math.hypot(s.direction!.x, s.direction!.y, s.direction!.z) || 1, u = { x: s.direction!.x / l, y: s.direction!.y / l, z: s.direction!.z / l };
  const st = a.stance ?? 1, eye = 1.1 + (st >= 0 ? 0.5 : 0.75) * st;
  let miss = 99;
  for (let k = 0; k <= 8; k++) {
    const v = { x: p.x - o.x, y: p.y - o.y, z: p.z + 0.1 + (eye * k) / 8 - o.z }, t = v.x * u.x + v.y * u.y + v.z * u.z;
    if (t > 0) miss = Math.min(miss, Math.hypot(v.x - t * u.x, v.y - t * u.y, v.z - t * u.z));
  }
  const h = { x: p.x - o.x, y: p.y - o.y, z: p.z + eye - o.z }, hl = Math.hypot(h.x, h.y, h.z) || 1;
  const deg = (Math.acos(Math.max(-1, Math.min(1, (h.x * u.x + h.y * u.y + h.z * u.z) / hl))) * 180) / Math.PI;
  return { fo: [Math.round(miss * 100) / 100, Math.round(deg * 10) / 10] };
}
/** For each hit the recorder made with a bullet: the ms since each of their shots shortly before it. */
function hitLags(r: Any, n: string, tps: number): number[][] {
  if (!n) return [];
  const own = ((r.shots ?? []) as Any[]).filter((s) => clean(s.username) === n).map((s) => s.tick as number), ticks = new Set<number>();
  for (const h of (r.health ?? []) as Any[]) for (const e of (h.events ?? []) as Any[])
    if (e.type === 'damage' && e.cause === 'bullet' && clean(e.by) === n) ticks.add(e.tick);
  return [...ticks].map((t) => own.map((s) => Math.round(((t - s) / tps) * 1000)).filter((x) => x > -60 && x < 360)).filter((c) => c.length);
}

/** The player's duels, from the export's duels (r6-dissect duels.go). */
type DuelCtx = { team: Map<string, number>; deathTick: Map<string, number>; side: Side; plantTick: number | null; sprint: (t: number) => boolean; used: number[]; hear?: Hearing; aim?: Aim };
function duelFacts(r: Any, n: string, timeOf: (tick: number) => number, cx?: DuelCtx): DuelFact[] {
  // players alive per team just before a tick
  const aliveBefore = (ti: number, tick: number) => cx ? [...cx.team.entries()].filter(([u, t]) => t === ti && !((cx.deathTick.get(u) ?? Infinity) < tick)).length : 0;
  // a weapon for sides that did not shoot: the one the player fired most in the round
  const used = new Map<string, Map<string, number>>(), classOf = new Map<string, string>();
  for (const d of r.duels as Any[]) for (const s of d.sides ?? []) if (s.weapon) {
    const u = clean(s.username), m = used.get(u) ?? new Map<string, number>();
    m.set(s.weapon, (m.get(s.weapon) ?? 0) + (s.shots ?? 0)); used.set(u, m);
    if (s.weaponClass) classOf.set(s.weapon, s.weaponClass);
  }
  const main = (u: string) => [...(used.get(u) ?? new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const kills = (r.matchFeedback ?? []).filter((u: Any) => typeName(u) === 'Kill' && u.headshot !== undefined);
  const headshot = (k: string, v: string, tick: number | undefined) =>
    kills.some((u: Any) => clean(u.username) === k && clean(u.target) === v && !!u.headshot && (tick === undefined || Math.abs((u.tick ?? tick) - tick) < 5));
  const round1 = (v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : null);
  const out: DuelFact[] = [];
  for (const d of r.duels as Any[]) {
    const sides: Any[] = d.sides ?? [];
    const i = sides.findIndex((s) => clean(s.username) === n);
    if (i < 0 || sides.length !== 2) continue;
    const me = sides[i], them = sides[1 - i];
    const w = me.weapon || main(n), ew = them.weapon || main(clean(them.username));
    out.push({
      w, c: me.weaponClass || classOf.get(w) || '', ew,
      r: me.result === 'won' ? 'w' : me.result === 'lost' ? 'l' : me.result === 'traded' ? 't' : 'o',
      t: Math.round(timeOf(d.start?.tick ?? 0) * 10) / 10,
      ob: d.openedBy === 'hit' ? 'h' : d.openedBy === 'kill' ? 'k' : 's',
      dst: Math.round((d.distance ?? 0) * 10) / 10,
      sh: me.shots ?? 0, h: me.hits ?? 0, eh: them.hits ?? 0, hs: me.result === 'won' && (typeof me.headshot === 'boolean' ? me.headshot : headshot(clean(me.username), clean(them.username), d.end?.tick)), dmg: me.damage ?? 0,
      fb: !!me.firstBullet, sf: !!me.shotFirst, hf: !!me.hitFirst, ehf: !!them.hitFirst,
      ...firstOn(cx?.aim, n, clean(them.username), d, me),
      ve: round1(me.viewError), pa: round1(me.preAim),
      ads: typeof me.ads === 'boolean' ? +me.ads : Math.round((me.ads ?? 0) * 100) / 100, st: me.stance ?? 1, spd: round1(me.speed) ?? 0,
      hp: me.health ?? 0, ot: me.others ?? 0, man: (me.alive ?? 0) - (them.alive ?? 0),
      ...(cx ? (() => {
        const t0 = d.start?.tick ?? 0, ti = cx.team.get(n) ?? 0, planted = cx.plantTick !== null && cx.plantTick <= t0;
        return { ah: aliveBefore(ti, t0) - aliveBefore(1 - ti, t0), clk: cx.side === 'D' ? !planted : planted, es: round1(them.speed) ?? 0,
          ...(cx.sprint(timeOf(t0)) ? { spr: true } : {}), ...since(cx.used, timeOf(t0)),
          ...(cx.hear ? (() => {
            const en = clean(them.username), t = timeOf(t0), h = cx.hear.of(n, en, t), off = h && cx.hear.off(n, en, t), l = cx.hear.of(en, n, t);
            return { ...(h && off !== null ? { hr: h.s, ha: off! } : {}), ...(l && l.sprint >= LISTEN_STEPS ? { ld: true } : {}) };
          })() : {}) };
      })() : {}),
    });
  }
  return out;
}

// ------------------------------------------------------------------ habits and the death review

/** Throwables and how many a player carries (the most seen used in one round, Y11S4). */
const CARRIED: Record<string, number> = { 'Frag Grenade': 2, 'Stun Grenade': 2, 'Smoke Grenade': 2, 'Impact Grenade': 2, 'Impact EMP Grenade': 2, 'Nitro Cell': 1 };
/** Gadgets that prepare a fight from a distance: thrown, launched, or sent ahead. Placed ones (a claymore, a breach
 * charge) do not count. */
const AHEAD = new Set(['Frag Grenade', 'Stun Grenade', 'Smoke Grenade', 'Impact EMP Grenade', 'Impact Grenade', 'Nitro Cell', 'Candela', 'Rifle-mounted gadget',
  'S.E.L.M.A. Aqua Breacher', 'BU-GI Auto Breacher', 'Trax Stingers', 'R.O.U. Projector System', 'Cluster Charge', 'Remote Gas Grenade', 'Zoto Canister']);
/** The same for launchers held in hand (Ash, Zofia, Grim…), which only show as what they fired. */
const FIRED = new Set(['Breaching Round', 'KS79 Lifeline grenade', 'X-KAIROS pellet', 'Airjab', 'EMP Grenade', 'Kawan Hive swarm', 'Shumikha fire', 'Cluster Charge bomblet']);
const TRAPS = new Set(['Entry Denial Device', 'Grzmot Mine', 'Gu Mine', 'Welcome Mat', 'F-NATT Dread Mine']);
const eTime = (x: Any): number | null => (typeof x?.time === 'number' ? x.time : null);

/** When a player threw, launched or sent a gadget ahead (seconds into the action phase). */
function throwTimes(r: Any, n: string): number[] {
  const out: number[] = [];
  for (const a of (r.actions ?? []) as Any[]) {
    if (clean(a.username) !== n || !AHEAD.has(a.item) || !['throw', 'deploy', 'equip', 'ability'].includes(a.action)) continue;
    const at = eTime(a.released) ?? (a.action === 'equip' || (a.steps ?? []).some((x: Any) => x.step === 'placing') ? eTime(a.end) ?? eTime(a.start) : null);
    if (at !== null) out.push(at);
  }
  for (const e of (r.entities ?? []) as Any[]) if (FIRED.has(e.type) && clean(e.owner) === n) { const at = eTime(e.spawned); if (at !== null && at > 0) out.push(at); }
  return out.sort((a, b) => a - b);
}

/** Seconds from the last use before t, when it was in the 10 s before. */
function since(used: number[], t: number): { gb?: number } {
  const last = used.filter((u) => u <= t).pop();
  return last !== undefined && t - last <= 10 ? { gb: Math.round((t - last) * 10) / 10 } : {};
}

/** Whether a player was sprinting (gait 4) at some point in the half second before a time. */
function sprinting(r: Any, n: string): (t: number) => boolean {
  const ps: Any[] = ((r.movement ?? []).find((m: Any) => clean(m.username) === n)?.postures ?? []).filter((x: Any) => typeof x.time === 'number');
  return (t) => {
    for (let i = ps.length - 1; i >= 0; i--) {
      if (ps[i].time > t) continue;
      if (ps[i].gait === 4) return true;
      if (ps[i].time < t - 0.5) return false;
    }
    return false;
  };
}

/** Who destroyed each drone and when. A destroyed drone leaves the world about 3 s after the hit, so the shot is
 * looked for in the 4.5 s before: of the drones removed, 83 % have a shot of the other team within 0.45 m, against
 * 0.5 % half a minute earlier (119 rounds, 2026-12-22). */
export function droneEnds(r: Any): { owner: string; by: string | null; t: number }[] {
  const team = new Map<string, number>((r.players ?? []).map((p: Any) => [clean(p.username), p.teamIndex]));
  const shots = ((r.shots ?? []) as Any[]).filter((q) => q.origin && q.direction);
  const out: { owner: string; by: string | null; t: number }[] = [];
  for (const e of (r.entities ?? []) as Any[]) {
    if ((e.type !== 'drone' && e.type !== 'drone (action)') || !e.removed || e.endCause === 'pickedUp') continue;
    const T = e.removed.tick as number, owner = clean(e.owner), removed = eTime(e.removed);
    if (removed === null) continue;
    const last = (e.samples ?? []).filter((x: Any) => x.tick <= T).pop() ?? e.position;
    let best = 0.45, by: string | null = e.endCause && e.endedBy ? clean(e.endedBy) : null, hit: number | null = null;
    if (last) for (const q of shots) {
      if (q.tick > T || q.tick < T - 900 || team.get(clean(q.username)) === team.get(owner)) continue;
      const w = [last.x - q.origin.x, last.y - q.origin.y, last.z + 0.08 - q.origin.z];
      const k = Math.max(0, w[0] * q.direction.x + w[1] * q.direction.y + w[2] * q.direction.z);
      if (k > (q.range ?? 99) + 1) continue;
      const c = Math.hypot(w[0] - q.direction.x * k, w[1] - q.direction.y * k, w[2] - q.direction.z * k);
      if (c < best) { best = c; by = clean(q.username); hit = eTime(q); }
    }
    out.push({ owner, by, t: hit ?? removed - 3 });
  }
  return out;
}

type HabitCtx = {
  present: Any[]; name: (p: Any) => string; team: Map<string, number>; tracks: Map<string, Sample[]>; timeOf: (tick: number) => number;
  enemy: ScoredKill[]; deathTick: Map<string, number>; plant: number | null; len: number; hear: Hearing;
};

/** Where the bombs are, roughly: the plant, else the reinforcement in the middle of the others, else the middle of the
 * defenders when the action starts (the same guess as r6-sight's space.rs). */
function siteOf(r: Any, defenders: (Vec | null)[]): Vec | null {
  const p = ((r.defuserActions ?? []) as Any[]).find((a) => a.kind === 'plant' && a.completed && a.position)?.position;
  if (p) return p;
  const mid = (v: Vec[]): Vec => { const m = (k: 'x' | 'y' | 'z') => v.map((q) => q[k]).sort((a, b) => a - b)[v.length >> 1]; return { x: m('x'), y: m('y'), z: m('z') }; };
  const walls = ((r.entities ?? []) as Any[]).filter((e) => e.type === 'reinforcement' && e.position).map((e) => e.position as Vec);
  if (walls.length >= 3) { const m = mid(walls), w = [...walls].sort((a, b) => dist(a, m) - dist(b, m))[0]; return { x: w.x, y: w.y, z: w.z - 1.2 }; }
  const d = defenders.filter((q): q is Vec => !!q);
  return d.length ? mid(d) : null;
}

function habitFacts(r: Any, c: HabitCtx): Map<string, { dth?: DeathFact; hb?: HabitFact; ev?: CoachEvent[] }> {
  const out = new Map<string, { dth?: DeathFact; hb?: HabitFact; ev?: CoachEvent[] }>();
  if (!Array.isArray(r.movement) || !Array.isArray(r.actions)) return out;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const actions = r.actions as Any[], duels = (r.duels ?? []) as Any[];
  const deathT = new Map([...c.deathTick].map(([n, k]) => [n, c.timeOf(k)]));
  const aliveT = (n: string, t: number) => (deathT.get(n) ?? Infinity) > t;
  /** position at a time (the samples carry their time) */
  const posAt = (n: string, t: number): Sample | null => {
    const tr = c.tracks.get(n) ?? [];
    let lo = 0, hi = tr.length - 1, best = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if ((tr[mid].time ?? -Infinity) <= t) { best = mid; lo = mid + 1; } else hi = mid - 1; }
    return best < 0 ? null : tr[best];
  };
  const drones = droneEnds(r);
  const watched = (n: string, a: number, b: number) => actions.some((x) => x.action === 'observe' && x.source === 'hud' && clean(x.username) === n
    && (eTime(x.start) ?? 99) < b && (eTime(x.end) ?? c.len) > a);
  /** a fight of the player with any enemy that starts in the window */
  const fights = (n: string, a: number, b: number) => duels.some((d) => { const t = eTime(d.start) ?? -99; return t >= a && t <= b && (d.sides ?? []).some((x: Any) => clean(x.username) === n); });
  const looks = actions.filter((x) => x.action === 'observe' && x.source === 'hud');
  const droneList = ((r.entities ?? []) as Any[]).filter((e) => e.type === 'drone' || e.type === 'drone (action)');
  /** when a drone was first in the world (one still in the pocket can already have a record) */
  // (older exports gave some preparation drones a late placed time: one that drove before was out before)
  const outAt = (e: Any): number => Math.min(eTime(e.placed) ?? eTime(e.spawned) ?? 99, eTime(e.samples?.[0]) ?? 99);
  const spots = ((r.pings ?? []) as Any[]).filter((p) => p.kind === 'spotted' && !p.cleared && typeof p.time === 'number');
  const plants = ((r.defuserActions ?? []) as Any[]).filter((a) => a.kind === 'plant' && eTime(a.start) !== null);
  const killsOf = (n: string, a: number, b: number) => c.enemy.some((x) => { const t = x.k === n ? c.timeOf(x.tick) : -99; return t >= a && t <= b; });
  /** where a drone was at a time, and whether it moved in a window */
  const droneAt = (e: Any, t: number) => { let last = e.position; for (const q of (e.samples ?? []) as Any[]) { if (q.time > t) break; last = q; } return last; };
  const flashes = ((r.effects ?? []) as Any[]).filter((e) => e.kind === 'flash' && e.position);
  const site = siteOf(r, c.present.filter((p) => p.role !== 'Attack').map((p) => posAt(c.name(p), 0)));

  for (const p of c.present) {
    const n = c.name(p), side: Side = p.role === 'Attack' ? 'A' : 'D', ti = p.teamIndex as number;
    const track = c.tracks.get(n) ?? [], myDeath = deathT.get(n), end = Math.min(c.len, myDeath ?? Infinity);
    const foes = c.present.filter((q) => q.teamIndex !== ti).map(c.name), mates = c.present.filter((q) => q.teamIndex === ti && c.name(q) !== n).map(c.name);
    const sprint = sprinting(r, n);
    const ev: CoachEvent[] = [];
    const event = (kind: CoachEvent[0], t: number, v: number) => ev.push([kind, r1(t), r1(v)]);
    /** moved at least `m` metres closer to a point between two times */
    const pushed = (at: Vec, a: number, b: number, m: number) => { const x = posAt(n, a), y = posAt(n, Math.min(b, end)); return !!x && !!y && dist(x, at) - dist(y, at) >= m; };

    // the view while moving with the gun up: level ground, not sprinting
    let mv = 0, low = 0;
    const postures: Any[] = (r.movement.find((m: Any) => clean(m.username) === n)?.postures ?? []);
    let pi = 0;
    for (let i = 1; i < track.length; i++) {
      const a = track[i - 1] as Any, b = track[i] as Any, dt = (b.time ?? 0) - (a.time ?? 0);
      if (!(a.time >= 0) || dt <= 0 || dt > 0.5) continue;
      while (pi < postures.length && (postures[pi].time ?? -99) <= b.time) pi++;
      const gait = postures[pi - 1]?.gait ?? 0, v = Math.hypot(b.x - a.x, b.y - a.y) / dt;
      if (v < 0.8 || v > 6 || gait >= 4 || Math.abs(b.z - a.z) / dt > 0.4 || typeof b.aimPitch !== 'number' || (b.aimPitch === 0 && b.aimYaw === 0)) continue;
      mv += dt; if (b.aimPitch < -10) low += dt;
    }

    const dd = duels.reduce((s, d) => { const me = (d.sides ?? []).find((x: Any) => clean(x.username) === n); return s + (me?.damage ?? 0); }, 0);

    // own flashes that went off within 10 m of an enemy, and whether the player then pushed or fought
    let fN = 0, fA = 0;
    const taken = new Set<Any>();
    for (const a of actions) {
      if (clean(a.username) !== n || (a.item !== 'Stun Grenade' && a.item !== 'Candela')) continue;
      const t0 = eTime(a.released) ?? eTime(a.end);
      if (t0 === null || t0 < 0) continue;
      const from = posAt(n, t0);
      const fx = flashes.find((e) => !taken.has(e) && e.name === a.item && c.timeOf(e.tick) >= t0 && c.timeOf(e.tick) <= t0 + 5 && from && dist(from, e.position) < 30);
      if (!fx) continue;
      taken.add(fx);
      const t = c.timeOf(fx.tick);
      if (!foes.some((f) => { const q = aliveT(f, t) && posAt(f, t); return q && dist(q, fx.position) <= 10; })) continue;
      const did = fights(n, t - 0.5, t + 4) || pushed(fx.position, t, t + 3, 2);
      if (!did && end < t + 2) continue; // no time left to act on it
      fN++; if (did) fA++;
      event('fl', t, killsOf(n, t, t + 5) ? 2 : +did);
    }
    // own traps that ended with an enemy on them
    let tN = 0, tA = 0;
    if (side === 'D') for (const e of (r.entities ?? []) as Any[]) {
      if (!TRAPS.has(e.type) || clean(e.owner) !== n || !e.position || e.endCause === 'shot' || e.endCause === 'pickedUp') continue;
      const t = eTime(e.removed);
      if (t === null || t < 0 || !aliveT(n, t)) continue;
      if (!foes.some((f) => aliveT(f, t - 1) && [0, 0.5, 1, 2, 3].some((b) => { const q = posAt(f, t - b); return !!q && dist(q, e.position) <= 2.5; }))) continue;
      const did = fights(n, t - 3, t + 5) || pushed(e.position, t - 3, t + 4, 2);
      if (!did && end < t + 2) continue;
      tN++; if (did) tA++;
      event('tp', t, killsOf(n, t - 3, t + 6) ? 2 : +did);
    }

    // behind in players with the clock against the team (attack: under a minute left and no plant; defence: planted)
    let psv: boolean | null = null;
    const edges = [...deathT.values(), side === 'A' ? 120 : (c.plant ?? Infinity)].filter((t) => t >= 0 && t < end).sort((a, b) => a - b);
    for (const t0 of edges) {
      const t = t0 + 0.01;
      const against = side === 'A' ? t >= 120 && (c.plant === null || c.plant > t) : c.plant !== null && t >= c.plant;
      const us = 1 + mates.filter((m) => aliveT(m, t)).length, them = foes.filter((m) => aliveT(m, t)).length;
      if (!against || us >= them || end - t < 15) continue;
      const until = side === 'A' && c.plant !== null ? Math.min(end, c.plant) : end;
      psv = !fights(n, t - 2, until);
      if (psv) event('pv', t0, end - t0);
      break;
    }

    // marked as spotted, outside a fight: did they leave the place? One event per 20 s
    let lastSpot = -99;
    const spotted: number[] = [];
    for (const p2 of spots) {
      const t = p2.time as number;
      if (clean(p2.target) !== n || t <= 0 || t < lastSpot + 20 || t > end) continue;
      lastSpot = t; spotted.push(t);
      if (fights(n, t - 3, t + 3) || end < t + 8) continue;
      const a = posAt(n, t), b = posAt(n, t + 8);
      if (a && b) event('sp', t, dist(a, b));
    }

    // off their own drone, with the drone somewhere they are not yet: did they go there while it was fresh?
    if (side === 'A') looks.forEach((a) => {
      const from = eTime(a.start), t = eTime(a.end);
      if (clean(a.username) !== n || from === null || t === null || from < -2 || t < 3 || t - from < 3 || t > end - 12 || (c.plant !== null && t > c.plant)) return;
      if (looks.some((b) => b !== a && clean(b.username) === n && (eTime(b.start) ?? 99) >= t && (eTime(b.start) ?? 99) < t + 5) || fights(n, t - 1, t + 3)) return;
      const e = droneList.find((q) => clean(q.owner) === n && (eTime(q.spawned) ?? 99) < t && (eTime(q.removed) ?? 999) > t
        && ((q.samples ?? []) as Any[]).some((z) => z.time >= from && z.time <= t));
      const at0 = e && droneAt(e, t), me = posAt(n, t);
      if (!at0 || !me) return;
      const d0 = dist(at0, me);
      if (d0 < 8) return;
      const near = Math.min(...[5, 10, 15, 20].map((s) => { const q = posAt(n, Math.min(t + s, end - 0.1)); return q ? dist(at0, q) : Infinity; }));
      const went = d0 - near >= 3;
      if (went || end >= t + 20) event('dl', t, +went); // dead or over before the 20 s: not known
    });

    // attack, before the plant: standing still off cameras (10 s or more within 1.5 m) with no enemy within 12 m, who
    // would make it holding an angle, unless the team is two or more up and can afford to wait
    if (side === 'A') {
      const busy = actions.filter((a) => clean(a.username) === n && ['observe', 'plant', 'reinforce', 'deploy', 'ability', 'throw', 'drone'].includes(a.action))
        .map((a) => [eTime(a.start) ?? -99, eTime(a.end) ?? c.len]);
      const mine = duels.filter((d) => (d.sides ?? []).some((x: Any) => clean(x.username) === n)).map((d) => eTime(d.start) ?? -99);
      const until = Math.min(end, c.plant ?? Infinity);
      let run = 0, anchor = posAt(n, 1);
      const close = (t: number) => { if (run >= 10) event('id', t - run, run); run = 0; };
      let t = 1;
      for (; t < until; t += 0.5) {
        const q = posAt(n, t);
        const up = 1 + mates.filter((m) => aliveT(m, t)).length - foes.filter((m) => aliveT(m, t)).length;
        if (q && anchor && up < 2 && dist(q, anchor) < 1.5 && !busy.some((b) => b[0] <= t && b[1] >= t) && !mine.some((x) => Math.abs(x - t) < 5)
          && foes.some((f) => aliveT(f, t)) && !foes.some((f) => { const o = aliveT(f, t) && posAt(f, t); return o && dist(o, q) < 12; })) run += 0.5;
        else { close(t); anchor = q; }
      }
      close(t);
    }

    // an enemy began to plant while this defender was alive
    if (side === 'D') for (const a of plants) {
      const t = eTime(a.start)!, until = eTime(a.end) ?? c.len, who = clean(a.username ?? a.player);
      const spot = posAt(who, t), me = posAt(n, t);
      // an attempt broken off within 2 s is often a fake
      if (!aliveT(n, t) || !spot || !me || (!a.completed && until - t < 2)) continue;
      const there = dist(me, spot) <= 15 || fights(n, t - 3, until + 0.5)
        || actions.some((x) => clean(x.username) === n && x.action === 'throw' && (eTime(x.released) ?? -99) >= t - 2 && (eTime(x.released) ?? -99) <= until);
      event('pa', t, c.enemy.some((x) => x.k === n && x.v === who && c.timeOf(x.tick) >= t && c.timeOf(x.tick) <= until + 0.5) ? 2 : +there);
    }

    // a teammate fell to the push elsewhere, and this side is quiet: did they go where the push is? Not asked of a
    // defender at the site, whose place that is
    if (side === 'D' && site) {
      let last = -99;
      for (const x of c.enemy) {
        const t = c.timeOf(x.tick);
        if (c.team.get(x.v) !== ti || x.v === n || t < 15 || t < last + 12 || !aliveT(n, t)) continue;
        const me = posAt(n, t), fell = posAt(x.v, t), push = posAt(x.k, t);
        const quiet = (s: number) => !foes.some((f) => { const q = aliveT(f, s) && posAt(f, s), z = posAt(n, s); return q && z && dist(q, z) < 15; });
        if (!me || !fell || !push || !aliveT(x.k, t) || dist(me, fell) < 15 || dist(me, push) < 15 || dist(me, site) < 12 || !quiet(t) || fights(n, t - 3, t + 1)) continue;
        // what they did in the next 12 s; attackers who reach them first leave them no choice to judge
        let went: number | null = 0;
        for (let s = 1; s <= 12 && went === 0; s++) {
          if (t + s > end) went = null; // dead or over before then: not known
          else if (dist(posAt(n, t + s) ?? me, site) < 12) went = 2;
          else if (pushed(push, t, t + s, 5)) went = 1;
          else if (!quiet(t + s) || fights(n, t, t + s)) went = null;
        }
        if (went === null) continue;
        last = t; event('qs', t, went);
      }
    }

    // after dying: on a camera or drone, or watching a teammate? The HUD keeps the camera flag on underneath while a
    // player watches a teammate, so camera time is that flag without the other one
    let ad: HabitFact['ad'];
    if (myDeath !== undefined && myDeath >= 0) {
      const from = myDeath + 3, until = Math.min(c.len, Math.max(-1, ...mates.map((m) => deathT.get(m) ?? c.len)));
      const open = (kind: string) => actions.filter((a) => clean(a.username) === n && a.action === kind && a.source === 'hud').map((a) => [eTime(a.start) ?? 0, eTime(a.end) ?? c.len]);
      const cams = open('observe'), others = open('spectate'), on = (l: number[][], t: number) => l.some((q) => q[0] <= t && q[1] > t);
      let all = 0, cam = 0, mate = 0;
      for (let t = from; t < until; t += 0.25) { if (!on(cams, t)) continue; all += 0.25; if (on(others, t)) mate += 0.25; else cam += 0.25; }
      if (all >= 8) ad = [r1(all), r1(cam), r1(mate)];
    }

    // kills that traded a teammate
    for (const x of c.enemy) if (x.k === n && c.enemy.some((y) => y.k === x.v && c.team.get(y.v) === ti && y.tick <= x.tick && c.timeOf(x.tick) - c.timeOf(y.tick) <= TRADE_S)) event('tr', c.timeOf(x.tick), 1);

    // where a defender spent most of the first 90 s (3 m cells)
    let sp: HabitFact['sp'];
    if (side === 'D') {
      const cells = new Map<string, { t: number; at: Sample }>();
      for (let t = 5; t < Math.min(90, end); t++) {
        const q = posAt(n, t);
        if (!q) continue;
        const k = `${Math.round(q.x / 3)},${Math.round(q.y / 3)},${Math.round(q.z / 3)}`, x = cells.get(k) ?? { t: 0, at: q };
        x.t++; cells.set(k, x);
      }
      const top = [...cells.values()].sort((a, b) => b.t - a.t)[0];
      if (top && top.t >= 10) sp = [r1(top.at.x), r1(top.at.y), r1(top.at.z)];
    }

    // the death
    const kill = c.enemy.find((x) => x.v === n && x.tick === c.deathTick.get(n)) ?? [...c.enemy].reverse().find((x) => x.v === n);
    let dth: DeathFact | undefined, rf = false;
    if (kill && myDeath !== undefined && myDeath >= 0) {
      const t = myDeath, me = posAt(n, t), him = posAt(kill.k, t);
      const own = [...c.enemy].reverse().find((x) => x.k === n && c.timeOf(x.tick) <= t + 0.05);
      const sk = own ? t - c.timeOf(own.tick) : null, at0 = own ? posAt(n, c.timeOf(own.tick)) : null;
      const skm = at0 && me ? dist(at0, me) : null;
      rf = sk !== null && sk >= REFRAG_MIN && sk <= 5 && skm !== null && skm <= 2;
      // chasing: hurt an enemy in the 10 s before, both lived, and closed at least 3 m on where they were
      const ch = duels.some((d) => {
        const mine = (d.sides ?? []).find((x: Any) => clean(x.username) === n), other = (d.sides ?? []).find((x: Any) => clean(x.username) !== n);
        const e = eTime(d.end) ?? -99;
        if (!mine || !other || !(mine.damage > 0) || e > t - 1.5 || e < t - 10) return false;
        const f = clean(other.username), where = posAt(f, e);
        return aliveT(f, t - 0.1) && !!where && pushed(where, e, t, 3);
      });
      const carried = p.loadout?.secondaryGadget?.name as string | undefined, cap = carried ? CARRIED[carried] ?? 0 : 0;
      const used = actions.filter((a) => clean(a.username) === n && a.item === carried && a.action === 'throw' && a.released).length;
      const kp = c.present.find((q) => c.name(q) === kill.k);
      const planted = c.plant !== null && c.plant <= t;
      const before = t - 0.05;
      // drones not used yet: everyone attacks with two (Twitch's are another kind), and one picked up again is back in the pocket
      const out2 = droneList.filter((e) => clean(e.owner) === n && outAt(e) <= t).length;
      const back = actions.filter((a) => clean(a.username) === n && a.action === 'pickup' && a.item === 'Drone' && (eTime(a.start) ?? 99) <= t).length;
      const carries = ((r.defuserCarriers ?? []) as Any[]).some((q) => clean(q.player) === n && (eTime(q.from) ?? 99) <= t && Math.abs((eTime(q.to) ?? 999) - t) < 1.5 && q.ended === 'dropped');
      const mateD = Math.min(...mates.filter((m) => aliveT(m, t)).map((m) => { const q = posAt(m, t); return q && me ? dist(q, me) : Infinity; }));
      const seenAt = spotted.filter((x) => x <= t - 3 && x >= t - 30).pop(), where = seenAt === undefined ? null : posAt(n, seenAt);
      dth = {
        by: kill.k, bo: kp?.operator?.name ?? '', bw: kill.w, hs: kill.hs && !kill.downed, ...(kill.bled ? { bl: true as const } : {}),
        dst: me && him ? r1(dist(me, him)) : 0, spr: sprint(t), st: Math.round((me as Any)?.stance ?? 1), spd: r1((me as Any)?.speed ?? 0),
        man: 1 + mates.filter((m) => aliveT(m, before)).length - foes.filter((m) => aliveT(m, before)).length,
        clk: side === 'D' ? !planted : planted,
        sk: sk === null ? null : r1(sk), skm: skm === null ? null : r1(skm),
        rl: ((r.reloads ?? []) as Any[]).some((x) => clean(x.username) === n && (eTime(x.start) ?? 99) <= t && (eTime(x.end) ?? -99) >= t - 0.05),
        car: cap, left: carried ? Array.from({ length: Math.max(0, cap - used) }, () => carried) : [],
        ch, shot: duels.some((d) => { const mine = (d.sides ?? []).find((x: Any) => clean(x.username) === n), o = (d.sides ?? []).some((x: Any) => clean(x.username) === kill.k); return !!mine && o && (mine.shots ?? 0) > 0 && (eTime(d.end) ?? 0) > t - 5; }),
        ...(side === 'A' && t > 30 && out2 && p.operator?.name !== 'Twitch' ? { dl: Math.max(0, Math.min(2, 2 - out2 + back)) } : {}),
        ...(carries && Number.isFinite(mateD) ? { bomb: r1(mateD) } : {}),
        ...(() => {
          // at the start of the fight they died in, or just before a death without one
          const last = duels.filter((d) => (d.sides ?? []).some((x: Any) => clean(x.username) === n) && (d.sides ?? []).some((x: Any) => clean(x.username) === kill.k)).map((d) => eTime(d.start) ?? 99).filter((x) => x <= t && x > t - 5).pop() ?? t - 0.7;
          const h = c.hear.of(n, kill.k, last), off = h && c.hear.off(n, kill.k, last);
          return h && off !== null ? { hr: h.s, ha: off! } : {};
        })(),
        ...(seenAt !== undefined && where && me ? { spt: [r1(t - seenAt), r1(dist(where, me))] as [number, number] } : {}),
      };
    }

    const picked = actions.filter((a) => clean(a.username) === n && a.action === 'pickup' && a.item === 'Drone').length;
    const mineD = drones.filter((d) => d.owner === n), by = drones.filter((d) => d.by === n);
    out.set(n, {
      ...(dth ? { dth } : {}),
      hb: {
        mv: r1(mv), low: r1(low), dd: Math.round(dd), fl: [fN, fA], tp: [tN, tA], psv, rf,
        ...(side === 'D' ? { cam: watched(n, 0, 15), camM: mates.some((m) => watched(m, 0, 15)), dh: [by.length, by.filter((d) => d.t < 0).length] as [number, number] }
          : { dr: [((r.entities ?? []) as Any[]).filter((e) => (e.type === 'drone' || e.type === 'drone (action)') && clean(e.owner) === n).length, mineD.length, mineD.filter((d) => d.t < 0).length, picked] as [number, number, number, number] }),
        ...(sp ? { sp } : {}), ...(ad ? { ad } : {}),
      },
      ev: ev.sort((a, b) => a[1] - b[1]),
    });
  }
  return out;
}

/** The habits and deaths of r6-sight (habits.rs), onto the facts. */
function withHabitSight(f: RoundFacts, r: Any, habits: Any) {
  if (!Array.isArray(habits)) return;
  const by = new Map<string, Any>(habits.map((x: Any) => [clean(x.u), x]));
  const duels = (r.duels ?? []) as Any[], actions = (r.actions ?? []) as Any[], entities = (r.entities ?? []) as Any[];
  for (const p of f.players) {
    const x = by.get(p.u);
    if (!x) continue;
    if (x.death && p.dth) p.dth.sg = x.death;
    // teammates' deaths the player could trade, and whether they then fought the killer
    let fought = 0, late = 0;
    const until = Math.min(p.dt ?? Infinity, f.len);
    const missed: number[] = [];
    for (const [killer, t] of (x.could ?? []) as [string, number][]) {
      if (duels.some((d) => { const s = eTime(d.start) ?? -99, us = (d.sides ?? []).map((q: Any) => clean(q.username)); return us.includes(p.u) && us.includes(clean(killer)) && s >= t - 1 && s <= t + TRADE_S; })) fought++;
      else if (until < t + 1.5) late++; // dead or over before they could answer
      else missed.push(Math.round(t * 10) / 10);
    }
    // no one is inside before 10 s: an earlier entry is a roof near the spawn (a gate, a truck), so the way in is not known
    const en0 = x.entry as { t: number; at: [number, number, number] } | null, en = en0 && en0.t >= 10 ? en0 : null;
    let ed: 0 | 1 | 2 | undefined;
    if (p.side === 'A' && en) {
      const team = new Set(f.players.filter((q) => q.t === p.t).map((q) => q.u));
      ed = 0;
      for (const e of entities) {
        const o = clean(e.owner);
        if ((e.type !== 'drone' && e.type !== 'drone (action)') || !team.has(o) || (eTime(e.spawned) ?? 99) > en.t) continue;
        // where the drone was, up to 3 s before it left the world, in the 40 s before the player came in
        const gone = (eTime(e.removed) ?? Infinity) - 3;
        const near = ((e.samples ?? []) as Any[]).filter((s) => typeof s.time === 'number' && s.time <= en.t);
        const last = near[near.length - 1] ?? e.position;
        const close = (s: Any) => s && dist(s, { x: en.at[0], y: en.at[1], z: en.at[2] }) <= 10;
        const there = (gone > en.t - 40 && close(last)) || near.some((s) => s.time > en.t - 40 && close(s));
        const seen = actions.some((a) => a.action === 'observe' && clean(a.username) === o && (eTime(a.start) ?? 99) <= en.t && (eTime(a.end) ?? 999) >= en.t - 40);
        if (there && seen) { if (o === p.u) { ed = 1; break; } ed = 2; }
      }
    }
    p.hs3 = {
      mo: x.moving ?? 0, nc: x.bare ?? 0, ncc: x.bareLow ?? 0, tp: [x.mateDeaths ?? 0, (x.could ?? []).length - late, fought],
      bk: x.back ?? null, cp: x.planter ?? null, ...(en ? { en: en.at, et: en.t } : {}), ...(missed.length ? { ms: missed } : {}), ...(ed !== undefined ? { ed } : {}),
    };
  }
}
