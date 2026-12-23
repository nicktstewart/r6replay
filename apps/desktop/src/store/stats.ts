// Stats export: the matches' numbers as tables for Excel, Google Sheets and other tools (docs/STATS.md).
//
// Four tables, each a stable list of columns: Core and Advanced have one row per player per match, Rounds and
// Rounds advanced one row per player per round. Core holds the stats SiegeGG shows (its player stats table);
// everything else is Advanced, and the two never share a sheet. Every ratio sits next to the counts it is made of,
// so totals over many matches (or many exports stacked together) are recomputed from sums, never by averaging ratios.
// Column names are English snake_case in every language, so exports from any copy of the app stack and pivot.
import { TYPE_LABEL, typeGroup, type Row } from './coach';
import type { PlayerFacts, RoundFacts } from './facts';
import { PLANT_FACTS, TRADE_S } from './facts';
import { rating } from './home';
import type { MatchEntry, Space } from './library';
import { matchResult } from './match';
import { playedAt } from '../i18n';
import { mapName } from '../mapNames';

/** Bump when a column is added, removed, renamed or redefined (written to the About sheet). */
export const STATS_VERSION = 2;

export type Fmt = 'int' | 'dec' | 'pct' | 'sec' | 'text' | 'date';
export type Value = number | string | null;
export type Group = 'id' | 'core' | 'advanced';
export type Column<T> = {
  key: string; fmt: Fmt; group: Group;
  /** what it means (English; the About sheet translates it) */
  desc: string;
  /** the SiegeGG column it stands for (core stats) */
  siegegg?: string;
  get: (x: T) => Value;
};
export type Table = { name: string; file: string; columns: Column<never>[]; rows: Value[][] };

// ------------------------------------------------------------------ helpers

/** Milliseconds since 1970 → the Excel serial of the same wall time in Japan (JST, UTC+9, no daylight saving). */
const JST_MS = 9 * 3600e3;
export const jstSerial = (ms: number) => (Math.round(ms / 1000) * 1000 + JST_MS) / 86400e3 + 25569;
/** "2026-12-20 21:30" in JST */
export function jstText(ms: number): string {
  const d = new Date(ms + JST_MS), p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}
export const mapLabel = mapName;

const b = (x: boolean) => (x ? 1 : 0);
const div = (x: number, y: number): number | null => (y ? x / y : null);

/** One player over some rounds of one match (all of them, or one). */
export type Agg = { pfs: PlayerFacts[]; fs: RoundFacts[] };
const sum = (a: Agg, f: (p: PlayerFacts, r: RoundFacts) => number) => a.pfs.reduce((s, p, i) => s + f(p, a.fs[i]), 0);
const duels = (a: Agg, f: (d: NonNullable<PlayerFacts['du']>[number]) => boolean | number) =>
  sum(a, (p) => (p.du ?? []).reduce((s, d) => s + +f(d), 0));
/** the player's kill answered by the enemy killing them within TRADE_S (as the rating counts it) */
const killedBack = (p: PlayerFacts) => p.d === 1 && p.fk !== null && p.dt !== null && p.dt - p.fk <= TRADE_S;
const ops = (a: Agg, side: 'A' | 'D') => [...new Set(a.pfs.filter((p) => p.side === side).map((p) => p.op).filter(Boolean))].join(', ');
const clutch = (v: number) => (a: Agg) => sum(a, (p) => b(v === 5 ? p.cv >= 5 : p.cv === v));
const clutchW = (v: number) => (a: Agg) => sum(a, (p) => b(p.cw && (v === 5 ? p.cv >= 5 : p.cv === v)));

const matchRating = (a: Agg): number | null => { const r = rating(a.pfs.map((pf) => ({ pf }) as Row)); return Number.isFinite(r) ? r : null; };

type Stat = Column<Agg> & {
  /** a ratio or other non-additive value: on the match sheets only */
  ratio?: boolean;
  /** only meaningful over a whole match */
  matchOnly?: boolean;
};

