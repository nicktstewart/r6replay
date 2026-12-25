// People and their accounts. A replay names the account that recorded it (its profile ID), not the person: one
// person can play on several accounts, and several people can play on one computer. Every account that recorded a
// match in the game's folders on this computer gets a person of its own; the user merges the accounts of one person
// and names them. Other players (a duo partner, a friend) are found by name in the library and can be saved too.
import { useSyncExternalStore } from 'react';
import { api } from '../api';
import { Machine } from '../machine';
import { STORED, type StoredState } from '../states';
import type { Index } from './library';
import { openSafely } from './safeFile';
import { nameDirectory, shortId } from './names';
import type { Focus, FocusDone, MeasureValue, Tier } from './focus';

/** The area a player chose to improve (focus.ts), with their numbers when they chose it, and the ones before. */
export type Person = { id: string; name: string; accounts: string[]; me?: boolean; auto?: boolean; focus?: Focus; focusHistory?: FocusDone[]; tier?: Tier };
type Profiles = { v: 1; people: Person[] };

const file = new Machine<StoredState<Profiles>>('people', STORED, { kind: 'unread' });
const read = () => (file.state.kind === 'ready' ? file.state.data : null);
let rev = 0;
const subs = new Set<() => void>();
const notify = () => { rev++; subs.forEach((f) => f()); };

export function loadProfiles(): Promise<Profiles> {
  const now = file.state;
  if (now.kind === 'ready') return Promise.resolve(now.data);
  if (now.kind === 'reading') return now.job;
  const job = openSafely<string, Profiles>({
    read: api.readData, write: api.writeData, file: 'profiles.json', backup: 'profiles-backup.json', damaged: (at) => `profiles-unreadable-${at}.json`,
  }, (text) => {
    const d = JSON.parse(text) as Profiles | null;
    if (d?.v !== 1 || !Array.isArray(d.people)) throw new Error(`players of another version (${String(d?.v)})`);
    return d;
  }, () => ({ v: 1, people: [] }), (d) => d.people.length > 0).then((data) => {
    file.to({ kind: 'ready', data });
    notify();
    return data;
  }, (e) => { file.to({ kind: 'unread' }); throw e; }); // asked again the next time someone needs them
  file.to({ kind: 'reading', job });
  return job;
}
async function save() { const data = read(); if (data) await api.writeData('profiles.json', JSON.stringify(data, null, 1)); notify(); }

export function useProfiles(): Person[] {
  useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => rev);
  if (file.state.kind === 'unread') loadProfiles().catch((e) => console.error('the players could not be read', e));
  return read()?.people ?? NOBODY;
}

const NOBODY: Person[] = [];
const newId = () => Math.random().toString(36).slice(2, 10);

/** Gives every account that recorded a match on this computer a person, if it has none yet. */
export async function adoptRecorders(ix: Index) {
  const d = await loadProfiles();
  const owned = new Set(d.people.flatMap((p) => p.accounts));
  const dir = nameDirectory([ix]);
  const count = new Map<string, { name: string; n: number }>();
  for (const m of ix.matches) {
    if (!m.fromThisPC || !m.rec) continue;
    const c = count.get(m.rec) ?? { name: dir.get(m.rec)?.name ?? `Account ${shortId(m.rec)}`, n: 0 };
    c.n++;
    count.set(m.rec, c);
  }
  let changed = false;
  // players made here automatically and never edited follow the account's name (not a match's privacy alias)
  for (const p of d.people) {
    if (!p.auto || p.accounts.length !== 1) continue;
    const want = dir.get(p.accounts[0])?.name ?? `Account ${shortId(p.accounts[0])}`;
    if (p.name !== want) { p.name = want; changed = true; }
  }
  for (const [acc, c] of [...count.entries()].sort((a, b) => b[1].n - a[1].n)) {
    if (owned.has(acc)) continue;
    d.people.push({ id: newId(), name: c.name, accounts: [acc], auto: true, me: !d.people.some((p) => p.me) });
    changed = true;
  }
  if (changed) await save();
}

