// Coaching rules: lessons from coaches, each turned into a number the replays measure and a threshold. A rule fires
// when the player is past its threshold (or clearly worse than the lobby: the other players of the same rounds)
// on enough rounds; its advice and the rounds where it happened are shown. Sources: Fett's coaching videos (F1–F9)
// and written coaching guides and stat models (S1–S7), listed in docs/PLAYSTYLE.md.
import { idOf, memo, type Row } from './coach';
import { PLANT_FACTS } from './facts';

export type Context = 'solo' | 'stack';
export type Finding = {
  id: string; title: string; advice: string; source: string;
  value: string; base: string; n: number;      // the player's number, the lobby's, and the rounds behind it
  severity: number;                            // larger first
  contexts: Context[];
  examples: Row[];                             // rounds where it happened, newest first
};

type Rule = {
  id: string; title: string; advice: string; source: string; contexts: Context[]; minN: number;
  run: (me: Row[], lobby: Row[], all: { me: Row[] }) => null | { v: number; b: number; n: number; fire: boolean; sev: number; fmt?: (x: number) => string; ex?: (r: Row) => boolean };
};

const pct = (x: number) => (Number.isFinite(x) ? `${Math.round(x * 100)}%` : '–');
const side = (s: 'A' | 'D') => (r: Row) => r.pf.side === s;
/** The share of rows (of those `of` keeps) for which `hit` holds. */
function rate(rows: Row[], hit: (r: Row) => boolean, of: (r: Row) => boolean = () => true) {
  let n = 0, k = 0;
  for (const r of rows) if (of(r)) { n++; if (hit(r)) k++; }
  return { v: n ? k / n : NaN, n };
}
/** A rate rule: fires when the player is above `abs`, or above the lobby by `factor` (and at least `gap` points),
 * with enough rounds. The coaches' absolute thresholds count only where the lobby itself is on the good side of
 * them: what this data measures can sit lower or higher than the coaches' own sense of it (trades are counted
 * strictly here), and a threshold everyone misses says nothing about this player. Severity: how far past the
 * threshold (capped), scaled by the evidence. */
const cap = (x: number) => Math.min(3, Math.max(0, x));
function above(me: Row[], lobby: Row[], hit: (r: Row) => boolean, of: (r: Row) => boolean, abs: number, factor = 1.5, gap = 0.05) {
  const a = rate(me, hit, of), b = rate(lobby, hit, of);
  const known = Number.isFinite(b.v);
  const rel = known && a.v > b.v * factor && a.v - b.v >= gap;
  const absOk = !known || b.v <= abs;
  const fire = (absOk && a.v > abs && a.v - (known ? b.v : 0) >= gap / 2) || rel;
  const sev = (cap(Math.max(absOk ? a.v / abs : 0, known && b.v > 0 ? a.v / (b.v * factor) : 0)) - 0.8) * Math.sqrt(a.n);
  return { v: a.v, b: b.v, n: a.n, fire, sev, fmt: pct, ex: (r: Row) => of(r) && hit(r) };
}
function below(me: Row[], lobby: Row[], hit: (r: Row) => boolean, of: (r: Row) => boolean, abs: number, factor = 0.75, gap = 0.05) {
  const a = rate(me, hit, of), b = rate(lobby, hit, of);
  const known = Number.isFinite(b.v);
  const rel = known && a.v < b.v * factor && b.v - a.v >= gap;
  const absOk = !known || b.v >= abs;
  const fire = (absOk && a.v < abs && (known ? b.v : 1) - a.v >= gap / 2) || rel;
  const sev = (cap(Math.max(absOk ? abs / Math.max(a.v, 0.01) : 0, known ? (b.v * factor) / Math.max(a.v, 0.01) : 0)) - 0.8) * Math.sqrt(a.n);
  return { v: a.v, b: b.v, n: a.n, fire, sev, fmt: pct, ex: (r: Row) => of(r) && !hit(r) };
}
const any = () => true;
const died = (r: Row) => r.pf.d === 1;

