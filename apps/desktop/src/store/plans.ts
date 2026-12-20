// A floor plan of a map for the app's own pages (the match header): the plans the desktop draws from the user's own
// 3D level (maps_plans), with the same floors the viewer asks for, so both share one drawing. Null when the map has
// no level on this computer; nothing is fetched from the internet and no plan leaves the computer.
import { invoke } from '@tauri-apps/api/core';

type Cal = { maps: Record<string, { floors: { name: string; z: [number | null, number | null] }[] }> };
let cal: Promise<Cal | null> | null = null;
const cache = new Map<string, Promise<string | null>>();

async function floorsOf(map: string) {
  cal ??= fetch('r6-dissect/calibration.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const f = (await cal)?.maps?.[map]?.floors;
  return f ? f.map(({ name, z }) => ({ name, z })) : null;
}

/** A blob URL of the map's main floor (1F when there is one), or null. */
export function mapPlan(map: string): Promise<string | null> {
  let p = cache.get(map);
  if (!p) {
    p = (async () => {
      try {
        const r = await invoke<{ floors: { name: string; file: string }[] } | null>('maps_plans', { map, floors: await floorsOf(map) });
        if (!r?.floors?.length) return null;
        const f = r.floors.find((x) => /^1f$/iu.test(x.name)) ?? r.floors[Math.min(1, r.floors.length - 1)];
        const bytes = await invoke<ArrayBuffer | number[]>('maps_plan_image', { file: f.file });
        return URL.createObjectURL(new Blob([new Uint8Array(bytes as ArrayBuffer)], { type: 'image/png' }));
      } catch { return null; }
    })();
    cache.set(map, p);
  }
  return p;
}