const C = (key: string, desc: string, get: Stat['get'], o: Partial<Stat> = {}): Stat => ({ key, desc, get, fmt: 'int', group: 'core', ...o });
const A = (key: string, desc: string, get: Stat['get'], o: Partial<Stat> = {}): Stat => ({ key, desc, get, fmt: 'int', group: 'advanced', ...o });

// ------------------------------------------------------------------ core: the stats SiegeGG shows

export const CORE: Stat[] = [
  C('maps', '1 for each match: sums to the number of matches (maps) played.', () => 1, { siegegg: 'Maps', matchOnly: true }),
  C('rounds', 'Rounds played.', (a) => a.pfs.length),
  C('atk_rounds', 'Rounds played on attack.', (a) => sum(a, (p) => b(p.side === 'A'))),
  C('def_rounds', 'Rounds played on defence.', (a) => sum(a, (p) => b(p.side === 'D'))),
  C('rounds_won', 'Rounds the player’s team won.', (a) => sum(a, (p) => b(p.won)), { siegegg: 'Round win rate (team pages)' }),
  C('atk_rounds_won', 'Attack rounds the team won.', (a) => sum(a, (p) => b(p.won && p.side === 'A')), { siegegg: 'Attack win rate (team pages)' }),
  C('def_rounds_won', 'Defence rounds the team won.', (a) => sum(a, (p) => b(p.won && p.side === 'D')), { siegegg: 'Defense win rate (team pages)' }),
  C('rating', 'r6replay’s own rating over the match (about 1.00 is average): kills, survival, KOST, untraded opening duels, objective, multi-kills, clutches and trades. Not SiegeGG’s formula. To combine matches, use rating_x_rounds.',
    matchRating, { siegegg: 'Rating (a different formula)', fmt: 'dec', ratio: true }),
  C('rating_x_rounds', 'rating × rounds: add these up and divide by the rounds to combine ratings over matches (in a pivot table too).',
    (a) => { const r = matchRating(a); return r === null ? null : r * a.pfs.length; }, { siegegg: 'Rating (a different formula)', fmt: 'dec', matchOnly: true }),
  C('kills', 'Kills of enemies.', (a) => sum(a, (p) => p.k), { siegegg: 'KD (+/-)' }),
  C('deaths', 'Deaths (a downed player who was revived did not die).', (a) => sum(a, (p) => p.d), { siegegg: 'KD (+/-)' }),
  C('kd_diff', 'kills − deaths.', (a) => sum(a, (p) => p.k - p.d), { siegegg: 'KD (+/-)' }),
  C('kd', 'kills ÷ deaths (empty with no deaths).', (a) => div(sum(a, (p) => p.k), sum(a, (p) => p.d)), { siegegg: 'KD (+/-)', fmt: 'dec', ratio: true }),
  C('opening_kills', 'Rounds in which the player made the round’s first kill.', (a) => sum(a, (p) => b(p.ek)), { siegegg: 'Entry (+/-)' }),
  C('opening_deaths', 'Rounds in which the player was the round’s first death.', (a) => sum(a, (p) => b(p.ed)), { siegegg: 'Entry (+/-)' }),
  C('entry_diff', 'opening_kills − opening_deaths.', (a) => sum(a, (p) => b(p.ek) - b(p.ed)), { siegegg: 'Entry (+/-)' }),
  C('kost_rounds', 'Rounds with a kill, an assist, survival, a trade of the player’s death, or a plant (as the app’s scoreboard counts KOST).', (a) => sum(a, (p) => b(p.kost)), { siegegg: 'KOST' }),
  C('kost', 'kost_rounds ÷ rounds.', (a) => div(sum(a, (p) => b(p.kost)), a.pfs.length), { siegegg: 'KOST', fmt: 'pct', ratio: true }),
  C('kpr', 'kills ÷ rounds.', (a) => div(sum(a, (p) => p.k), a.pfs.length), { siegegg: 'KPR', fmt: 'dec', ratio: true }),
  C('survived_rounds', 'Rounds the player was alive at the end.', (a) => sum(a, (p) => 1 - p.d), { siegegg: 'SRV' }),
  C('srv', 'survived_rounds ÷ rounds.', (a) => div(sum(a, (p) => 1 - p.d), a.pfs.length), { siegegg: 'SRV', fmt: 'pct', ratio: true }),
  C('clutches_won', 'Rounds won after the player became the team’s last one alive with enemies alive (1vX).', (a) => sum(a, (p) => b(p.cw)), { siegegg: '1vX' }),
  C('plants', 'Defuser plants completed.', (a) => sum(a, (p) => b(p.pl)), { siegegg: 'Plants' }),
  C('disables', 'Defuser disables completed.', (a) => sum(a, (p) => b(p.df)), { siegegg: 'Disable' }),
  C('headshots', 'Kills with a headshot.', (a) => sum(a, (p) => p.hs), { siegegg: 'HS%' }),
  C('hs_pct', 'headshots ÷ kills (empty with no kills).', (a) => div(sum(a, (p) => p.hs), sum(a, (p) => p.k)), { siegegg: 'HS%', fmt: 'pct', ratio: true }),
  C('atk_operators', 'Operators played on attack.', (a) => ops(a, 'A'), { siegegg: 'Atk', fmt: 'text', matchOnly: true }),
  C('def_operators', 'Operators played on defence.', (a) => ops(a, 'D'), { siegegg: 'Def', fmt: 'text', matchOnly: true }),
];

