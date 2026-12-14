// Dark is the default; light is a choice kept in localStorage. The viewer frame reads the same key
// and follows changes through the storage event.
export type Theme = 'dark' | 'light';
const KEY = 'r6replay-theme';

export function storedTheme(): Theme {
  try { return localStorage.getItem(KEY) === 'light' ? 'light' : 'dark'; } catch { return 'dark'; }
}
export function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t;
  document.documentElement.style.colorScheme = t;
}
export function saveTheme(t: Theme) {
  try { localStorage.setItem(KEY, t); } catch { /* the choice lasts until the window closes */ }
  applyTheme(t);
}
/** Apply the stored theme now and whenever another window of the app changes it. */
export function followTheme() {
  applyTheme(storedTheme());
  addEventListener('storage', e => { if (e.key === KEY) applyTheme(storedTheme()); });
}
