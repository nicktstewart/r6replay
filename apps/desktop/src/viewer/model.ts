// The round viewer's model of a round: from a round export (r6-dissect's JSON, with movement) to players, their
// samples and status over time, the round's events, gadgets, drones, shots and effects. r6-dissect only
// parses; everything from here on is R6 Replay's own drawing.
// Ported from r6-dissect's viewer/viewer.js (MIT, nicktstewart; see NOTICE.md).
import { buildClouds, type Cloud } from './clouds';
import { knownMap } from '../mapNames';
import { gadgetName } from './gadgets';
import { scoredKills } from '../store/facts';
import { helper, layTrax } from './trax';
import { inferViews, wrongTicks } from './views';
import { buildSounds, type Sound } from './sounds';
/* The export is wide and changes with r6-dissect's format (docs/format in r6-dissect): read it loosely. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Raw = any;

/** Team colours on the map and in the 3D view (the app's dark-theme --att and --def, readable on the dark plans). */
export const TEAM_COLORS: Record<string, string> = { Attack: '#f0843f', Defense: '#7299ff' };
export const NEUTRAL = '#8a93a0';
export const ROUND_SECONDS = 180; // the action phase in ranked and pro rounds (the replay does not say)
export const TRAIL_SECONDS = 5;
export const KILL_LINE_SECONDS = 4;
export const PING_SECONDS = 6;
export const SHOT_SECONDS = 0.25;
export const EFFECT_SECONDS = 1.5;
export const GAITS = ['idle', 'slow', 'walk', 'run', 'sprint', 'airborne'];
export const STATE_LABELS: Record<string, string> = {
  phone: 'on drone/cam', downed: 'downed', dead: 'dead', rappel: 'rappel', vault: 'vaulting',
  ladder: 'ladder', interact: 'interacting', revive: 'reviving',
};
export const WIN_LABELS: Record<string, string> = {
  KilledOpponents: 'eliminated the other team', Time: 'ran out the clock', DefusedBomb: 'the defuser went off',
  DisabledDefuser: 'disabled the defuser',
};
export const GADGET_ACTIONS = new Set(['throw', 'deploy', 'drone', 'ability', 'reinforce']);
export const ACTION_LABELS: Record<string, string> = { throw: 'threw', deploy: 'deployed', drone: 'launched', ability: 'used', reinforce: 'reinforced' };
const FORTIFY_TYPES = new Set(['reinforcement', 'barricade', 'hatch cover', 'hatch reinforcement']);
export const HAND_ACTIONS = new Set(['throw', 'deploy', 'drone', 'ability', 'reinforce', 'plant', 'pickup']);
export const VIEW_ACTIONS = new Set(['observe', 'spectate']);

export const UNNAMED = '(unnamed)';
export const nm = (n: string | null | undefined) => (n === '' ? UNNAMED : n || '');
export const cleanName = (s: string | null | undefined) => (s || '').replace(/\u200b/gu, '').trim();
export const typeName = (u: Raw): string => (u.type && (u.type.name || u.type)) || '';
export type Side = 'att' | 'def' | 'x';
export const sideOf = (team: string | null | undefined): Side => (team === 'Attack' ? 'att' : team === 'Defense' ? 'def' : 'x');

export type Sample = { tick: number; time: number; x: number; y: number; z: number; yaw: number; aimYaw: number; aimPitch?: number; stance?: number; life?: number };
export type At = { x: number; y: number; z: number; yaw: number; aimYaw: number; aimPitch: number; stance: number; dead?: boolean; gone?: boolean; life?: number };
export type Posture = { t: number; state: string; gait: number; lean: number; ads: boolean };
export type Action = { action: string; item: string; t0: number; t1: number; steps: { step: unknown; t: number }[]; source: string };
export type Player = {
  name: string; team: string; side: Side; color: string; op: string; loadout: Raw;
  /** Planting and disabling the defuser, tries that were broken off too. */
  defusing: (Span & { kind: 'plant' | 'disable' })[];
  samples: Sample[];
  /** Where they look, at every change: the samples' aims and, while the body stands still, r6-dissect's `look`. */
  aims: { t: number; yaw: number; pitch: number }[];
  death: Raw; deathTime: number | null; deadWindows: { t0: number; t1: number }[]; lives: number; maxHP: number;
  health: { t: number; hp: number; max: number; state: string }[];
  damage: { t: number; amount: number; source: string; weapon: string; headshot: boolean }[];
  postures: Posture[];
  reloads: { t0: number; t1: number; weapon: string; refilled: unknown }[];
  board: Raw; actions: Action[]; shotTimes: number[]; views: View[];
  /** A shield the player carries (Montagne, Blitz, Clash, Blackbeard, a ballistic shield) or holds up (Osa's Talon),
   * read with shieldAt(). */
  shield: CarriedShield | null;
};
/** `primary`: the shield is the player's primary, up unless they fired their secondary in the last moments or have
 * their hands on something else. `extended`: Montagne's Le Roc extended; `held`: a deployable shield carried up. */
export type CarriedShield = { name: string; primary: boolean; extended: Span[]; held: Span[]; busy: Span[]; secondary: number[] };
type Span = { t0: number; t1: number };
/** A stretch in which a player looks through a camera or drone (r6-dissect's `views`). `pos`: where a camera of the map
 * stands; `gadget`: the drone or camera gadget otherwise. `rest`: heading and tilt before the player turns it (degrees),
 * null for drones, which look where they face; `guess`: that heading is not known. `look`: time, degrees to add. */
export type View = Span & { tool: string; pos: Pos | null; gadget: Gadget | null; rest: [number, number] | null; guess: boolean; look: [number, number, number][];
  /** worked out from the drone's own movement, not in the export (views.ts) */
  inferred?: boolean };
