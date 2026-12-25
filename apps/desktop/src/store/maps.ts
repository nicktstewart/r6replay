// Building the 3D maps from the player's own game install (src-tauri/src/maps.rs), as one state for the whole app: a
// build started in Settings goes on and still reports when another screen is open.
import { useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { t } from '../i18n';
import { Machine } from '../machine';
import { MAPS_BUILD, MAPS_DISK, type MapsBuildState, type MapsDiskState } from '../states';

export type MapsStatus = {
  installs: { source: string; path: string }[];
  dir: string;
  levels: { map: string; bytes: number; breakables?: number; stale?: boolean }[];
  last: null | { source: string; game: string; built: string[]; failed: { map: string; error: string }[]; empty: string[]; seconds: number; time: number };
  building: boolean;
};
export type MapsState = { disk: MapsDiskState<MapsStatus>; build: MapsBuildState };

const ASK_MS = 5000;
const build = new Machine<MapsBuildState>('3D maps', MAPS_BUILD, { kind: 'idle' });
const disk = new Machine<MapsDiskState<MapsStatus>>('3D maps on disk', MAPS_DISK, { kind: 'reading' });
let state: MapsState = { disk: disk.state, build: build.state };
let started = false;
const subs = new Set<() => void>();
const changed = () => { state = { disk: disk.state, build: build.state }; subs.forEach((f) => f()); };
build.subscribe(changed);
disk.subscribe(changed);

const builtSubs = new Set<() => void>();
/** Called when a build has ended, so what is on show can use the new maps. */
export function onMapsBuilt(f: () => void) { builtSubs.add(f); return () => { builtSubs.delete(f); }; }

export async function refreshMaps() {
  let on = false;
  try {
    const status = await invoke<MapsStatus>('maps_status');
    disk.to({ kind: 'read', status });
    on = status.building;
  } catch (e) { disk.to({ kind: 'failed', error: String(e) }); return; }
  const now = build.state;
  if (now.kind === 'building') return; // buildMaps waits for its end
  if (now.kind === 'joined') clearTimeout(now.timer);
  if (on) {
    const seen = now.kind === 'joined' ? now : { msg: t('Building…'), done: 0, total: 0 };
    build.to({ kind: 'joined', msg: seen.msg, done: seen.done, total: seen.total, timer: window.setTimeout(() => void refreshMaps(), ASK_MS) });
  } else if (now.kind === 'joined') { build.to({ kind: 'idle' }); builtSubs.forEach((f) => f()); }
}
const onProgress = (p: { msg: string; done: number; total: number }) => { const now = build.state; if (now.kind === 'building' || now.kind === 'joined') build.to({ ...now, ...p }); };

export function useMaps(): MapsState {
  return useSyncExternalStore((f) => {
    subs.add(f);
    if (!started) { started = true; void listen<{ msg: string; done: number; total: number }>('maps-progress', (e) => onProgress(e.payload)); void refreshMaps(); }
    return () => { subs.delete(f); };
  }, () => state);
}

export async function buildMaps() {
  if (!build.can('building') || !build.to({ kind: 'building', msg: t('Starting…'), done: 0, total: 0 })) return;
  try {
    await invoke('maps_build');
    build.to({ kind: 'idle' });
    builtSubs.forEach((f) => f());
  } catch (e) { build.to({ kind: 'failed', error: String(e) }); }
  await refreshMaps();
}
