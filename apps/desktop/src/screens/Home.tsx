// Home: the player's form over their last matches, the debrief of the last match (screens/Match.tsx), the focus and
// how it is going, and the recent matches. On first launch it walks through the setup instead.
import { useMemo } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { DEFAULT_FILTER, proRows, select } from '../store/coach';
import { AREA, evaluate, fmtMeasure, progress } from '../store/focus';
import { recent } from '../store/home';
import { latestPlayed, matchResult, playerOf } from '../store/match';
import { useIndex, useLibraryRev } from '../store/library';
import { mergePeople, useProfiles, type Person } from '../store/profiles';
import { useWatch } from '../store/watcher';
import { ago } from '../api';
import { band, Empty, Icon, Sparkline } from '../ui';
import { mapName } from './Matches';
import { MatchView, typeLabel } from './Match';
import { Setup, useSetupDone } from './Setup';

const greeting = () => { const h = new Date().getHours(); return h < 5 ? 'Late night session' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
const VERDICT = { better: 'Getting better', worse: 'Getting worse', same: 'No clear change yet', early: 'Too early to tell' } as const;

export function HomeScreen({ ctx }: { ctx: Ctx }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const people = useProfiles();
  const rev = useLibraryRev();
  const w = useWatch();
  const [setupDone] = useSetupDone();
  const user: Person | undefined = people.find((p) => p.me) ?? people[0];
  // Home follows the account that last played on this computer: a match on a second account shows here too
  const latest = useMemo(() => latestPlayed(mine?.matches), [mine, rev]);
  const me: Person | undefined = playerOf(people, latest) ?? user;
  const other = !!me && !!user && me.id !== user.id;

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
  const recommended = useMemo(() => (!focus && ranked ? evaluate(ranked.subject, ranked.lobby, pros).filter((a) => a.tag === 'recommended') : []), [focus, ranked, pros]);

  if (!setupDone || !mine) return <div className="page home"><Setup ctx={ctx} /></div>;
  const last = sel?.matches.find((m) => m.key === latest?.key) ?? sel?.matches[0];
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

  return <div className="page home">
    <header className="home-head">
      <div>
        <p className="eyebrow">{t(greeting())}</p>
        <h1>{me?.name ?? t('Your matches')}</h1>
        <WatchLine w={w} />
      </div>
      {form.length >= 2 && <div className="form" title={t('Your rating in your last {n} matches, oldest on the left. The dashed line is your average.', { n: form.length })}>
        <div className="form-nums">
          <div><span className="eyebrow">{t('Form')}</span><b className={band(avg)}>{avg.toFixed(2)}</b><small className="muted">{t('average, last {n}', { n: form.length })}</small></div>
          <div><span className="eyebrow">{t('Record')}</span><b><span className="ok">{wins}</span><span className="muted">–</span><span className="bad">{losses}</span></b><small className="muted">{t('wins–losses')}</small></div>
        </div>
        <Sparkline values={[...form].reverse().map((x) => x.rating)} base={avg} w={240} h={64} />
      </div>}
    </header>

    {other && <div className="note merge-note">
      <Icon name="users" size={18} />
      <p className="grow">{t('Your last match was played on {name}, which is not one of your accounts ({you}), so Home shows its numbers.', { name: me!.name, you: user!.name })}</p>
      <button className="primary small" onClick={() => void mergePeople(user!.id, me!.id)}>{t('{name} is my account too', { name: me!.name })}</button>
    </div>}
    <div className="section-label"><span>{t('Your last match')}</span></div>
    <MatchView ctx={ctx} space="mine" matchKey={last.key} compact />

    <div className="home-bottom">
      <section className={`card focus-card ${area ? 'on' : ''}`}>
        {area && prog ? <>
          <p className="eyebrow">{t('Your focus')} · {t('{n} matches since you chose it', { n: prog.matches })}</p>
          <h2>{t(area.label)}</h2>
          <p className={`focus-verdict v-${prog.verdict}`}><Icon name={prog.verdict === 'worse' ? 'down' : prog.verdict === 'better' ? 'up' : 'focus'} size={16} />{t(VERDICT[prog.verdict])}</p>
          <div className="focus-num">
            <span className="muted small">{t(area.measures[0].label)}</span>
            <b>{fmtMeasure(area.measures[0], prog.changes[0]?.now.v ?? NaN)}</b>
            <span className="muted small">{t('before')} {fmtMeasure(area.measures[0], prog.changes[0]?.base.v ?? NaN)}</span>
          </div>
          <div className="todo"><Icon name="bulb" size={18} /><p><b>{t('Next match')}:</b> {t(area.todo)}</p></div>
          <button className="ghost" onClick={() => ctx.go('improve')}>{t('Open your focus')}<Icon name="right" size={14} /></button>
        </> : <>
          <p className="eyebrow">{t('Your focus')}</p>
          <h2>{t('Choose one thing to work on')}</h2>
          <p className="muted">{t('Players improve fastest working on one thing at a time. The app ranks every area against the players in your matches and follows your choice match by match.')}</p>
          {recommended.length > 0 && <div className="recs"><span className="muted small">{t('Recommended for you')}</span>{recommended.map((a) => <span key={a.area.id} className="chip chip-focus">{t(a.area.label)}</span>)}</div>}
          <div><button className="primary" onClick={() => ctx.go('improve')}><Icon name="focus" size={16} />{t('Choose a focus')}</button></div>
        </>}
      </section>

      <section className="card flush recent">
        <div className="pad card-head"><h2>{t('Recent matches')}</h2><button className="link" onClick={() => ctx.go('matches')}>{t('All matches')}<Icon name="right" size={14} /></button></div>
        <ul className="mlist">{list.slice(0, 8).map((x) => {
          const r = matchResult(x.m, x.acc);
          const res = r.result;
          return <li key={x.m.key}><button className={`mrow res-${res}`} onClick={() => open(x.m.key)}>
            <i className="mrow-bar" />
            <span className="mrow-map"><b>{mapName(x.m.map)}</b><small className="muted">{t(typeLabel(x.m))} · {ago(Date.parse(x.m.time) / 1000)}{res === 'unfinished' ? ` · ${t('unfinished')}` : res === 'live' ? ` · ${t('in progress')}` : ''}</small></span>
            <span className="mrow-score">{r.us}–{r.them}</span>
            <span className="mrow-kd muted">{x.k}–{x.d}</span>
            <b className={`mrow-rating ${band(x.rating)}`}>{Number.isFinite(x.rating) ? x.rating.toFixed(2) : '–'}</b>
            <Icon name="right" size={14} className="muted" />
          </button></li>;
        })}</ul>
      </section>
    </div>
  </div>;
}

export function WatchLine({ w }: { w: ReturnType<typeof useWatch> }) {
  return <p className="watchline">
    <span className={`dot ${w.live ? 'run' : 'ok'}`} />
    {w.live ? t('A match is being played: it is added round by round.') : w.status === 'adding' && w.adding ? t('Adding rounds: {done}/{total}', { done: w.adding.done, total: w.adding.total }) : t('Watching your replay folders')}
    {w.lastScan ? <span className="muted"> · {t('Last checked {ago}', { ago: ago(w.lastScan / 1000) })}</span> : null}
  </p>;
}