export type Ev = {
  kind: 'kill' | 'down' | 'revive' | 'gadget' | 'defuser'; /** a downed player nobody finished */ bled?: boolean; /** a down's or a death's cause, or how a player got up */ how?: string; t: number; actor: string; target?: string; weapon?: string; headshot?: boolean;
  credited?: string; from?: string; sub?: string; item?: string; position?: Raw; hitZone?: string; hitSide?: string; hitDamage?: string;
};
export type Gadget = {
  /** The defuser: when somebody has it on them. */
  carried?: Span[];
  type: string; owner: string; start: number; end: number; removed: boolean; pos: { x: number; y: number; z: number; yaw: number };
  rotation: number[] | null; samples: { t: number; x: number; y: number; z: number; yaw: number }[] | null; fortify: boolean; drone: boolean; floor?: number;
  /** Cover a player can fight from: a deployable shield, Osa's Talon-8, Azami's Kiba Barrier, Mira's Black Mirror. */
  shield?: 'deployable' | 'talon' | 'kiba' | 'mirror';
  /** A barricade's width in metres: its doorway's or window's. */
  width?: number;
  /** What the object is, as the replay numbers it: names the game's own model of it (three/models.ts). */
  asset?: string;
  /** The object's id in the replay, which `cuts` name. */
  entity?: string;
  /** A barricade or hatch cover that was broken down (`end` is when). */
  broken?: boolean;
  /** One of Gridlock's pads: when it lands and starts to open (trax.ts). */
  lands?: number;
};
export type Pos = { x: number; y: number; z: number };
export type Ping = { t: number; kind: string; player: string; pos: Pos; floor?: number };
export type Decal = { t: number; type: string; pos: Pos; surface: string; floor?: number };
export type Shot = { t: number; player: string; o: Pos; d: Pos; r: number; weapon: string; floor?: number };
export type Effect = { t: number; name: string; kind: string; player: string; pos: Pos; floor?: number };
export type Blast = { t: number; gadget: string; destroys: string; pos: Pos; surface: string };

/** A floor plan, placed by calibration: world (x, y) to image px through matrix and offset. */
export type Floor = {
  name: string; z: [number | null, number | null]; matrix: number[][]; offset: number[];
  file?: string; url?: string; img?: HTMLImageElement | null; grid?: number; width?: number; height?: number;
  vector?: Raw; paths?: Raw;
};

export type RoundState = {
  round: Raw; name: string; players: Player[]; byName: Map<string, Player>; events: Ev[];
  pings: Ping[]; spotted: { t: number; target: string }[]; decals: Decal[]; gadgets: Gadget[];
  shots: Shot[]; effects: Effect[]; blasts: Blast[]; sounds: Sound[]; clouds: Cloud[];
  /** When each breakable object of the map went (its id in the replay), by the state the game gives it: 0 is gone. A gas pipe's
   * and a fire extinguisher's changes as it bursts (205 of 205 in 90 rounds). */
  gone: Map<string, number>;
  tMin: number; tMax: number; mapName: string;
  floors: Floor[]; planSource: 'clean' | 'drawn' | 'published' | 'grid';
  heat: { key: string; canvas: HTMLCanvasElement } | null;
};

export function teamRole(round: Raw, teamIndex: number): string {
  const team = (round.teams || [])[teamIndex];
  return team && team.role ? team.role : teamIndex === 0 ? 'Attack' : 'Defense';
}

/** The player whose game recorded the round (the header's recording profile), when they are in the round. */
export function recorderName(S: RoundState): string | null {
  const id = String(S.round.recordingProfileID ?? '');
  const hp = id ? (S.round.players || []).find((p: Raw) => String(p.profileID) === id) : null;
  const name = hp ? nm(hp.username ?? '') : '';
  return name && S.byName.has(name) ? name : null;
}

/** tick -> round time (seconds; negative in prep), from every movement sample and timed record. */
export function buildTickClock(round: Raw): (tick: number) => number {
  const pairs = new Map<number, number>();
  for (const m of round.movement || []) for (const s of m.samples) pairs.set(s.tick, s.time);
  // records with both a tick and a round time cover what the tracks do not (Team Deathmatch after first deaths)
  for (const list of [round.timeline, round.pings, round.decals]) for (const e of list || []) if (e.tick > 0 && Number.isFinite(e.time) && !pairs.has(e.tick)) pairs.set(e.tick, e.time);
  const ticks = [...pairs.keys()].sort((a, b) => a - b);
  return (tick) => {
    if (!ticks.length) return 0;
    let lo = 0, hi = ticks.length - 1;
    if (tick <= ticks[0]) return pairs.get(ticks[0])!;
    if (tick >= ticks[hi]) return pairs.get(ticks[hi])!;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ticks[mid] <= tick) lo = mid; else hi = mid; }
    const a = ticks[lo], b = ticks[hi], ta = pairs.get(a)!, tb = pairs.get(b)!;
    return ta + ((tick - a) / (b - a)) * (tb - ta);
  };
}

/** The last element of arr (sorted by .t) with t <= time, or null. */
export function stepAt<T extends { t: number }>(arr: T[], time: number): T | null {
  if (!arr || !arr.length || arr[0].t > time) return null;
  let lo = 0, hi = arr.length - 1;
  if (arr[hi].t <= time) return arr[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (arr[mid].t <= time) lo = mid; else hi = mid; }
  return arr[lo];
}

/** The index of the first item of a time-sorted list at or after t. */
export function firstAfter(list: { t: number }[], t: number): number {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].t < t) lo = m + 1; else hi = m; }
  return lo;
}

