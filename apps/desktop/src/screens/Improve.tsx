// My focus: the focus loop (docs/COACHING.md). Where the player stands in every area against the lobby (one chart),
// the top areas as recommendations, and once a focus is chosen, how it went match by match against the numbers
// they had when they chose it, with what to do next and the moments to review.
import { useMemo, useState } from 'react';
import type { Ctx } from '../App';
import { matchDay, shortDay, t } from '../i18n';
import { DEFAULT_FILTER, proRows, select, typeGroup, type Row } from '../store/coach';
import {
  AREA, CLEAR, evaluate, fmtMeasure, leadOf, LIKELY, progress, TIERS,
  type AreaResult, type Tier, type Change, type Measure, type MeasureResult, type Moment, type Progress,
} from '../store/focus';
import { alsoBehind, finalOf, focusOn } from '../store/autofocus';
import { refreshSight, useIndex, useLibraryRev, useSight } from '../store/library';
import { useMaps } from '../store/maps';
import { AskAiButton } from '../AskAi';
import { DOWNLOAD_URL, WEB } from '../platform';
import { setFocus, setTier, useProfiles, type Person } from '../store/profiles';
import { openInViewer } from '../store/viewer';
import { Empty, Icon, mmss, Seg } from '../ui';
import { LessonSteps } from '../CoachNotes';
import { Scale } from './Gunfights';
import { choosePlayer, useActivePlayer } from '../store/player';
import { mapName, when } from './Matches';

const KIND_KEY = 'r6replay.improve.kind';
type Kind = 'ranked' | 'all';
const day = shortDay, mday = matchDay;
type Open = (r: Row, t?: number | null) => void;

function scaleMax(m: Measure, ...vs: number[]) {
  if (m.unit === '%') return 1;
  const top = Math.max(0, ...vs.filter(Number.isFinite));
  return m.unit === '°' ? Math.max(12, Math.ceil(top * 1.25)) : top > 0 ? top * 1.3 : 1;
}

/** An area's standing against the lobby in one number: its measures' z (positive: ahead), averaged, held to ±4. */
const standing = (a: AreaResult) => {
  const j = a.results.filter((r) => r.enough);
  if (!j.length) return null;
  return Math.max(-4, Math.min(4, j.reduce((s, r) => s + r.good, 0) / j.length));
};

const countOf = (m: Measure, n: number) => (m.per === 'fight' ? t('{n} fights', { n }) : m.per === 'time' ? t('{n} times', { n }) : t('{n} rounds', { n }));

function verdictOf(r: MeasureResult): [string, string] {
  if (r.m.context) return ['for context', 'muted'];
  if (!r.enough) return ['too little data yet', 'muted'];
  if (r.good > CLEAR) return ['better than the lobby', 'ok'];
  if (r.good < -CLEAR) return ['worse than the lobby', 'bad'];
  if (r.good > LIKELY) return ['probably better than the lobby', 'ok'];
  if (r.good < -LIKELY) return ['probably worse than the lobby', 'bad'];
  return ['like the lobby', 'muted'];
}

function MeasureRow({ r }: { r: MeasureResult }) {
  const f = (v: number) => fmtMeasure(r.m, v), max = scaleMax(r.m, r.me.v, r.lobby, r.pros);
  const unit = countOf(r.m, r.me.n);
  const [v, cls] = verdictOf(r);
  return <div className="gmetric">
    <div className="gmetric-text"><b>{t(r.m.label)}</b>
      <span className="muted small">{t(r.m.plain)} {r.m.better === 'high' ? t('Higher is better.') : t('Lower is better.')}</span></div>
    <div className="gmetric-chart">
      <Scale you={r.me.v} lobby={r.lobby} pros={r.pros} max={max} good={r.enough && !r.m.context ? r.good : 0} label={f}
        title={`${t('You')} ${f(r.me.v)} · ${t('Lobby')} ${f(r.lobby)} · ${t('Pros')} ${f(r.pros)} · ${unit}`} />
      <div className="gmetric-nums small">
        <span className="gnum-you">{f(r.me.v)}</span><span className="muted">{t('lobby')} {f(r.lobby)}</span>
        <span className="muted">{t('pros')} {f(r.pros)}</span><span className="muted">{unit}</span><span className={`gverdict ${cls}`}>{t(v)}</span>
      </div>
    </div>
  </div>;
}

