// Weak and strong sites (store/sites.ts): how the player plays on each, not whether the rounds were won.
import { useState } from 'react';
import { matchDay, t } from './i18n';
import type { Row } from './store/coach';
import { fmtMeasure } from './store/focus';
import { SITE_MIN, SITE_WEAK, sites, type Site } from './store/sites';
import { mapName } from './screens/Matches';
import { band } from './ui';

export function Sites({ rows, onWatch }: { rows: Row[]; onWatch: (r: Row, at: number | null, follow?: string) => void }) {
  const [all, setAll] = useState(false);
  const list = sites(rows);
  const max = Math.max(0.12, ...list.map((s) => Math.abs(s.score)));
  const weak = list.filter((s) => s.score <= SITE_WEAK).length;
  const shown = all ? list : list.slice(0, Math.max(5, Math.min(8, weak)));
  return <section className="card">
    <div className="card-head"><h2>{t('Your sites')}</h2>
      <span className="muted small">{t('Weakest first, by how you played there: your rating and every measure of the focus areas, against your own usual on that side. Won or lost does not count.')} {t('A few rounds say little: one bad evening is not a weak site.')}</span></div>
    {!list.length ? <p className="muted">{t('A site appears here after {n} rounds on it.', { n: SITE_MIN })}</p> : <table className="grid mtable sites">
      <thead><tr><th>{t('Site')}</th><th>{t('Side')}</th><th className="num">{t('Rounds')}</th><th className="gapcol">{t('Under / over your usual')}</th><th className="num">{t('Rating')}</th><th>{t('Furthest under your usual')}</th></tr></thead>
      <tbody>{shown.map((s) => <SiteRow key={`${s.map}${s.site}${s.side}`} s={s} max={max} onWatch={onWatch} />)}</tbody>
    </table>}
    {list.length > shown.length || all ? <button className="link" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all {n} sites', { n: list.length })}</button> : null}
  </section>;
}

function SiteRow({ s, max, onWatch }: { s: Site; max: number; onWatch: (r: Row, at: number | null, follow?: string) => void }) {
  const w = (Math.min(max, Math.abs(s.score)) / max) * 50, cls = s.score <= SITE_WEAK ? 'bad' : s.score >= -SITE_WEAK ? 'ok' : '';
  const look = s.worst?.m.moments(s.rows)[0];
  return <tr>
    <td><b>{mapName(s.map)}</b><br /><span className="muted small">{s.site}</span></td>
    <td>{s.side === 'A' ? t('Attack') : t('Defence')}</td>
    <td className="num">{s.rounds}</td>
    <td className="gapcol"><span className="gapbar"><i className={cls} style={s.score < 0 ? { right: '50%', width: `${w}%` } : { left: '50%', width: `${w}%` }} /></span></td>
    <td className="num"><b className={band(s.rating)}>{s.rating.toFixed(2)}</b> <span className="muted small">{t('usually {v}', { v: s.usual.toFixed(2) })}</span></td>
    <td>{s.worst ? <>{t(s.worst.m.label)}: <b>{fmtMeasure(s.worst.m, s.worst.now)}</b> <span className="muted small">{t('usually {v}', { v: fmtMeasure(s.worst.m, s.worst.usual) })}</span>
      {look && <> <button className="link small" title={`R${look.row.rf.n}, ${matchDay(look.row.m.time)}`} onClick={() => onWatch(look.row, look.t, look.row.pf.u)}>{t('Watch')}</button></>}</> : <span className="muted">–</span>}</td>
  </tr>;
}
