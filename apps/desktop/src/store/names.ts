// Account names. A player is identified by their profile ID (a UUID, the Ubisoft account): it never changes. The
// name a replay records does: with Siege's name privacy on (seen in every local Y11S4 replay), each match stores a
// generated alias for every player, the recording player included ("quirkyIsland" one match, "Calm-Eng1ne" the
// next), and the real username is nowhere in the file. Real names repeat from match to match and aliases do not,
// so an account's name is the one it used in two or more matches; failing that it is shown by its ID, and the
// user can name it (a player in Playstyle).
import { useMemo } from 'react';
import type { Index } from './library';
import { useLibraryRev } from './library';
import type { Person } from './profiles';

export type AccountNames = {
  account: string;
  name: string | null;        // a name used in 2+ matches (the real username, most likely)
  latest: string;             // the name in the newest match (may be an alias)
  aliases: number;            // names used in one match only
  names: Map<string, number>; // every name, by the number of matches it was used in
  rounds: number; matches: number;
};

export function nameDirectory(indexes: (Index | null | undefined)[]): Map<string, AccountNames> {
  const acc = new Map<string, { names: Map<string, Set<string>>; latest: string; time: string; rounds: number; matches: Set<string> }>();
  for (const ix of indexes) for (const m of ix?.matches ?? []) for (const r of m.rounds) for (const p of r.facts.players) {
    if (!p.p) continue;
    let a = acc.get(p.p);
    if (!a) { a = { names: new Map(), latest: p.u, time: '', rounds: 0, matches: new Set() }; acc.set(p.p, a); }
    if (p.u) { const s = a.names.get(p.u) ?? new Set(); s.add(m.key); a.names.set(p.u, s); }
    a.rounds++; a.matches.add(m.key);
    if (r.facts.time >= a.time && p.u) { a.latest = p.u; a.time = r.facts.time; }
  }
  const out = new Map<string, AccountNames>();
  for (const [account, a] of acc) {
    const names = new Map([...a.names.entries()].map(([n, s]) => [n, s.size]));
    const stable = [...names.entries()].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1]);
    // seen in one match only, its name cannot be told from an alias
    const name = stable[0]?.[0] ?? null;
    out.set(account, { account, name, latest: a.latest, aliases: [...names.values()].filter((n) => n === 1).length, names, rounds: a.rounds, matches: a.matches.size });
  }
  return out;
}

export const shortId = (account: string) => account.slice(0, 6);

/** The name to show for an account: the user's name for it, else its repeated name, else its ID. */
export function displayName(account: string, dir: Map<string, AccountNames>, people: Person[]): string {
  const p = people.find((x) => x.accounts.includes(account));
  if (p) return p.name;
  const a = dir.get(account);
  return a?.name ?? `Player ${shortId(account)}`;
}

/** The library's name directory, kept current. */
export function useNames(indexes: (Index | null | undefined)[]): Map<string, AccountNames> {
  const rev = useLibraryRev();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => nameDirectory(indexes), [rev, ...indexes]);
}
