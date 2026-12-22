// Whether a replay is on screen: work that can wait (watcher.ts) waits then, so that playback stays smooth.
let on = false;
export const setWatching = (v: boolean) => { on = v; };
export const watching = () => on && document.visibilityState === 'visible';
