// The focus when the player has not chosen one (docs/COACHING.md "The focus loop"): the app picks the area that costs them
// most and, once that has improved or stood still long enough, the next. A chosen focus is only ever changed by the player.
import { useEffect } from 'react';
import { t } from '../i18n';
import { focusMove, type FocusKind } from '../states';
import { DEFAULT_FILTER, proRows, select, type Selection } from './coach';
import { baselineOf, evaluate, fmtMatch, fmtMeasure, cueOf, leadOf, progress, type AreaResult, type Focus, type Progress } from './focus';
import type { Index } from './library';
import { setFocus, type Person } from './profiles';
import { rawAim } from './steady';

/** What the focus is judged on: the player's ranked matches, or every match while they have none. */
export function focusRows(mine: Index | null | undefined, tier1: Index | null | undefined, person: Person | undefined): Selection | null {
  if (!mine || !person) return null;
  const accounts = new Set(person.accounts), all = { ...DEFAULT_FILTER, spaces: ['mine' as const] };
  const ranked = select({ mine, tier1 }, accounts, { ...all, types: ['ranked', 'soloduo'] });
  return ranked.matches.length ? ranked : select({ mine, tier1 }, accounts, all);
}

export const kindOf = (f: Focus | undefined): FocusKind => (!f ? 'none' : f.auto ? 'auto' : 'chosen');

/** The areas behind the lobby besides the focus, clearest first: also worth working on, if less surely. */
export const alsoBehind = (areas: AreaResult[], focus?: string) =>
  areas.filter((a) => a.area.id !== focus && a.worst && a.worst.good <= -0.75).sort((a, b) => b.score - a.score).slice(0, 3);

export const focusOn = (a: AreaResult, rows: Selection, auto?: boolean): Focus =>
  ({ area: a.area.id, lead: a.worst?.m.id, since: new Date().toISOString(), baseline: baselineOf(a.area, rows.subject), ...(auto ? { auto } : {}) });
export const finalOf = (p: Progress | null) => (p ? Object.fromEntries(p.changes.map((c) => [c.m.id, c.now])) : {});

/** The area to put in place of the player's focus now, or null to leave it. */
export function nextFocus(person: Person, areas: AreaResult[], p: Progress | null): AreaResult | null {
  const f = person.focus, behind = areas.filter((a) => a.tag === 'recommended');
  // picked for raw aim by a version before 0.6.1: pick again, whatever comes first now
  if (f?.auto && (rawAim(f.lead) || f.lead === 'firstBullet')) return behind[0] ?? alsoBehind(areas)[0] ?? null;
  const move = focusMove(kindOf(f), {
    matches: p?.matches ?? 0, improved: p?.verdict === 'better',
    behind: behind.length > 0, still: behind.some((a) => a.area.id === f?.area), other: behind.some((a) => a.area.id !== f?.area),
  });
  return move === 'keep' ? null : behind.find((a) => a.area.id !== f?.area) ?? null;
}

/** Keeps the player's focus picked. `ready`: the library is not being filled, so the numbers will not move under it. */
export function useAutoFocus(mine: Index | null | undefined, tier1: Index | null | undefined, person: Person | undefined, rev: number, ready: boolean) {
  useEffect(() => {
    if (!ready || !person || person.focus && !person.focus.auto) return;
    // after the screen has drawn: the first look at every area takes a moment
    const id = setTimeout(() => {
      const rows = focusRows(mine, tier1, person);
      if (!rows?.subject.length) return;
      const p = person.focus ? progress(person.focus, rows.subject, rows.lobby) : null;
      const a = nextFocus(person, evaluate(rows.subject, rows.lobby, proRows(tier1), person.tier), p);
      // one no match was played with leaves no trace in the history
      if (a) void setFocus(person.id, focusOn(a, rows, true), finalOf(p), !!p?.matches);
    }, 400);
    return () => clearTimeout(id);
  }, [mine, tier1, person, rev, ready]);
}

/** The focus in one match, in a line: its number there against before, and what to hold on to next. Null: no focus. */
export function focusLine(f: Focus | undefined, match: Selection['subject']): { label: string; value: string | null; before: string; cue: string } | null {
  const m = f && leadOf(f);
  if (!f || !m) return null;
  const v = m.of(match);
  return { label: t(m.label), value: v.n ? fmtMatch(m, v) : null, before: fmtMeasure(m, f.baseline[m.id]?.v ?? NaN), cue: t(cueOf(f)) };
}
