// The library index on disk, which replay files a scan leaves alone, and what a stored round still needs. No app
// imports, so scripts/library.test.mjs runs it directly.
import type { Index, RoundEntry } from './library';
import { openSafely } from './safeFile';

/** What reading and writing the index needs: the store's files, and gzip. */
export type IndexIo = {
  read: (path: string) => Promise<Uint8Array | null>;
  write: (path: string, bytes: Uint8Array) => Promise<void>;
  unpack: (bytes: Uint8Array) => Promise<string>;
};

export const emptyIndex = (): Index => ({ v: 1, matches: [], skipped: {} });
export const indexPath = (space: string) => `${space}/index.json.gz`;
export const backupPath = (space: string) => `${space}/index-backup.json.gz`;
export const damagedPath = (space: string, at: number) => `${space}/index-unreadable-${at}.json.gz`;

export const openIndex = (io: IndexIo, space: string, now?: number): Promise<Index> => openSafely(
  { read: io.read, write: io.write, file: indexPath(space), backup: backupPath(space), damaged: (at) => damagedPath(space, at) },
  async (bytes) => {
    const ix = JSON.parse(await io.unpack(bytes)) as Index | null;
    if (ix?.v !== 1 || !Array.isArray(ix.matches)) throw new Error(`library index of another version (${String(ix?.v)})`);
    return { ...emptyIndex(), ...ix, skipped: Object.fromEntries(Object.entries(ix.skipped ?? {}).map(([p, s]) => [p, skippedFrom(s)])) };
  }, emptyIndex, (ix) => ix.matches.length > 0, now);

/** A replay file a scan leaves alone: the user removed its match, or a version of the parser could not read it. */
export type Skipped = { why: 'removed'; size: number } | { why: 'unreadable'; size: number; error: string; parser?: string };
/** Up to 0.6.2 both were an error text. */
function skippedFrom(s: Skipped | { why?: undefined; size: number; error: string; parser?: string }): Skipped {
  if (s.why) return s;
  return s.error === 'removed from the library' ? { why: 'removed', size: s.size } : { why: 'unreadable', size: s.size, error: s.error, parser: s.parser };
}

/** Whether a scan passes over a file: a removed one until it changes, an unreadable one until the parser changes too. */
export function stillSkipped(s: Skipped | undefined, size: number, parser: string): boolean {
  if (!s || s.size !== size) return false;
  return s.why === 'removed' || !parser || s.parser === parser;
}

/** The files no parser could read so far, by path. */
export const unreadable = (ix: Index) => Object.entries(ix.skipped).flatMap(([path, s]) => (s.why === 'unreadable' ? [{ path, error: s.error }] : []));

/** What a stored round needs to be current: its replay parsed again, only its facts worked out again, or nothing. A
 * parser that already failed on it (`missed`) is not asked twice; the round keeps what an older one read. */
export function needs(r: Pick<RoundEntry, 'rec' | 'file' | 'parser' | 'missed'> & { facts: { v: number } }, parser: string, facts: number): 'parse' | 'facts' | null {
  if (parser && r.parser !== parser && r.missed !== parser && r.rec) return 'parse';
  return r.facts.v !== facts && r.file ? 'facts' : null;
}
