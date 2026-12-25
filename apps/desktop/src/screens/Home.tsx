// Home: the one thing to work on (FocusBanner.tsx), then the debrief of the last match (screens/Match.tsx) and the
// matches before that one. On first launch it walks through the setup instead.
import { useEffect, useMemo } from 'react';
import type { Ctx } from '../App';
import { playedAt, t } from '../i18n';
import { DEFAULT_FILTER, proRows, select } from '../store/coach';
import { evaluate, progress, type AreaId } from '../store/focus';
import { finalOf, focusLine, focusOn, focusRows } from '../store/autofocus';
import { setFocus } from '../store/profiles';
import { openInViewer } from '../store/viewer';
import { FocusBanner } from '../FocusBanner';
import { recent } from '../store/home';
import { session, sessionReport, tilted } from '../store/session';
import { SessionCard } from '../SessionCard';
import { halfOf, latestPlayed, matchResult, roundCells } from '../store/match';
import { RoundPips } from '../RoundTape';
import { useActivePlayer } from '../store/player';
import { PlayerSwitch } from '../PlayerSwitch';
import { useIndex, useLibraryRev } from '../store/library';
import { useProfiles, type Person } from '../store/profiles';
import { useWatch } from '../store/watcher';
import { ago } from '../api';
import { band, Empty, Icon, Sparkline } from '../ui';
import { mapName, when } from './Matches';
import { MatchView, typeLabel } from './Match';
import { Setup, useSetupDone } from './Setup';
import { CheckNow } from '../CheckNow';
import { SampleButton } from '../SampleButton';
import { Unreadable } from '../Unreadable';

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
  // the focus reads ranked matches (the select() cache keeps the arrays across screens)
  const ranked = useMemo(() => focusRows(mine, tier1, me), [mine, tier1, me, rev]);
  const list = useMemo(() => (sel ? recent(sel.subject, sel.matches, 12) : []), [sel]);
  const pros = useMemo(() => proRows(tier1), [tier1, rev]);
  const focus = me?.focus;
  const prog = useMemo(() => (focus && ranked ? progress(focus, ranked.subject, ranked.lobby) : null), [focus, ranked]);
  const areas = useMemo(() => (ranked ? evaluate(ranked.subject, ranked.lobby, pros, me?.tier) : []), [ranked, pros, me?.tier]);
  const now = useMemo(() => (sel ? session(sel.subject) : null), [sel, w]);
  const played = useMemo(() => (sel ? sessionReport(sel.subject, focus?.area) : null), [sel, focus?.area]);

  if (!setupDone || !mine) return <div className="page setup-page"><Setup ctx={ctx} /></div>;
  const last = sel?.matches.find((m) => m.key === latest?.key) ?? sel?.matches[0];
  if (!last) return <div className="page home">
    <Empty icon="bolt" title={t('Waiting for your first match')}>
      <p className="muted">{t('Play a match: it shows up here a few minutes after it ends, with what went well and what to work on.')}</p>
      <WatchLine w={w} />
      <SampleButton ctx={ctx} />
      <Unreadable />
    </Empty>
  </div>;

  const form = list.filter((x) => Number.isFinite(x.rating) && x.m.over).slice(0, 10);
  const res = (x: (typeof list)[number]) => matchResult(x.m, x.acc).result;
  const avg = form.length ? form.reduce((s, x) => s + x.rating, 0) / form.length : NaN;
  const wins = form.filter((x) => res(x) === 'win').length, losses = form.filter((x) => res(x) === 'loss').length;
  const open = (key: string) => ctx.go('match', { match: { space: 'mine', key } });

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

    {ranked && <FocusBanner focus={focus} areas={areas} prog={prog} rows={ranked.subject} onOpen={() => ctx.go('improve')}
      line={focusLine(focus, sel!.subject.filter((r) => r.m.key === last.key))}
      onChoose={(id: AreaId) => { const a = areas.find((x) => x.area.id === id); if (a && me) void setFocus(me.id, focusOn(a, ranked), finalOf(prog), !!prog?.matches); }}
      onWatch={(r, at) => void openInViewer(r.space, r.m.key, `${mapName(r.m.map)}, ${when(r.m.time)}, R${r.rf.n}`, () => ctx.go('replays'), r.rf.n, at ?? undefined, r.pf.u)} />}

    {played && <SessionCard s={played} onOpen={open} onWatch={(r, at) => void openInViewer(r.space, r.m.key, `${mapName(r.m.map)}, ${when(r.m.time)}, R${r.rf.n}`, () => ctx.go('replays'), r.rf.n, at ?? undefined, r.pf.u)} />}

    <MatchView ctx={ctx} space="mine" matchKey={last.key} compact />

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
    <span className={`dot ${w.played.kind === 'live' ? 'run' : 'ok'}`} />
    {w.played.kind === 'live' ? t('A match is being played: it is added round by round.') : w.scan.kind === 'adding' ? t('Adding rounds: {done}/{total}', { done: w.scan.done, total: w.scan.total }) : t('Watching your replay folders')}
    <CheckNow />
  </p>;
}
