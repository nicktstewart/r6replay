// Desktop app or web app (r6replay.com/app, built by apps/web from these same screens). The web app has no 3D maps,
// no line of sight, no tray, no start with Windows and no updates, and reads replay folders through the browser.
export const WEB = import.meta.env.MODE === 'web';
/** Where to get the desktop app. */
export const DOWNLOAD_URL = 'https://r6replay.com/#download';
