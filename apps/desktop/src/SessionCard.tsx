// The matches played back to back, as one (store/session.ts sessionReport): the result, the rating against the player's
// usual, what went better and worse than usual, and the habit that came back most.
import { matchDay, playedAt, t } from './i18n';
import type { Row } from './store/coach';
import { fmtMeasure } from './store/focus';
import { matchResult } from './store/match';
import type { SessionReport } from './store/session';
import { mapName } from './screens/Matches';
import { band, Icon, signed } from './ui';

export function SessionCard({ s, onOpen, onWatch }: { s: SessionReport; onOpen: (key: string) => void; onWatch: (r: Row, at: number | null) => void }) {
  const res = s.matches.map((x) => ({ x, r: matchResult(x.rows[0].m, x.rows[0].pf.p) }));
  const won = res.filter((x) => x.r.result === 'win').length, lost = res.filter((x) => x.r.result === 'loss').length;
  const start = s.matches[0].rows[0].m.time, recent = Date.now() - playedAt(s.matches[s.matches.length - 1].rows[0].m.time) < 3 * 3600_000;
  const first = s.lesson?.at[0];
  return <section className="card session">
    <div className="card-head"><h2>{recent ? t('This session') : t('Your last session, {d}', { d: matchDay(start) })}</h2>
      <span className="muted small">{t('{m} matches, {r} rounds', { m: s.matches.length, r: s.rows.length })}</span></div>
    <div className="session-top">
      <div className="form-num"><b>{won}–{lost}</b><span>{t('won and lost')}</span></div>
      <div className="form-num"><b className={band(s.rating)}>{s.rating.toFixed(2)}</b><span>{s.usual === null ? t('rating') : t('rating, {d} against your usual', { d: signed(s.rating - s.usual) })}</span></div>
      <ul className="session-ms">{res.map(({ x, r }) => <li key={x.key}><button className={`chip res-${r.result}`} onClick={() => onOpen(x.key)}>
        {mapName(x.rows[0].rf.map)} <b className="mrow-score">{r.us}–{r.them}</b> <span className="muted">{x.rating.toFixed(2)}</span></button></li>)}</ul>
    </div>
    {(s.lesson || s.findings.length > 0) && <ul className="fshort">
      {s.findings.map((f) => <li key={f.m.id} title={t(f.m.plain)}><Icon name={f.kind === 'good' ? 'up' : 'down'} size={16} className={f.kind === 'good' ? 'ok' : 'bad'} />
        <span>{t(f.m.label)}</span><b className={f.kind === 'good' ? 'ok' : 'bad'}>{fmtMeasure(f.m, f.now)}</b><span className="muted small">{t('usually {v}', { v: fmtMeasure(f.m, f.usual) })}</span></li>)}
    </ul>}
    {s.lesson && s.lesson.rounds >= 3 && first && <p className="session-lesson"><b>{t(s.lesson.title)}</b> {t('This came back in {n} rounds of the session.', { n: s.lesson.rounds })}{' '}
      <button className="link" onClick={() => onWatch(first.row, first.t)}>{t('Watch the first one')}</button></p>}
  </section>;
}