function buildPlayers(round: Raw, tickTime: (t: number) => number): Player[] {
  const headerPlayers: Raw[] = round.players || [];
  const deaths = new Map<string, Raw>((round.deaths || []).map((d: Raw) => [d.username || '', d]));
  const health = new Map<string, Raw>((round.health || []).map((h: Raw) => [h.username || '', h]));
  const board = new Map<string, Raw>((round.scoreboard || []).map((s: Raw) => [s.username || '', s]));
  const players: Player[] = round.movement.map((m: Raw): Player => {
    const hp = headerPlayers.find((p) => (p.username || '') === (m.username || '') && !p.replacedBy) || {};
    const team: string = hp.role || teamRole(round, m.teamIndex);
    // Team Deathmatch tracks list lives (docs/format/entities.md): a respawned body sends one position
    // where it is created, then nothing until the player deploys, so samples before deployTick are skipped.
    const lives = (m.lives || []).map((l: Raw) => ({ life: l.life as number, deploy: (l.deployTick || 0) as number, death: (l.deathTick || 0) as number }));
    const lifeOf = new Map<number, { life: number; deploy: number; death: number }>(lives.map((l: { life: number; deploy: number; death: number }) => [l.life, l]));
    const samples: Sample[] = m.samples.filter((q: Sample) => { const l = q.life && lifeOf.get(q.life); return !l || l.life === 1 || q.tick >= l.deploy; })
      .sort((a: Sample, b: Sample) => a.time - b.time);
    // dead from each death until the next life's first position
    const deadWindows = lives.filter((l: { death: number }) => l.death).map((l: { life: number; death: number }) => {
      const next = samples.find((q) => q.life === l.life + 1);
      return { t0: tickTime(l.death), t1: next ? next.time : Infinity };
    });
    const h = health.get(m.username || '');
    const d = deaths.get(m.username || '');
    return {
      name: nm(m.username || ''),
      team,
      side: sideOf(team),
      color: TEAM_COLORS[team] || NEUTRAL,
      op: hp.operator ? hp.operator.name : '',
      loadout: hp.loadout || null,
      samples, aims: aimsOf(samples, m.look),
      death: d || null,
      deathTime: lives.length ? null : d ? tickTime(d.tick) : null,
      deadWindows,
      lives: lives.length,
      maxHP: h ? h.max : 0,
      health: h ? (h.timeline || []).map((x: Raw) => ({ t: tickTime(x.tick), hp: x.health, max: x.max, state: x.state })).sort((a: { t: number }, b: { t: number }) => a.t - b.t) : [],
      damage: h ? (h.events || []).filter((e: Raw) => e.type === 'damage').map((e: Raw) => ({ t: tickTime(e.tick), amount: e.amount, source: e.source, weapon: e.weaponName, headshot: e.headshot })) : [],
      postures: (m.postures || []).map((p: Raw) => ({ t: p.time, state: p.state || '', gait: p.gait || 0, lean: p.lean || 0, ads: !!p.ads })).sort((a: Posture, b: Posture) => a.t - b.t),
      reloads: (round.reloads || []).filter((r: Raw) => (r.username || '') === (m.username || ''))
        .map((r: Raw) => ({ t0: r.start.time, t1: r.end ? r.end.time : Infinity, weapon: r.weaponName || r.slot, refilled: r.refilled })),
      board: board.get(m.username || '') || null,
      actions: [], shotTimes: [], views: [], defusing: [],
      shield: carriedShield(round, m.username || '', hp.loadout),
    };
  });
  players.sort((a, b) => (a.team === b.team ? a.name.localeCompare(b.name) : a.team === 'Attack' ? -1 : 1));
  return players;
}

function aimsOf(samples: Sample[], look: [number, number, number][] | undefined): Player['aims'] {
  const out = samples.map((s) => ({ t: s.time, yaw: s.aimYaw, pitch: s.aimPitch || 0 }));
  if (!look?.length || !out.length) return out;
  const from = out[0].t; // (Team Deathmatch: a body's first sample before it deploys is left out)
  for (const [t, yaw, pitch] of look) if (t >= from) out.push({ t, yaw, pitch });
  return out.sort((a, b) => a.t - b.t);
}

/** Heading and pitch of a player's view at time t. The view is sent about 25 times a second while it turns. */
function aimAt(p: Player, t: number): { aimYaw: number; aimPitch: number } {
  const l = p.aims;
  let lo = 0, hi = l.length - 1;
  if (t <= l[0].t) return { aimYaw: l[0].yaw, aimPitch: l[0].pitch };
  if (t >= l[hi].t) return { aimYaw: l[hi].yaw, aimPitch: l[hi].pitch };
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (l[mid].t <= t) lo = mid; else hi = mid; }
  const a = l[lo], b = l[hi], f = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
  return { aimYaw: lerpAngle(a.yaw, b.yaw, f), aimPitch: a.pitch + (b.pitch - a.pitch) * f };
}

/** A posture's value eased in over a fifth of a second (the replay notes lean and aiming when they change), -1 to 1. */
export function eased(p: Player, t: number, f: (x: Posture) => number): number {
  let sum = 0;
  for (let i = 0; i < 6; i++) { const q = stepAt(p.postures, t - i * 0.036); sum += q ? f(q) : 0; }
  const k = Math.min(1, Math.abs(sum / 6));
  return k * k * (3 - 2 * k) * Math.sign(sum);
}

// Where the game's camera is over the player's position (metres), measured on a recording laid over the same moments
// (r6-dissect, docs/format/entities.md, "Stance"). Bullets start about 0.12 lower. Prone is an estimate.
export const EYE = { stand: 1.47, crouch: 0.94, prone: 0.35, defuser: 0.72 };
const LEAN_SIDE = 0.21, LEAN_DOWN = 0.07, LEAN_ROLL = (7.5 * Math.PI) / 180;

const KNEEL = 0.35, UNKNEEL = 0.45; // seconds to get down to the defuser, and up again
/** Whether a player is down at the defuser, and how far (0 to 1: getting down and up again). */
export function defusingAt(p: Player, t: number): { kind: 'plant' | 'disable'; k: number; busy: boolean } | null {
  const d = p.defusing.find((x) => t >= x.t0 && t < x.t1 + UNKNEEL);
  if (!d) return null;
  const x = Math.min(1, (t - d.t0) / KNEEL, 1 - (t - d.t1) / UNKNEEL), k = Math.max(0, x);
  return { kind: d.kind, k: k * k * (3 - 2 * k), busy: t < d.t1 };
}

