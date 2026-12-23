// Map names as people read them. The parser names a map by its number in the replay and writes "Map(123…)" for one it
// does not know; rounds stored that way keep it, so the names found since are added here.
import { t } from './i18n';

/** Maps the parser did not know, named by proof: every one of the 199 walls, floors and objects shot or blown up in a
 * match on 408127340483 is an object of Yacht's level, and none of any other map's (2026-12-23). */
const FOUND: Record<string, string> = { 'Map(408127340483)': 'YachtY10' };
/** The parser's name for a map, with those it did not know. */
export const knownMap = (m: string) => FOUND[m] ?? m;

/** "ClubHouseY10" to "Club House". */
export const mapName = (m: string) => { const k = knownMap(m); return /^(Map\(\d+\))?$/u.test(k) ? t('Unknown map') : k.replace(/Y\d+$/u, '').replace(/([a-z])([A-Z])/gu, '$1 $2'); };
