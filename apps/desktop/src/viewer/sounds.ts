// What a player could hear: footsteps from the replay's own sound records, gunfire, explosions and breaking barricades,
// and how far each carries. The distances of steps and gunfire were measured in a live ranked recording and a Team
// Deathmatch one, lined up with their replays (docs/VIEWER.md, "Sound"); the other two rest on a few cases.
import { sampleAt, viewAt, viewPose, type Pos, type Raw, type RoundState } from './model';

export type SoundKind = 'sprint' | 'walk' | 'gun' | 'blast' | 'break';
export type Sound = { t: number; kind: SoundKind; player: string; pos: Pos; surface: string; weapon: string; floor?: number };

/** Each step starts three sounds on one tick; these are the first of each (the ids r6-rec-reverse named, MIT).
 * Crouched steps are left out: they stood out at no distance. */
const STEPS: Record<string, SoundKind> = { '61AC2AD309': 'walk', '61AC2AD20B': 'sprint' };
/** How far each carries on the same floor, metres. */
export const REACH: Record<SoundKind, number> = { sprint: 15, walk: 10, gun: 45, blast: 40, break: 15 };
/** Steps on another floor: the few there are were heard at 9 to 12 m, and not beyond. */
const OTHER_FLOOR = 0.6;
export const isStep = (k: SoundKind) => k === 'sprint' || k === 'walk';

/** Every sound of the round in order. Gunfire holds every shot. */
export function buildSounds(round: Raw, S: Pick<RoundState, 'shots' | 'effects' | 'gadgets'>, tickTime: (t: number) => number): Sound[] {
  const out: Sound[] = [];
  // arrays: [tick, end, category, id, player, x, y, z, surface, weapon, event] (r6-dissect docs/format/sounds.md)
  for (const a of round.sounds || []) if (STEPS[a[3]] && a[4] && a[5] != null) out.push({ t: tickTime(a[0]), kind: STEPS[a[3]], player: a[4], pos: { x: a[5], y: a[6], z: a[7] }, surface: a[8] || '', weapon: '' });
  for (const q of S.shots) out.push({ t: q.t, kind: 'gun', player: q.player, pos: q.o, surface: '', weapon: q.weapon });
  for (const e of S.effects) if (!out.some((x) => x.kind === 'blast' && Math.abs(x.t - e.t) < 0.15 && Math.hypot(x.pos.x - e.pos.x, x.pos.y - e.pos.y) < 2)) out.push({ t: e.t, kind: 'blast', player: e.player, pos: e.pos, surface: '', weapon: e.name });
  for (const g of S.gadgets) if (g.broken && g.type === 'barricade' && Number.isFinite(g.end)) out.push({ t: g.end, kind: 'break', player: '', pos: g.pos, surface: '', weapon: '' });
  return out.sort((a, b) => a.t - b.t);
}

/** Where a player hears from, and which way they face: their head, or the camera or drone they look through. */
export type Ear = Pos & { yaw: number; away: boolean };
export function earOf(S: RoundState, name: string | null, t: number): Ear | null {
  const p = name ? S.byName.get(name) : undefined, at = p && sampleAt(p, t);
  if (!p || !at || at.dead || at.gone) return null;
  const v = viewAt(p, t);
  if (v) { const q = viewPose(v, t); return { x: q.x, y: q.y, z: q.z, yaw: q.yaw, away: true }; }
  return { x: at.x, y: at.y, z: at.z + 1.4, yaw: at.aimYaw, away: false };
}

/** How near the limit of hearing a sound is: 1 at the ear, 0 at its reach, null past it. Walls are not counted. */
export function loudness(ear: Ear, q: Sound): { near: number; dist: number; other: boolean } | null {
  const dist = Math.hypot(q.pos.x - ear.x, q.pos.y - ear.y, q.pos.z - ear.z);
  // a step is at the feet, an ear at head height, a camera near the ceiling
  const other = Math.abs(q.pos.z + (isStep(q.kind) ? 1 : 0) - ear.z) > 2.4;
  const reach = REACH[q.kind] * (other && isStep(q.kind) ? OTHER_FLOOR : 1);
  return dist <= reach ? { near: 1 - dist / reach, dist, other } : null;
}

/** Seconds a sound shows on the map. */
export const SOUND_SECONDS = 0.8;
export const SOUND_COLOR = '#ffc861';