/** Where a player's eyes are from their position, and how far a lean tilts their view (radians, right is positive). */
export function eyeOf(p: Player, t: number, s: At): Pos & { roll: number } {
  const lean = eased(p, t, (q) => q.lean), up = Math.max(0, Math.min(1, s.stance)), yaw = (s.aimYaw * Math.PI) / 180;
  const down = defusingAt(p, t)?.k ?? 0;
  const z0 = s.stance < 0 ? EYE.crouch + (EYE.crouch - EYE.prone) * Math.max(-1, s.stance) : EYE.crouch + (EYE.stand - LEAN_DOWN * Math.abs(lean) - EYE.crouch) * up;
  const z = z0 + (Math.min(z0, EYE.defuser) - z0) * down;
  const back = defusingAt(p, t)?.kind === 'plant' ? 0.25 * down : 0; // the case lies where the replay has the planter
  return { x: Math.sin(yaw) * LEAN_SIDE * lean - Math.cos(yaw) * back, y: -Math.cos(yaw) * LEAN_SIDE * lean - Math.sin(yaw) * back, z, roll: lean * LEAN_ROLL };
}

/** What r6-dissect calls the causes of damage (docs/format/health.md, "Causes"), as the game names them. Gadgets it already
 * names keep their name. */
const CAUSES: Record<string, string> = { gu: 'Gu Mine', welcome_mat: 'Welcome Mat', entry_denial_device: 'Entry Denial Device', barbed_wire: 'Barbed Wire',
  razorbloom: 'Razorbloom Shell', trax: 'Trax Stingers', surya_gate: 'Surya Gate', evil_eye: 'Evil Eye', shock_drone: 'Shock Drone', argus_camera: 'Argus Camera',
  trip_laser: 'T.R.I.P. Connector', phone: 'Jegeo Payload', oryx_dash: 'Remah Dash', gas: 'gas', fire: 'fire', fall: 'fall', thrown_gadget: 'hit by a thrown gadget', explosive: 'explosion' };
const causeName = (c: string | undefined) => (!c || c === 'bullet' || c === 'bled_out' ? undefined : CAUSES[c] ?? c);

/** The round's feed: kills (kill feed), deaths without a kill row, downs and revives (timeline), gadget uses, and
 * completed plants and disables. */
function buildEvents(round: Raw, tickTime: (t: number) => number): Ev[] {
  const ev: Ev[] = [];
  for (const u of round.matchFeedback || []) {
    if (typeName(u) !== 'Kill') continue;
    ev.push({
      kind: 'kill', t: tickTime(u.tick), actor: nm(u.username ?? ''), target: nm(u.target ?? ''), weapon: u.weaponName || '',
      headshot: !!u.headshot, credited: u.creditedTo || '', from: u.from || '',
    });
  }
  for (const d of round.deaths || []) {
    if (ev.some((e) => e.kind === 'kill' && e.target === nm(d.username ?? ''))) continue;
    ev.push({ kind: 'kill', t: tickTime(d.tick), actor: '', target: nm(d.username ?? ''), weapon: '', headshot: !!d.hitHead });
  }
  const health = new Map<string, Raw>((round.health || []).map((h: Raw) => [nm(h.username ?? ''), h]));
  const hitAt = (n: string, t: number) => (health.get(n)?.events || []).find((x: Raw) => x.type === 'damage' && x.lethal && Math.abs(tickTime(x.tick) - t) < 0.5);
  for (const e of ev) {
    const d = (health.get(e.target ?? '')?.downs || []).find((x: Raw) => x.end === 'bledOut' && Math.abs(e.t - tickTime(x.endTick)) < 1);
    if (d) e.bled = true;
    if (!e.actor) e.how = causeName(hitAt(e.target ?? '', e.t)?.cause);
  }
  for (const e of round.timeline || []) {
    if (e.type !== 'down' && e.type !== 'revive') continue;
    const t = tickTime(e.tick), target = nm(e.target || ''), x: Ev = { kind: e.type, t, actor: e.actor || '', target };
    if (e.type === 'down') {
      const hit = hitAt(target, t);
      if (hit?.cause && hit.cause !== 'bullet') { x.how = causeName(hit.cause); if (!x.actor) x.actor = nm(hit.by || ''); }
    } else {
      const d = (health.get(target)?.downs || []).find((q: Raw) => q.revive && Math.abs(tickTime(q.endTick) - t) < 1);
      if (d && d.revive !== 'revive') { x.how = d.revive; if (d.revivedBy) x.actor = nm(d.revivedBy); }
    }
    ev.push(x);
  }
  for (const a of round.actions || []) {
    if (!GADGET_ACTIONS.has(a.action) || !a.start) continue;
    ev.push({ kind: 'gadget', sub: a.action, t: a.start.time, actor: nm(a.username ?? ''), item: a.action === 'reinforce' ? '' : a.item || (a.itemId ? `item ${a.itemId}` : '') });
  }
  for (const a of round.defuserActions || []) {
    if (!a.completed) continue;
    ev.push({ kind: 'defuser', sub: a.kind, t: a.end.time, actor: a.player || '', position: a.position });
  }
  // the death record's hit details go on the kill
  for (const e of ev) {
    if (e.kind !== 'kill') continue;
    const d = (round.deaths || []).find((x: Raw) => nm(x.username ?? '') === e.target);
    if (d) { e.hitZone = d.hitHead ? 'head' : d.hitZone != null ? 'body' : ''; e.hitSide = d.hitSide || ''; e.hitDamage = d.hitDamage || ''; }
  }
  return ev.sort((a, b) => a.t - b.t);
}

/** The facing of a placed object's rotation (quaternion x, y, z, w), degrees counterclockwise from +X. Its forward
 * is the object's own +Y, as for characters (drones drive along it). */
export function yawOf(q: number[] | null | undefined): number | null {
  if (!q) return null;
  const [x, y, z, w] = q;
  const fx = 2 * (x * y - w * z), fy = 1 - 2 * (x * x + z * z);
  return Math.hypot(fx, fy) < 1e-6 ? null : (Math.atan2(fy, fx) * 180) / Math.PI;
}

