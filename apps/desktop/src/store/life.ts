// Whether a match is still being played: one rule for the watcher, an import and the match lists.
import { matchOver, type RoundFacts } from './facts';

/** No new round for this long: the match ended, however it ended (a leave, a crash, a remake). */
export const QUIET_S = 25 * 60;

/** `last`: the newest round read; `quiet`: seconds since its file was written; `here`: from this computer's own replay
 * folder (a match from anywhere else is not being played here). */
export const isOver = (last: RoundFacts | undefined, quiet: number, here: boolean): boolean => (!!last && matchOver(last)) || quiet > QUIET_S || !here;
