// Improve: the focus loop (docs/COACHING.md). Every focus area ranked against the lobby, with the top ones marked
// as recommended; the player chooses any area as their focus, and the focus card follows it match by match against
// the numbers they had when they chose it, with the moments to review.
import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { DEFAULT_FILTER, proRows, select, typeGroup, type Row } from '../store/coach';
import {
  AREA, baselineOf, CLEAR, evaluate, fmtMeasure, LIKELY, progress,
  type AreaResult, type Change, type Measure, type MeasureResult, type Moment, type Progress,
} from '../store/focus';
import { refreshSight, sightRunning, useIndex, useLibraryRev } from '../store/library';
import { invoke } from '@tauri-apps/api/core';
import { setFocus, useProfiles, type Person } from '../store/profiles';
import { openInViewer } from '../store/viewer';
import { Scale } from './Gunfights';
import { mapName, when } from './Matches';

const KIND_KEY = 'r6replay.improve.kind';
type Kind = 'ranked' | 'all';
const day = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
const mmss = (s: number | null) => (s === null || s < 0 ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

function scaleMax(m: Measure, ...vs: number[]) {
  if (m.unit === '%') return 1;
  const top = Math.max(0, ...vs.filter(Number.isFinite));
  return m.unit === '°' ? Math.max(12, Math.ceil(top * 1.25)) : top > 0 ? top * 1.3 : 1;
}

function Verdict({ r }: { r: MeasureResult }) {
  if (!r.enough) return <span className="gverdict muted">{t('too little data yet')}</span>;
  if (r.good > CLEAR) return <span className="gverdict ok">▲ {t('better than the lobby')}</span>;
  if (r.good < -CLEAR) return <span className="gverdict bad">▼ {t('worse than the lobby')}</span>;
  if (r.good > LIKELY) return <span className="gverdict ok">△ {t('probably better than the lobby')}</span>;
  if (r.good < -LIKELY) return <span className="gverdict bad">▽ {t('probably worse than the lobby')}</span>;
  return <span className="gverdict muted">≈ {t('like the lobby')}</span>;
}

function MeasureRow({ r }: { r: MeasureResult }) {
  const f = (v: number) => fmtMeasure(r.m, v), max = scaleMax(r.m, r.me.v, r.lobby, r.pros);
  const unit = r.m.per === 'fight' ? t('{n} fights', { n: r.me.n }) : t('{n} rounds', { n: r.me.n });
  return <div className="gmetric">
    <div className="gmetric-text"><b>{t(r.m.label)}</b>
      <span className="muted small">{t(r.m.plain)} {r.m.better === 'high' ? t('Higher is better.') : t('Lower is better.')}</span></div>
    <div className="gmetric-chart">
      <Scale you={r.me.v} lobby={r.lobby} pros={r.pros} max={max} good={r.enough ? r.good : 0} label={f}
        title={`${t('You')} ${f(r.me.v)} · ${t('Lobby')} ${f(r.lobby)} · ${t('Pros')} ${f(r.pros)} · ${unit}`} />
      <div className="gmetric-nums small">
        <span className="gnum-you">{f(r.me.v)}</span><span className="muted">{t('lobby')} {f(r.lobby)}</span>
        <span className="muted">{t('pros')} {f(r.pros)}</span><span className="muted">{unit}</span><Verdict r={r} />
      </div>
    </div>
  </div>;
}

function Moments({ list, onOpen, max = 6 }: { list: Moment[]; onOpen: (r: Row, t?: number | null) => void; max?: number }) {
  // one chip per round: the first problem found in it
  const seen = new Set<string>(), out: Moment[] = [];
  for (const x of list) { const k = `${x.row.m.key}/${x.row.rf.n}`; if (seen.has(k)) continue; seen.add(k); out.push(x); if (out.length >= max) break; }
  if (!out.length) return null;
  return <div className="examples"><span className="muted small">{t('Watch:')}</span>
    {out.map((x) => <button key={`${x.row.m.key}${x.row.rf.n}`} className="chip" onClick={() => onOpen(x.row, x.t)}
      title={`${t(x.what)} · ${when(x.row.m.time)} · ${x.row.pf.op}`}>
      {day(x.row.m.time)} · {mapName(x.row.rf.map)} R{x.row.rf.n}{x.t !== null && x.t >= 0 ? ` · ${mmss(x.t)}` : ''}</button>)}</div>;
}

const TAG: Record<NonNullable<AreaResult['tag']>, [string, string]> = {
  recommended: ['Recommended', 'bad'], strength: ['Strength', 'ok'], thin: ['Not enough data', 'muted'],
};

function AreaCard({ a, isFocus, onChoose, onOpen, rows }: { a: AreaResult; isFocus: boolean; onChoose: () => void; onOpen: (r: Row, t?: number | null) => void; rows: Row[] }) {
  const [open, setOpen] = useState(a.tag === 'recommended');
  const moments = useMemo(() => (open ? a.area.measures.flatMap((m) => m.moments(rows)) : []), [open, a, rows]);
  return <article className={`farea ${a.tag ?? ''} ${isFocus ? 'focus' : ''}`}>
    <div className="farea-head">
      <button className="link farea-title" onClick={() => setOpen(!open)} aria-expanded={open}>
        <h3>{t(a.area.label)}</h3>
      </button>
      {a.tag && <span className={`tag ${TAG[a.tag][1]}`}>{t(TAG[a.tag][0])}</span>}
      {isFocus ? <span className="tag">{t('Your focus')}</span>
        : <button className="primary small" onClick={onChoose}>{t('Focus on this')}</button>}
    </div>
    {a.worst && a.worst.good < -LIKELY && <p className="small"><b>{t(a.worst.m.label)}</b>: {fmtMeasure(a.worst.m, a.worst.me.v)} <span className="muted">· {t('lobby')} {fmtMeasure(a.worst.m, a.worst.lobby)}</span></p>}
    {open && <>
      <p className="muted small">{t(a.area.plain)}</p>
      {a.results.map((r) => <MeasureRow key={r.m.id} r={r} />)}
      <p><b>{t('What to do')}:</b> {t(a.area.todo)}</p>
      <Moments list={moments} onOpen={onOpen} max={4} />
    </>}
  </article>;
}

const VERDICT: Record<Progress['verdict'], [string, string]> = {
  better: ['Improving', 'ok'], worse: ['Getting worse', 'bad'], same: ['No clear change yet', 'muted'], early: ['Too early to tell', 'muted'],
};

function ChangeRow({ c }: { c: Change }) {
  const f = (v: number) => fmtMeasure(c.m, v), max = scaleMax(c.m, c.base.v, c.now.v);
  const unit = c.m.per === 'fight' ? t('{n} fights', { n: c.now.n }) : t('{n} rounds', { n: c.now.n });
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

function Trend({ p, m }: { p: Progress; m: Measure }) {
  if (p.perMatch.length < 2) return null;
  const pts = p.perMatch.filter((x) => Number.isFinite(x.v));
  const base = p.changes[0]?.base.v;
  const top = Math.max(0, ...[base, ...pts.map((x) => x.v)].filter(Number.isFinite));
  const max = m.unit === '%' ? Math.min(1, Math.max(0.1, top * 1.3)) : scaleMax(m, top);
  const W = 480, H = 90, x = (i: number) => 20 + (i * (W - 40)) / Math.max(1, pts.length - 1), y = (v: number) => H - 14 - (v / max) * (H - 28);
  return <figure className="ftrend">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('{m}, match by match', { m: t(m.label) })}>
      {Number.isFinite(base) && <><line className="ftrend-base" x1={0} x2={W} y1={y(base)} y2={y(base)} /><text className="ftrend-lab" x={4} y={y(base) - 4}>{t('before')} {fmtMeasure(m, base)}</text></>}
      <polyline className="ftrend-line" points={pts.map((q, i) => `${x(i)},${y(q.v)}`).join(' ')} />
      {pts.map((q, i) => <circle key={q.key} className="ftrend-dot" cx={x(i)} cy={y(q.v)} r={4}>
        <title>{`${day(q.time)} · ${mapName(q.map)} · ${fmtMeasure(m, q.v)} · ${q.n}`}</title></circle>)}
    </svg>
    <figcaption className="muted small">{t('{m} so far, after each match since you chose this focus. The dashed line is where you started.', { m: t(m.label) })}</figcaption>
  </figure>;
}

function FocusCard({ res, p, onStop, onOpen }: { res: AreaResult; p: Progress; onStop: () => void; onOpen: (r: Row, t?: number | null) => void }) {
  const a = res.area;
  const [label, cls] = VERDICT[p.verdict];
  return <section className="card ffocus">
    <div className="farea-head">
      <div><p className="eyebrow">{t('Your focus')}</p><h2>{t(a.label)}</h2></div>
      <span className={`ffocus-verdict ${cls}`}>{t(label)}</span>
    </div>
    <p className="muted small">{p.matches ? t('{m} matches and {r} rounds since you chose it.', { m: p.matches, r: p.rows.length }) : t('No matches since you chose it yet. Play a few: each one shows up here when the watcher adds it.')}</p>
    <div className="ffocus-do">
      <p><b>{t('In your next matches')}:</b> {t(a.todo)}</p>
      <p><b>{t('Practice')}:</b> {t(a.practice)}</p>
    </div>
    {p.matches > 0 && <>
      <h3>{t('Since you chose it')}</h3>
      <div className="glegend small muted"><span><i className="gscale-you static" /> {t('Since then')}</span><span><i className="gscale-lobby static" /> {t('Before')}</span></div>
      {p.changes.map((c) => <ChangeRow key={c.m.id} c={c} />)}
      <Trend p={p} m={a.measures[0]} />
      <h3>{t('Moments to review')}</h3>
      {p.moments.length ? <Moments list={p.moments} onOpen={onOpen} max={8} /> : <p className="muted small">{t('Nothing to review in the matches since: well played.')}</p>}
    </>}
    {p.verdict === 'better' && <p className="ok">{t('You have improved here. Keep it going, or choose the next area below: this one stays in your history.')}</p>}
    <div className="ffocus-actions"><button className="link" onClick={onStop}>{t('Stop this focus')}</button></div>
  </section>;
}

export function ImproveScreen({ ctx }: { ctx: Ctx }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const people = useProfiles();
  const rev = useLibraryRev();
  const [pid, setPid] = useState<string | null>(null);
  const [kind, setKindState] = useState<Kind>(() => (localStorage.getItem(KIND_KEY) as Kind) || 'ranked');
  const setKind = (k: Kind) => { setKindState(k); localStorage.setItem(KIND_KEY, k); };
  useEffect(() => { if (!pid && people.length) setPid((people.find((p) => p.me) ?? people[0]).id); }, [people, pid]);
  const person = people.find((p) => p.id === pid);

  const indexes = useMemo(() => ({ mine, tier1 }), [mine, tier1, rev]);
  const hasRanked = useMemo(() => (mine?.matches ?? []).some((m) => ['ranked', 'soloduo'].includes(typeGroup(m, 'mine'))), [mine, rev]);
  const sel = useMemo(() => {
    if (!person) return null;
    const types = kind === 'ranked' && hasRanked ? ['ranked', 'soloduo'] as const : [];
    return select(indexes, new Set(person.accounts), { ...DEFAULT_FILTER, spaces: ['mine'], types: [...types] });
  }, [indexes, person, kind, hasRanked]);
  const pros = useMemo(() => proRows(tier1), [tier1, rev]);
  const areas = useMemo(() => (sel ? evaluate(sel.subject, sel.lobby, pros) : []), [sel, pros]);
  const focus = person?.focus;
  const prog = useMemo(() => (focus && sel ? progress(focus, sel.subject) : null), [focus, sel]);

  function openRound(r: Row, at?: number | null) {
    void openInViewer(r.space, r.m.key, `${r.m.title ?? mapName(r.m.map)} · ${when(r.m.time)} · R${r.rf.n}`, () => ctx.go('replays'), r.rf.n, at ?? undefined);
  }
  function choose(a: AreaResult) {
    if (!person || !sel) return;
    const final = focus && prog ? Object.fromEntries(prog.changes.map((c) => [c.m.id, c.now])) : {};
    void setFocus(person.id, { area: a.area.id, since: new Date().toISOString(), baseline: baselineOf(a.area, sel.subject) }, final);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function stop() {
    if (!person) return;
    void setFocus(person.id, null, prog ? Object.fromEntries(prog.changes.map((c) => [c.m.id, c.now])) : {});
  }

  const s = sel?.subject ?? [];
  return <div className="page improve">
    <header className="page-head">
      <div><p className="eyebrow">{t('My focus')}</p><h1>{person ? person.name : t('Improve')}</h1>
        <p className="muted">{t('Choose one thing to work on. The app ranks every area against the players in your matches and recommends where you lose the most, then follows your choice match by match.')}</p></div>
    </header>

    <div className="filters">
      {people.length > 1 && <select value={pid ?? ''} onChange={(e) => setPid(e.target.value)}>
        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
      {hasRanked && <div className="seg">
        <button aria-pressed={kind === 'ranked'} onClick={() => setKind('ranked')}>{t('Ranked')}</button>
        <button aria-pressed={kind === 'all'} onClick={() => setKind('all')}>{t('Every match type')}</button>
      </div>}
      <span className="muted small">{sel ? t('{m} matches · {r} rounds', { m: sel.matches.length, r: s.length }) : ''}</span>
    </div>

    {person && s.length > 0 && <SightNote rows={s} go={() => ctx.go('replays')} />}
    <ImproveBody person={person} s={s} areas={areas} prog={prog} onChoose={choose} onStop={stop} onOpen={openRound} />
  </div>;
}

/**
 * How many of the rounds have line of sight and space from the 3D maps: a prompt to build the maps when there are
 * none, else the coverage, with a way to add the rest now instead of 40 at a time between matches.
 */
function SightNote({ rows, go }: { rows: Row[]; go: () => void }) {
  const [levels, setLevels] = useState<number | null>(null);
  const [added, setAdded] = useState(0);
  useLibraryRev();
  useEffect(() => { invoke<{ levels: unknown[] }>('maps_status').then((x) => setLevels(x.levels.length), () => setLevels(null)); }, []);
  if (levels === null) return null;
  if (levels === 0) return <section className="card fsight">
    <p><b>{t('Six more measures need the 3D maps')}</b> {t('Holding the right angle, crossfires, being seen by two, the attacker time a roamer holds up, costly roams and hiding while the team fights all come from line of sight and walking distances on the maps. Build them once from your own Siege install; they stay on this computer.')}</p>
    <button className="primary" onClick={go}>{t('Build the 3D maps')}</button>
  </section>;
  const done = rows.filter((r) => (r.rf.sv ?? 0) > 0).length;
  const waiting = rows.filter((r) => r.rf.sv === undefined).length;
  if (!waiting) return null;
  const running = sightRunning();
  return <section className="card fsight">
    <p className="small">{t('Line of sight is in {d} of {n} rounds; {w} are waiting. They are added between matches, 40 at a time, or now (about 1.5 s a round).', { d: done, n: rows.length, w: waiting })}</p>
    <button disabled={running} onClick={() => { setAdded(0); void refreshSight('mine', { onRound: () => setAdded((x) => x + 1) }); }}>
      {running ? t('Adding… {n} rounds so far', { n: added }) : t('Add the rest now')}</button>
  </section>;
}

/** The page below the filters: the focus card, the areas and the earlier focus. Takes plain data, so it can be
 * rendered without the app's stores. */
export function ImproveBody({ person, s, areas, prog, onChoose, onStop, onOpen }: {
  person: Person | undefined; s: Row[]; areas: AreaResult[]; prog: Progress | null;
  onChoose: (a: AreaResult) => void; onStop: () => void; onOpen: (r: Row, t?: number | null) => void;
}) {
  const focus = person?.focus;
  const focusRes = focus ? areas.find((a) => a.area.id === focus.area) : undefined;
  const rec = areas.filter((a) => a.tag === 'recommended');
  const choose = onChoose, stop = onStop, openRound = onOpen;
  return <>
  {!person ? <section className="card"><p className="muted">{t('Your matches appear here once the watcher has added some.')}</p></section>
    : !s.length ? <section className="card"><p className="muted">{t('No rounds of {name} yet. Play a match, or pick another match type.', { name: person.name })}</p></section> : <>
      {focusRes && prog && <FocusCard res={focusRes} p={prog} onStop={stop} onOpen={openRound} />}
      {!focus && <section className="card fintro">
        <h2>{t('Choose your focus')}</h2>
        <p>{rec.length ? t('Recommended for you: {areas}. These are where you are furthest behind the players in your matches, weighted by how much each area decides rounds. You can choose any area.', { areas: rec.map((a) => t(a.area.label)).join(', ') })
          : t('Nothing is clearly behind the players in your matches. Choose any area you want to sharpen.')}</p>
        <p className="muted small">{t('One focus at a time works best: you play a few matches with it in mind, and this page shows whether the numbers moved.')}</p>
      </section>}
      <section className="card">
        <h2>{focus ? t('Every area') : t('Areas to work on')}</h2>
        <div className="glegend small muted">
          <span><i className="gscale-you static" /> {t('You')}</span><span><i className="gscale-lobby static" /> {t('Lobby')}</span>
          <span><i className="gscale-pros static" /> {t('Pros')}</span>
          <span><i className="gscale-gap ok static" /><i className="gscale-gap bad static" /> {t('your gap to the lobby: green better, red worse')}</span>
        </div>
        {areas.map((a) => <AreaCard key={a.area.id} a={a} rows={s} isFocus={focus?.area === a.area.id} onChoose={() => choose(a)} onOpen={openRound} />)}
        <p className="muted small">{t('Lobby: the other players of your matches, about your level. Pros: thousands of rounds from top pro matches. Measures marked “3D maps” use line of sight and walking distances from the 3D maps built on this computer (Replays, 3D); they count only rounds on maps that have one.')}</p>
      </section>
      {(person.focusHistory?.length ?? 0) > 0 && <section className="card">
        <h2>{t('Earlier focus')}</h2>
        <ul className="fhist">{[...person.focusHistory!].reverse().map((h) => {
          const area = AREA.get(h.area);
          if (!area) return null;
          const m = area.measures[0], b = h.baseline[m.id], f = h.final[m.id];
          return <li key={h.since}><b>{t(area.label)}</b> <span className="muted small">{day(h.since)} – {day(h.until)}</span>
            {b && f && Number.isFinite(f.v) ? <span className="small"> · {t(m.label)}: {fmtMeasure(m, b.v)} → {fmtMeasure(m, f.v)}</span> : null}</li>;
        })}</ul>
      </section>}
    </>}
  </>;
}