/** The way an object's own z axis points: out of the wall for a Black Mirror, across a Kiba Barrier's disc. */
export function facingOf(q: number[] | null | undefined): [number, number, number] | null {
  if (!q) return null;
  const [x, y, z, w] = q;
  return [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
}

/** A drone sample without a rotation keeps the facing before it. Exports made before r6-dissect carried the facing
 * forward write 0 there (an exact 0 from a real rotation is rare enough to read the same way). */
function fillYaw(samples: { yaw: number }[], placed: number | null) {
  const first = samples.find((s) => s.yaw !== 0);
  let yaw = first ? first.yaw : placed ?? 0;
  for (const s of samples) { if (s.yaw !== 0) yaw = s.yaw; else s.yaw = yaw; }
}

/** The moments each player set down a deployable shield (its 'placing' step, else the end of the action). */
function shieldPlacings(round: Raw): { who: string; t: number }[] {
  return (round.actions || []).filter((a: Raw) => a.action === 'deploy' && a.item === 'Deployable Shield')
    .map((a: Raw) => ({ who: a.username || '', t: ((a.steps || []).find((x: Raw) => x.step === 'placing') || a.end || a.start || {}).time }))
    .filter((x: { t: unknown }) => Number.isFinite(x.t));
}

/** What the player carries as a shield, if anything (see CarriedShield). */
function carriedShield(round: Raw, who: string, loadout: Raw): CarriedShield | null {
  const name: string = loadout?.primary?.name || '';
  const primary = /shield/iu.test(name);
  const mine = (round.actions || []).filter((a: Raw) => (a.username || '') === who && a.start);
  const step = (a: Raw, k: string) => (a.steps || []).find((x: Raw) => x.step === k)?.time;
  const span = (a: Raw, from: string, to: string): Span => ({ t0: step(a, from) ?? a.start.time, t1: step(a, to) ?? a.end?.time ?? Infinity });
  const extended = mine.filter((a: Raw) => a.action === 'deploy' && /le roc/iu.test(a.item || '')).map((a: Raw) => span(a, 'hold', 'put_away'));
  // a deployable shield (or Osa's Talon) carried up in front, from picking it up to setting it down
  const held = mine.filter((a: Raw) => a.action === 'deploy' && /deployable shield|talon/iu.test(a.item || '')).map((a: Raw) => span(a, 'hold', 'placing'))
    .filter((x: Span) => x.t1 - x.t0 > 0.6);
  if (!primary && !extended.length && !held.length) return null;
  // the shield is down while the hands are on a grenade, a gadget or a drone (Le Roc and Blitz's flash keep it up)
  const busy = mine.filter((a: Raw) => ['throw', 'deploy', 'drone', 'plant', 'pickup'].includes(a.action) && !/le roc|shield/iu.test(a.item || ''))
    .map((a: Raw) => ({ t0: a.start.time, t1: a.end?.time ?? a.start.time + 1 }));
  const secondary = (round.shots || []).filter((q: Raw) => (q.username || '') === who && q.slot === 'secondary' && Number.isFinite(q.time)).map((q: Raw) => q.time as number);
  return { name: primary ? name : extended.length ? 'Le Roc Shield' : 'Deployable Shield', primary, extended, held, busy, secondary };
}

/** How the player's shield is at time t: extended (Le Roc), up in front, or not up (null). After a secondary shot the
 * shield counts as down for SECONDARY_HOLD seconds: the replay does not say which weapon is in the hands. */
const SECONDARY_HOLD = 3;
export function shieldAt(p: Player, t: number): 'extended' | 'up' | null {
  const sh = p.shield;
  if (!sh) return null;
  const inside = (l: Span[]) => l.some((x) => t >= x.t0 && t <= x.t1);
  if (inside(sh.extended)) return 'extended';
  if (inside(sh.held)) return 'up';
  if (!sh.primary || inside(sh.busy)) return null;
  return sh.secondary.some((x) => x <= t && t - x < SECONDARY_HOLD) ? null : 'up';
}

function buildGadgets(round: Raw): Gadget[] {
  const out: Gadget[] = [], ways = new Map<Gadget, NonNullable<Gadget['samples']>>();
  const using = new Map<string, { t0: number; t1: number; item: string }[]>();
  for (const a of round.actions || []) {
    if (!a.item || !a.start || !['throw', 'deploy', 'ability'].includes(a.action)) continue;
    const who = a.username || '', l = using.get(who) ?? [];
    using.set(who, l);
    l.push({ t0: a.start.time - 0.5, t1: (a.end ?? a.start).time + 2.5, item: a.item });
  }
  const placings = shieldPlacings(round);
  // boards go when the game marks them collapsed (enough hits, a blast, someone vaulting through): in 120 rounds 861 of
  // 887 crossings of a barricade came after that, and the replay removes the object itself for only 1 in 20
  const collapsed = new Map<string, number>((round.cutObjects || []).filter((o: Raw) => o.collapsed).map((o: Raw) => [String(o.object), o.collapsed.time]));
  const wrong = wrongTicks(round), opening = Math.min(...(round.movement || []).map((m: Raw) => m.samples?.[0]?.time ?? Infinity));
  for (const e of round.entities || []) {
    // r6-dissect names deployable shields after their owner ("Wamai gadget") or not at all: kind 150, set down by
    // its owner's Deployable Shield action within 2 s
    const placedAt = e.placed?.time;
    const deployable = e.kind === 150 && Number.isFinite(placedAt) && placings.some((x) => x.who === e.owner && Math.abs(x.t - placedAt) < 2);
    // r6-dissect calls Mira's mirror by her name alone: kind 146 (her "Mira effect" is what falls out of the wall)
    const mirror = e.kind === 146 && e.type === 'Mira gadget';
    const start = wrong.has(e.placed?.tick) ? opening : (e.placed || e.spawned || {}).time;
    const doing = using.get(e.owner || e.ownerGuess || '')?.find((a) => start >= a.t0 && start <= a.t1)?.item;
    const type = deployable ? 'Deployable Shield' : mirror ? 'Black Mirror' : e.type ? gadgetName(e.type, e.asset, e.kind, doing) : null;
    if (!type || type === 'dropped weapon' || helper(e.asset, e.kind)) continue;
    // lastSeen is only the last position update (a static object sends one): an object stays until removed
    const endT = (e.removed || {}).time;
    if (start == null) continue;
    const fell = e.type === 'barricade' || e.type === 'hatch cover' ? collapsed.get(String(e.entity)) : undefined;
    const broken = fell !== undefined && fell <= (endT ?? Infinity);
    const drone = /drone/iu.test(e.type);
    const samples = (e.samples || []).filter((s: Raw) => Number.isFinite(s.x)).map((s: Raw) => ({ t: s.time, x: s.x, y: s.y, z: s.z, yaw: s.yaw || 0 }))
      .sort((a: { t: number }, b: { t: number }) => a.t - b.t);
    const moving = samples.length > 2 && samples.some((s: Pos) => Math.hypot(s.x - samples[0].x, s.y - samples[0].y) > 0.5);
    const placedYaw = yawOf(e.rotation);
    if (drone) fillYaw(samples, placedYaw);
    const p = e.position || (samples[0] ? samples[0] : null);
    if (!p) continue;
    const last = samples[samples.length - 1];
    out.push({
      type, owner: e.owner || e.ownerGuess || '', start, end: broken ? fell : endT == null ? Infinity : endT,
      entity: e.entity === undefined ? undefined : String(e.entity), asset: e.asset || undefined, broken,
      shield: deployable ? 'deployable' : type === 'Talon-8 Shield' ? 'talon' : type === 'Kiba Barrier' ? 'kiba' : mirror ? 'mirror' : undefined, width: e.width || undefined,
      removed: !!e.removed, pos: { x: p.x, y: p.y, z: p.z, yaw: (deployable || /shield/iu.test(type)) && placedYaw != null ? placedYaw : last ? last.yaw : placedYaw ?? 0 }, rotation: e.rotation || null,
      // drones keep their path even when they only turn on the spot: the drone camera looks where they face
      samples: moving || (drone && samples.length > 1) ? samples : null, fortify: FORTIFY_TYPES.has(e.type), drone,
    });
    ways.set(out[out.length - 1], samples);
  }
  layTrax(out, ways);
  return out;
}

function goneObjects(round: Raw): Map<string, number> {
  const stood = new Set<string>(), out = new Map<string, number>();
  for (const m of round.mapStates || []) {
    const id = String(m.object);
    if (m.state !== 0) { stood.add(id); out.delete(id); } else if (stood.has(id) && !out.has(id)) out.set(id, m.time);
  }
  return out;
}

/** Builds the model of a round export. Floors are added by floors.ts (they depend on the map and the computer). */
export function buildRound(round: Raw, name: string): RoundState {
  if (!round.movement || !round.movement.length) throw new Error('no movement in this export: export with r6-dissect -m round.rec');
  const tickTime = buildTickClock(round);
  const players = buildPlayers(round, tickTime);
  const events = buildEvents(round, tickTime);
  const shots: Shot[] = (round.shots || []).filter((q: Raw) => q.origin && q.direction)
    .map((q: Raw) => ({ t: q.time, player: nm(q.username ?? ''), o: q.origin, d: q.direction, r: Math.min(q.range || 50, 80), weapon: q.weaponName || '' }))
    .sort((a: Shot, b: Shot) => a.t - b.t);
  const S: RoundState = {
    round, name, players, byName: new Map(players.map((p) => [p.name, p])), events,
    pings: (round.pings || []).filter((p: Raw) => p.position && (p.kind === 'yellow' || p.kind === 'smart'))
      .map((p: Raw) => ({ t: p.time, kind: p.kind, player: p.player || '', pos: p.position })),
    spotted: (round.pings || []).filter((p: Raw) => p.kind === 'spotted' && !p.cleared && p.target).map((p: Raw) => ({ t: p.time, target: p.target })),
    decals: (round.decals || []).filter((d: Raw) => d.type === 'bullet' || d.type === 'blood' || d.type === 'bloodTrail')
      .map((d: Raw) => ({ t: d.time, type: d.type, pos: d.position, surface: d.surface || '' })).sort((a: Decal, b: Decal) => a.t - b.t),
    gadgets: buildGadgets(round),
    shots,
    effects: (round.effects || []).filter((e: Raw) => e.position && (e.kind === 'explosion' || e.kind === 'breach'))
      .map((e: Raw) => ({ t: tickTime(e.tick), name: e.name || e.class, kind: e.kind, player: e.player || '', pos: e.position }))
      .sort((a: Effect, b: Effect) => a.t - b.t),
    // blasts: explosives and breaching tools going off, with what they can destroy (docs/format/destruction.md)
    blasts: (round.blasts || []).filter((e: Raw) => e.position && e.destroys && e.destroys !== 'none')
      .map((e: Raw) => ({ t: tickTime(e.tick), gadget: e.gadget || e.class, destroys: e.destroys, pos: e.position, surface: e.surface || '' }))
      .sort((a: Blast, b: Blast) => a.t - b.t),
    gone: goneObjects(round), sounds: [], clouds: [], tMin: 0, tMax: 1, mapName: knownMap(round.map?.name ?? ''), floors: [], planSource: 'grid', heat: null,
  };
  for (const g of S.gadgets) if (g.type === 'defuser') {
    g.carried = (round.defuserCarriers || []).filter((c: Raw) => c.from?.time !== undefined).map((c: Raw) => ({ t0: c.from.time, t1: c.to?.time ?? Infinity }));
  }
  S.sounds = buildSounds(round, S, tickTime);
  S.clouds = buildClouds(round, S.gadgets, tickTime);
  for (const p of players) {
    p.defusing = (round.defuserActions || []).filter((a: Raw) => nm(a.player ?? '') === p.name && a.start?.time !== undefined && a.end?.time > a.start.time)
      .map((a: Raw) => ({ kind: a.kind === 'disable' ? 'disable' as const : 'plant' as const, t0: a.start.time, t1: a.end.time }));
    p.actions = (round.actions || []).filter((a: Raw) => nm(a.username ?? '') === p.name && a.start)
      .map((a: Raw) => ({ action: a.action, item: a.item || '', t0: a.start.time, t1: a.end ? a.end.time : Infinity, steps: (a.steps || []).map((x: Raw) => ({ step: x.step, t: x.time })), source: a.source || '' }));
    p.views = (round.views || []).filter((v: Raw) => nm(v.username ?? '') === p.name && v.start)
      .map((v: Raw): View => ({
        t0: v.start.time, t1: v.end ? v.end.time : Infinity, tool: String(v.tool), pos: v.position || null,
        gadget: v.position ? null : S.gadgets.find((g) => g.entity === String(v.tool)) || null,
        // (a Yokai's tilt is not found: pings through it lie a median of 24° off)
        rest: v.rest || null, guess: !!v.restGuess || S.gadgets.some((g) => g.type === 'Yokai Drone' && g.entity === String(v.tool)), look: v.look || [],
      }));
    p.shotTimes = shots.filter((q) => q.player === p.name).map((q) => q.t);
  }
  const all = players.filter((p) => p.samples.length).flatMap((p) => [p.samples[0].time, p.samples[p.samples.length - 1].time]);
  S.tMin = Math.min(...all);
  S.tMax = Math.max(...all, ...events.map((e) => e.t)); // Team Deathmatch kills run past the tracks
  // views of the opening start at tick 0: an export with none was made before they were read
  const complete = S.tMin >= 0 || (round.views || []).some((v: Raw) => v.start?.tick === 0);
  for (const p of players) {
    const more = inferViews({ name: p.name, attack: p.side === 'att', views: p.views, observing: p.actions.filter((a) => a.action === 'observe'), deathTime: p.deathTime }, S.gadgets, S.tMin, S.tMax, complete);
    if (more.length) p.views = [...more, ...p.views].sort((a, b) => a.t0 - b.t0);
  }
  return S;
}

// ---------- a player at a time ----------

export function lerpAngle(a: number, b: number, f: number) {
  const d = ((b - a + 540) % 360) - 180;
  return a + d * f;
}

function deadWindowAt(p: Player, t: number) {
  return p.deadWindows.length ? p.deadWindows.find((w) => t >= w.t0 && t < w.t1) || null : null;
}

export function isDead(p: Player, t: number) {
  return (p.deathTime !== null && t >= p.deathTime) || !!deadWindowAt(p, t);
}

/** When the death a player lies dead of at time t came, null while alive. */
export function deathStart(p: Player, t: number): number | null {
  const w = deadWindowAt(p, t);
  return w ? w.t0 : p.deathTime !== null && t >= p.deathTime ? p.deathTime : null;
}

/** Where a player is at time t (interpolated), null before their first sample. */
export function sampleAt(p: Player, t: number): At | null {
  const s = p.samples;
  if (!s.length || t < s[0].time) return null;
  const full = (q: Sample, extra: Partial<At>): At => ({ ...q, stance: q.stance ?? 1, ...(extra.dead ? { aimPitch: q.aimPitch || 0 } : aimAt(p, t)), ...extra });
  const w = deadWindowAt(p, t);
  if (w) { // between a death and the next life: the body where it fell
    const before = s.filter((q) => q.time <= w.t0 + 0.05);
    return before.length ? full(before[before.length - 1], { dead: true }) : null;
  }
  const end = p.deathTime !== null ? p.deathTime : Math.max(s[s.length - 1].time, p.aims[p.aims.length - 1].t);
  if (t > end + 0.05 && p.deathTime === null) return full(s[s.length - 1], { gone: true });
  let lo = 0, hi = s.length - 1;
  if (t >= s[hi].time) return full(s[hi], { dead: p.deathTime !== null && t >= p.deathTime });
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid].time <= t) lo = mid; else hi = mid; }
  const a = s[lo], b = s[hi];
  const f = b.time > a.time ? (t - a.time) / (b.time - a.time) : 0;
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    z: a.z + (b.z - a.z) * f,
    yaw: lerpAngle(a.yaw, b.yaw, f),
    ...aimAt(p, t),
    stance: (a.stance ?? 1) + ((b.stance ?? 1) - (a.stance ?? 1)) * f,
    dead: p.deathTime !== null && t >= p.deathTime,
  };
}

