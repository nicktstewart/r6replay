// "Ask your AI": the player's numbers as one text to paste into ChatGPT, Claude or Gemini, with what each number means
// and how to read it, so that a chat that knows nothing of this app can talk about their habits (docs/STATS.md).
//
// Made for the smallest case, ChatGPT's free plan (2026-12: about 12 pages of input in a window of 27,000 tokens, three
// file uploads a day): one text under LIMIT characters, short enough to paste. No names or IDs of anyone, the player
// included. English whatever the app's language (it takes fewer tokens); the chat is asked to answer in the app's.
import { breakdown, fmt, METRICS, stat, type Row, type Selection } from './coach';
import { deathReview, REASONS, reviewable } from './deaths';
import { AREA, fmtMeasure, LIKELY, CLEAR, leadOf, type AreaResult, type Focus, type FocusDone, type Measure, type Progress, type Tier, TIERS } from './focus';
import { rating, recent } from './home';
import { matchResult } from './match';
import { mapLabel } from './stats';
import { playedAt } from '../i18n';

export const LIMIT = 20_000;
/** Fewer rounds than this on a map or operator say nothing. */
const MIN_ROUNDS = 6;

export type AiInput = {
  sel: Selection; areas: AreaResult[]; pros: Row[];
  tier?: Tier; focus?: Focus; progress?: Progress | null; history?: FocusDone[];
  /** what the matches are, in English: "ranked matches" */
  what: string; language: string;
};

const two = (n: number) => String(n).padStart(2, '0');
const day = (iso: string) => { const d = new Date(playedAt(iso)); return Number.isNaN(d.getTime()) ? '?' : `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const clock = (s: number) => `${Math.floor(s / 60)}:${two(Math.floor(s % 60))}`;
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const fill = (s: string, v: Record<string, string | number> = {}) => s.replace(/\{(\w+)\}/g, (all, k: string) => String(v[k] ?? all));
/** the first sentence: enough to know what a number is */
const short = (s: string) => /^.*?[.](?=\s|$)/.exec(s)?.[0] ?? s;
const table = (head: string[], rows: (string | number)[][]) => [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

function intro(x: AiInput): string {
  const ms = x.sel.matches, n = x.sel.subject.length, span = ms.length ? `${day(ms[ms.length - 1].time)} to ${day(ms[0].time)}` : '';
  const tier = TIERS.find(([k]) => k === x.tier)?.[1];
  return `# My Rainbow Six Siege habits

You are my Rainbow Six Siege coach. Below are my own numbers from ${ms.length} ${x.what} (${n} rounds, ${span})${tier ? `, my rank is ${tier}` : ''}. The free app R6 Replay read them from the game's replay files, so they are measured, not remembered.

Start with the two habits that cost me the most, each with its number, what it means in a round, and one thing to do in my next match. Then ask me what I want to look at. Answer in ${x.language}, in plain words.

How to read this:
- "Me" is me. "Lobby" is everyone else in the same matches, so about my level.${x.pros.length ? ' "Pros" is top professional play.' : ''}
- "Counts" is how many rounds, fights or occasions a number rests on. Under about 20 it can be luck: say so.
- "Verdict" already allows for luck: "behind" and "ahead" are real differences, "level" is not, "too few" means wait for more matches.
- Use only the numbers here. If something is not here (voice chat, plans, what I was thinking), ask me and do not guess.
- When one number has two explanations, say which match and round I should rewatch. I can open any round in the app.`;
}

function overall(x: AiInput): string {
  const { subject, lobby } = x.sel, rows = METRICS.map((m) => ({ m, me: stat(subject, m) })).filter(({ me }) => me.n >= 5)
    .map(({ m, me }) => [m.label, fmt(m, me.value), fmt(m, stat(lobby, m).value), ...(x.pros.length ? [fmt(m, stat(x.pros, m).value)] : []), short(m.hint)]);
  return `## The basics\n\nMy rating is ${rating(subject).toFixed(2)} (1.00 is average).\n\n${table(['Number', 'Me', 'Lobby', ...(x.pros.length ? ['Pros'] : []), 'What it is'], rows)}`;
}

type Meanings = 'all' | 'some' | 'none';
/** Seconds with a decimal: reaction times are under one. */
const value = (m: Measure, v: number) => (m.unit === 's' && Number.isFinite(v) && v < 10 ? `${v.toFixed(1)} s` : fmtMeasure(m, v));

function habits(x: AiInput, meanings: Meanings): string {
  const lead = x.focus && leadOf(x.focus)?.id;
  const parts = x.areas.flatMap((a) => {
    const rows = a.results.filter((r) => r.me.n > 0 && Number.isFinite(r.me.v)).map((r) => [
      r.m.label, value(r.m, r.me.v), value(r.m, r.lobby), ...(x.pros.length ? [value(r.m, r.pros)] : []), r.me.n,
      r.m.context ? 'style, not good or bad' : !r.enough ? 'too few' : r.good <= -LIKELY ? 'behind' : r.good >= CLEAR ? 'ahead' : 'level',
      ...(meanings === 'none' ? [] : [meanings === 'all' || (r.enough && (r.good <= -LIKELY || r.good >= CLEAR)) || r.m.id === lead ? `${short(r.m.plain)} ${r.m.context ? '' : `${r.m.better === 'high' ? 'Higher' : 'Lower'} is better.`}`.trim() : '']),
    ]);
    return rows.length ? [`### ${a.area.label}\n\n${table(['Habit', 'Me', 'Lobby', ...(x.pros.length ? ['Pros'] : []), 'Counts', 'Verdict', ...(meanings === 'none' ? [] : ['What it is'])], rows)}`] : [];
  });
  return `## My habits, by area\n\nThe areas are in the order the app would have me work on them.\n\n${parts.join('\n\n')}`;
}

