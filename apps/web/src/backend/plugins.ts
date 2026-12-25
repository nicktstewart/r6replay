// The web app's stand-ins for the Tauri plugins the desktop app's screens use (see core.ts). Choosing a folder opens
// the browser's folder picker; running in the background, starting with Windows, notifications and updates are
// desktop only.
import { chooseFolder } from './folders';

declare const __APP_VERSION__: string;
export const getVersion = async () => __APP_VERSION__;
export const getIdentifier = async () => 'com.r6replay.web';

// @tauri-apps/plugin-dialog
export async function open(o?: { directory?: boolean; multiple?: boolean; defaultPath?: string }): Promise<string | string[] | null> {
  if (!o?.directory) return null;
  const name = await chooseFolder();
  if (!name) return null;
  return o.multiple ? [name] : name;
}
export const ask = async (msg: string) => window.confirm(msg);
export const message = async (msg: string) => { window.alert(msg); };

// @tauri-apps/plugin-updater, plugin-process: the page is always the latest
export const check = async () => null;
export const relaunch = async () => { location.reload(); };

// @tauri-apps/api/event
export const listen = async () => () => {};

// @tauri-apps/plugin-notification, plugin-autostart: off on the web
export const isPermissionGranted = async () => false;
export const requestPermission = async () => 'denied';
export const sendNotification = () => {};
export const enable = async () => {};
export const disable = async () => {};
export const isEnabled = async () => false;

// @tauri-apps/plugin-opener
export const openUrl = async (u: string) => { window.open(u, '_blank', 'noopener'); };

// @tauri-apps/api/window
export const getCurrentWindow = () => ({ hide: async () => {}, show: async () => {}, setFocus: async () => {}, onCloseRequested: async () => () => {} });