export type Status = { hp: number; max: number; downed: boolean; dead: boolean; posture: Posture; reload: Player['reloads'][number] | null };

/** A player's health and posture at time t. */
export function statusAt(p: Player, t: number): Status {
  const h = stepAt(p.health, t);
  const po = stepAt(p.postures, t) || { t: 0, state: '', gait: 0, lean: 0, ads: false };
  const reload = p.reloads.find((r) => r.t0 <= t && t < r.t1) || null;
  const dead = isDead(p, t);
  const hp = dead ? 0 : h ? h.hp : p.maxHP;
  const max = (h && h.max) || p.maxHP || 100;
  const downed = !dead && ((h && h.state === 'downed') || po.state === 'downed');
  return { hp, max, downed, dead, posture: po, reload };
}

/** Where a gadget is at time t, with its facing (yaw, degrees) for drones. */
/** Whether a gadget is in somebody's hands or on their back, not in the world. */
export const isCarried = (g: Gadget, t: number) => !!g.carried?.some((c) => t >= c.t0 && t < c.t1);

export function gadgetPos(g: Gadget, t: number): { x: number; y: number; z: number; yaw: number } {
  if (!g.samples) return g.pos;
  const s = g.samples;
  if (t <= s[0].t) return s[0];
  if (t >= s[s.length - 1].t) return s[s.length - 1];
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (s[mid].t <= t) lo = mid; else hi = mid; }
  // (samples come as it moves: after a long gap it lay still until just before the next)
  const a = s[lo], b = s[hi], from = Math.max(a.t, b.t - 0.5), f = b.t > from ? Math.max(0, (t - from) / (b.t - from)) : 0;
  const turn = ((((b.yaw ?? 0) - (a.yaw ?? 0)) % 360) + 540) % 360 - 180;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, yaw: (a.yaw ?? 0) + turn * f };
}

