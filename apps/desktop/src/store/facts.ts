// Facts: the compact numbers the analytics need from one round export (r6-dissect -m), per player. Computed once
// when a round is stored and kept in the space's index, so the analytics never reopen the big round files.
//
// Self-contained and erasable TypeScript only (no imports, enums or namespaces): the Tier 1 pack builder
// (scripts/build-tier1-pack.mjs) imports this file directly with Node's type stripping.

/** Bump when a fact's definition changes: stored rounds then get their facts again from their stored export. */
export const FACTS_VERSION = 7;
/** From this version the plant's time is right (before it, every plant read as the start of prep, and with it late
 * kills, deaths after the plant, late plants and whose side the clock was on). */
export const PLANT_FACTS = 7;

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
};

/** Line of sight in one duel, from the map's 3D level (r6-sight, apps/desktop/sight/src/duels.rs). */
export type SightDuel = {
  s: number | null;     // seconds the enemy was in sight before the duel's start (negative: came into sight after it; null: never within 1 s)
  lk: number | null;    // degrees from the player's view to the enemy's head when the enemy came into sight
  hd: boolean;          // held still (under 0.75 m in the 1.5 s before)
  ex: number;           // enemies with the player in sight at the start
  cv: number;           // teammates with the enemy in sight at the start
  cx: number;           // of those, from a line 40° or more off the player's (a crossfire)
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
  fb: boolean;          // the first shot hit
  sf: boolean;          // shot first
  hf: boolean;          // hit first
  ehf: boolean;         // the enemy hit first
  ve: number | null;    // degrees from the view to the enemy's head at the start
  sg?: SightDuel;       // line of sight from the map's 3D level (desktop, withSight; fights with a hit or a kill)
  op?: Opening;         // how the player's first shot opened (desktop, withSight; every duel the player fired in)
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
  sv?: number;          // the r6-sight version whose facts were added (withSight); 0: its map has no 3D map; absent: not tried
  ctl?: number[];       // attackers' share of the building every 10 s of the action phase (r6-sight)
};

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

/** Position of a track at a tick: the last sample at or before it (null before the first or long after the last). */
function at(track: Sample[], tick: number, maxGap = 600): Sample | null {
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
  const kills = feed.filter((u) => typeName(u) === 'Kill')
    .map((u) => ({ k: clean(u.username), v: clean(u.target), hs: !!u.headshot, tick: u.tick ?? 0 }))
    .sort((a, b) => a.tick - b.tick);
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

  // deaths: the final ones (a downed player who was revived did not die)
  const deathTick = new Map<string, number>();
  for (const d of r.deaths ?? []) if (team.has(clean(d.username))) deathTick.set(clean(d.username), d.tick ?? 0);
  for (const x of kills) if (!deathTick.has(x.v) && team.has(x.v)) deathTick.set(x.v, x.tick);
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
      const me = at(track, dTick, 2000);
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
      const a = at(track, x.tick, 2000), v = at(tracks.get(x.v) ?? [], x.tick, 2000);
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
      const a = at(track, x.tick, 2000), b = at(track, dTick, 2000);
      return !!a && !!b && dist(a, b) <= 2;
    });

    // teammates dying near the player, and the trades the player made for them
    let nearMD = 0, nearTr = 0, nearTry = 0;
    for (const x of enemy) {
      if (team.get(x.v) !== ti || x.v === n || !aliveAt(n, x.tick)) continue;
      const a = at(track, x.tick), b = at(tracks.get(x.v) ?? [], x.tick, 2000);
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
      rv: timeline.filter((e) => e.type === 'revive' && clean(e.actor) === n).length,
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
      ...(Array.isArray(r.duels) ? { du: duelFacts(r, n, timeOf, { team, deathTick, side: p.role === 'Attack' ? 'A' : 'D', plantTick }) } : {}),
    };
  });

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
  };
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
        if (du && g && g.held !== undefined) du.sg = { s: r1(g.seen), lk: r1(g.look), hd: !!g.held, ex: g.exposed ?? 0, cv: g.cover ?? 0, cx: g.cross ?? 0 };
        if (du && g?.open) du.op = { k: g.open.k, dt: typeof g.open.dt === 'number' ? Math.round(g.open.dt * 100) / 100 : null, inf: !!g.open.inf };
      });
    }
    const x = sp.get(n);
    if (x) p.spc = { al: x.alive, off: x.off, hl: x.held, hlo: x.heldOff, ct: x.contact, out: x.out, lost: x.lost, away: x.away, own: x.own, dOff: x.diedOff ?? null, kOff: x.killsOff ?? 0 };
  }
  const share: [number, number][] = (sight.space?.share ?? []).filter((s: Any) => s[1] >= 0 && s[0] % 10 === 0).map((s: Any) => [s[0], s[1]]);
  f.ctl = share.map((s) => Math.round(s[1] * 100) / 100);
  f.sv = sight.v;
  return f;
}

/** The player's duels, from the export's duels (r6-dissect duels.go). */
type DuelCtx = { team: Map<string, number>; deathTick: Map<string, number>; side: Side; plantTick: number | null };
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
      ve: round1(me.viewError), pa: round1(me.preAim),
      ads: typeof me.ads === 'boolean' ? +me.ads : Math.round((me.ads ?? 0) * 100) / 100, st: me.stance ?? 1, spd: round1(me.speed) ?? 0,
      hp: me.health ?? 0, ot: me.others ?? 0, man: (me.alive ?? 0) - (them.alive ?? 0),
      ...(cx ? (() => {
        const t0 = d.start?.tick ?? 0, ti = cx.team.get(n) ?? 0, planted = cx.plantTick !== null && cx.plantTick <= t0;
        return { ah: aliveBefore(ti, t0) - aliveBefore(1 - ti, t0), clk: cx.side === 'D' ? !planted : planted, es: round1(them.speed) ?? 0 };
      })() : {}),
    });
  }
  return out;
}
