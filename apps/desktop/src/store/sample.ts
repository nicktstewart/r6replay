// The sample match: a pro match that comes with the app, so there is something to look at before the first own match.
// It has a space of its own, is only read, and never counts in anyone's numbers. Its files are made by
// scripts/build-sample.mjs; a build without them shows no sample. The match's `rec` is the player it is seen as.
import { emptyIndex } from './indexFile';
import { gunzip, storeRead } from './io';
import type { Index, MatchEntry } from './library';

export async function readSample(): Promise<Index> {
  try {
    const b = await storeRead('sample/index.bin');
    if (!b) return emptyIndex();
    const m = JSON.parse(await gunzip(b)) as MatchEntry;
    return Array.isArray(m.rounds) && m.rounds.length ? { ...emptyIndex(), matches: [m] } : emptyIndex();
  } catch { return emptyIndex(); } // a dev server answers a missing file with a page
}
