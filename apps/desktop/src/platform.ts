// Desktop app or web app (r6replay.com/app, built by apps/web from these same screens). The web app has no 3D maps,
// no line of sight, no tray, no start with Windows and no updates, and reads replay folders through the browser.
export const WEB = import.meta.env.MODE === 'web';
/** The game's replay folder when it is installed in the default place (older installs: without " X"). */
export const DEFAULT_REPLAY_FOLDERS = {
  ubisoft: "C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Tom Clancy's Rainbow Six Siege X\\MatchReplay",
  steam: "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Tom Clancy's Rainbow Six Siege\\MatchReplay",
} as const;
/** Where to get the desktop app. */
import { invoke } from '@tauri-apps/api/core';

/** Installed from the Microsoft Store: Windows updates it, and starting with Windows is the package's startup task. */
export const STORE: Promise<boolean> = WEB ? Promise.resolve(false) : invoke<boolean>('store_build').catch(() => false);

export const DOWNLOAD_URL = 'https://r6replay.com/#download';
