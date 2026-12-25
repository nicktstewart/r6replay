// The library of parsed matches, in spaces kept apart: "mine" (the user's own replays: found in the game's
// replay folders or opened by hand) and "tier1" (the pro matches of the Tier 1 pack, scripts/build-tier1-pack.mjs).
// A third, "sample", holds the one match that comes with the app (sample.ts) and is only read.
//
// Each space has a gzipped index (<space>/index.json.gz) of its matches and rounds with every round's facts, and one
// gzipped round export per stored round (<space>/<match key>/R<nn>.json.gz). Opening a match reads those exports;
// the .rec is parsed again only when the round was parsed by an older parser and its .rec is still there.
import { Machine } from '../machine';
import { SIGHT, STORED, type IndexState, type SightState } from '../states';
import { useSyncExternalStore } from 'react';
import { FACTS_VERSION, roundFacts, withSight, type RoundFacts } from './facts';
import { gunzip, gzip, readRec, sightRound, sightVersion, storeRead, storeRemove, storeWrite, writeJsonGz, type RecFile } from './io';
import { indexPath, needs, openIndex, stillSkipped, unreadable, type Skipped } from './indexFile';
import { isOver } from './life';
import { parseRec, parserVersion } from './parser';
import { readRound } from './roundCheck';
import { readSample } from './sample';

export type Space = 'mine' | 'tier1' | 'sample';
export type RecRef = { path: string; name: string; size: number; mtime: number };
export type RoundEntry = { n: number; file: string | null; rec: RecRef | null; parser: string; facts: RoundFacts;
  /** the parser that could not read the replay again: the round keeps what `parser` read (indexFile.ts, needs) */
  missed?: string;
  /** parts a played round has and this one's export does not (roundCheck.ts): some of its numbers are missing */
  gaps?: string[] };
export type MatchEntry = {
  key: string; matchID: string; time: string; map: string; type: string; mode: string;
  rec: string; recName: string;          // the recording account
  folders: string[];                     // where its .rec files were found
  rounds: RoundEntry[];                  // by round number
  over: boolean;                         // the match is complete (a team won, or its folder went quiet)
  tags: string[];                        // the user's groups
  added: number;                         // when it was stored (ms)
  event?: string; title?: string;        // Tier 1: the event and "Team A vs Team B"
  fromThisPC?: boolean;                  // found in the game's own replay folder on this computer
};
/** skipped: .rec files that could not be read or that the user removed, by path; stillSkipped says when a scan tries
 * one again. */
export type Index = { v: 1; matches: MatchEntry[]; skipped: Record<string, Skipped> };

// ------------------------------------------------------------------ the indexes, shared by every screen

const indexes: Record<Space, Machine<IndexState>> = {
  mine: new Machine<IndexState>('my matches', STORED, { kind: 'unread' }), tier1: new Machine<IndexState>('pro matches', STORED, { kind: 'unread' }),
  sample: new Machine<IndexState>('sample match', STORED, { kind: 'unread' }),
};
const indexOf = (s: Space): Index | null => { const x = indexes[s].state; return x.kind === 'ready' ? x.data : null; };
let rev = 0;
const subs = new Set<() => void>();
const notify = () => { rev++; subs.forEach((f) => f()); };

export function loadIndex(space: Space): Promise<Index> {
  const m = indexes[space], now = m.state;
  if (now.kind === 'ready') return Promise.resolve(now.data);
  if (now.kind === 'reading') return now.job;
  const job = (space === 'sample' ? readSample() : openIndex({ read: storeRead, write: storeWrite, unpack: gunzip }, space))
    .then((data) => { m.to({ kind: 'ready', data }); notify(); return data; }, (e) => { m.to({ kind: 'unread' }); throw e; });
  m.to({ kind: 'reading', job });
  return job;
}

const saving: Partial<Record<Space, Promise<void>>> = {};
const dirty = new Set<Space>();
/** Saves an index, one write at a time per space (the last state wins). */
function save(space: Space): Promise<void> {
  if (space === 'sample') return Promise.resolve();
  dirty.add(space);
  notify();
  const run = async () => {
    while (dirty.has(space)) {
      dirty.delete(space);
      await writeJsonGz(indexPath(space), indexOf(space));
    }
  };
  saving[space] = (saving[space] ?? Promise.resolve()).then(run, run);
  return saving[space]!;
}

/** The current index of a space (loading it if needed); rerenders when any index changes. */
export function useIndex(space: Space): Index | null {
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => rev);
  if (indexes[space].state.kind === 'unread') loadIndex(space).catch(() => { /* logged; the next render tries again */ });
  return indexOf(space);
}
/** Bumped whenever any index changes: caches of computed results key on it. */
export const libraryRev = () => rev;
export function useLibraryRev(): number {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => rev);
}

