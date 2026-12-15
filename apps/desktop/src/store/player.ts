// The player the app is about: Home, My focus and the sidebar all show the same one. By default it is whoever played
// the newest match on this computer (any account). Choosing a player (the name on Home, the sidebar chip, My focus,
// opening one of their matches) holds until the next match is played, which then takes over again.
import { useMemo, useSyncExternalStore } from 'react';
import type { MatchEntry } from './library';
import { latestPlayed, playerOf } from './match';

const KEY = 'r6replay.player';
type Pick = { id: string; at: string | null };
let pick: Pick | null = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } })();
let latestKey: string | null = null;
const subs = new Set<() => void>();

/** Makes `id` the player of every screen, until a newer match is played. */
export function choosePlayer(id: string | undefined) {
  if (!id || (pick?.id === id && pick.at === latestKey)) return;
  pick = { id, at: latestKey };
  localStorage.setItem(KEY, JSON.stringify(pick));
  subs.forEach((f) => f());
}

export function useActivePlayer<P extends { id: string; accounts: string[]; me?: boolean }>(people: P[], matches: MatchEntry[] | undefined): P | undefined {
  const p = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => pick);
  return useMemo(() => {
    const latest = latestPlayed(matches);
    latestKey = latest?.key ?? null;
    const chosen = p && p.at === latestKey ? people.find((x) => x.id === p.id) : undefined;
    return chosen ?? playerOf(people, latest);
  }, [p, people, matches]);
}
