// Building the 3D maps from the player's own game install (src-tauri/src/maps.rs), as one state for the whole app: a
// build started in Settings goes on and still reports when another screen is open.
import { useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { t } from '../i18n';
import { clearPlanCache } from '../viewer/floors';
import { viewer } from '../viewer/session';
import { view3d } from '../viewer/Stage3D';

export type MapsStatus = {
  installs: { source: string; path: string }[];
  dir: string;
  levels: { map: string; bytes: number; breakables?: number; stale?: boolean }[];
  last: null | { source: string; game: string; built: string[]; failed: { map: string; error: string }[]; empty: string[]; seconds: number; time: number };
  building: boolean;
};
export type MapsState = { status: MapsStatus | null; progress: { msg: string; done: number; total: number } | null; error: string | null };

let state: MapsState = { status: null, progress: null, error: null };
let started = false;
const subs = new Set<() => void>();
const set = (x: Partial<MapsState>) => { state = { ...state, ...x }; subs.forEach((f) => f()); };

export async function refreshMaps() {
  try { set({ status: await invoke<MapsStatus>('maps_status') }); } catch { set({ status: null }); }
}

export function useMaps(): MapsState & { building: boolean } {
  const s = useSyncExternalStore((f) => {
    subs.add(f);
    if (!started) { started = true; void listen<{ msg: string; done: number; total: number }>('maps-progress', (e) => set({ progress: e.payload })); void refreshMaps(); }
    return () => { subs.delete(f); };
  }, () => state);
  return { ...s, building: !!s.progress || !!s.status?.building };
}

export async function buildMaps() {
  if (state.progress || state.status?.building) return;
  set({ error: null, progress: { msg: t('Starting…'), done: 0, total: 0 } });
  try {
    await invoke('maps_build');
    clearPlanCache();
    void viewer.reloadFloors();
    view3d.current?.refreshLevel();
  } catch (e) { set({ error: String(e) }); }
  set({ progress: null });
  await refreshMaps();
}
