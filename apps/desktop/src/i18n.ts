import { createElement, Fragment, type ReactNode } from 'react';
import JA from './i18n-ja.json';

// The app's language: English unless the user picked 日本語, remembered in localStorage; switching reloads the window.
// Keys are the English text; a string with no Japanese entry stays English.
export const LANG_KEY = 'r6replay-lang';
export type Lang = 'en' | 'ja';
export function getLang(): Lang {
  try { return localStorage.getItem(LANG_KEY) === 'ja' ? 'ja' : 'en'; } catch { return 'en'; }
}
export function setLang(l: Lang) {
  try { localStorage.setItem(LANG_KEY, l === 'ja' ? 'ja' : 'en'); } catch { /* private mode */ }
  location.reload();
}

export const lang = getLang();
const DICT: Record<string, string> = JA;
export const t = (s: string, v?: Record<string, string | number>): string => {
  let o = lang === 'ja' && DICT[s] != null ? DICT[s] : s;
  if (v) o = o.replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m));
  return o;
};
if (lang === 'ja') document.documentElement.lang = 'ja';
/** Button labels for the native ask() dialog in Japanese (English keeps the system's own Yes / No). */
export const askLabels: { okLabel?: string; cancelLabel?: string } = lang === 'ja' ? { okLabel: 'はい', cancelLabel: 'いいえ' } : {};

/** t() for text with markup inside: each {name} in the (translated) template becomes nodes[name]. */
export function tr(s: string, nodes: Record<string, ReactNode>): ReactNode {
  const tpl = lang === 'ja' && DICT[s] != null ? DICT[s] : s;
  return createElement(Fragment, null, ...tpl.split(/\{(\w+)\}/u).map((p, i) => (i % 2 ? (p in nodes ? nodes[p] : `{${p}}`) : p)));
}

/** The locale for dates and numbers: the app's language, never the system's (a Japanese Windows in English mode
 * still shows English dates). */
export const locale = lang === 'ja' ? 'ja-JP' : 'en-US';
/**
 * When a match was played, in ms. The game writes the local time of the computer that recorded it, and the parser
 * labels it UTC ("…23:30:07Z" for 23:30 in Tokyo), so the label is dropped and the time read as local. Times the app
 * writes itself (a focus's start) are real UTC; read those with Date.parse.
 */
export const playedAt = (iso: string) => new Date(iso.replace(/(Z|[+-]00:?00)$/u, '')).getTime();
/** "Dec 15" / "12月15日", of a match time (playedAt) */
export const matchDay = (iso: string) => shortDay(playedAt(iso));
/** "Dec 15" / "12月15日", of a real time (ISO or ms) */
export const shortDay = (when: string | number) => { const d = new Date(when); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { month: 'short', day: 'numeric' }); };