/** The camera or drone a player looks through at time t. Null too when the replay does not say where it is. */
export function viewAt(p: Player, t: number): View | null {
  const v = p.views.find((x) => t >= x.t0 && t < x.t1);
  return v && (v.pos || (v.gadget && t >= v.gadget.start - 0.5)) ? v : null;
}

/** Where that camera or drone is at time t and where it points: heading (counterclockwise from +X) and tilt, degrees. */
export function viewPose(v: View, t: number): Pos & { yaw: number; pitch: number } {
  const at = v.gadget ? gadgetPos(v.gadget, Math.min(Math.max(t, v.gadget.start), v.gadget.end)) : { ...v.pos!, yaw: 0 };
  let yaw = v.rest ? v.rest[0] : at.yaw ?? 0, pitch = v.rest ? v.rest[1] : 0;
  const l = v.look;
  let i = l.length - 1;
  while (i >= 0 && l[i][0] > t) i--;
  if (i >= 0) {
    // the angles are sent when they change: between two close ones the camera was turning, else it stood still until just
    // before the next
    const a = l[i], b = l[i + 1], from = b ? Math.max(a[0], b[0] - 0.25) : 0;
    const f = b && t > from ? (t - from) / (b[0] - from) : 0;
    yaw += b ? lerpAngle(a[1], b[1], f) : a[1];
    pitch += b ? a[2] + (b[2] - a[2]) * f : a[2];
  }
  return { x: at.x, y: at.y, z: at.z, yaw, pitch };
}

