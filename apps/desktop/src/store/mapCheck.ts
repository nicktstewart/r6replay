// Checking 3D maps by eye: on only when the data folder has a map-check.json (docs/VIEWER.md), so nobody else sees it.
// F2 keeps a numbered picture and the place it was taken from; the list offers the latest match on each map. All of it
// stays in the data folder: pictures and places in matches/check/, the count and the ticks in map-check.json.
import { invoke } from '@tauri-apps/api/core';
import { useSyncExternalStore } from 'react';
import { mapName } from '../mapNames';
import { WEB } from '../platform';
import { storeWrite } from './io';
import type { MatchEntry, Space } from './library';

const FILE = 'map-check.json';
/** `shots`: pictures taken so far; `done`: maps ticked off; `taken`: pictures per map */
type Check = { shots: number; done: string[]; taken: Record<string, number> };
let check: Check | null = null;
const subs = new Set<() => void>();
const put = (c: Check) => { check = c; subs.forEach((f) => f()); };
if (!WEB) void invoke<string | null>('read_data_file', { name: FILE }).then((raw) => {
  if (!raw) return;
  const c = JSON.parse(raw) as Partial<Check>;
  put({ shots: c.shots ?? 0, done: c.done ?? [], taken: c.taken ?? {} });
}).catch((e) => console.warn(`${FILE} could not be read`, e));
const save = (c: Check) => { put(c); return invoke('write_data_file', { name: FILE, contents: JSON.stringify(c, null, 1) }); };

/** Null unless this is a map checker's data folder. */
export const useMapCheck = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => check);
export const checkingMaps = () => check !== null;

export async function tickMap(map: string, done: boolean) {
  if (check) await save({ ...check, done: done ? [...new Set([...check.done, map])] : check.done.filter((m) => m !== map) });
}

/** Keeps a picture and its place under the next number, which it returns. */
export async function keepShot(map: string, draw: (n: number) => Promise<Blob>, place: Record<string, unknown>): Promise<number> {
  if (!check) throw new Error('not checking maps');
  const n = check.shots + 1, name = `check/${String(n).padStart(3, '0')}`;
  const counted = save({ ...check, shots: n, taken: { ...check.taken, [map]: (check.taken[map] ?? 0) + 1 } }); // the number is taken before anything waits
  const png = await draw(n);
  await storeWrite(`${name}.png`, new Uint8Array(await png.arrayBuffer()));
  await storeWrite(`${name}.json`, new TextEncoder().encode(JSON.stringify({ n, map, ...place }, null, 1)));
  await counted;
  return n;
}

export type MapRow = { map: string; space: Space; match: MatchEntry };
/** The latest match on each map, the user's own before pro ones, by name. */
export function latestPerMap(mine: MatchEntry[], pros: MatchEntry[]): MapRow[] {
  const rows = new Map<string, MapRow>();
  for (const [space, list] of [['mine', mine], ['tier1', pros]] as const) {
    for (const match of [...list].sort((a, b) => b.time.localeCompare(a.time))) {
      const map = mapName(match.map);
      if (!rows.has(map) && match.rounds.some((r) => r.file)) rows.set(map, { map, space, match });
    }
  }
  return [...rows.values()].sort((a, b) => a.map.localeCompare(b.map));
}
