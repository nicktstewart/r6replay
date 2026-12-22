// Home: the player's form over their last matches, then the debrief of the last match (screens/Match.tsx) with the
// focus beside it, and the matches before that one. On first launch it walks through the setup instead.
import { useEffect, useMemo } from 'react';
import type { Ctx } from '../App';
import { playedAt, t } from '../i18n';
import { DEFAULT_FILTER, proRows, select, typeGroup } from '../store/coach';
import { AREA, evaluate, fmtMeasure, progress } from '../store/focus';
import { recent } from '../store/home';
import { session, tilted } from '../store/session';
import { halfOf, latestPlayed, matchResult, roundCells } from '../store/match';
import { RoundPips } from '../RoundTape';
import { useActivePlayer } from '../store/player';
import { PlayerSwitch } from '../PlayerSwitch';
import { useIndex, useLibraryRev, type MatchEntry } from '../store/library';
import { useProfiles, type Person } from '../store/profiles';
import { useWatch } from '../store/watcher';
import { ago } from '../api';
import { band, Empty, Icon, Sparkline } from '../ui';
import { mapName } from './Matches';
import { MatchView, typeLabel } from './Match';
import { Setup, useSetupDone } from './Setup';
import { CheckNow } from '../CheckNow';

const VERDICT = { better: 'Getting better', worse: 'Getting worse', same: 'No clear change yet', early: 'Too early to tell' } as const;