// ------------------------------------------------------------------ advanced: everything else

export const ADVANCED: Stat[] = [
  A('rounds', 'Rounds played (the same as on Core, repeated so this sheet adds up on its own).', (a) => a.pfs.length),
  A('assists', 'Assists.', (a) => sum(a, (p) => p.a)),
  A('team_kills', 'Kills of teammates.', (a) => sum(a, (p) => p.tk)),
  A('kost_strict_rounds', 'Rounds with a kill, an objective (plant or disable), survival or a trade of the player’s death: KOST without assists.', (a) => sum(a, (p) => b(p.k > 0 || p.d === 0 || p.tr || p.pl || p.df))),
  A('kost_strict', 'kost_strict_rounds ÷ rounds.', (a) => div(sum(a, (p) => b(p.k > 0 || p.d === 0 || p.tr || p.pl || p.df)), a.pfs.length), { fmt: 'pct', ratio: true }),
  A('traded_deaths', `Deaths a teammate traded (killed the killer within ${TRADE_S} s).`, (a) => sum(a, (p) => b(p.tr))),
  A('traded_death_pct', 'traded_deaths ÷ deaths.', (a) => div(sum(a, (p) => b(p.tr)), sum(a, (p) => p.d)), { fmt: 'pct', ratio: true }),
  A('trade_kills', `Kills of an enemy who had killed a teammate within ${TRADE_S} s.`, (a) => sum(a, (p) => p.tw)),
  A('untraded_opening_deaths', 'Rounds the player was the first death and was not traded.', (a) => sum(a, (p) => b(p.ed && !p.tr))),
  A('opening_kills_killed_back', `Opening kills after which the player died within ${TRADE_S} s.`, (a) => sum(a, (p) => b(p.ek && killedBack(p)))),
  A('rounds_2k', 'Rounds with exactly 2 kills.', (a) => sum(a, (p) => b(p.k === 2))),
  A('rounds_3k', 'Rounds with exactly 3 kills.', (a) => sum(a, (p) => b(p.k === 3))),
  A('rounds_4k', 'Rounds with exactly 4 kills.', (a) => sum(a, (p) => b(p.k === 4))),
  A('rounds_5k', 'Rounds with 5 kills or more (aces).', (a) => sum(a, (p) => b(p.k >= 5))),
  A('clutch_attempts', 'Rounds the player became the team’s last one alive with enemies alive.', (a) => sum(a, (p) => b(p.cv > 0))),
  A('clutch_win_pct', 'clutches_won ÷ clutch_attempts.', (a) => div(sum(a, (p) => b(p.cw)), sum(a, (p) => b(p.cv > 0))), { fmt: 'pct', ratio: true }),
  A('clutch_1v1_attempts', 'Clutches against 1 enemy.', clutch(1)),
  A('clutch_1v1_wins', 'Of those, won.', clutchW(1)),
  A('clutch_1v2_attempts', 'Clutches against 2 enemies.', clutch(2)),
  A('clutch_1v2_wins', 'Of those, won.', clutchW(2)),
  A('clutch_1v3_attempts', 'Clutches against 3 enemies.', clutch(3)),
  A('clutch_1v3_wins', 'Of those, won.', clutchW(3)),
  A('clutch_1v4_attempts', 'Clutches against 4 enemies.', clutch(4)),
  A('clutch_1v4_wins', 'Of those, won.', clutchW(4)),
  A('clutch_1v5_attempts', 'Clutches against 5 enemies or more.', clutch(5)),
  A('clutch_1v5_wins', 'Of those, won.', clutchW(5)),
  A('clutch_quick_deaths', 'Deaths within 10 s of becoming the team’s last one alive.', (a) => sum(a, (p) => b(p.cvDie))),
  A('advantage_rounds', 'Rounds the player was alive while the team was 2 or more players up and the enemy had 2 or fewer alive.', (a) => sum(a, (p) => b(p.advR))),
  A('advantage_deaths', 'Of those, rounds the player died in that state.', (a) => sum(a, (p) => b(p.adv))),
  A('early_deaths', 'Deaths in the first 25 s of the action phase.', (a) => sum(a, (p) => b(p.early))),
  A('late_kills', 'Kills in the last 45 s of the round or after the plant.', (a) => sum(a, (p) => p.lateK)),
  A('post_plant_deaths', 'Attack rounds the player died after the plant, before any disable began.', (a) => sum(a, (p) => b(p.ppd))),
  A('repeek_deaths', 'Deaths within 10 s of an own kill, within 2 m of where that kill was made.', (a) => sum(a, (p) => b(p.repeek))),
  A('isolated_deaths', 'Deaths with no living teammate within 15 m.', (a) => sum(a, (p) => b(p.iso !== null && (p.iso < 0 || p.iso > 15)))),
  A('teammate_deaths_nearby', 'Teammates killed within 15 m of the player while the player was alive.', (a) => sum(a, (p) => p.nearMD)),
  A('nearby_trade_attempts', 'Of those, the ones whose killer the player fought within 5 s (went for the trade).', (a) => sum(a, (p) => p.nearTry ?? 0)),
  A('nearby_trades', 'Of those, the ones the player traded.', (a) => sum(a, (p) => p.nearTr)),
  A('downs', 'Times downed.', (a) => sum(a, (p) => p.dn)),
  A('revives', 'Revives given.', (a) => sum(a, (p) => p.rv)),
  A('damage_taken', 'Damage taken.', (a) => sum(a, (p) => p.dmg)),
  A('kill_distance_m', 'Metres to the victim, summed over kills.', (a) => sum(a, (p) => p.dist * p.k)),
  A('avg_kill_distance_m', 'kill_distance_m ÷ kills.', (a) => div(sum(a, (p) => p.dist * p.k), sum(a, (p) => p.k)), { fmt: 'sec', ratio: true }),
  A('info_rounds', 'Rounds the player launched a drone or watched a drone or camera in the action phase before their first fight.', (a) => sum(a, (p) => b(p.info))),
  A('contact_rounds', 'Rounds the player took part in a fight (a kill, a death or damage taken in the action phase).', (a) => sum(a, (p) => b(p.contact))),
  A('drones', 'Drones launched.', (a) => sum(a, (p) => p.dr)),
  A('gadgets', 'Gadgets thrown or deployed.', (a) => sum(a, (p) => p.gu)),
  A('reinforcements', 'Walls and hatches reinforced.', (a) => sum(a, (p) => p.rf)),
  A('observe_s', 'Seconds on cameras or a drone in the action phase.', (a) => sum(a, (p) => p.obs)),
  A('observe_prep_s', 'Seconds on cameras or a drone in the preparation phase.', (a) => sum(a, (p) => p.obsPrep)),
  A('alive_s', 'Seconds alive in the action phase.', (a) => sum(a, (p, r) => Math.max(0, p.dt ?? r.len))),
  A('moved_m', 'Metres moved in the action phase.', (a) => sum(a, (p) => p.mv)),
  A('shots', 'Shots fired.', (a) => sum(a, (p) => p.sh)),
  A('reloads', 'Reloads.', (a) => sum(a, (p) => p.rl)),
  A('reloads_half_mag', 'Reloads begun with half the magazine or more left.', (a) => sum(a, (p) => p.rlHalf)),
  A('deaths_reloading', 'Deaths while reloading.', (a) => sum(a, (p) => b(p.dRl))),
  A('duel_rounds', 'Rounds with duel data (rounds parsed before duels were added have none; the duel columns count only these).', (a) => sum(a, (p) => b(Array.isArray(p.du)))),
  A('duels', 'Duels: one-on-one fights with an enemy, from the first shot or hit to a kill or the end.', (a) => duels(a, () => 1)),
  A('duels_won', 'Duels the player won (killed the enemy).', (a) => duels(a, (d) => d.r === 'w')),
  A('duels_lost', 'Duels the player lost (was killed by the enemy).', (a) => duels(a, (d) => d.r === 'l')),
  A('duels_traded', 'Duels a third player ended, or both killed each other.', (a) => duels(a, (d) => d.r === 't')),
  A('duel_win_pct', 'duels_won ÷ (duels_won + duels_lost).', (a) => div(duels(a, (d) => d.r === 'w'), duels(a, (d) => d.r === 'w' || d.r === 'l')), { fmt: 'pct', ratio: true }),
  A('duels_shot_first', 'Duels in which the player shot first. The player who recorded the match reads 3 to 8 points high.', (a) => duels(a, (d) => d.sf)),
  A('duels_hit_first', 'Duels in which the player hit first.', (a) => duels(a, (d) => d.hf)),
  A('duels_first_shot_on_body', 'Duels in which the player’s first shot was in line with the enemy’s body (within 25 cm).', (a) => duels(a, (d) => !!d.fo && d.fo[0] <= 0.25)),
  A('duel_headshot_wins', 'Duels won by a headshot kill.', (a) => duels(a, (d) => d.hs)),
  A('duel_shots', 'Rounds fired at the enemy in duels. The player who recorded the match reads about half a round a duel high.', (a) => duels(a, (d) => d.sh)),
  A('duel_hits', 'Hits on the enemy in duels.', (a) => duels(a, (d) => d.h)),
  A('duel_accuracy', 'duel_hits ÷ duel_shots.', (a) => div(duels(a, (d) => d.h), duels(a, (d) => d.sh)), { fmt: 'pct', ratio: true }),
  A('duel_damage', 'Damage dealt to enemies in duels.', (a) => duels(a, (d) => d.dmg)),
];