// ------------------------------------------------------------------ adding rounds

/** A match's key: its match ID (shared by every folder of a match a reconnect split), else its folder name. */
export function matchKey(matchID: string, folder: string): string {
  return (matchID || folder).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'match';
}
const pad = (n: number) => String(n).padStart(2, '0');
export const recKey = (path: string) => path.toLowerCase().replace(/\//g, '\\');

/** Every .rec of a space by path, so a scan knows which ones it has. */
export function knownRecs(ix: Index): Map<string, RecRef> {
  const out = new Map<string, RecRef>();
  for (const m of ix.matches) for (const r of m.rounds) if (r.rec) out.set(recKey(r.rec.path), r.rec);
  return out;
}
export const isSkipped = (ix: Index, rec: RecFile, parser: string) => stillSkipped(ix.skipped[recKey(rec.path)], rec.size, parser);

/** Forgets that these files could not be read, so the next scan tries them again. */
export async function forgetUnreadable(space: Space) {
  const ix = await loadIndex(space);
  for (const { path } of unreadable(ix)) delete ix.skipped[path];
  await save(space);
}
/** Drops the unreadable files that are gone (the game deletes old replays): nothing can be done about them. */
export function pruneUnreadable(ix: Index, there: Set<string>) {
  for (const { path } of unreadable(ix)) if (!there.has(path)) delete ix.skipped[path];
}

function folderOf(path: string) { return path.replace(/[\\/][^\\/]*$/, ''); }
function folderName(path: string) { return folderOf(path).replace(/^.*[\\/]/, ''); }

function upsert(ix: Index, key: string, f: RoundFacts, round: RoundEntry, folder: string, fromThisPC: boolean): MatchEntry {
  let m = ix.matches.find((x) => x.key === key);
  if (!m) {
    m = { key, matchID: f.matchID, time: f.time, map: f.map, type: f.type, mode: f.mode, rec: f.rec, recName: f.recName,
      folders: [], rounds: [], over: false, tags: [], added: Date.now(), fromThisPC };
    ix.matches.push(m);
  }
  if (folder && !m.folders.includes(folder)) m.folders.push(folder);
  if (fromThisPC) m.fromThisPC = true;
  const i = m.rounds.findIndex((r) => r.n === round.n);
  if (i >= 0) m.rounds[i] = round; else m.rounds.push(round);
  m.rounds.sort((a, b) => a.n - b.n);
  // the match's own facts follow its first round; its recorder its rounds' (the same account in every folder)
  const r0 = m.rounds[0].facts;
  Object.assign(m, { time: r0.time || m.time, map: r0.map, type: r0.type, mode: r0.mode, rec: r0.rec || m.rec, recName: r0.recName || m.recName });
  return m;
}

export type AddResult = { status: 'added' | 'skipped' | 'error'; match?: MatchEntry; error?: string };

/** Parses one .rec, stores its export and facts, and files it under its match. */
export async function addRec(space: Space, rec: RecFile, opts: { fromThisPC?: boolean; save?: boolean } = {}): Promise<AddResult> {
  const ix = await loadIndex(space);
  const parser = await parserVersion();
  let bytes: Uint8Array, json: string, f: RoundFacts, gaps: string[];
  // a file that cannot be opened now (the game or a virus scanner holds it) says nothing about the replay in it
  try { bytes = await readRec(rec.path); } catch (e) { return { status: 'error', error: String((e as Error).message ?? e) }; }
  try {
    json = await parseRec(bytes);
    const r = readRound(json);
    gaps = r.gaps;
    f = roundFacts(r.round);
  } catch (e) {
    ix.skipped[recKey(rec.path)] = { why: 'unreadable', size: rec.size, error: String((e as Error).message ?? e), parser };
    if (opts.save !== false) await save(space);
    return { status: 'error', error: String((e as Error).message ?? e) };
  }
  delete ix.skipped[recKey(rec.path)];
  const key = matchKey(f.matchID, folderName(rec.path));
  const file = `${space}/${key}/R${pad(f.n)}.json.gz`;
  await storeWrite(file, await gzip(json));
  const m = upsert(ix, key, f, { n: f.n, file, rec: { path: rec.path, name: rec.name, size: rec.size, mtime: rec.mtime }, parser, facts: f, ...(gaps.length ? { gaps } : {}) }, folderOf(rec.path), !!opts.fromThisPC);
  // the quiet time ends old matches at once when a folder is read for the first time
  if (isOver(m.rounds[m.rounds.length - 1].facts, Date.now() / 1000 - rec.mtime, true)) m.over = true;
  if (opts.save !== false) await save(space);
  return { status: 'added', match: m };
}

export async function saveIndex(space: Space) { await save(space); }

/** Marks a match complete (or not). */
export async function setOver(space: Space, key: string, over: boolean) {
  const ix = await loadIndex(space);
  const m = ix.matches.find((x) => x.key === key);
  if (m && m.over !== over) { m.over = over; await save(space); }
}

// ------------------------------------------------------------------ editing

export async function setTags(space: Space, key: string, tags: string[]) {
  const ix = await loadIndex(space);
  const m = ix.matches.find((x) => x.key === key);
  if (!m) return;
  m.tags = [...new Set(tags.map((t) => t.trim()).filter(Boolean))].sort();
  await save(space);
}

/** Removes a match from the library (its stored exports too). Its .rec files stay where they are and are skipped by
 * later scans until they change. */
export async function removeMatch(space: Space, key: string) {
  const ix = await loadIndex(space);
  const m = ix.matches.find((x) => x.key === key);
  if (!m) return;
  for (const r of m.rounds) if (r.rec) ix.skipped[recKey(r.rec.path)] = { why: 'removed', size: r.rec.size };
  ix.matches = ix.matches.filter((x) => x !== m);
  // the index first: stopped in between, files nothing points at are left over, not a match without its files
  await save(space);
  await storeRemove(`${space}/${key}`);
}

// ------------------------------------------------------------------ opening

export type OpenedRound = { name: string; json: string };

/** The round exports of a match, for the viewer: stored ones as they are, stale ones parsed again from their .rec
 * (and stored) when it is still there. onProgress gets each round as it is ready. */
export async function openMatch(space: Space, key: string, onProgress?: (done: number, total: number) => void): Promise<OpenedRound[]> {
  const ix = await loadIndex(space);
  const m = ix.matches.find((x) => x.key === key);
  if (!m) throw new Error('that match is no longer in the library');
  const parser = await parserVersion();
  let done = 0, changed = false;
  const stale: RoundEntry[] = [];
  // all rounds at once (parsing is limited by the parser's own worker pool); a round with a stored copy opens from
  // it at once, even when an older parser made it: it is parsed again after the match is open
  const got = await Promise.all(m.rounds.map(async (r): Promise<OpenedRound | null> => {
    let json: string | null = null;
    if (r.file) {
      try { const b = await storeRead(r.file); if (b?.length) json = await gunzip(b); } catch (e) { console.warn('could not read', r.file, e); }
    }
    if (!json && r.rec) {
      try {
        json = await parseAgain(space, key, r, parser);
        changed = true;
      } catch (e) { console.warn('could not parse', r.rec.path, e); json = null; }
    } else if (json && needs(r, parser, FACTS_VERSION) === 'parse') stale.push(r);
    onProgress?.(++done, m.rounds.length);
    return json ? { name: `${key}-R${pad(r.n)}.json`, json } : null;
  }));
  if (changed) await save(space);
  const out = got.filter((x): x is OpenedRound => !!x);
  if (!out.length) throw new Error(space === 'tier1' ? 'this pro match has its numbers in the pack, but not its rounds: its replays are not on this computer' : 'none of its rounds could be read');
  if (stale.length) void refreshRounds(space, key, stale, parser);
  return out;
}

/** Parses rounds again with the current parser, one after another, after their match has opened. */
async function refreshRounds(space: Space, key: string, rounds: RoundEntry[], parser: string) {
  for (const r of rounds) {
    if (needs(r, parser, FACTS_VERSION) !== 'parse') continue;
    try { await parseAgain(space, key, r, parser); } catch (e) { console.warn('refresh failed', key, r.n, e); }
  }
  await save(space);
}

/** Reads a stored round's replay again with the current parser and stores the result. When it fails the round stays as
 * it was: without its replay when that is gone (a scan that finds it again adds it), else marked as missed by this parser. */
async function parseAgain(space: Space, key: string, r: RoundEntry, parser: string): Promise<string> {
  let bytes: Uint8Array;
  try { bytes = await readRec(r.rec!.path); } catch (e) { r.rec = null; throw e; }
  let json: string, facts: RoundFacts, gaps: string[];
  try {
    json = await parseRec(bytes);
    const x = readRound(json);
    gaps = x.gaps;
    // a new parser that reads less of a round than the one before does not replace what is there
    if (r.file && gaps.some((g) => !r.gaps?.includes(g))) throw new Error(`read without ${gaps.join(', ')}`);
    facts = roundFacts(x.round);
  } catch (e) { r.missed = parser; throw e; }
  const file = r.file ?? `${space}/${key}/R${pad(r.n)}.json.gz`;
  await storeWrite(file, await gzip(json));
  Object.assign(r, { file, parser, facts, gaps });
  if (!gaps.length) delete r.gaps;
  delete r.missed;
  return json;
}

// ------------------------------------------------------------------ keeping stored rounds current

/** Rounds parsed by an older parser (whose .rec is at hand), and rounds whose facts are older than FACTS_VERSION. */
export async function staleRounds(space: Space): Promise<{ parse: number; facts: number }> {
  const ix = await loadIndex(space);
  const parser = await parserVersion();
  let parse = 0, facts = 0;
  for (const m of ix.matches) for (const r of m.rounds) {
    const x = needs(r, parser, FACTS_VERSION);
    if (x === 'parse') parse++; else if (x === 'facts') facts++;
  }
  return { parse, facts };
}

/** The matches a player is most likely to open come first. */
const newestFirst = (ix: Index) => [...ix.matches].sort((a, b) => b.time.localeCompare(a.time));

/** Brings stale rounds up to date, a few at a time (shouldStop is checked between rounds). */
export async function refreshStale(space: Space, opts: { max?: number; shouldStop?: () => boolean; onRound?: () => void } = {}): Promise<number> {
  const ix = await loadIndex(space);
  const parser = await parserVersion();
  let n = 0, failed = false;
  for (const m of newestFirst(ix)) for (const r of m.rounds) {
    if ((opts.max && n >= opts.max) || opts.shouldStop?.()) { if (n) await save(space); return n; }
    const todo = needs(r, parser, FACTS_VERSION);
    try {
      if (todo === 'parse') await parseAgain(space, m.key, r, parser);
      else if (todo === 'facts') {
        const b = await storeRead(r.file!);
        if (!b) continue;
        r.facts = roundFacts(JSON.parse(await gunzip(b)));
      } else continue;
      n++;
      opts.onRound?.();
      if (n % 10 === 0) await save(space);
    } catch (e) { console.warn('refresh failed', m.key, r.n, e); failed = true; }
  }
  if (n || failed) await save(space);
  return n;
}

/**
 * Adds line of sight and space facts (r6-sight, from the map's 3D level) to stored rounds that lack them, a few at a
 * time. Rounds on maps without a built level are left as they are and tried again once one is built.
 */
const sight = new Machine<SightState>('line of sight', SIGHT, { kind: 'idle' });
/** The sight pass that runs, whoever started it (the watcher or the player). */
export const useSight = () => useSyncExternalStore(sight.subscribe, () => sight.state);

export async function refreshSight(space: Space, opts: { max?: number; shouldStop?: () => boolean; onRound?: () => void } = {}): Promise<number> {
  // one pass at a time: a second caller waits for the running one instead of doing the same rounds twice
  if (sight.state.kind === 'running') return sight.state.job;
  const counted = () => { if (sight.state.kind === 'running') sight.to({ ...sight.state, done: sight.state.done + 1 }); opts.onRound?.(); };
  const job = sightPass(space, { ...opts, onRound: counted }).finally(() => { sight.to({ kind: 'idle' }); notify(); });
  sight.to({ kind: 'running', job, done: 0 });
  notify();
  return job;
}

async function sightPass(space: Space, opts: { max?: number; shouldStop?: () => boolean; onRound?: () => void }): Promise<number> {
  let v: number;
  try { v = await sightVersion(); } catch { return 0; }
  const ix = await loadIndex(space);
  const noLevel = new Set<string>();
  let n = 0;
  for (const m of newestFirst(ix)) for (const r of m.rounds) {
    if ((opts.max && n >= opts.max) || opts.shouldStop?.()) { if (n) await save(space); return n; }
    if (!r.file || r.facts.sv === v) continue;
    if (noLevel.has(r.facts.map)) { if (r.facts.sv === undefined) r.facts.sv = 0; continue; }
    try {
      const b = await storeRead(r.file);
      if (!b?.length) continue;
      const json = await gunzip(b);
      const sight = await sightRound(json);
      if (!sight) { noLevel.add(r.facts.map); r.facts.sv = 0; continue; }
      r.facts = withSight(r.facts, JSON.parse(json), sight);
      n++;
      opts.onRound?.();
      if (n % 10 === 0) await save(space);
    } catch (e) { console.warn('sight failed', m.key, r.n, e); noLevel.add(r.facts.map); }
  }
  if (n) await save(space);
  return n;
}
