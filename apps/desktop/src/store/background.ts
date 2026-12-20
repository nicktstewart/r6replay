// Running in the background: closing the window keeps the app in the tray (so the watcher keeps reading new
// matches), starting with Windows, and a notification when a match has been read. The choices live in
// localStorage; starting with Windows is the OS setting itself (autostart plugin).
import { useSyncExternalStore } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';
import { invoke } from '@tauri-apps/api/core';
import { STORE } from '../platform';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';

export type Prefs = { tray: boolean; notify: boolean };
const KEY = 'r6replay.background';
const DEFAULTS: Prefs = { tray: true, notify: true };
const subs = new Set<() => void>();
let prefs: Prefs = (() => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; } })();

export const usePrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => prefs);
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode */ }
  subs.forEach((f) => f());
  if (p.notify) void requestPermission();
}

export const autostartOn = async () => (await STORE ? invoke<boolean>('store_autostart') : isEnabled()).catch(() => false);
export async function setAutostart(on: boolean) {
  if (!(await STORE)) return on ? enable() : disable();
  // Windows can refuse (turned off in Settings → Startup apps): report it so the switch goes back
  if ((await invoke<boolean>('store_set_autostart', { on })) !== on) throw new Error('refused');
}

let installed = false;
/** Closing the window hides it to the tray while "keep running" is on; Quit in the tray menu ends the app. */
export function installCloseToTray() {
  if (installed) return;
  installed = true;
  void getCurrentWindow().onCloseRequested(async (e) => {
    if (!prefs.tray) return;
    e.preventDefault();
    await getCurrentWindow().hide();
  });
}

/** A notification for a match that has just been read, if the user wants them. */
export async function notifyMatch(title: string, body: string) {
  if (!prefs.notify) return;
  let ok = await isPermissionGranted().catch(() => false);
  if (!ok) ok = (await requestPermission().catch(() => 'denied')) === 'granted';
  if (ok) sendNotification({ title, body });
}
