// Watches the game's replay folders (Ubisoft Connect, Steam, and folders the user added) while the app is open.
//
// It scans on start, then every IDLE_MS. A round file that is not in the library yet means a match is being
// played (most matches have more than one round), so it then scans every LIVE_MS until that match is over: a team
// reached the winning score, or no round came for QUIET_S. Each finished round is parsed as soon as its file is
// complete, so a match is in My matches by the time it ends; rounds parsed by an older parser are parsed again.
// Only folder listings and .rec files are read, never the running game.
import { useSyncExternalStore } from 'react';
import { matchOver, noOpponents } from './facts';
import { playedAt } from '../i18n';
import { replayRoots, scanReplays, type RecFile, type ReplayFolder, type Root } from './io';
import { PARALLEL } from './parser';
import { addRec, isSkipped, knownRecs, loadIndex, refreshSight, refreshStale, saveIndex } from './library';
import { watching } from './watching';

export const IDLE_MS = 15 * 60_000;
export const LIVE_MS = 60_000;
const SETTLE_S = 20;        // a round file untouched this long (and the same size as at the last scan) is complete
const QUIET_S = 25 * 60;    // a match with no new round for this long is over

export type WatchState = {
  status: 'starting' | 'scanning' | 'adding' | 'waiting' | 'off';
  live: boolean;            // a match is being played: scanning every minute
  liveMatch?: string;       // its key, once a round of it is in
  lastScan?: number; nextScan?: number;
  roots: Root[];
  adding?: { done: number; total: number; name: string };
  added: number;            // rounds added since the app started
  newMatches: string[];     // keys of matches added since the app started
  error?: string;
  updating?: { done: number };
};

