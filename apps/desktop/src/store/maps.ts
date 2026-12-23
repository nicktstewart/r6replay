// Building the 3D maps from the player's own game install (src-tauri/src/maps.rs), as one state for the whole app: a
// build started in Settings goes on and still reports when another screen is open.
import { useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { t } from '../i18n';
import { Machine } from '../machine';
import { MAPS_BUILD, type MapsBuildState } from '../states';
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
/** `status`: what is on disk (null until it was read). */
export type MapsState = { status: MapsStatus | null; build: MapsBuildState };

const build = new Machine<MapsBuildState>('3D maps', MAPS_BUILD, { kind: 'idle' });
let state: MapsState = { status: null, build: build.state };
let started = false;
const subs = new Set<() => void>();
const set = (x: Partial<MapsState>) => { state = { ...state, ...x }; subs.forEach((f) => f()); };
build.subscribe(() => set({ build: build.state }));

export async function refreshMaps() {
  try { set({ status: await invoke<MapsStatus>('maps_status') }); } catch { set({ status: null }); }
  const on = !!state.status?.building, now = build.state;
  // one that was started before this window was loaded: nothing here waits for its end, so ask until it is over
  if (on && now.kind !== 'building') build.to({ kind: 'building', ours: false, msg: t('Building…'), done: 0, total: 0 });
  if (on && build.state.kind === 'building' && !build.state.ours) setTimeout(() => void refreshMaps(), 5000);
  if (!on && now.kind === 'building' && !now.ours) { build.to({ kind: 'idle' }); showNew(); }
}
function showNew() {
  clearPlanCache();
  void viewer.reloadFloors();
  view3d.current?.refreshLevel();
}
const onProgress = (p: { msg: string; done: number; total: number }) => { if (build.state.kind === 'building') build.to({ ...build.state, ...p }); };

export function useMaps(): MapsState {
  return useSyncExternalStore((f) => {
    subs.add(f);
    if (!started) { started = true; void listen<{ msg: string; done: number; total: number }>('maps-progress', (e) => onProgress(e.payload)); void refreshMaps(); }
    return () => { subs.delete(f); };
  }, () => state);
}

export async function buildMaps() {
  if (build.state.kind === 'building') return;
  build.to({ kind: 'building', ours: true, msg: t('Starting…'), done: 0, total: 0 });
  try {
    await invoke('maps_build');
    build.to({ kind: 'idle' });
    showNew();
  } catch (e) { build.to({ kind: 'failed', error: String(e) }); }
  await refreshMaps();
}
