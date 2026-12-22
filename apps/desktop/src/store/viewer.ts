// Hands stored rounds to the round viewer (src/viewer, on the Replays screen): the app asks for a match, and the
// viewer opens its round exports (r6-dissect's JSON) the way it opens exports dropped on it.
import { useSyncExternalStore } from 'react';
import { openMatch, type OpenedRound, type Space } from './library';

type Request = { rounds: OpenedRound[]; select?: string; title: string; at?: number; follow?: string; eyes?: boolean };
let pending: Request | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Asks the viewer to open these rounds: `select` (a round's file name) is shown first, `at` its moment. */
export function requestOpen(rounds: OpenedRound[], title: string, select?: string, at?: number, follow?: string, eyes?: boolean) {
  pending = { rounds, title, select, at, follow, eyes };
  emit();
}
export function onOpenRequest(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }

// a match being read for the viewer: the Replays screen shows it over the viewer until it opens
export type Loading = { title: string; done: number; total: number; error?: string };
let loading: Loading | null = null;
function setLoading(l: Loading | null) { loading = l; emit(); }
export function useLoading(): Loading | null {
  return useSyncExternalStore((f) => onOpenRequest(f), () => loading);
}
export const dismissLoading = () => { latest++; setLoading(null); };

/** Counts openInViewer calls: only the latest one opens its match, however long an earlier one takes to read. */
let latest = 0;

/**
 * Opens a stored match in the viewer: `go` switches to the Replays screen at once, which shows the progress while
 * the rounds are read. `round` selects that round number once open; `at` (seconds into the action phase) moves the
 * viewer to 3 s before that moment, so a review chip shows what led up to it. `follow` is the player to follow, and
 * `eyes` starts in that player's eyes when the viewer is in 3D (it opens in 2D unless the user chose 3D). A later call wins: a match clicked
 * while another is still being read replaces it, and the first one never opens.
 */
export async function openInViewer(space: Space, key: string, title: string, go: () => void, round?: number, at?: number, follow?: string, eyes?: boolean) {
  const mine = ++latest;
  pending = null;
  setLoading({ title, done: 0, total: 0 });
  go();
  try {
    const rounds = await openMatch(space, key, (done, total) => { if (mine === latest) setLoading({ title, done, total }); });
    if (mine !== latest) return;
    const sel = round === undefined ? undefined : rounds.find((x) => x.name.endsWith(`-R${String(round).padStart(2, '0')}.json`))?.name;
    requestOpen(rounds, title, sel, at, follow, eyes);
  } catch (e) {
    if (mine === latest) setLoading({ title, done: 0, total: 0, error: String((e as Error).message ?? e) });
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