export const RULES: Rule[] = [
  {
    id: 'untradedOpening', title: 'Untraded first deaths', source: 'Rating models (S1); Fett (F2)', contexts: ['solo', 'stack'], minN: 20,
    advice: 'You die first too often with no one able to trade it. Take your first fight next to a teammate, or wait for information before you peek.',
    run: (me, lobby) => {
      const a = above(me.filter(side('A')), lobby.filter(side('A')), (r) => r.pf.ed && !r.pf.tr, any, 0.12);
      const d = above(me.filter(side('D')), lobby.filter(side('D')), (r) => r.pf.ed && !r.pf.tr, any, 0.10);
      const all = above(me, lobby, (r) => r.pf.ed && !r.pf.tr, any, 0.11);
      return { ...all, fire: a.fire || d.fire, sev: Math.max(a.sev, d.sev) };
    },
  },
  {
    id: 'openingDiff', title: 'Losing the opening duels', source: 'Rating models (S1); Fett (F1)', contexts: ['solo', 'stack'], minN: 20,
    advice: 'You lose more first fights than you win. Take first fights where you already know where the enemy is (a drone, a sound, a teammate’s call) rather than swinging blind.',
    run: (me, lobby) => {
      const diff = (rows: Row[]) => rows.length ? rows.reduce((s, r) => s + +r.pf.ek - +r.pf.ed, 0) / rows.length : NaN;
      const v = diff(me), b = diff(lobby);
      return { v, b, n: me.length, fire: v < -0.05 && v < b - 0.03, sev: (cap(-v / 0.05) - 0.8) * Math.sqrt(me.length) / 2, fmt: (x) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${x.toFixed(2)}/rd` : '–'), ex: (r) => r.pf.ed };
    },
  },
  {
    id: 'alone', title: 'Dying alone', source: 'Fett (F1, F6, F9)', contexts: ['solo'], minN: 12,
    advice: 'Most of your deaths happen with nobody close enough to help. Move with at least one teammate, so your death can be traded or the fight becomes 2v1.',
    run: (me, lobby) => above(me, lobby, (r) => (r.pf.iso ?? 0) > 12, (r) => died(r) && r.pf.iso !== null && r.pf.iso >= 0, 0.45, 1.0, 0.15),
  },
  {
    id: 'traded', title: 'Few of your deaths are traded', source: 'Fett (F2); Rating models (S1)', contexts: ['solo', 'stack'], minN: 12,
    advice: 'Few of your deaths get traded. Stay close enough that a teammate can swing right after you, and let them know before you peek.',
    run: (me, lobby) => below(me, lobby, (r) => r.pf.tr, (r) => died(r) && r.pf.iso !== -1, 0.25),
  },
  {
    id: 'tradeConversion', title: 'Not trading teammates', source: 'Fett (F1, F2)', contexts: ['solo', 'stack'], minN: 8,
    advice: 'When a teammate dies near you, you rarely kill the killer. Aim at the spot your teammate is fighting and swing as soon as the enemy shows.',
    run: (me, lobby) => {
      const sum = (rows: Row[]) => rows.reduce((a, r) => [a[0] + r.pf.nearTr, a[1] + r.pf.nearMD], [0, 0]);
      const [k, n] = sum(me), [bk, bn] = sum(lobby);
      const v = n ? k / n : NaN, b = bn ? bk / bn : NaN;
      const absOk = !Number.isFinite(b) || b >= 0.3;
      const fire = Number.isFinite(b) ? (absOk ? v < 0.3 : v < b * 0.6) && b - v >= 0.05 : v < 0.3;
      return { v, b, n, fire, sev: (cap((absOk ? 0.3 : b * 0.6) / Math.max(v, 0.02)) - 0.8) * Math.sqrt(n) / 2, fmt: pct, ex: (r) => r.pf.nearMD > r.pf.nearTr };
    },
  },
  {
    id: 'bait', title: 'Last alive without joining the fight', source: 'Fett (F1, F9)', contexts: ['solo'], minN: 20,
    advice: 'You often stay back until your team is dead. Going in with them while they fight wins more rounds than cleaning up a 1v4.',
    run: (me, lobby) => {
      const atk = me.filter(side('A')), latk = lobby.filter(side('A'));
      const last = rate(atk, (r) => r.pf.cv >= 2), lb = rate(latk, (r) => r.pf.cv >= 2);
      const open = rate(atk, (r) => r.pf.ek || r.pf.ed), lo = rate(latk, (r) => r.pf.ek || r.pf.ed);
      const fire = last.v > 0.35 && open.v < lo.v;
      return { v: last.v, b: lb.v, n: last.n, fire, sev: (cap(last.v / 0.35) - 0.8) * Math.sqrt(last.n), fmt: pct, ex: (r) => r.pf.side === 'A' && r.pf.cv >= 2 };
    },
  },
  {
    id: 'impact', title: 'Kills without round impact', source: 'Fett (F1); Rating models (S2)', contexts: ['solo', 'stack'], minN: 20,
    advice: 'Your K/D looks better than your effect on rounds. Aim to contribute every round: a trade, the plant, or staying alive with information.',
    run: (me, lobby) => {
      const kd = (rows: Row[]) => rows.reduce((a, r) => a + r.pf.k, 0) / Math.max(1, rows.reduce((a, r) => a + r.pf.d, 0));
      const kost = (rows: Row[]) => rate(rows, (r) => r.pf.kost).v;
      const v = kost(me), b = kost(lobby);
      const fire = kd(me) >= kd(lobby) * 1.1 && v < b - 0.05;
      return { v, b, n: me.length, fire, sev: (cap((b - v) / 0.05) - 0.8) * Math.sqrt(me.length) / 3, fmt: pct, ex: (r) => !r.pf.kost };
    },
  },
  {
    id: 'advantage', title: 'Dying when your team is well ahead', source: 'Fett (F1, F3)', contexts: ['solo', 'stack'], minN: 8,
    advice: 'You die while your team is well ahead. Hold your angle and let the enemy come to you; the round is already yours.',
    run: (me, lobby) => above(me, lobby, (r) => r.pf.adv, (r) => r.pf.advR, 0.15),
  },
  {
    id: 'tilt', title: 'Riskier after a bad start', source: 'Fett (F1)', contexts: ['solo', 'stack'], minN: 12,
    advice: 'You take earlier, riskier fights after a bad start to a match. Set a small goal for the next round, such as surviving to the plant, instead of chasing kills.',
    run: (me) => {
      // the player's running kills minus deaths in the match before each round
      const running = new Map<Row, number>();
      const byMatch = new Map<string, Row[]>();
      for (const r of me) byMatch.set(r.m.key, [...(byMatch.get(r.m.key) ?? []), r]);
      for (const rows of byMatch.values()) {
        let kd = 0;
        for (const r of rows.sort((a, b) => a.rf.n - b.rf.n)) { running.set(r, kd); kd += r.pf.k - r.pf.d; }
      }
      const down = me.filter((r) => (running.get(r) ?? 0) <= -3), rest = me.filter((r) => (running.get(r) ?? 0) > -3);
      const a = rate(down, (r) => r.pf.early), b = rate(rest, (r) => r.pf.early);
      const ok = a.n >= 6 && b.n >= 6 && b.v > 0;
      return { v: a.v, b: b.v, n: a.n, fire: ok && a.v / b.v > 1.5 && a.v >= 0.2, sev: ok ? (cap(a.v / b.v / 1.5) - 0.8) * Math.sqrt(a.n) : 0, fmt: pct, ex: (r) => (running.get(r) ?? 0) <= -3 && r.pf.early };
    },
  },
  {
    id: 'earlyDefence', title: 'Early deaths on defence', source: 'Fett (F1); Guild Order (S5)', contexts: ['solo', 'stack'], minN: 15,
    advice: 'On defence you often die in the first seconds of the round. Only run out or roam with a plan and information; otherwise keep your life for the site.',
    run: (me, lobby) => above(me, lobby, (r) => r.pf.early, side('D'), 0.15, 1.4),
  },
  {
    id: 'droning', title: 'Fighting without droning first', source: 'Fett (F2, F6, F7); R6SiegeCenter (S3)', contexts: ['solo', 'stack'], minN: 15,
    advice: 'You often take your first fight without droning. Spend a few seconds droning the room before you walk in.',
    run: (me, lobby) => above(me, lobby, (r) => !r.pf.info, (r) => r.pf.side === 'A' && r.pf.contact, 0.5, 1.3),
  },
  {
    id: 'timeout', title: 'Attack rounds lost on time', source: 'R6SiegeCenter (S3)', contexts: ['solo', 'stack'], minN: 15,
    advice: 'Too many of your attack rounds end on time with no plant. Start the execute with at least 45 seconds left, even if not every defender is found.',
    run: (me, lobby) => above(me, lobby, (r) => !r.pf.won && r.rf.how === 'Time' && r.rf.plant === null, side('A'), 0.15),
  },
  {
    id: 'latePlant', title: 'Late plants', source: 'R6SiegeCenter (S3); Boostroom (S4)', contexts: ['solo', 'stack'], minN: 6,
    advice: 'Your team’s plants usually start in the last seconds. Move toward the plant spot earlier, so a failed first attempt can still be retried.',
    run: (me, lobby) => above(me, lobby, (r) => (r.rf.plantLeft ?? 99) < 20, (r) => r.pf.side === 'A' && r.rf.plantLeft !== null, 0.4),
  },
  {
    id: 'postPlant', title: 'Pushing after the plant', source: 'Fett (F5, F8); Boostroom (S4)', contexts: ['solo', 'stack'], minN: 6,
    advice: 'You die after the plant before the defenders even touch the defuser. Hide and wait to hear the disable, then swing.',
    run: (me, lobby) => above(me, lobby, (r) => r.pf.ppd && !r.pf.won,
      (r) => r.pf.side === 'A' && r.rf.v >= PLANT_FACTS && r.rf.plant !== null && (r.pf.dt === null || r.pf.dt > r.rf.plant!), 0.3),
  },
  {
    id: 'lastDefender', title: 'Quick deaths as the last defender', source: 'Fett (F2, F8)', contexts: ['solo', 'stack'], minN: 6,
    advice: 'When you are the last defender, you die quickly. Take a hidden spot near the plant and let the clock and the defuser bring the attackers to you.',
    run: (me, lobby) => above(me, lobby, (r) => r.pf.cvDie, (r) => r.pf.side === 'D' && r.pf.cv > 0, 0.5, 1.3),
  },
  {
    id: 'roam', title: 'Roams that end early with nothing', source: 'Guild Order (S5); Fett (F2)', contexts: ['solo', 'stack'], minN: 8,
    advice: 'Your roams often end early with nothing gained. Fall back a room sooner after you are seen, and make the attackers spend time clearing you.',
    run: (me, lobby) => above(me, lobby, (r) => r.pf.dt !== null && r.pf.dt < 60 && r.pf.k === 0 && !r.pf.tr,
      (r) => r.pf.side === 'D' && (r.pf.far ?? 0) > 15, 0.35, 1.3),
  },
  {
    id: 'repeek', title: 'Peeking again from the same spot', source: 'Fett (F1, F7); Red Bull (S6)', contexts: ['solo', 'stack'], minN: 8,
    advice: 'You often die right after a kill, from the same spot. Once you have killed someone, move or change angle before you peek again.',
    run: (me, lobby) => above(me, lobby, (r) => r.pf.repeek, (r) => died(r) && r.pf.k > 0, 0.35),
  },
  {
    id: 'bunched', title: 'Too close to teammates when you die', source: 'Fett (F2); Boostroom (S4)', contexts: ['stack'], minN: 12,
    advice: 'You often die bunched up with a teammate. A few metres apart lets one of you trade without both being sprayed.',
    run: (me, lobby) => above(me, lobby, (r) => (r.pf.iso ?? 99) < 2, (r) => died(r) && r.pf.iso !== null && r.pf.iso >= 0, 0.25),
  },
  {
    id: 'survival', title: 'Rarely alive at the end of a round', source: 'Rating models (S1)', contexts: ['solo', 'stack'], minN: 20,
    advice: 'You rarely survive rounds and your round impact is low. Losing your life early costs the team more than it looks: pick fights you can win, or ones where you get traded.',
    run: (me, lobby) => {
      const s = rate(me, (r) => r.pf.d === 0), k = rate(me, (r) => r.pf.kost), lk = rate(lobby, (r) => r.pf.kost), ls = rate(lobby, (r) => r.pf.d === 0);
      return { v: s.v, b: ls.v, n: s.n, fire: s.v < 0.2 && ls.v >= 0.2 && k.v < lk.v, sev: (cap(0.2 / Math.max(s.v, 0.02)) - 0.8) * Math.sqrt(s.n) / 2, fmt: pct, ex: died };
    },
  },
  {
    id: 'kost', title: 'Rounds with no contribution', source: 'Rating models (S1, S2)', contexts: ['solo', 'stack'], minN: 20,
    advice: 'In too many rounds you neither got a kill or an assist, played the defuser, survived, nor were traded. Aim for at least one of those every round.',
    run: (me, lobby) => below(me, lobby, (r) => r.pf.kost, any, 0.6, 1, 0.08),
  },
  {
    id: 'reloading', title: 'Dying while reloading', source: 'Fett (F1): gunfight selection', contexts: ['solo', 'stack'], minN: 12,
    advice: 'A share of your deaths come mid-reload. Reload behind cover, or swap to your secondary when a fight may start.',
    run: (me, lobby) => above(me, lobby, (r) => r.pf.dRl, died, 0.12, 1.5),
  },
];

/** Runs every rule; the ones that fire, worst first, weighted to the context the player plays in. */
export function coach(me: Row[], lobby: Row[], context: 'solo' | 'stack' | 'pro'): { findings: Finding[]; checked: number } {
  return memo(me, `coach:${context}:${idOf(lobby)}`, () => coachNow(me, lobby, context));
}
function coachNow(me: Row[], lobby: Row[], context: 'solo' | 'stack' | 'pro'): { findings: Finding[]; checked: number } {
  const out: Finding[] = [];
  let checked = 0;
  for (const rule of RULES) {
    const res = rule.run(me, lobby, { me });
    if (!res || res.n < rule.minN || !Number.isFinite(res.v)) continue;
    checked++;
    if (!res.fire || res.sev <= 0) continue;
    const fmt = res.fmt ?? pct;
    const weight = context === 'pro' || rule.contexts.includes(context as Context) ? 1 : 0.6;
    out.push({
      id: rule.id, title: rule.title, advice: rule.advice, source: rule.source, contexts: rule.contexts,
      value: fmt(res.v), base: fmt(res.b), n: res.n, severity: res.sev * weight,
      examples: res.ex ? me.filter(res.ex).sort((a, b) => b.m.time.localeCompare(a.m.time) || b.rf.n - a.rf.n).slice(0, 6) : [],
    });
  }
  return { findings: out.sort((a, b) => b.severity - a.severity), checked };
}