function deaths(x: AiInput, max: number): string | null {
  if (!reviewable(x.sel.subject)) return null;
  const all = deathReview(x.sel.subject), by = new Map<string, { n: number; fix: string }>();
  if (!all.length) return null;
  for (const d of all) for (const r of d.reasons) { const e = by.get(r.id) ?? { n: 0, fix: r.fix }; e.n++; by.set(r.id, e); }
  const why = [...by].sort((a, b) => b[1].n - a[1].n).map(([id, e]) => [REASONS.find((r) => r.id === id)?.label ?? id, e.n, pct(e.n, all.length), e.fix]);
  // the latest ones that had a clear reason: they are the ones still remembered
  const recentOnes = all.filter((d) => d.reasons.length && d.score >= 2).sort((a, b) => b.row.m.time.localeCompare(a.row.m.time) || a.row.rf.n - b.row.rf.n).slice(0, max)
    .map(({ row, d, reasons }) => [`${day(row.m.time)} ${mapLabel(row.rf.map)}`, `R${row.rf.n} ${row.pf.dt === null ? '' : row.pf.dt < 0 ? 'prep' : clock(row.pf.dt)}`,
      `${row.pf.side === 'A' ? 'attack' : 'defence'}, ${row.pf.op}`, `${d.bw}, ${Math.round(d.dst)} m`, reasons.slice(0, 2).map((r) => fill(r.what, r.values)).join(' ')]);
  return `## How I die\n\n${all.length} deaths to an enemy. One death can have more than one reason.\n\n${table(['Reason', 'Deaths', 'Share', 'What to do instead'], why)}`
    + (recentOnes.length ? `\n\nRecent ones to rewatch (time is seconds into the action phase, as minutes:seconds):\n\n${table(['Match', 'Round', 'I was', 'Killed by', 'Why'], recentOnes)}` : '');
}

function where(x: AiInput): string {
  const of = (title: string, keyOf: (r: Row) => string, max: number) => {
    const rows = breakdown(x.sel.subject, keyOf).filter((b) => b.key && b.rounds >= MIN_ROUNDS).slice(0, max)
      .map((b) => [b.key, b.rounds, pct(b.won, b.rounds), `${b.k}–${b.d}`, pct(b.kost, b.rounds), `${b.ek}–${b.ed}`]);
    return rows.length ? `${table([title, 'Rounds', 'Won', 'Kills–deaths', 'KOST', 'Opening kills–deaths'], rows)}` : '';
  };
  return ['## Where and with whom I play', of('Side', (r) => (r.pf.side === 'A' ? 'Attack' : 'Defence'), 2), of('Map', (r) => mapLabel(r.rf.map), 12),
    of('Operator', (r) => `${r.pf.op} (${r.pf.side === 'A' ? 'attack' : 'defence'})`, 16),
    of('Party', (r) => ({ solo: 'Solo queue', duo: 'Duo', stack: 'Stack of 3 to 5', pro: 'Pro' })[r.party], 3)].filter(Boolean).join('\n\n');
}

function matches(x: AiInput, max: number): string {
  const rows = recent(x.sel.subject, x.sel.matches, max).filter((r) => r.acc).map(({ m, acc, k, d, rating: v }) => {
    const r = matchResult(m, acc);
    return [day(m.time), mapLabel(m.map), `${r.us}–${r.them} ${r.result}`, `${k}–${d}`, v.toFixed(2)];
  });
  return `## My last ${rows.length} matches, newest first\n\n${table(['Day', 'Map', 'Score', 'Kills–deaths', 'Rating'], rows)}`;
}

function focusPart(x: AiInput): string | null {
  const out: string[] = [], lead = x.focus && leadOf(x.focus), p = x.progress;
  if (x.focus && lead) {
    const base = x.focus.baseline[lead.id], c = p?.changes[0];
    const how = { better: 'clearly better', worse: 'clearly worse', same: 'no clear change', early: 'too early to tell' }[p?.verdict ?? 'early'];
    out.push(`I am working on **${AREA.get(x.focus.area)?.label}** since ${x.focus.since.slice(0, 10)}. "${lead.label}" was ${fmtMeasure(lead, base?.v ?? NaN)} before${c?.now.n ? ` and is ${fmtMeasure(lead, c.now.v)} in the ${p!.matches} matches since` : ''}: ${how}.`);
  }
  for (const h of (x.history ?? []).slice(-4).reverse()) {
    const m = leadOf(h);
    if (m && Number.isFinite(h.baseline[m.id]?.v) && Number.isFinite(h.final[m.id]?.v)) out.push(`Earlier (${h.since.slice(0, 10)} to ${h.until.slice(0, 10)}): ${AREA.get(h.area)?.label}, "${m.label}" from ${fmtMeasure(m, h.baseline[m.id]?.v ?? NaN)} to ${fmtMeasure(m, h.final[m.id]?.v ?? NaN)}.`);
  }
  return out.length ? `## What I am working on\n\n${out.join('\n')}` : null;
}

/** The whole text. Shortened from the least useful end until it is under LIMIT: older matches and deaths first, then what
 * the habits mean, where the player is level with the lobby. */
export function aiText(x: AiInput): string {
  let text = '';
  for (const [nMatches, nDeaths, meanings] of [[20, 14, 'all'], [12, 8, 'all'], [20, 14, 'some'], [12, 8, 'some'], [6, 4, 'none']] as const) {
    text = [intro(x), focusPart(x), habits(x, meanings), deaths(x, nDeaths), overall(x), where(x), matches(x, nMatches)].filter(Boolean).join('\n\n') + '\n';
    if (text.length <= LIMIT) break;
  }
  return text;
}