// ------------------------------------------------------------------ who and where: the first columns of every table

/** One player in one match. */
export type Who = {
  m: MatchEntry; space: Space; p: string; u: string; t: number; own: boolean;
  result: string; us: number; them: number;
};
type RoundWho = Who & { f: RoundFacts; pf: PlayerFacts };

const I = <T,>(key: string, desc: string, get: (x: T) => Value, fmt: Fmt = 'text'): Column<T> => ({ key, desc, get, fmt, group: 'id' });

export const ID: Column<Who>[] = [
  I('played_at_jst', 'When the match began, in Japan time (JST).', (w) => { const ms = playedAt(w.m.time); return Number.isNaN(ms) ? null : ms; }, 'date'),
  I('map', 'Map.', (w) => mapLabel(w.m.map)),
  I('player', 'The player’s name in this match.', (w) => w.u),
  I('result', 'The match result for the player’s team: win, loss, draw, unfinished (ended before a team won) or live.', (w) => w.result),
  I('team_score', 'Rounds the player’s team won in the match.', (w) => w.us, 'int'),
  I('opponent_score', 'Rounds the other team won.', (w) => w.them, 'int'),
  I('team_no', 'The player’s team in the match: 1 or 2.', (w) => w.t + 1, 'int'),
  I('team_name', 'The team’s name in the replay.', (w) => w.m.rounds[w.m.rounds.length - 1]?.facts.teams[w.t]?.name ?? ''),
  I('match_type', 'Ranked, Unranked, Quick match, Custom games, Pro matches and so on.', (w) => TYPE_LABEL[typeGroup(w.m, w.space)] ?? 'Other'),
  I('game_mode', 'The game mode in the replay (Bomb, …).', (w) => w.m.mode),
  I('match_rounds', 'Rounds in the match (as stored: an unfinished match has fewer).', (w) => w.m.rounds.length, 'int'),
  I('source', 'mine: the user’s own replays; pro: the pro matches that come with the app.', (w) => (w.space === 'tier1' ? 'pro' : 'mine')),
  I('event', 'The event of a pro match.', (w) => w.m.event ?? ''),
  I('own_account', '1 when the account is one of the user’s own accounts in the app, else 0.', (w) => b(w.own), 'int'),
  I('profile_id', 'The player’s Ubisoft profile ID: the same account across name changes. Use it, not the name, to combine.', (w) => w.p),
  I('match_id', 'The match’s ID: the same in every export, so duplicates can be found and removed.', (w) => w.m.matchID || w.m.key),
];

