// Which camera or drone each player looks through, for rounds whose export does not say (r6-dissect's `views`). Exports
// made before 0.4.1 either have none, or miss the drones the attackers are already on when the recording starts; most of
// their recordings are gone from the game's folder, so they cannot be read again. A drone that moves is being driven, and
// its owner is who drives it. Graded on 133 rounds with the full record, a check every second: in the preparation phase
// the owner's last moving drone is right 95 % of the time; in the action phase, while the player is on a drone or camera
// and one of their drones moves, 97 %. With no drone moving it is right only 59 %: nothing is said then.
import type { Gadget, Raw, View } from './model';

/** Entities the opening snapshot holds were sometimes given a late time, the same for all of them: the ticks this shows
 * at, from drones that drove around before they were "placed". */
export function wrongTicks(round: Raw): Set<number> {
  return new Set((round.entities ?? []).filter((e: Raw) => /drone/iu.test(e.type ?? '') && e.placed && e.samples?.length && e.placed.time > e.samples[0].time + 1).map((e: Raw) => e.placed.tick as number));
}

type Who = { name: string; attack: boolean; views: View[]; observing: { t0: number; t1: number }[]; deathTime: number | null };

/** The stretches to add for one player. `complete`: the export has the opening views too. */
export function inferViews(p: Who, gadgets: Gadget[], tMin: number, tMax: number, complete: boolean): View[] {
  if (complete || !p.attack) return [];
  const own = gadgets.filter((g) => g.type.toLowerCase().includes('drone') && g.drone && g.owner === p.name);
  if (!own.length) return [];
  const known = p.views.length > 0, out: View[] = [];
  const add = (g: Gadget, t0: number, t1: number) => {
    const last = out[out.length - 1];
    if (last && last.gadget === g && t0 - last.t1 < 0.01) { last.t1 = t1; return; }
    if (t1 > t0) out.push({ t0, t1, tool: g.entity ?? '', pos: null, gadget: g, rest: null, guess: false, look: [], inferred: true });
  };
  /** Walks a stretch in steps: the drone that moved last, from the first move on (or from the start when `parked`). */
  const walk = (t0: number, t1: number, parked: boolean) => {
    const STEP = 0.25;
    const at = own.map(() => 0);
    let on: Gadget | null = null, moved = -Infinity;
    for (let t = t0; t < t1; t += STEP) {
      own.forEach((g, i) => {
        const s = g.samples ?? [];
        while (at[i] < s.length && s[at[i]].t <= t + STEP) { const m = s[at[i]++].t; if (m >= t0 - 0.5 && m >= moved && t + STEP >= g.start) { moved = m; on = g; } }
      });
      let g: Gadget | null = on;
      if (g && t > (g as Gadget).end + 1) { on = g = null; moved = -Infinity; } // it is gone: until another one moves
      if (!g && parked) g = own.filter((x) => t >= x.start && t <= x.end).sort((a, b) => a.start - b.start)[0] ?? null;
      if (g) add(g, t, Math.min(t + STEP, t1));
    }
  };
  // the preparation phase, up to the first stretch the export knows
  const first = p.views.reduce((a, v) => Math.min(a, v.t0), Infinity);
  if (Number.isFinite(tMin)) walk(tMin, Math.min(0, first), true);
  if (!known) for (const o of p.observing) walk(Math.max(0, o.t0), Math.min(o.t1, p.deathTime ?? Infinity, tMax), false);
  return out;
}
