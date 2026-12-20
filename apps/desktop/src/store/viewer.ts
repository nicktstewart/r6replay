// Hands stored rounds to the round viewer (src/viewer, on the Replays screen): the app asks for a match, and the
// viewer opens its round exports (r6-dissect's JSON) the way it opens exports dropped on it.
import { useSyncExternalStore } from 'react';
import { openMatch, type OpenedRound, type Space } from './library';

type Request = { rounds: OpenedRound[]; select?: string; title: string; at?: number };
let pending: Request | null = null;
const subs = new Set<() => void>();

/** Asks the viewer to open these rounds: `select` (a round's file name) is shown first, `at` its moment. */
export function requestOpen(rounds: OpenedRound[], title: string, select?: string, at?: number) {
  pending = { rounds, title, select, at };
  subs.forEach((f) => f());
}
export function onOpenRequest(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }

// a match being read for the viewer: the Replays screen shows it over the viewer until it opens
export type Loading = { title: string; done: number; total: number; error?: string };
let loading: Loading | null = null;
function setLoading(l: Loading | null) { loading = l; subs.forEach((f) => f()); }
export function useLoading(): Loading | null {
  return useSyncExternalStore((f) => onOpenRequest(f), () => loading);
}
export const dismissLoading = () => setLoading(null);

/**
 * Opens a stored match in the viewer: `go` switches to the Replays screen at once, which shows the progress while
 * the rounds are read. `round` selects that round number once open; `at` (seconds into the action phase) moves the
 * viewer to 3 s before that moment, so a review chip shows what led up to it.
 */
export async function openInViewer(space: Space, key: string, title: string, go: () => void, round?: number, at?: number) {
  setLoading({ title, done: 0, total: 0 });
  go();
  try {
    const rounds = await openMatch(space, key, (done, total) => { if (loading?.title === title) setLoading({ title, done, total }); });
    const sel = round === undefined ? undefined : rounds.find((x) => x.name.endsWith(`-R${String(round).padStart(2, '0')}.json`))?.name;
    requestOpen(rounds, title, sel, at);
  } catch (e) {
    setLoading({ title, done: 0, total: 0, error: String((e as Error).message ?? e) });
  }
}

/** Takes the pending request, if there is one: the Replays screen opens it in the viewer. */
export function takeRequest(): Request | null {
  const req = pending;
  if (!req) return null;
  pending = null;
  setLoading(null);
  return req;
}