export function HomeScreen({ ctx }: { ctx: Ctx }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const people = useProfiles();
  const rev = useLibraryRev();
  const w = useWatch();
  const [setupDone] = useSetupDone();
  // the player the app is about (store/player.ts): who played the newest match here, unless another was chosen
  const me: Person | undefined = useActivePlayer(people, mine?.matches);
  const latest = useMemo(() => latestPlayed(mine?.matches), [mine, rev]);

  const sel = useMemo(() => (me && mine ? select({ mine, tier1 }, new Set(me.accounts), { ...DEFAULT_FILTER, spaces: ['mine'] }) : null), [mine, tier1, me, rev]);
  // the focus and the recommendations read ranked matches (the select() cache keeps the arrays across screens)
  const ranked = useMemo(() => {
    if (!me || !mine || !sel) return null;
    const r = select({ mine, tier1 }, new Set(me.accounts), { ...DEFAULT_FILTER, spaces: ['mine'], types: ['ranked', 'soloduo'] });
    return r.matches.length ? r : sel;
  }, [mine, tier1, me, rev, sel]);
  const list = useMemo(() => (sel ? recent(sel.subject, sel.matches, 12) : []), [sel]);
  const pros = useMemo(() => proRows(tier1), [tier1, rev]);
  const focus = me?.focus;
  const prog = useMemo(() => (focus && ranked ? progress(focus, ranked.subject) : null), [focus, ranked]);
  const recommended = useMemo(() => (!focus && ranked ? evaluate(ranked.subject, ranked.lobby, pros, me?.tier).filter((a) => a.tag === 'recommended') : []), [focus, ranked, pros, me?.tier]);
  const now = useMemo(() => (sel ? session(sel.subject) : null), [sel, w]);

  if (!setupDone || !mine) return <div className="page setup-page"><Setup ctx={ctx} /></div>;
  // a custom game left without a kill (trying a map or a setup) teaches nothing: the match before it stays on Home
  const played = (m: MatchEntry) => typeGroup(m) !== 'custom' || m.rounds.some((r) => r.facts?.players.some((p) => p.k > 0));
  const last = sel?.matches.find((m) => m.key === latest?.key && played(m)) ?? sel?.matches.find(played) ?? sel?.matches[0];
  if (!last) return <div className="page home">
    <Empty icon="bolt" title={t('Waiting for your first match')}>
      <p className="muted">{t('Play a match: it shows up here a few minutes after it ends, with what went well and what to work on.')}</p>
      <WatchLine w={w} />
    </Empty>
  </div>;

  const form = list.filter((x) => Number.isFinite(x.rating) && x.m.over).slice(0, 10);
  const res = (x: (typeof list)[number]) => matchResult(x.m, x.acc).result;
  const avg = form.length ? form.reduce((s, x) => s + x.rating, 0) / form.length : NaN;
  const wins = form.filter((x) => res(x) === 'win').length, losses = form.filter((x) => res(x) === 'loss').length;
  const area = focus ? AREA.get(focus.area) : undefined;
  const open = (key: string) => ctx.go('match', { match: { space: 'mine', key } });

  const focusCard = <section className="card focus-card">
    {area && prog ? <>
      <div className="card-head"><h2>{t('Your focus')}</h2><button className="link" onClick={() => ctx.go('improve')}>{t('Open')}<Icon name="right" size={14} /></button></div>
      <p className="focus-name">{t(area.label)}</p>
      <div className="focus-num"><b>{fmtMeasure(area.measures[0], prog.changes[0]?.now.v ?? NaN)}</b>
        <span className="muted">{t('was {v}', { v: fmtMeasure(area.measures[0], prog.changes[0]?.base.v ?? NaN) })}</span>
        <span className={`focus-verdict v-${prog.verdict}`}>{prog.verdict === 'better' || prog.verdict === 'worse' ? <Icon name={prog.verdict === 'worse' ? 'down' : 'up'} size={15} /> : null}{t(VERDICT[prog.verdict])}</span></div>
      <p className="muted small">{t(area.measures[0].label)}, {t('{n} matches since you chose it', { n: prog.matches })}</p>
      <div className="todo"><Icon name="bulb" size={18} /><div><b>{t('One thing for this session')}</b><p>{t(area.cue)}</p></div></div>
    </> : <>
      <div className="card-head"><h2>{t('Choose one thing to work on')}</h2></div>
      <p className="muted">{t('Players improve fastest working on one thing at a time. The app ranks every area against the players in your matches and follows your choice match by match.')}</p>
      {recommended[0] && <div className="todo"><Icon name="bulb" size={18} /><div><b>{t('One thing for this session')}</b><p>{t(recommended[0].area.cue)}</p></div></div>}
      {recommended.length > 0 && <div className="recs">{recommended.map((a) => <span key={a.area.id} className="chip chip-focus">{t(a.area.label)}</span>)}</div>}
      <button className="primary" onClick={() => ctx.go('improve')}>{t('Choose a focus')}</button>
    </>}
  </section>;

  return <div className="page home">
    <header className="home-head">
      <div>
        {me ? <PlayerSwitch people={people} current={me}><h1>{me.name}</h1></PlayerSwitch> : <h1>{t('Your matches')}</h1>}
        <WatchLine w={w} />
      </div>
      {form.length >= 2 && <div className="form" title={t('Your rating in your last {n} matches, oldest on the left. The dashed line is your average.', { n: form.length })}>
        <div className="form-num"><b className={band(avg)}>{avg.toFixed(2)}</b><span>{t('average rating')}</span></div>
        <div className="form-num"><b>{wins}–{losses}</b><span>{t('last {n} matches', { n: form.length })}</span></div>
        <Sparkline values={[...form].reverse().map((x) => x.rating)} base={avg} w={240} h={48} />
      </div>}
    </header>

    {tilted(now) && <section className="card tilt" role="status"><Icon name="bell" size={22} />
      <div><h2>{t('Time for a break?')}</h2><p className="muted">{t('Your last {n} matches were well below your usual: a rating of {a} against {b}. This looks at how you played, not at who won. Coaches stop here: take 15 minutes before the next one.', { n: now!.bad, a: now!.rating.toFixed(2), b: now!.usual.toFixed(2) })}</p></div></section>}

    <MatchView ctx={ctx} space="mine" matchKey={last.key} compact aside={focusCard} />

    <section className="card flush">
      <div className="card-head"><h2>{t('Recent matches')}</h2><button className="link" onClick={() => ctx.go('matches')}>{t('All matches')}<Icon name="right" size={14} /></button></div>
      <ul className="mlist">{list.filter((x) => x.m.key !== last.key).slice(0, 6).map((x) => {
        const r = matchResult(x.m, x.acc);
        return <li key={x.m.key}><button className={`mrow res-${r.result}`} onClick={() => open(x.m.key)}>
          <span className="mrow-time muted">{ago(playedAt(x.m.time) / 1000)}</span>
          <span className="mrow-map"><b>{mapName(x.m.map)}</b><small className="muted">{t(typeLabel(x.m))}{r.result === 'unfinished' ? `, ${t('unfinished')}` : r.result === 'live' ? `, ${t('in progress')}` : ''}</small></span>
          <RoundPips cells={roundCells(x.m, x.acc)} half={halfOf(x.m)} />
          <span className="mrow-score">{r.us}–{r.them}</span>
          <span className="mrow-kd muted">{x.k}–{x.d}</span>
          <b className={`mrow-rating ${band(x.rating)}`}>{Number.isFinite(x.rating) ? x.rating.toFixed(2) : '–'}</b>
        </button></li>;
      })}</ul>
    </section>
  </div>;
}

export function WatchLine({ w }: { w: ReturnType<typeof useWatch> }) {
  return <p className="watchline">
    <span className={`dot ${w.live ? 'run' : 'ok'}`} />
    {w.live ? t('A match is being played: it is added round by round.') : w.status === 'adding' && w.adding ? t('Adding rounds: {done}/{total}', { done: w.adding.done, total: w.adding.total }) : t('Watching your replay folders')}
    <CheckNow />
  </p>;
}
