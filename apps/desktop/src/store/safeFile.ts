// Opening a file the app cannot rebuild, without ever writing over one it could not read. No app imports, so
// scripts/library.test.mjs runs it directly.

export type SafeFile<Raw> = {
  /** null when there is no such file; throws when there is one that cannot be read now */
  read: (name: string) => Promise<Raw | null>;
  write: (name: string, raw: Raw) => Promise<void>;
  file: string; backup: string; damaged: (at: number) => string;
};

/**
 * Reads a file. A good one is copied to its backup (`worth`: when it holds something). One that does not parse is set
 * aside under its own name, because the next save writes over it, and the backup is used instead. One that cannot be
 * read at all (locked by another program) throws: nothing is known about it, so nothing may replace it.
 */
export async function openSafely<Raw, T>(f: SafeFile<Raw>, parse: (raw: Raw) => T | Promise<T>, empty: () => T, worth: (x: T) => boolean, now = Date.now()): Promise<T> {
  const raw = await f.read(f.file);
  if (raw === null) return empty();
  let good: T;
  try { good = await parse(raw); } catch (e) {
    console.error(`${f.file} could not be read`, e);
    await f.write(f.damaged(now), raw); // not caught: what cannot be set aside is not replaced either
    const old = await f.read(f.backup).catch(() => null);
    if (old === null) return empty();
    try { return await parse(old); } catch { return empty(); }
  }
  if (worth(good)) await f.write(f.backup, raw).catch((e) => console.warn(`no backup of ${f.file}`, e));
  return good;
}
