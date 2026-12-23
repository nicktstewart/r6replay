// Hands stored rounds to the round viewer (src/viewer, on the Replays screen): the app asks for a match, and the
// viewer opens its round exports (r6-dissect's JSON) the way it opens exports dropped on it.
import { useSyncExternalStore } from 'react';
import { Machine } from '../machine';
import { HANDOVER, type HandoverState } from '../states';
import { openMatch, type Space } from './library';

const handover = new Machine<HandoverState>('match to viewer', HANDOVER, { kind: 'none' });
/** Called when a match is on its way, ready to open, or could not be read. */
export const onHandover = handover.subscribe;
export const useHandover = () => useSyncExternalStore(handover.subscribe, () => handover.state);
/** Closes the message of a match that could not be read. */
export const dismissFailed = () => { if (handover.state.kind === 'failed') handover.to({ kind: 'none' }); };

/**
 * Opens a stored match in the viewer: `go` switches to the Replays screen at once, which shows the progress while
 * the rounds are read. `round` selects that round number once open; `at` (seconds into the action phase) moves the
 * viewer to 3 s before that moment, so a review chip shows what led up to it. `follow` is the player to follow, and
 * `eyes` starts in that player's eyes when the viewer is in 3D (it opens in 2D unless the user chose 3D). A later call wins: a match clicked
 * while another is still being read replaces it, and the first one never opens.
 */
export async function openInViewer(space: Space, key: string, title: string, go: () => void, round?: number, at?: number, follow?: string, eyes?: boolean) {
  const call = Symbol(key), mine = () => handover.state.kind === 'reading' && handover.state.call === call;
  handover.to({ kind: 'reading', title, done: 0, total: 0, call });
  go();
  try {
    const rounds = await openMatch(space, key, (done, total) => { if (mine()) handover.to({ kind: 'reading', title, done, total, call }); });
    if (!mine()) return;
    const select = round === undefined ? undefined : rounds.find((x) => x.name.endsWith(`-R${String(round).padStart(2, '0')}.json`))?.name;
    handover.to({ kind: 'ready', title, rounds, select, at, follow, eyes });
  } catch (e) {
    if (mine()) handover.to({ kind: 'failed', title, error: String((e as Error).message ?? e) });
  }
}

/** Takes the match that is ready, if there is one: the Replays screen opens it in the viewer. */
export function takeReady() {
  const m = handover.state;
  if (m.kind !== 'ready') return null;
  handover.to({ kind: 'none' });
  return m;
}