/** Moments as a play list: one per round, the first problem found in it. */
function MomentList({ list, onOpen, max = 6 }: { list: Moment[]; onOpen: Open; max?: number }) {
  const seen = new Set<string>(), out: Moment[] = [];
  for (const x of list) { const k = `${x.row.m.key}/${x.row.rf.n}`; if (seen.has(k)) continue; seen.add(k); out.push(x); if (out.length >= max) break; }
  if (!out.length) return null;
  return <ul className="moments">{out.map((x) => <li key={`${x.row.m.key}${x.row.rf.n}`}>
    <button className="moment" onClick={() => onOpen(x.row, x.t)} title={t('Watch from 3 s before')}><Icon name="play" size={18} />
      <span><b>{mapName(x.row.rf.map)}, {t('Round {n}', { n: x.row.rf.n })}{x.t !== null && x.t >= 0 ? `, ${mmss(x.t)}` : ''}</b><span className="muted small">{t(x.what)}</span></span>
      <span className="grow" /><span className="muted small nowrap">{x.row.pf.op}, {mday(x.row.m.time)}</span></button>
  </li>)}</ul>;
}

const TAG: Record<NonNullable<AreaResult['tag']>, [string, string]> = {
  recommended: ['Recommended', 'bad'], strength: ['Strength', 'ok'], thin: ['Not enough data', 'muted'],
};

/** Every area on one chart: a bar left of the centre where the player is behind the lobby, right where ahead. A row
 * opens its measures, what to do and the moments. */
function Standing({ areas, focus, rows, onChoose, onOpen }: { areas: AreaResult[]; focus?: string; rows: Row[]; onChoose: (a: AreaResult) => void; onOpen: Open }) {
  const [open, setOpen] = useState<string | null>(null);
  const sorted = useMemo(() => [...areas].sort((a, b) => (standing(a) ?? 99) - (standing(b) ?? 99)), [areas]);
  return <section className="card standing">
    <div className="card-head"><h2>{t('Where you stand')}</h2>
      <span className="muted small">{t('Each area against the players in your matches. Click one for its numbers.')}</span></div>
    <div className="st-axis muted small"><span>{t('Behind the lobby')}</span><span>{t('Like the lobby')}</span><span>{t('Ahead')}</span></div>
    <ul className="st-list">{sorted.map((a) => {
      const s = standing(a);
      const isOpen = open === a.area.id;
      return <li key={a.area.id} className={`${isOpen ? 'open' : ''} ${focus === a.area.id ? 'is-focus' : ''}`}>
        <button className="st-row" onClick={() => setOpen(isOpen ? null : a.area.id)} aria-expanded={isOpen}>
          <span className="st-name"><b>{t(a.area.label)}</b>
            {focus === a.area.id ? <span className="chip chip-focus">{t('Your focus')}</span> : a.tag && <span className={`st-tag ${TAG[a.tag][1]}`}>{t(a.tag === 'recommended' && (s ?? 0) > 0 ? 'One weak spot' : TAG[a.tag][0])}</span>}</span>
          <span className="st-bar">
            <i className="st-mid" />
            {s !== null ? <i className={`st-fill ${s < 0 && (a.tag === 'recommended' || s < -LIKELY) ? 'bad' : s > 0 && (a.tag === 'strength' || s > LIKELY) ? 'ok' : ''}`} style={s < 0 ? { right: '50%', width: `${(-s / 4) * 50}%` } : { left: '50%', width: `${(s / 4) * 50}%` }} />
              : <i className="st-none">{t('not enough data')}</i>}
          </span>
          <Icon name={isOpen ? 'up' : 'down'} size={16} className="muted" />
        </button>
        {isOpen && <AreaDetail a={a} rows={rows} isFocus={focus === a.area.id} onChoose={() => onChoose(a)} onOpen={onOpen} />}
      </li>;
    })}</ul>
  </section>;
}