export async function savePerson(p: Person) {
  const d = await loadProfiles();
  // an account belongs to one person only
  for (const q of d.people) if (q.id !== p.id) q.accounts = q.accounts.filter((a) => !p.accounts.includes(a));
  d.people = d.people.filter((q) => q.id === p.id || q.accounts.length);
  const i = d.people.findIndex((q) => q.id === p.id);
  if (p.me) for (const q of d.people) q.me = false;
  if (i >= 0) d.people[i] = { ...p, auto: false }; else d.people.push({ ...p, id: p.id || newId(), auto: false });
  await save();
}

export async function addPerson(name: string, accounts: string[]): Promise<Person> {
  const p: Person = { id: newId(), name, accounts };
  await savePerson(p);
  return p;
}

/** Moves every account of `from` into `into` and removes `from`. */
export async function mergePeople(into: string, from: string) {
  const d = await loadProfiles();
  const a = d.people.find((p) => p.id === into), b = d.people.find((p) => p.id === from);
  if (!a || !b || a === b) return;
  a.accounts = [...new Set([...a.accounts, ...b.accounts])];
  a.me = a.me || b.me;
  a.auto = false;
  d.people = d.people.filter((p) => p !== b);
  await save();
}

/** Takes one account out of a person (a merge by mistake, a shared computer) and makes it a player of its own, named
 * after the account. The person keeps their other accounts; a person's last account cannot be split out. */
export async function splitAccount(personId: string, account: string, name: string): Promise<Person | null> {
  const d = await loadProfiles();
  const p = d.people.find((x) => x.id === personId);
  if (!p || p.accounts.length < 2 || !p.accounts.includes(account)) return null;
  p.accounts = p.accounts.filter((a) => a !== account);
  p.auto = false;
  const q: Person = { id: newId(), name, accounts: [account], auto: true };
  d.people.push(q);
  await save();
  return q;
}

/** Sets a person's focus. The one it replaces goes into their history with its final numbers
 * (not when `keep` is false). Keeps `auto`, so
 * choosing a focus does not stop an automatic player from following its account's name. */
export async function setFocus(personId: string, focus: Focus | null, final: Record<string, MeasureValue> = {}, keep = true) {
  const d = await loadProfiles();
  const p = d.people.find((x) => x.id === personId);
  if (!p) return;
  if (p.focus && keep) p.focusHistory = [...(p.focusHistory ?? []), { ...p.focus, until: new Date().toISOString(), final }].slice(-20);
  if (focus) p.focus = focus; else delete p.focus;
  await save();
}

/** Sets a person's rank, roughly (undefined: not said). Keeps `auto`, like setFocus. */
export async function setTier(personId: string, tier?: Tier) {
  const p = (await loadProfiles()).people.find((x) => x.id === personId);
  if (!p) return;
  if (tier) p.tier = tier; else delete p.tier;
  await save();
}

export async function removePerson(id: string) {
  const d = await loadProfiles();
  d.people = d.people.filter((p) => p.id !== id);
  await save();
}

/** Accounts whose profile ID starts with `q`, or that used a name containing `q` in any match (an alias too). */
export function findAccounts(indexes: Index[], q: string): { account: string; name: string | null; matched: string[]; aliases: number; rounds: number; matches: number }[] {
  const s = q.trim().toLowerCase();
  if (s.length < 2) return [];
  return [...nameDirectory(indexes).values()]
    .map((a) => ({ a, matched: [...a.names.keys()].filter((n) => n.toLowerCase().includes(s)) }))
    .filter(({ a, matched }) => matched.length || a.account.toLowerCase().startsWith(s))
    .map(({ a, matched }) => ({ account: a.account, name: a.name, matched, aliases: a.aliases, rounds: a.rounds, matches: a.matches }))
    .sort((a, b) => b.rounds - a.rounds)
    .slice(0, 30);
}
