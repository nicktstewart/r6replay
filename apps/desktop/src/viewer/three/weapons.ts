// What each player has in their hands, from the replay's weapon records (r6-dissect's `weapons`: each weapon's draws,
// shots, reloads and when it is put away) and what they do with gadgets (`actions`). Rounds stored before those records
// existed show the primary, or whatever was last fired.
import { nm, type Player, type Raw, type RoundState } from '../model';
import { zoomOf } from './zoom';

/** The kinds of weapon that look different on a figure (guns.ts). `launcher`: an operator's own (Ash's, Zofia's). */
export const GUNS = ['rifle', 'smg', 'lmg', 'shotgun', 'marksman', 'pistol', 'launcher', 'hammer'] as const;
export type Gun = typeof GUNS[number];

const NAMES: Partial<Record<Gun, string>> = {
  smg: '9mm C1|9x19VSN|AUG A3|Bearing 9|FMG-9|K1A|M12|MBZ-19|MP5|MP5K|MP5SD|MP7|MPX|Mx4 Storm|P10 RONI|P90|PDW9|SMG-11|SMG-12|SPSMG9|Scorpion EVO 3 A1|T-5 SMG|UMP45|UZK50Gi|Vector .45 ACP',
  lmg: '6P41|ALDA 5.56|DP27|G8A1|LMG-E|M249|M249 SAW|T-95 LSW',
  shotgun: 'ACS12|BOSG.12.2|FO-12|Glaive-12|ITA12L|ITA12S|M1014|M590A1|M870|SASG-12|SG-CQB|SIX12|SIX12 SD|SPAS-12|SPAS-15|Super 90|Super Shorty|SuperNova|TCSG12',
  marksman: '417|AR-15.50|CAMRS|CSRX 300|Mk 14 EBR|OTs-03|PMR90A2|SR-25',
};
const KIND = new Map<string, Gun>(Object.entries(NAMES).flatMap(([k, l]) => l!.split('|').map((n): [string, Gun] => [n, k as Gun])));
/** Rifles are the primaries not named above, and pistols the secondaries. */
export const gunOf = (name: string, slot: 'primary' | 'secondary'): Gun => KIND.get(name) ?? (slot === 'primary' ? 'rifle' : name === 'Mk17 CQB' ? 'rifle' : 'pistol');

/** From time t on: the gun in hand. `drawn`: it was drawn then, so the hands are moving. `zoom`: its sight's (zoom.ts). */
type Change = { t: number; gun: Gun; drawn: boolean; zoom: number };
export type Arms = { primary: Gun | null; secondary: Gun | null; changes: Change[] };

/** A player's guns and when each came to hand. */
export function armsOf(S: RoundState, p: Player): Arms {
  const load = (k: string): string => p.loadout?.[k]?.name || '';
  const primary = load('primary') && !/shield/iu.test(load('primary')) ? gunOf(load('primary'), 'primary') : null;
  const secondary = load('secondary') ? gunOf(load('secondary'), 'secondary') : null;
  const mine: Raw[] = (S.round.weapons || []).filter((w: Raw) => nm(w.username ?? '') === p.name);
  const seen = (w: Raw, state: string): number => (w.states || []).find((s: Raw) => s.state === state && Number.isFinite(s.time))?.time ?? Infinity;
  // weapons the parser has no slot for: those never fired, and operators' own launchers and tools
  const slots = new Map<Raw, string>(mine.filter((w) => w.slot).map((w) => [w, w.slot]));
  const free = (['primary', 'secondary'] as const).filter((k) => (k === 'primary' ? primary : secondary) && ![...slots.values()].includes(k));
  const loose = mine.filter((w) => !w.slot).sort((a, b) => seen(a, 'puttingAway') - seen(b, 'puttingAway')); // (the primary goes first)
  for (const w of loose) if (free.length && (!w.shots || w.class !== 2)) slots.set(w, free.shift()!); // class 2: launchers
  const kind = (w: Raw): Gun => {
    const slot = slots.get(w);
    if (slot === 'primary' || slot === 'secondary') return w.weaponName ? gunOf(w.weaponName, slot) : (slot === 'primary' ? primary : secondary)!;
    return p.op === 'Sledge' ? 'hammer' : p.op === 'Buck' || p.op === 'Kali' ? primary ?? 'rifle' : 'launcher'; // theirs hang under the rifle
  };
  const changes: Change[] = [];
  for (const w of mine) {
    const gun = kind(w), zoom = zoomOf(w, String(S.round.gameVersion ?? '')), states: Raw[] = (w.states || []).filter((s: Raw) => Number.isFinite(s.time));
    // players start a round, and each life of a deathmatch, with their primary in hand
    if (states.length && slots.get(w) === 'primary') changes.push({ t: states[0].time - 0.01, gun, zoom, drawn: false });
    for (const s of states) if (s.state === 'drawing' || s.state === 'firing' || s.state === 'reloading') changes.push({ t: s.time, gun, zoom, drawn: s.state === 'drawing' });
  }
  if (!mine.length) for (const q of S.shots) if (q.player === p.name) changes.push({ t: q.t, gun: q.weapon === load('secondary') ? secondary ?? 'pistol' : primary ?? 'pistol', zoom: 1, drawn: false });
  changes.sort((a, b) => a.t - b.t);
  return { primary, secondary, changes: changes.filter((c, i) => c.drawn || i === 0 || changes[i - 1].gun !== c.gun || changes[i - 1].zoom !== c.zoom) };
}

/** The gun in hand at time t, its sight's zoom, and how long ago it was drawn (Infinity: not lately). */
export function gunAt(a: Arms, t: number): { gun: Gun | null; since: number; zoom: number } {
  let lo = 0, hi = a.changes.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a.changes[m].t <= t) lo = m + 1; else hi = m; }
  const c = a.changes[lo - 1];
  return c ? { gun: c.gun, zoom: c.zoom, since: c.drawn ? t - c.t : Infinity } : { gun: a.primary ?? a.secondary, zoom: 1, since: Infinity };
}