function AreaDetail({ a, rows, isFocus, onChoose, onOpen }: { a: AreaResult; rows: Row[]; isFocus: boolean; onChoose: () => void; onOpen: Open }) {
  const moments = useMemo(() => a.area.measures.flatMap((m) => m.moments(rows)), [a, rows]);
  return <div className="st-detail">
    <LessonSteps res={a} />
    <div className="fdo flat">
      <div className="todo"><Icon name="bulb" size={18} /><div><b>{t('What to do')}</b><p>{t(a.area.todo)}</p></div></div>
      <div className="todo"><Icon name="focus" size={18} /><div><b>{t('Practice')}</b><p>{t(a.area.practice)}</p></div></div>
    </div>
    {moments.length > 0 && <><h3>{t('Moments to review')}</h3><MomentList list={moments} onOpen={onOpen} max={4} /></>}
    <details className="numbers"><summary>{t('Every number of this area ({n})', { n: a.results.length })}</summary>
    <div className="glegend small muted">
      <span><i className="gscale-you static" /> {t('You')}</span><span><i className="gscale-lobby static" /> {t('Lobby')}</span>
      <span><i className="gscale-pros static" /> {t('Pros')}</span>
    </div>
    {a.results.map((r) => <MeasureRow key={r.m.id} r={r} />)}
    {a.area.measures.map((m) => { const x = m.note?.(rows); return x ? <p key={m.id} className="note">{t(x.text, x.values)}</p> : null; })}
    </details>
    {!isFocus && <div><button className="primary" onClick={onChoose}><Icon name="focus" size={16} />{t('Make this my focus')}</button></div>}
  </div>;
}

/** The areas behind the lobby besides the focus, each with the number that put it there and one button. */
function Recommend({ areas, focus, onChoose }: { areas: AreaResult[]; focus?: string; onChoose: (a: AreaResult) => void }) {
  const rec = alsoBehind(areas, focus);
  if (focus && !rec.length) return null;
  return <section className="recommend">
    <div className="rec-intro">
      <h2>{focus ? t('Also worth an eye') : rec.length ? t('Pick one thing to work on') : t('Nothing is clearly behind')}</h2>
      <p className="muted">{focus ? t('You are behind the players in your matches here too, though less clearly or in what decides fewer rounds. One focus at a time works best, but you can switch to any of them.')
        : rec.length ? t('Something here is behind the players in your matches, but not clearly enough for the app to pick it. Choose one, or play on: the app picks as soon as something stands out.')
          : t('Nothing is clearly behind the players in your matches. Choose any area below that you want to sharpen.')}</p>
    </div>
    {rec.length > 0 && <div className="rec-cards">{rec.map((a, i) => {
      const w = a.worst!;
      return <article key={a.area.id} className="rec-card">
        <h3>{t(a.area.label)}</h3>
        <p className="muted small">{t(a.area.plain)}</p>
        <div className="rec-num">
          <span className="muted small">{t(w.m.label)}</span>
          <div><b className="bad">{fmtMeasure(w.m, w.me.v)}</b><span className="muted"> {t('lobby')} {fmtMeasure(w.m, w.lobby)}</span></div>
          <Scale you={w.me.v} lobby={w.lobby} pros={w.pros} max={scaleMax(w.m, w.me.v, w.lobby, w.pros)} good={w.good} label={(v) => fmtMeasure(w.m, v)} title={t(w.m.label)} />
        </div>
        <p className="small"><b>{t('What to do')}:</b> {t(a.area.todo)}</p>
        <button className={i === 0 && !focus ? 'primary' : 'ghost'} onClick={() => onChoose(a)}><Icon name="focus" size={16} />{t('Focus on this')}</button>
      </article>;
    })}</div>}
  </section>;
}

const VERDICT: Record<Progress['verdict'], [string, string, 'up' | 'down' | 'focus']> = {
  better: ['Improving', 'ok', 'up'], worse: ['Getting worse', 'bad', 'down'], same: ['No clear change yet', 'muted', 'focus'], early: ['Too early to tell', 'muted', 'focus'],
};

function ChangeRow({ c }: { c: Change }) {
  const f = (v: number) => fmtMeasure(c.m, v), max = scaleMax(c.m, c.base.v, c.now.v);
  const unit = countOf(c.m, c.now.n);
  return <div className="gmetric">
    <div className="gmetric-text"><b>{t(c.m.label)}</b><span className="muted small">{c.m.better === 'high' ? t('Higher is better.') : t('Lower is better.')}</span></div>
    <div className="gmetric-chart">
      <Scale you={c.now.v} lobby={c.base.v} max={max} good={c.verdict === 'early' ? 0 : c.good} label={f}
        title={`${t('Since you chose it')} ${f(c.now.v)} · ${t('Before')} ${f(c.base.v)} · ${unit}`} />
      <div className="gmetric-nums small">
        <span className="gnum-you">{f(c.now.v)}</span><span className="muted">{t('before')} {f(c.base.v)}</span><span className="muted">{unit}</span>
        <span className={`gverdict ${VERDICT[c.verdict][1]}`}>{t(VERDICT[c.verdict][0])}</span>
      </div>
    </div>
  </div>;
}