const ROUND_ID: Column<RoundWho>[] = [
  I('round_no', 'Round number, from 1.', (w) => w.f.n, 'int'),
  I('overtime', '1 in overtime.', (w) => b(w.f.ot), 'int'),
  I('side', 'ATK or DEF.', (w) => (w.pf.side === 'A' ? 'ATK' : 'DEF')),
  I('operator', 'Operator played.', (w) => w.pf.op),
  I('site', 'The bomb site or objective of the round.', (w) => w.f.site),
  I('win_condition', 'How the round ended, as the replay says.', (w) => w.f.how),
];
const ROUND_CORE_EXTRA: Column<RoundWho>[] = [
  I('clutch_vs', 'When the player became the team’s last one alive: the enemies alive then (the X of 1vX), else 0.', (w) => w.pf.cv, 'int'),
];
const ROUND_ADV_EXTRA: Column<RoundWho>[] = [
  I('round_length_s', 'Seconds of the action phase.', (w) => w.f.len, 'sec'),
  I('plant_time_s', 'When the defuser was planted, in seconds into the action phase.', (w) => (w.f.v >= PLANT_FACTS ? w.f.plant : null), 'sec'),
  I('death_time_s', 'When the player died, in seconds into the action phase (negative: in preparation).', (w) => w.pf.dt, 'sec'),
  I('first_kill_time_s', 'When the player made their first kill.', (w) => w.pf.fk, 'sec'),
];