let state: WatchState = { status: 'starting', live: false, roots: [], added: 0, newMatches: [] };
const subs = new Set<() => void>();
const set = (p: Partial<WatchState>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useWatch = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

const lastSize = new Map<string, number>();
const overSubs = new Set<(keys: string[]) => void>();
/** Called with the keys of this computer's matches that finished during this run (for the after-match notification). */
export function onMatchesOver(f: (keys: string[]) => void) { overSubs.add(f); return () => { overSubs.delete(f); }; }
let timer: number | null = null;
let running: Promise<void> | null = null;
let started = false;
const startedAt = Date.now();

/** Starts watching (once per app run). */
export function startWatching() {
  if (started) return;
  started = true;
  void scanNow();
}

/** Scans now (the Refresh button), then on the schedule. */
export function scanNow(): Promise<void> {
  if (running) return running;
  if (timer !== null) { clearTimeout(timer); timer = null; }
  running = scan().catch((e) => { console.error(e); set({ error: String((e as Error).message ?? e) }); })
    .finally(() => {
      running = null;
      const wait = state.live ? LIVE_MS : IDLE_MS;
      set({ status: 'waiting', nextScan: Date.now() + wait, adding: undefined });
      timer = window.setTimeout(() => { timer = null; void scanNow(); }, wait);
    });
  return running;
}

const norm = (p: string) => p.toLowerCase().replace(/\//g, '\\');

async function scan() {
  set({ status: 'scanning', error: undefined });
  const roots = await replayRoots();
  set({ roots });
  const folders = await scanReplays();
  const ix = await loadIndex('mine');
  const known = knownRecs(ix);
  const now = Date.now() / 1000;
  const todo: { rec: RecFile; folder: ReplayFolder }[] = [];
  let writing = false; // a round file that is still being written: a match is on
  for (const f of folders) {
    for (const rec of f.recs) {
      const k = known.get(norm(rec.path));
      if ((k && k.size === rec.size) || isSkipped(ix, rec)) continue;
      const before = lastSize.get(rec.path);
      lastSize.set(rec.path, rec.size);
      const settled = now - rec.mtime > SETTLE_S && (before === rec.size || now - rec.mtime > 300);
      if (settled) todo.push({ rec, folder: f }); else writing = true;
    }
  }
  todo.sort((a, b) => a.rec.path.localeCompare(b.rec.path));

  let done = 0;
  await pool(todo, async ({ rec, folder }) => {
    const r = await addRec('mine', rec, { fromThisPC: folder.source !== 'added' && folder.source !== 'chosen', save: false });
    done++;
    set({ status: 'adding', adding: { done, total: todo.length, name: rec.name } });
    if (r.match) {
      if (!state.newMatches.includes(r.match.key)) set({ newMatches: [...state.newMatches, r.match.key] });
      set({ added: state.added + 1 });
    }
    if (done % 6 === 0) await saveIndex('mine');
  });

  // which matches are over; which one is being played
  const newest = new Map(folders.map((f) => [norm(f.path), f.newest]));
  let liveMatch: string | undefined;
  const finished: string[] = [];
  for (const m of ix.matches) {
    if (m.over) continue;
    const last = m.rounds[m.rounds.length - 1]?.facts;
    const quietFor = now - Math.max(0, ...m.folders.map((p) => newest.get(norm(p)) ?? 0));
    if ((last && matchOver(last)) || quietFor > QUIET_S || !m.fromThisPC) {
      m.over = true;
      // a match of this computer that was played while the app ran (not an old one found on the first scan)
      if (m.fromThisPC && !noOpponents(m) && playedAt(m.time) > startedAt - 3 * 3600_000) finished.push(m.key);
    } else liveMatch = m.key;
  }
  await saveIndex('mine');
  if (finished.length) overSubs.forEach((f) => f(finished));
  const live = writing || !!liveMatch;
  set({ live, liveMatch, lastScan: Date.now(), adding: undefined });
  void upkeep(); // on its own: it can take minutes, and the next scan must not wait for it
}

let keeping = false;
/** Between matches, rounds parsed by an older parser, or whose facts are older, are brought up to date. Each takes the
 * screen for about a tenth of a second, which shows as a stutter in a replay: while one is being watched, or a match is
 * played, they wait for a later scan. */
async function upkeep() {
  const held = () => state.live || state.status === 'adding' || watching();
  if (keeping || held()) return;
  keeping = true;
  const onRound = () => set({ updating: { done: (state.updating?.done ?? 0) + 1 } });
  try {
    await refreshStale('mine', { max: 150, shouldStop: held, onRound });
    // line of sight and space from the 3D maps, when they are built (about 1.5 s a round)
    await refreshSight('mine', { max: 150, shouldStop: held, onRound });
  } catch (e) { console.warn('bringing rounds up to date failed', e); }
  keeping = false;
  set({ updating: undefined });
}

/** Runs `f` on every item, two at a time (one per parser worker). */
async function pool<T>(items: T[], f: (x: T) => Promise<void>, n = PARALLEL) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) await f(items[next++]); }));
}

/** Adds every .rec under folders the user chose (not watched: a one-off import). */
export async function importFolders(paths: string[], onProgress?: (done: number, total: number) => void): Promise<string[]> {
  const folders = await scanReplays(paths);
  const ix = await loadIndex('mine');
  const known = knownRecs(ix);
  const recs = folders.flatMap((f) => f.recs).filter((r) => { const k = known.get(norm(r.path)); return !k || k.size !== r.size; });
  const keys: string[] = [];
  let done = 0;
  await pool(recs, async (rec) => {
    const r = await addRec('mine', rec, { save: false });
    onProgress?.(++done, recs.length);
    if (r.match && !keys.includes(r.match.key)) keys.push(r.match.key);
  });
  for (const m of ix.matches) {
    if (!keys.includes(m.key)) continue;
    const last = m.rounds[m.rounds.length - 1]?.facts;
    m.over = !!last; // an imported folder is not being played
  }
  await saveIndex('mine');
  onProgress?.(recs.length, recs.length);
  // the keys of matches that already had all these rounds too
  for (const f of folders) for (const r of f.recs) {
    const m = ix.matches.find((x) => x.rounds.some((y) => y.rec && norm(y.rec.path) === norm(r.path)));
    if (m && !keys.includes(m.key)) keys.push(m.key);
  }
  return keys;
}