/** The headline measure so far after each match since the focus began, against where the player started. */
function Trend({ p, m }: { p: Progress; m: Measure }) {
  const pts = p.perMatch.filter((x) => Number.isFinite(x.v));
  if (pts.length < 2) return <div className="ftrend-empty muted small">{t('The line appears after two matches with this focus.')}</div>;
  const base = p.changes[0]?.base.v;
  const vals = [base, ...pts.map((x) => x.v)].filter(Number.isFinite);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.25; lo -= pad; hi += pad;
  if (m.unit === '%') { lo = Math.max(0, lo); hi = Math.min(1, hi); }
  const W = 520, H = 170, L = 8, R = 8, T = 14, B = 22;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, pts.length - 1), y = (v: number) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
  const good = (v: number) => (m.better === 'high' ? v >= base : v <= base);
  const line = pts.map((q, i) => `${x(i).toFixed(1)},${y(q.v).toFixed(1)}`).join(' ');
  return <figure className="ftrend2">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('{m}, match by match', { m: t(m.label) })}>
      {Number.isFinite(base) && <><line className="ftrend-base" x1={0} x2={W} y1={y(base)} y2={y(base)} /><text className="ftrend-lab" x={W - 4} y={y(base) - 6} textAnchor="end">{t('where you started')} {fmtMeasure(m, base)}</text></>}
      <polyline points={line} fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((q, i) => <circle key={q.key} cx={x(i)} cy={y(q.v)} r={i === pts.length - 1 ? 5.5 : 3.5} className={`ftrend-pt ${Number.isFinite(base) ? (good(q.v) ? 'ok' : 'bad') : ''}`}>
        <title>{`${mday(q.time)} · ${mapName(q.map)} · ${fmtMeasure(m, q.v)}`}</title></circle>)}
      <text className="ftrend-lab" x={L} y={H - 6}>{mday(pts[0].time)}</text>
      <text className="ftrend-lab" x={W - R} y={H - 6} textAnchor="end">{mday(pts[pts.length - 1].time)}</text>
    </svg>
    <figcaption className="muted small">{t('{m} so far, after each match with this focus.', { m: t(m.label) })}</figcaption>
  </figure>;
}

function FocusHero({ res, p, since, auto, onStop, onOpen }: { res: AreaResult; p: Progress; since: string; auto?: boolean; onStop: () => void; onOpen: Open }) {
  const a = res.area, head = p.changes[0];
  const [label, cls, icon] = VERDICT[p.verdict];
  return <>
    <section className="card">
      <div className="fhero">
        <div>
          <p className="muted">{t(auto ? 'Picked for you on {d}. Change it below whenever you like.' : 'Your focus since {d}', { d: day(since) })}</p>
          <h1>{t(a.label)}</h1>
          <p className={`fhero-verdict ${cls}`}>{icon !== 'focus' && <Icon name={icon} size={18} />}{t(label)}</p>
          <p className="muted">{p.matches ? t('{m} matches and {r} rounds with this focus.', { m: p.matches, r: p.rows.length }) : t('No matches with this focus yet. Play a few: each one shows up here a few minutes after it ends.')}</p>
          {head && <div className="fhero-num">
            <div><span className="muted small">{t('Before')}</span><b className="muted">{fmtMeasure(head.m, head.base.v)}</b></div>
            <Icon name="right" size={22} className="muted" />
            <div><span className="muted small">{t('Now')}</span><b className={head.verdict === 'better' ? 'ok' : head.verdict === 'worse' ? 'bad' : ''}>{fmtMeasure(head.m, head.now.v)}</b></div>
            <span className="muted small fhero-what">{t(head.m.label)}</span>
          </div>}
        </div>
        <Trend p={p} m={head.m} />
      </div>
      <div className="fdo">
        <div className="todo"><Icon name="bulb" size={20} /><div><b>{t('In your next matches')}</b><p>{t(head?.m.advice ?? a.todo)}</p></div></div>
        <div className="todo"><Icon name="focus" size={20} /><div><b>{t('Practice')}</b><p>{t(head?.m.drill ?? a.practice)}</p></div></div>
      </div>
    </section>

    <section className="card">
      <div className="card-head"><h2>{t('How to get better at this')}</h2><span className="muted small">{t('In the order coaches teach it, with your number for each step')}</span></div>
      <LessonSteps res={res} />
    </section>

    {p.matches > 0 && <div className="fsplit">
      <section className="card">
        <div className="card-head"><h2>{t('Since you chose it')}</h2></div>
        <div className="glegend small muted"><span><i className="gscale-you static" /> {t('Since then')}</span><span><i className="gscale-lobby static" /> {t('Before')}</span></div>
        {p.changes.filter((c) => !c.m.context).map((c) => <ChangeRow key={c.m.id} c={c} />)}
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('Moments to review')}</h2></div>
        {p.moments.length ? <MomentList list={p.moments} onOpen={onOpen} max={8} /> : <p className="muted">{t('Nothing to review in the matches since: well played.')}</p>}
      </section>
    </div>}
    {p.verdict === 'better' && <p className="note"><Icon name="up" size={16} /> {t('You have improved here. Keep it going, or choose the next area below: this one stays in your history.')}</p>}
    {!auto && <div className="fstop"><button className="link" onClick={onStop}>{t('Let the app choose')}</button></div>}
  </>;
}