// ------------------------------------------------------------------ building the tables

export type ExportInput = { space: Space; matches: MatchEntry[] };
export type Tables = { core: Table; advanced: Table; rounds?: Table; roundsAdvanced?: Table };

/** Columns as stats over Agg, with the identifying columns of Who in front. */
const statCols = <T extends Who>(id: Column<T>[], stats: Stat[], round: boolean, extra: Column<T>[] = []): Column<T>[] => [
  ...id,
  ...stats.filter((s) => !round || (!s.ratio && !s.matchOnly)).map((s) => ({ ...s, get: (w: T) => s.get((w as unknown as { agg: Agg }).agg) }) as unknown as Column<T>),
  ...extra,
];

export function buildTables(inputs: ExportInput[], own: Set<string>, withRounds: boolean): Tables {
  const matchRows: (Who & { agg: Agg })[] = [];
  const roundRows: (RoundWho & { agg: Agg })[] = [];
  for (const { space, matches } of inputs) for (const m of matches) {
    const by = new Map<string, Agg>();
    for (const r of m.rounds) for (const pf of r.facts.players) {
      const a = by.get(pf.p) ?? { pfs: [], fs: [] };
      a.pfs.push(pf); a.fs.push(r.facts);
      by.set(pf.p, a);
    }
    const results = new Map<number, ReturnType<typeof matchResult>>();
    for (const [p, agg] of by) {
      const last = agg.pfs[agg.pfs.length - 1];
      const t = last.t;
      if (!results.has(t)) results.set(t, matchResult(m, p));
      const r = results.get(t)!;
      const who: Who = { m, space, p, u: last.u, t, own: own.has(p), result: r.result, us: r.us, them: r.them };
      matchRows.push({ ...who, agg });
      if (withRounds) agg.pfs.forEach((pf, i) => roundRows.push({ ...who, u: pf.u, f: agg.fs[i], pf, agg: { pfs: [pf], fs: [agg.fs[i]] } }));
    }
  }
  // newest match first; in a match, team 1 then team 2, each by rounds then name
  const t0 = (w: Who) => playedAt(w.m.time) || 0;
  const order = (a: Who, b2: Who) => t0(b2) - t0(a) || a.m.key.localeCompare(b2.m.key) || a.t - b2.t || a.u.localeCompare(b2.u);
  matchRows.sort(order);
  roundRows.sort((a, b2) => order(a, b2) || a.f.n - b2.f.n);

  const table = <T,>(name: string, file: string, columns: Column<T>[], rows: T[]): Table =>
    ({ name, file, columns: columns as Column<never>[], rows: rows.map((r) => columns.map((c) => c.get(r))) });
  const rid = [...ID, ...ROUND_ID] as Column<RoundWho>[];
  return {
    core: table('Core', 'core', statCols(ID, CORE, false), matchRows),
    advanced: table('Advanced', 'advanced', statCols(ID, ADVANCED, false), matchRows),
    ...(withRounds ? {
      rounds: table('Rounds', 'rounds', statCols(rid, CORE, true, ROUND_CORE_EXTRA), roundRows),
      roundsAdvanced: table('Rounds advanced', 'rounds-advanced', statCols(rid, ADVANCED, true, ROUND_ADV_EXTRA), roundRows),
    } : {}),
  };
}

/** The players of the Core table for the Overview: profile ID, latest name, rounds; own accounts first. */
export function players(core: Table): { p: string; u: string; own: boolean; rounds: number }[] {
  const col = (k: string) => core.columns.findIndex((c) => c.key === k);
  const [ip, iu, io, ir, it] = [col('profile_id'), col('player'), col('own_account'), col('rounds'), col('played_at_jst')];
  const out = new Map<string, { p: string; u: string; own: boolean; rounds: number; at: number }>();
  for (const r of core.rows) {
    const p = String(r[ip]), at = Number(r[it]) || 0;
    const x = out.get(p) ?? { p, u: String(r[iu]), own: r[io] === 1, rounds: 0, at };
    x.rounds += Number(r[ir]) || 0;
    if (at >= x.at) { x.u = String(r[iu]); x.at = at; }
    out.set(p, x);
  }
  return [...out.values()].sort((a, b2) => +b2.own - +a.own || b2.rounds - a.rounds || a.u.localeCompare(b2.u));
}
