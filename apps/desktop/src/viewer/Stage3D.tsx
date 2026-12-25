// The 3D view on the stage (desktop app only): three.js and the view load when the user first switches to 3D.
// Levels come from the app's own backend (maps_level, src-tauri/src/maps.rs): built from the user's game install,
// they never leave the computer.
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef } from 'react';
import { t } from '../i18n';
import { WEB } from '../platform';
import { onMapsBuilt } from '../store/maps';
import { clearPlanCache } from './floors';
import { viewer } from './session';
import type { Ui3D } from './three/api';
import type { View3D } from './three/View3D';

/** The 3D view on screen, for the toolbar and the Replays screen (which reloads the level after a rebuild). */
export const view3d: { current: View3D | null } = { current: null };
// new 3D maps: the floor plans drawn from them, then the level on show
onMapsBuilt(() => { clearPlanCache(); void viewer.reloadFloors(); view3d.current?.refreshLevel(); });

// the web app has no 3D view: WEB is a build-time constant, so three.js is left out of its build
const load3d = WEB ? null : () => import('./three/View3D');

async function bytesOf(cmd: string, args?: Record<string, unknown>): Promise<ArrayBuffer | null> {
  const r = await invoke<ArrayBuffer | number[] | Uint8Array | null>(cmd, args);
  if (!r) return null;
  const bytes = r instanceof Uint8Array ? r : new Uint8Array(r as ArrayBuffer);
  if (!bytes.byteLength) return null;
  return bytes.slice().buffer; // a copy of its own, so the loader sees a whole ArrayBuffer
}

export function Stage3D({ onUi, onReady }: { onUi: (u: Ui3D) => void; onReady: (v: View3D | null) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let v: View3D | null = null;
    let off = () => {};
    let gone = false;
    if (!load3d) return;
    void load3d().then(({ View3D }) => {
      if (gone || !canvas.current || !labels.current) return;
      try {
        v = new View3D(canvas.current, labels.current, {
          state: () => ({ S: viewer.S, t: viewer.t, floor: viewer.floor, follow: viewer.follow, layers: viewer.layers, rev: viewer.roundRev, shows: viewer.shows, recorder: viewer.recorder, eyes: viewer.eyes }),
          seek: (x) => viewer.seek(x),
          setFloor: (i) => viewer.setFloor(i),
          setFollow: (n) => viewer.setFollow(n),
          ui: onUi,
          status: (msg) => viewer.setStatus(t('Could not load the 3D map: {error}', { error: msg })),
          level: (map) => bytesOf('maps_level', { map }),
          gadgets: () => bytesOf('maps_gadgets'),
        });
      } catch (e) {
        viewer.setStatus(t('The 3D view could not start: {error}', { error: String((e as Error).message ?? e) }));
        return;
      }
      view3d.current = v;
      if (import.meta.env.DEV) Object.assign(window, { view3d: v, viewer }); // to look at a place from the console
      onReady(v);
      off = viewer.subscribe(() => v!.frame());
      v.frame();
    });
    return () => { gone = true; off(); v?.dispose(); if (view3d.current === v) view3d.current = null; onReady(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <>
    <canvas ref={canvas} className="rv-map3d" />
    <div ref={labels} className="rv-labels3d" />
  </>;
}