export function ImproveScreen({ ctx }: { ctx: Ctx }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const people = useProfiles();
  const rev = useLibraryRev();
  const active = useActivePlayer(people, mine?.matches);
  const pid = active?.id ?? null, setPid = choosePlayer;
  const [kind, setKindState] = useState<Kind>(() => (localStorage.getItem(KIND_KEY) as Kind) || 'ranked');
  const setKind = (k: Kind) => { setKindState(k); localStorage.setItem(KIND_KEY, k); };
  const person = people.find((p) => p.id === pid);

  const indexes = useMemo(() => ({ mine, tier1 }), [mine, tier1, rev]);
  const hasRanked = useMemo(() => (mine?.matches ?? []).some((m) => ['ranked', 'soloduo'].includes(typeGroup(m, 'mine'))), [mine, rev]);
  const sel = useMemo(() => {
    if (!person) return null;
    const types = kind === 'ranked' && hasRanked ? ['ranked', 'soloduo'] as const : [];
    return select(indexes, new Set(person.accounts), { ...DEFAULT_FILTER, spaces: ['mine'], types: [...types] });
  }, [indexes, person, kind, hasRanked]);
  const pros = useMemo(() => proRows(tier1), [tier1, rev]);
  const areas = useMemo(() => (sel ? evaluate(sel.subject, sel.lobby, pros, person?.tier) : []), [sel, pros, person?.tier]);
  const focus = person?.focus;
  const prog = useMemo(() => (focus && sel ? progress(focus, sel.subject, sel.lobby) : null), [focus, sel]);

  function openRound(r: Row, at?: number | null) { // from the player's own side
    void openInViewer(r.space, r.m.key, `${r.m.title ?? mapName(r.m.map)}, ${when(r.m.time)}, R${r.rf.n}`, () => ctx.go('replays'), r.rf.n, at ?? undefined, r.pf.u);
  }
  function choose(a: AreaResult) {
    if (!person || !sel) return;
    void setFocus(person.id, focusOn(a, sel), finalOf(prog), !!prog?.matches);
    document.querySelector('.main')?.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function stop() {
    if (!person) return;
    void setFocus(person.id, null, finalOf(prog), !!prog?.matches);
  }

  const s = sel?.subject ?? [];
  return <div className="page improve">
    <header className="page-head">
      {focus ? <h2>{t('My focus')}</h2> : <h1>{t('My focus')}</h1>}
      <div className="actions">
        {people.length > 1 && <select value={pid ?? ''} onChange={(e) => setPid(e.target.value)} aria-label={t('Player')}>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        {hasRanked && <Seg value={kind} onChange={setKind} label={t('Match types')} options={[['ranked', t('Ranked')], ['all', t('Every match type')]]} />}
        {person && <select value={person.tier ?? ''} onChange={(e) => void setTier(person.id, (e.target.value || undefined) as Tier | undefined)} aria-label={t('Your rank')}
          title={t('Orders the areas for your rank. Replays do not say it, and the numbers stay the same.')}>
          <option value="">{t('Your rank…')}</option>{TIERS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>}
        <span className="muted small">{sel ? t('{m} matches, {r} rounds', { m: sel.matches.length, r: s.length }) : ''}</span>
        {person && sel && s.length > 0 && <AskAiButton input={() => ({ sel, areas, pros, tier: person.tier, focus, progress: prog, history: person.focusHistory, what: kind === 'ranked' && hasRanked ? 'ranked matches' : 'matches' })} />}
      </div>
    </header>
    <ImproveBody person={person} s={s} areas={areas} prog={prog} onChoose={choose} onStop={stop} onOpen={openRound} />
    {person && s.length > 0 && <SightNote rows={s} go={() => ctx.go('settings')} />}
  </div>;
}

/**
 * How many of the rounds have line of sight and space from the 3D maps: a prompt to build the maps when there are
 * none, else the coverage, with a way to add the rest now instead of 150 at a time between matches.
 */
function SightNote({ rows, go }: { rows: Row[]; go: () => void }) {
  const { disk } = useMaps(), sight = useSight();
  useLibraryRev();
  if (disk.kind !== 'read') return null;
  if (!disk.status.levels.length) return <section className="card fsight">
    <Icon name="cube" size={24} className="muted" />
    <p><b>{t('About half of the coaching needs the 3D maps')}</b> {t('Crosshair height, corners, crossfires, trades and most of the death review come from line of sight and walking distances on the maps. Build them once from your own Siege install; they stay on this computer.')}</p>
    {WEB ? <a className="primary btn-link" href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('Get the desktop app')}</a> : <button className="primary" onClick={go}>{t('Build the 3D maps')}</button>}
  </section>;
  const done = rows.filter((r) => (r.rf.sv ?? 0) > 0).length;
  const waiting = rows.filter((r) => r.rf.sv === undefined).length;
  if (!waiting) return null;
  return <section className="card fsight">
    <Icon name="cube" size={24} className="muted" />
    <p className="small">{t('Line of sight is in {d} of {n} rounds; {w} still to do. They are added between matches, 150 at a time, or now (about 1.5 s a round).', { d: done, n: rows.length, w: waiting })}</p>
    <button disabled={sight.kind === 'running'} onClick={() => void refreshSight('mine')}>
      {sight.kind === 'running' ? t('Adding… {n} rounds so far', { n: sight.done }) : t('Add the rest now')}</button>
  </section>;
}

/** The page below the header: the focus (or the recommendations), where the player stands, and the earlier focus.
 * Takes plain data, so it can be rendered without the app's stores. */
export function ImproveBody({ person, s, areas, prog, onChoose, onStop, onOpen }: {
  person: Person | undefined; s: Row[]; areas: AreaResult[]; prog: Progress | null;
  onChoose: (a: AreaResult) => void; onStop: () => void; onOpen: Open;
}) {
  const focus = person?.focus;
  const focusRes = focus ? areas.find((a) => a.area.id === focus.area) : undefined;
  if (!person) return <Empty icon="focus" title={t('No player yet')}><p className="muted">{t('Your matches appear here once the watcher has added some.')}</p></Empty>;
  if (!s.length) return <Empty icon="focus" title={t('No rounds yet')}><p className="muted">{t('No rounds of {name} yet. Play a match, or pick another match type.', { name: person.name })}</p></Empty>;
  return <>
    {focus && focusRes && prog ? <FocusHero res={focusRes} p={prog} since={focus.since} auto={focus.auto} onStop={onStop} onOpen={onOpen} /> : null}
    <Recommend areas={areas} focus={focus?.area} onChoose={onChoose} />
    <Standing areas={areas} focus={focus?.area} rows={s} onChoose={onChoose} onOpen={onOpen} />
    <p className="muted small">{t('Lobby: the other players of your matches, about your level. Pros: thousands of rounds from top pro matches. Measures marked “3D maps” use line of sight and walking distances from the 3D maps built on this computer (Settings); they count only rounds on maps that have one.')}</p>
    {(person.focusHistory?.length ?? 0) > 0 && <section className="card">
      <div className="card-head"><h2>{t('Earlier focus')}</h2></div>
      <ol className="fhist2">{[...person.focusHistory!].reverse().map((h) => {
        const area = AREA.get(h.area);
        if (!area) return null;
        const m = leadOf(h)!, b = h.baseline[m.id], f = h.final[m.id];
        const better = b && f && Number.isFinite(f.v) && Number.isFinite(b.v) ? (m.better === 'high' ? f.v > b.v : f.v < b.v) : null;
        return <li key={h.since}><i className={`fh-dot ${better === null ? '' : better ? 'ok' : 'bad'}`} />
          <div><b>{t(area.label)}</b> <span className="muted small">{day(h.since)} – {day(h.until)}</span>
            {b && f && Number.isFinite(f.v) ? <div className="small">{t(m.label)}: {fmtMeasure(m, b.v)} → <b className={better ? 'ok' : 'bad'}>{fmtMeasure(m, f.v)}</b></div> : null}</div></li>;
      })}</ol>
    </section>}
  </>;
}
