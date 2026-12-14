// Hands stored rounds to the round viewer (the Replays screen's frame): the app asks for a match, the Replays screen
// takes the request when its viewer is ready and calls the viewer's own openFiles() with the round exports as .json
// files, the way it opens a JSON export dropped on it.
import { useSyncExternalStore } from 'react';
import { openMatch, type OpenedRound, type Space } from './library';

type Request = { rounds: OpenedRound[]; select?: number; title: string; at?: number };
let pending: Request | null = null;
const subs = new Set<() => void>();

export function requestOpen(rounds: OpenedRound[], title: string, select?: number, at?: number) {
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
    const i = round === undefined ? -1 : rounds.findIndex((x) => x.name.endsWith(`-R${String(round).padStart(2, '0')}.json`));
    requestOpen(rounds, title, i >= 0 ? i : undefined, at);
  } catch (e) {
    setLoading({ title, done: 0, total: 0, error: String((e as Error).message ?? e) });
  }
}

type ViewerWindow = Window & {
  openFiles?: (files: File[]) => void;
  selectRound?: (i: number) => Promise<void> | void;
  R6V?: { seek?: (t: number) => void; state?: { round?: unknown } };
};
/** How far before a moment the viewer starts, to show what led up to it. */
const LEAD_S = 3;

/** Opens the pending request in the viewer frame, if there is one and the viewer is loaded. Returns its title. */
export function deliver(frame: HTMLIFrameElement | null): string | null {
  const w = frame?.contentWindow as ViewerWindow | null | undefined;
  if (!pending || !w?.openFiles) return null;
  const req = pending;
  pending = null;
  loading = null;
  const before = w.R6V?.state?.round;
  w.openFiles(req.rounds.map((r) => new File([r.json], r.name, { type: 'application/json' })));
  const sel = req.select ?? 0;
  const at = req.at !== undefined && Number.isFinite(req.at) ? req.at : undefined;
  if (sel > 0) {
    setTimeout(async () => {
      // selectRound resolves once the round is drawn (the viewer then sits at the start of the action phase)
      try { await w.selectRound?.(sel); } catch { return; }
      if (at !== undefined) w.R6V?.seek?.(at - LEAD_S);
    }, 50);
  } else if (at !== undefined) {
    // openFiles already opens the first round: wait until it is shown rather than open it a second time
    const start = Date.now();
    const wait = () => {
      if (w.R6V?.state?.round && w.R6V.state.round !== before) w.R6V.seek?.(at - LEAD_S);
      else if (Date.now() - start < 20000) setTimeout(wait, 50);
    };
    setTimeout(wait, 50);
  }
  return req.title;
}
