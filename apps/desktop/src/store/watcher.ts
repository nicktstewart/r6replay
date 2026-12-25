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
import { PARALLEL, parserVersion } from './parser';
import { WEB } from '../platform';
import { addRec, isSkipped, knownRecs, loadIndex, pruneUnreadable, recKey, refreshSight, refreshStale, saveIndex } from './library';
import { watching } from './watching';
import { Machine } from '../machine';
import { PLAYED, SCAN, UPKEEP, type PlayedState, type ScanState, type UpkeepState } from '../states';

export const IDLE_MS = 15 * 60_000;
export const LIVE_MS = 60_000;
const SETTLE_S = 20;        // a round file untouched this long (and the same size as at the last scan) is complete
const QUIET_S = 25 * 60;    // a match with no new round for this long is over

export type WatchState = {
  scan: ScanState;
  played: PlayedState;      // while a match is played: scanning every minute
  upkeep: UpkeepState;
  lastScan?: number;
  roots: Root[];
  added: number;            // rounds added since the app started
  newMatches: string[];     // keys of matches added since the app started
};

const scan = new Machine<ScanState>('watcher', SCAN, { kind: 'starting' });
const played = new Machine<PlayedState>('match being played', PLAYED, { kind: 'none' });
const upkeep = new Machine<UpkeepState>('older rounds', UPKEEP, { kind: 'idle' });
let state: WatchState = { scan: scan.state, played: played.state, upkeep: upkeep.state, roots: [], added: 0, newMatches: [] };
const subs = new Set<() => void>();
const set = (p: Partial<WatchState>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
scan.subscribe(() => set({ scan: scan.state }));
played.subscribe(() => set({ played: played.state }));
upkeep.subscribe(() => set({ upkeep: upkeep.state }));
/** The folders are being looked through, or are about to be for the first time. */
export const checking = (w: WatchState) => w.scan.kind !== 'waiting';
export const useWatch = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

const lastSize = new Map<string, number>();
const overSubs = new Set<(keys: string[]) => void>();
/** Called with the keys of this computer's matches that finished during this run (for the after-match notification). */
export function onMatchesOver(f: (keys: string[]) => void) { overSubs.add(f); return () => { overSubs.delete(f); }; }
const startedAt = Date.now();

/** Starts watching (once per app run). */
export function startWatching() {
  if (scan.state.kind === 'starting') void scanNow();
}

/** Scans now (the Refresh button), then on the schedule. */
export function scanNow(): Promise<void> {
  const now = scan.state;
  if (now.kind === 'scanning' || now.kind === 'adding') return now.job;
  if (now.kind === 'waiting') clearTimeout(now.timer);
  const job: Promise<void> = Promise.resolve().then(() => lookThrough((done, total) => scan.to({ kind: 'adding', job, done, total })))
    .then(() => undefined, (e) => { console.error(e); return String((e as Error).message ?? e); })
    .then((error) => {
      const timer = window.setTimeout(() => void scanNow(), played.state.kind === 'live' ? LIVE_MS : IDLE_MS);
      scan.to({ kind: 'waiting', timer, error });
      void keepUp(); // on its own: it can take minutes, and the next scan must not wait for it
    });
  scan.to({ kind: 'scanning', job });
  return job;
}

const norm = (p: string) => p.toLowerCase().replace(/\//g, '\\');

/** The game's own replay folder, not one the user added or picked for an import. */
const isOwn = (f: ReplayFolder) => f.source !== 'added' && f.source !== 'chosen';

async function lookThrough(adding: (done: number, total: number) => void) {
  const roots = await replayRoots();
  set({ roots });
  const folders = await scanReplays();
  const ix = await loadIndex('mine');
  const known = knownRecs(ix), parser = await parserVersion();
  // in the browser a folder is there only once it is chosen again
  if (!WEB && folders.length) pruneUnreadable(ix, new Set(folders.flatMap((f) => f.recs.map((r) => recKey(r.path)))));
  // matches first added from elsewhere (or by an older web app) that are in the game's own folder too
  const own = new Set(folders.filter(isOwn).map((f) => norm(f.path)));
  for (const m of ix.matches) if (!m.fromThisPC && m.folders.some((p) => own.has(norm(p)))) m.fromThisPC = true;
  const now = Date.now() / 1000;
  const todo: { rec: RecFile; folder: ReplayFolder }[] = [];
  let writing = false; // a round file that is still being written: a match is on
  for (const f of folders) {
    for (const rec of f.recs) {
      const k = known.get(norm(rec.path));
      if ((k && k.size === rec.size) || isSkipped(ix, rec, parser)) continue;
      const before = lastSize.get(rec.path);
      lastSize.set(rec.path, rec.size);
      const settled = now - rec.mtime > SETTLE_S && (before === rec.size || now - rec.mtime > 300);
      if (settled) todo.push({ rec, folder: f }); else writing = true;
    }
  }
  todo.sort((a, b) => a.rec.path.localeCompare(b.rec.path));

  let done = 0;
  await pool(todo, async ({ rec, folder }) => {
    const r = await addRec('mine', rec, { fromThisPC: isOwn(folder), save: false });
    done++;
    adding(done, todo.length);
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
  if (writing || liveMatch) played.to({ kind: 'live', key: liveMatch });
  else if (played.state.kind === 'live') played.to({ kind: 'none' });
  set({ lastScan: Date.now() });
}

/** Between matches, rounds parsed by an older parser, or whose facts are older, are brought up to date. Each takes the
 * screen for about a tenth of a second, which shows as a stutter in a replay: while one is being watched, or a match is
 * played, they wait for a later scan. */
async function keepUp() {
  const held = () => played.state.kind === 'live' || scan.state.kind === 'adding' || watching();
  if (upkeep.state.kind === 'running' || held()) return;
  let done = 0;
  upkeep.to({ kind: 'running', done });
  const onRound = () => upkeep.to({ kind: 'running', done: ++done });
  try {
    await refreshStale('mine', { max: 150, shouldStop: held, onRound });
    // line of sight and space from the 3D maps, when they are built (about 1.5 s a round)
    await refreshSight('mine', { max: 150, shouldStop: held, onRound });
  } catch (e) { console.warn('bringing rounds up to date failed', e); }
  upkeep.to({ kind: 'idle' });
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
