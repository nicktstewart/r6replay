// The library index on disk, and which replay files a scan leaves alone. No app imports, so
// scripts/library.test.mjs runs it directly.
import type { Index } from './library';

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

async function parse(io: IndexIo, bytes: Uint8Array): Promise<Index> {
  const ix = JSON.parse(await io.unpack(bytes)) as Index | null;
  if (ix?.v !== 1 || !Array.isArray(ix.matches)) throw new Error(`library index of another version (${String(ix?.v)})`);
  return { ...emptyIndex(), ...ix };
}

/**
 * Reads a space's index. A good one is copied to the backup. One that cannot be read, or that another version of the
 * app wrote, is set aside under its own name, because the next save writes over it, and the backup is used instead.
 */
export async function openIndex(io: IndexIo, space: string, now = Date.now()): Promise<Index> {
  let bytes: Uint8Array | null = null;
  try {
    bytes = await io.read(indexPath(space));
    if (!bytes) return emptyIndex();
    const ix = await parse(io, bytes);
    if (ix.matches.length) await io.write(backupPath(space), bytes).catch((e) => console.warn('no backup of the library index', e));
    return ix;
  } catch (e) {
    console.error('the library index could not be read', e);
    // not caught: when the damaged index cannot be set aside, nothing may be written over it
    if (bytes) await io.write(damagedPath(space, now), bytes);
    const old = await io.read(backupPath(space)).catch(() => null);
    if (!old) return emptyIndex();
    return parse(io, old).catch(() => emptyIndex());
  }
}

/** Why a removed match's files are skipped: the user's choice, so nothing brings them back. */
export const REMOVED = 'removed from the library';
/** A file a scan leaves alone: `parser` is the version that could not read it (missing in entries before 0.6.3). */
export type Skipped = { size: number; error: string; parser?: string };

/** Whether a scan passes over a file: a removed one until it changes, an unreadable one until the parser changes too. */
export function stillSkipped(s: Skipped | undefined, size: number, parser: string): boolean {
  if (!s || s.size !== size) return false;
  return s.error === REMOVED || !parser || s.parser === parser;
}

/** The files no parser could read so far, by path. */
export const unreadable = (ix: Index): [string, Skipped][] => Object.entries(ix.skipped).filter(([, s]) => s.error !== REMOVED);
