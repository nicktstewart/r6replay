// How far a measure can be trusted to be about the player, not about luck (docs/COACHING.md "Advice that holds up").
//
// HALF is the number of rounds, fights or times (whatever the measure counts) at which half of the difference between
// two players is real. Measured on 2026-12-23 by splitting every player's matches in two and comparing the halves (421 pros)
// and by splitting the rounds of a match (1,031 player-matches of ranked and unranked), taking the middle of the two.
// Few: a player shows it after a handful. Hundreds: in one season it says more about who they met than about them.
const HALF: Record<string, number> = {
  height: 40, preAim: 97, reaction: 60, firstBullet: 142, prefireHit: 115, lowView: 15,
  exposed: 144, lookThere: 76, sprintFight: 66, loudRun: 153, hug: 98, stillSwung: 83, sameAngle: 113, noCover: 18,
  refrag: 300, diedReloading: 377, chase: 346,
  advantage: 97, needless: 119, passive: 2000, idle: 30, clock: 11,
  tradeable: 762, crossfire: 588, position: 149, tradeTry: 200, traded: 165,
  heardFace: 104, drone: 54, entryDrone: 100, droneAct: 178, droneLeft: 12, dronesLost: 20, droneHunt: 30, camStart: 9,
  gadgetFirst: 42, unused: 10, flashAct: 59, trapAct: 110,
  heldOff: 505, emptyRoam: 55, earlyNothing: 451, back: 26,
  postPlant: 150, inside: 27, carrier: 67, cover: 50, lostOutA: 29,
  duelWin: 60, kpr: 37, damageDealt: 15, head: 61, openingWin: 25,
  spotted: 18, sameSpot: 33, sameEntry: 2000,
  afterDeath: 9,
  clutch: 169, clutchOne: 153, lastDefender: 34,
};
/** For a measure nobody has checked: about the middle of the list. */
const UNKNOWN = 120;
export const halfOf = (id: string) => HALF[id] ?? UNKNOWN;

/** The share of a player's gap to the others that is their own after `n` of what the measure counts (0 to 1). */
export const steadiness = (id: string, n: number) => (n > 0 ? n / (n + halfOf(id)) : 0);

/** A z against the lobby, held back by how steady the measure is: how sure it is that the player really differs, given
 * how much players differ in it at all. */
export const steadyZ = (id: string, z: number, n: number) => z * Math.sqrt(steadiness(id, n));

/** Habits coaches teach that do not go with winning by themselves in ranked rounds: shown and taught, but never the reason
 * an area becomes the focus. */
const UNPROVEN = new Set(['drone', 'entryDrone', 'droneLeft', 'camStart', 'gadgetFirst', 'unused', 'stillSwung', 'inside', 'back', 'quietSide']);
/** Mouse control, which an aim trainer teaches and a coach does not (the founder's call): shown with a drill, never the
 * reason for a focus, a finding or a weak site. */
const RAW_AIM = new Set(['firstBullet']);
export const rawAim = (id: string | undefined) => !!id && RAW_AIM.has(id);
/** Never the reason for a focus. */
export const unproven = (id: string) => UNPROVEN.has(id) || RAW_AIM.has(id);