export function colorOf(S: RoundState, name: string) {
  const p = S.byName.get(name);
  return p ? p.color : NEUTRAL;
}
export function sideOfName(S: RoundState, name: string): Side {
  const p = S.byName.get(name);
  return p ? p.side : 'x';
}

/** What the player is doing with an item at t (the latest action that has started and not ended). */
export function actionAt(p: Player, t: number, kinds?: Set<string>): Action | null {
  let best: Action | null = null;
  for (const a of p.actions) {
    if (a.t0 > t) break;
    if (t <= a.t1 && (!kinds || kinds.has(a.action))) best = a;
  }
  return best;
}

export function killsBy(S: RoundState, name: string, t: number) {
  const p = S.byName.get(name);
  return S.events.filter((e) => e.kind === 'kill' && e.actor === name && e.t <= t &&
    (!p || !S.byName.get(e.target ?? '') || S.byName.get(e.target ?? '')!.team !== p.team)).length;
}

/** Kills, deaths and the rest per player, for the round strip and the match stats; kept so that a round's full JSON
 * is parsed again only when it is shown. */
export type Summary = {
  site: string; teams: { name: string; score: number; start: number; won: boolean; role: string; how: string }[];
  winnerRole: string | null; how: string | null; matchID: string; number: number | null; map: string; mode: string;
  matchType: string; inferred: boolean; firstBlood: string;
  players: { name: string; team: number; op: string; kills: number; hs: number; deaths: number; assists: number; entryKill: boolean; entryDeath: boolean; kost: boolean }[];
};

export function summarize(round: Raw): Summary {
  const teams = (round.teams || []).map((t: Raw) => ({ name: cleanName(t.name), score: t.score, start: t.startingScore, won: t.won, role: t.role, how: t.winCondition }));
  const winner = teams.find((t: Raw) => t.won);
  const present: Raw[] = (round.players || []).filter((p: Raw) => !p.replacedBy);
  // as the scoreboard counts them; `s` in frame seconds, from the kill's row or its down in the timeline
  const seconds = (v: string, tick: number): number => [...(round.matchFeedback || []), ...(round.timeline || [])]
    .find((u: Raw) => nm(u.target ?? '') === v && Math.abs((u.tick ?? -999) - tick) < 60 && u.seconds)?.seconds ?? 0;
  const kills = scoredKills(round).map((x) => ({ ...x, s: seconds(x.v, x.tick) }));
  const team = new Map<string, number>(present.map((p) => [nm(p.username ?? ''), p.teamIndex]));
  const dead = new Set<string>((round.deaths || []).map((d: Raw) => nm(d.username ?? '')));
  for (const k of kills) dead.add(k.v);
  const planters = new Set((round.defuserActions || []).filter((a: Raw) => a.kind === 'plant' && a.completed).map((a: Raw) => nm(a.player ?? '')));
  const board = new Map<string, Raw>((round.scoreboard || []).map((b: Raw) => [nm(b.username ?? ''), b]));
  const enemyKills = kills.filter((k) => team.has(k.k) && team.has(k.v) && team.get(k.k) !== team.get(k.v));
  const first = enemyKills[0];
  const players = present.map((p) => {
    const name = nm(p.username ?? '');
    const mine = enemyKills.filter((k) => k.k === name);
    const died = dead.has(name);
    const death = kills.find((k) => k.v === name);
    // traded: a teammate killed the killer within 5 s (frame seconds; Y11S2+)
    const traded = !!death && death.s > 0 && enemyKills.some((k) => k.v === death.k && team.get(k.k) === p.teamIndex && k.s >= death.s && k.s - death.s <= 5);
    const b = board.get(name);
    const assists = b ? Math.max(0, b.end.assists - b.start.assists) : 0;
    return {
      name, team: p.teamIndex, op: p.operator ? p.operator.name : '', kills: mine.length, hs: mine.filter((k) => k.hs).length,
      deaths: died ? 1 : 0, assists, entryKill: !!first && first.k === name, entryDeath: !!first && first.v === name,
      kost: mine.length > 0 || assists > 0 || !died || traded || planters.has(name),
    };
  });
  return {
    site: cleanName(round.site), teams, winnerRole: winner ? winner.role : null, how: winner ? winner.how : null,
    matchID: round.matchID || '', number: round.roundNumber ?? null, map: round.map ? round.map.name : '', mode: round.gamemode ? round.gamemode.name : '',
    matchType: round.matchType ? round.matchType.name : '', inferred: !!round.resultInferred, players,
    firstBlood: first ? `${first.k} ▸ ${first.v}` : '',
  };
}

// ---------- time labels ----------

export function fmt(sec: number) {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}
/** A round time for lists: "P 0:12.3" in prep. */
export const fmtT = (t: number) => (t < 0 ? `P ${fmt(-t)}` : fmt(t));
