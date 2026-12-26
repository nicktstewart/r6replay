// The viewer's floor plans: placed by r6-dissect's calibration (public/r6-dissect/calibration.json, copied by
// scripts/copy-parser.mjs). On the desktop, plans drawn from the user's own 3D level (maps_plans in
// src-tauri/src/maps.rs) win over the published ones: the clean plan (shapes), the detailed one (pictures), or the
// published floor plans from siegemaps (the only images fetched from the internet, as before). Maps without either
// get a plain 5 m grid.
import { invoke } from '@tauri-apps/api/core';
import { WEB } from '../platform';
import { sampleAt, type Floor, type Player, type RoundState } from './model';

type Calibration = { _about: { imageBase: string }; maps: Record<string, { floors: Floor[] }> };
let calibration: Promise<Calibration | null> | null = null;
export function loadCalibration(): Promise<Calibration | null> {
  calibration ??= fetch('r6-dissect/calibration.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return calibration;
}

export type PlanPick = 'clean' | 'drawn' | 'published';
const PLAN_KEY = 'r6replay.viewer.plan';
/** One kind of plan for now: the detailed one drawn from the user's level (the published plan where none is built). */
export function planPick(): PlanPick {
  return 'drawn';
}
export function setPlanPick(p: PlanPick) { try { localStorage.setItem(PLAN_KEY, p); } catch { /* private mode */ } }
export const NEXT_PLAN: Record<PlanPick, PlanPick> = { clean: 'drawn', drawn: 'published', published: 'clean' };

type Plans = { floors: (Floor & { file: string })[]; clean?: Floor[] } | null;
const planCache = new Map<string, Promise<Plans>>();
function desktopPlans(map: string, floors: { name: string; z: Floor['z'] }[] | null): Promise<Plans> {
  const key = map;
  let p = planCache.get(key);
  if (!p) {
    p = invoke<Plans>('maps_plans', { map, floors }).then((r) => (r && r.floors && r.floors.length ? r : null)).catch((e) => { console.warn('floor plans:', e); return null; });
    planCache.set(key, p);
  }
  return p;
}
/** Whether a map's drawn plans are at hand (asked for in this session). */
export function hasPlans(map: string) { return planCache.has(map); }
/** Forget the drawn plans (after the 3D maps are built again). */
export function clearPlanCache() { planCache.clear(); }

const imageCache = new Map<string, Promise<HTMLImageElement | null>>();
function loadImage(key: string, src: () => Promise<string>): Promise<HTMLImageElement | null> {
  let p = imageCache.get(key);
  if (!p) {
    p = src().then((url) => new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    })).catch(() => null);
    imageCache.set(key, p);
  }
  return p;
}
const planImage = (file: string) => loadImage(`plan:${file}`, async () => {
  const b = await invoke<ArrayBuffer | number[]>('maps_plan_image', { file });
  return URL.createObjectURL(new Blob([new Uint8Array(b as ArrayBuffer)], { type: 'image/png' }));
});

/** Every floor on one plain grid, 20 px per metre, sized to the players' positions: the stand-in for a map without
 * a floor plan. */
export function gridFloor(players: Player[]): Floor {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of players) for (const s of p.samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x); minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  const ppm = 20, margin = 30; // metres around the positions (room for other rounds of the match)
  const x0 = minX - margin, x1 = maxX + margin, y0 = minY - margin, y1 = maxY + margin;
  return {
    name: 'All floors', z: [null, null], img: null, grid: 5 * ppm,
    matrix: [[ppm, 0], [0, -ppm]], offset: [-x0 * ppm, y1 * ppm],
    width: (x1 - x0) * ppm, height: (y1 - y0) * ppm,
  };
}

/** A map's floors with their pictures, and where they came from; no floors when it has no plan. */
export async function planFloors(map: string): Promise<{ floors: Floor[] | null; source: RoundState['planSource'] }> {
  const cal = await loadCalibration();
  const mapCal = cal?.maps[map];
  const pick = planPick();
  const plans = !WEB && pick !== 'published' ? await desktopPlans(map, mapCal ? mapCal.floors.map((f) => ({ name: f.name, z: f.z })) : null) : null;
  const clean = plans && pick === 'clean' && plans.clean && plans.clean.length ? plans.clean : null;
  const from = clean || (plans ? plans.floors : mapCal ? mapCal.floors : null);
  const source = clean ? 'clean' : plans ? 'drawn' : mapCal ? 'published' : 'grid';
  if (!from) return { floors: null, source };
  const floors: Floor[] = from.map((f) => ({ ...f, img: null, paths: undefined }));
  const base = cal?._about.imageBase ?? '';
  await Promise.all(floors.map(async (f) => {
    if (f.grid || f.vector) return;
    if (source === 'published' || !f.file) f.img = f.file ? await loadImage(base + f.file, async () => base + f.file) : null;
    else f.img = await planImage(f.file);
  }));
  return { floors, source };
}

/**
 * Loads the floors for a round into S.floors and files every placed item under its floor. `prev` is the round shown
 * before: a map without a floor plan keeps its grid across a match's rounds.
 */
export async function loadFloors(S: RoundState, prev: RoundState | null): Promise<void> {
  const { floors, source } = await planFloors(S.mapName);
  S.planSource = source;
  const keepGrid = !floors && prev && prev.mapName === S.mapName && prev.floors.length === 1 && prev.floors[0].grid;
  S.floors = floors ?? (keepGrid ? prev!.floors : [gridFloor(S.players)]);
  // floor of every static item, once
  for (const d of S.decals) d.floor = floorOf(S, d.pos.z);
  for (const p of S.pings) p.floor = floorOf(S, p.pos.z);
  for (const g of S.gadgets) g.floor = floorOf(S, g.pos.z);
  for (const e of S.effects) e.floor = floorOf(S, e.pos.z);
  for (const c of S.clouds) c.floor = floorOf(S, c.pos.z);
  for (const q of S.shots) q.floor = floorOf(S, q.o.z);
  for (const q of S.sounds) q.floor = floorOf(S, q.pos.z);
}

export const floorOf = (S: RoundState, z: number): number => floorAt(S.floors, z);
export function floorAt(floors: Floor[], z: number): number {
  const i = floors.findIndex((f) => (f.z[0] === null || z >= f.z[0]) && (f.z[1] === null || z < f.z[1]));
  return i < 0 ? 0 : i;
}

/** The floor most players are on at time t. */
export function busiestFloor(S: RoundState, t: number): number {
  const counts = S.floors.map(() => 0);
  for (const p of S.players) {
    const s = sampleAt(p, t);
    if (s) counts[floorOf(S, s.z)]++;
  }
  return counts.indexOf(Math.max(...counts));
}

/** The objective's floor at time t: where most living defenders are (they hold it at the start of the action phase);
 * the busiest floor when no defender is placed (Team Deathmatch). */
export function objectiveFloor(S: RoundState, t: number): number {
  const counts = S.floors.map(() => 0);
  for (const p of S.players) {
    if (p.team !== 'Defense') continue;
    const s = sampleAt(p, t);
    if (s && !s.dead) counts[floorOf(S, s.z)]++;
  }
  const most = Math.max(...counts);
  return most > 0 ? counts.indexOf(most) : busiestFloor(S, t);
}

/** A floor's size in image px. */
export function floorSize(f: Floor): [number, number] {
  return f.img ? [f.img.width, f.img.height] : [f.width ?? 0, f.height ?? 0];
}
