// The coach's words on the screens: the lesson of a match, its notes round by round (store/notes.ts), and the steps of
// a focus area with the player's own number beside each (store/lessons.ts).
import { openUrl } from '@tauri-apps/plugin-opener';
import { t } from './i18n';
import type { Row } from './store/coach';
import { AREA, fmtMeasure, LIKELY, type AreaId, type AreaResult, type Moment } from './store/focus';
import { AIM_DRILL, COACHES, LESSONS } from './store/lessons';
import type { MatchLesson, Note, RoundNotes } from './store/notes';
import { rawAim } from './store/steady';
import { Icon, mmss } from './ui';

type Open = (row: Row, at: number | null) => void;

const what = (x: { what: string; values?: Record<string, string | number> }) => t(x.what, x.values);

function LessonMoments({ l, onWatch, max }: { l: MatchLesson; onWatch: Open; max: number }) {
  return <ul className="moments">{l.at.slice(0, max).map((x) => <li key={`${x.row.rf.n}/${x.t}`}>
    <button className="moment" onClick={() => onWatch(x.row, x.t)} title={t('Watch from 3 s before')}><Icon name="play" size={18} />
      <span><b>{t('Round {n}', { n: x.row.rf.n })}, {mmss(x.t)}</b><span className="muted small">{what(x)}</span></span></button></li>)}</ul>;
}

/** The one thing to take from a match: what came back most, why it costs rounds, and what to do about it. */
export function LessonCard({ l, rounds, focus, onWatch, onFocus, short }: { l: MatchLesson; rounds: number; focus?: AreaId; onWatch: Open; onFocus?: () => void; short?: boolean }) {
  const count = l.rounds > 1 ? t('In {n} of your {of} rounds', { n: l.rounds, of: rounds }) : t('Once, but it cost you');
  const head = <><p className="lesson-count">{count}{focus === l.area ? `, ${t('your focus')}` : ''}</p><h3 className="lesson-title">{t(l.title)}</h3></>;
  if (short) return <>{head}<p>{t(l.measure.advice ?? AREA.get(l.area)!.todo)}</p><LessonMoments l={l} onWatch={onWatch} max={2} /></>;
  return <section className="card lesson">
    <div className="card-head"><h2>{t('Take this into your next match')}</h2>
      {onFocus ? <button className="link" onClick={onFocus}>{t(AREA.get(l.area)!.label)}<Icon name="right" size={14} /></button> : <span className="muted small">{t(AREA.get(l.area)!.label)}</span>}</div>
    <div className="lesson-body">
      <div>{head}<p className="muted">{t(l.why)}</p></div>
      <div className="lesson-do">
        <div className="todo"><Icon name="bulb" size={20} /><div><b>{t('Do this instead')}</b><p>{t(l.measure.advice ?? AREA.get(l.area)!.todo)}</p></div></div>
        {l.measure.drill && <div className="todo"><Icon name="focus" size={20} /><div><b>{t('Practice')}</b><p>{t(l.measure.drill)}</p></div></div>}
      </div>
      <div><LessonMoments l={l} onWatch={onWatch} max={4} /></div>
    </div>
  </section>;
}

const TONE: Record<Note['tone'], ['up' | 'down' | 'bolt', string, string]> = {
  good: ['up', 'ok', 'Worth repeating'], fix: ['down', 'bad', 'Do differently'], risk: ['bolt', 'warn', 'It worked, but it was a gamble'],
};

/** A match's notes by round, and the moments of the player's focus that the notes do not already show. */
export function RoundNotesCard({ list, focus, focusLabel, onWatch }: { list: RoundNotes[]; focus: Moment[]; focusLabel?: string; onWatch: Open }) {
  return <section className="card">
    <div className="card-head"><h2>{t('Round notes')}</h2><span className="muted small">{t('Besides your deaths')}</span></div>
    {!list.length && !focus.length && <p className="muted">{t('Nothing to review here beyond your deaths.')}</p>}
    <ol className="rnotes">{list.map(({ row, notes }) => <li key={row.rf.n}>
      <div className="rnotes-head"><b>{t('Round {n}', { n: row.rf.n })}</b><span className="muted small">{row.pf.side === 'A' ? t('Attack') : t('Defence')}, {row.pf.op}</span></div>
      <ul className="moments">{notes.map((n) => <li key={`${n.id}${n.t}`}>
        <button className="moment" onClick={() => onWatch(row, n.t)} title={`${t(TONE[n.tone][2])}. ${t('Watch from 3 s before')}`}>
          <Icon name={TONE[n.tone][0]} size={18} className={TONE[n.tone][1]} />
          <span><span><b>{mmss(n.t)}</b> {what(n)}</span>{n.fix && <span className="muted small">{t(n.fix)}</span>}</span></button></li>)}</ul>
    </li>)}</ol>
    {focus.length > 0 && <><h3 className="good-head">{t('Your focus')}{focusLabel ? `: ${t(focusLabel)}` : ''}</h3>
      <ul className="moments">{focus.map((x) => <li key={`${x.row.rf.n}${x.what}${x.t}`}>
        <button className="moment" onClick={() => onWatch(x.row, x.t)} title={t('Watch from 3 s before')}><Icon name="play" size={18} />
          <span><b>{t('Round {n}', { n: x.row.rf.n })}{x.t !== null && x.t >= 0 ? `, ${mmss(x.t)}` : ''}</b><span className="muted small">{t(x.what)}</span></span></button></li>)}</ul></>}
  </section>;
}

/** How coaches teach an area, step by step, with the player's number for the steps a replay can check. */
export function LessonSteps({ res }: { res: AreaResult }) {
  const l = LESSONS[res.area.id];
  return <div className="lsteps">
    <p>{t(l.why)}{l.coaches && <> <span className="muted small">{t('Taught by {n} of the {of} coaches we studied.', { n: l.coaches, of: COACHES })}</span></>}</p>
    <ol>{l.steps.map((s) => {
      const r = s.see ? res.results.find((x) => x.m.id === s.see) : undefined;
      const cls = !r || !r.enough || r.m.context ? '' : r.good <= -LIKELY ? 'bad' : r.good >= LIKELY ? 'ok' : '';
      return <li key={s.do}><span>{t(s.do)}</span>
        {r ? <span className="lstep-num" title={`${t(r.m.label)}. ${t(r.m.plain)}`}><span className="muted small">{t(r.m.label)}</span>
          <span>{r.enough ? <><b className={cls}>{fmtMeasure(r.m, r.me.v)}</b> <span className="muted small">{t('lobby {v}', { v: fmtMeasure(r.m, r.lobby) })}</span></> : <span className="muted small">{t('too little data yet')}</span>}</span></span>
          : <span className="lstep-num muted small">{t('Replays do not show this one')}</span>}</li>;
    })}</ol>
    {res.results.filter((r) => rawAim(r.m.id) && r.enough).map((r) => <p key={r.m.id} className="small lsteps-aim"><b>{t('Aim itself')}</b> {t('{label}: {v}, lobby {l}.', { label: t(r.m.label), v: fmtMeasure(r.m, r.me.v), l: fmtMeasure(r.m, r.lobby) })} {r.good <= -LIKELY
      ? <>{t('That is for an aim trainer, not for matches.')} <button className="link" onClick={() => void openUrl(AIM_DRILL.url)}>{t('Open {task} in Aimlabs', { task: AIM_DRILL.name })}</button></>
      : t('Nothing to train here.')}</p>)}
  </div>;
}
