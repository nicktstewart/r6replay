// The death review: a player's deaths with what went wrong in each, most avoidable first (store/deaths.ts), and both
// sides of each to watch. `Causes` is the same over many matches: how they die, against the lobby.
import { useState } from 'react';
import { matchDay, t } from './i18n';
import type { Row } from './store/coach';
import type { Cause, Death } from './store/deaths';
import { mapName } from './screens/Matches';
import { Icon, mmss } from './ui';

/** Opens a round 3 s before a moment, following a player; `eyes`: through their own eyes in 3D. */
export type Watch = (row: Row, at: number | null, follow?: string, eyes?: boolean) => void;

/** The bare facts of a death on one line: the count, the distance, who with what. */
function facts({ d }: Death): string {
  const count = d.man === 0 ? t('even numbers') : d.man > 0 ? t('{n} up', { n: d.man }) : t('{n} down', { n: -d.man });
  return [count, t('{n} m away', { n: Math.round(d.dst) }), d.hs ? t('headshot') : '', d.bl ? t('bled out') : ''].filter(Boolean).join(', ');
}

function DeathRow({ x, onWatch, short }: { x: Death; onWatch: Watch; short?: boolean }) {
  const { row, d, reasons } = x, at = row.pf.dt;
  // the one or two that decided it; the small ones lead only when there is nothing else
  const big = reasons.filter((r) => r.weight >= 1.5), main = (big.length ? big : reasons).slice(0, short || !big.length ? 1 : 2);
  const rest = short ? [] : reasons.filter((r) => !main.includes(r));
  return <li className="death">
    <div className="death-when"><b>{t('Round {n}', { n: row.rf.n })}</b><span className="muted">{mmss(row.pf.dt)}</span></div>
    <div className="death-why">
      {main.length ? main.map((r) => <div key={r.id}><p className="death-what">{t(r.what, r.values)}</p><p className="muted small">{t(r.fix)}</p></div>)
        : <p className="death-what">{row.pf.tr ? t('Nothing clear to fix, and a teammate traded you.') : t('Nothing clear to fix: they won a fair fight.')}</p>}
      {!short && <p className="muted small">{t('{who} on {op}', { who: d.by, op: d.bo || '?' })}{d.bw ? `, ${d.bw}` : ''}, {facts(x)}{rest.length ? `. ${t('Also')}: ${rest.map((r) => t(r.what, r.values)).join(' ')}` : ''}</p>}
    </div>
    <div className="death-watch">
      <button className="ghost small" onClick={() => onWatch(row, at, row.pf.u)} title={t('Watch from 3 s before')}><Icon name="play" size={14} />{t('Your side')}</button>
      <button className="ghost small" onClick={() => onWatch(row, at, d.by, !!d.sg)} title={t('The same moment, following your killer. In 3D you see it through their eyes')}><Icon name="play" size={14} />{t('Killer’s side')}</button>
    </div>
  </li>;
}

/** The deaths of one match. `max`: show that many, with a button for the rest; `short`: one reason each. */
export function DeathList({ deaths, onWatch, max = 5, short }: { deaths: Death[]; onWatch: Watch; max?: number; short?: boolean }) {
  const [all, setAll] = useState(false);
  // the short list keeps to the deaths with something to learn
  const clear = short ? deaths.filter((x) => x.reasons.length) : deaths, fair = deaths.length - clear.length;
  const list = all ? clear : clear.slice(0, max);
  return <>
    <ul className={`deaths ${short ? 'short' : ''}`}>{list.map((x) => <DeathRow key={`${x.row.m.key}${x.row.rf.n}`} x={x} onWatch={onWatch} short={short} />)}</ul>
    {fair > 0 && <p className="muted small deaths-fair">{clear.length ? t(fair === 1 ? '1 more had nothing clear to fix.' : '{n} more had nothing clear to fix.', { n: fair }) : t('Nothing clear to fix in any of them.')}</p>}
    {!short && deaths.length > max && <button className="link" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all {n} deaths', { n: deaths.length })}</button>}
  </>;
}

/** How the player dies: each reason's share of their deaths as a bar, with the lobby's share as a mark. */
export function Causes({ list, onWatch }: { list: Cause[]; onWatch: Watch }) {
  const shown = [...list].filter((c) => c.n > 0).sort((a, b) => b.share - a.share), max = Math.max(0.1, ...shown.flatMap((c) => [c.share, c.lobby]));
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return <ul className="causes">{shown.map((c) => <li key={c.id}>
    <span>{t(c.label)}</span>
    <span className="cause-bar" title={`${t('You')} ${pct(c.share)}, ${t('Lobby')} ${pct(c.lobby)}, ${t('{n} deaths', { n: c.of })}`}>
      <i className={c.z >= 2 ? 'bad' : c.z <= -2 ? 'ok' : ''} style={{ width: `${(c.share / max) * 100}%` }} /><em style={{ left: `${(c.lobby / max) * 100}%` }} /></span>
    <b className={c.z >= 2 ? 'bad' : c.z <= -2 ? 'ok' : ''}>{pct(c.share)}</b>
    <span className="muted small">{t('lobby {v}', { v: pct(c.lobby) })}</span>
    <button className="link small" onClick={() => { const x = c.latest[0]; onWatch(x.row, x.row.pf.dt, x.row.pf.u); }}
      title={`${mapName(c.latest[0].row.rf.map)} R${c.latest[0].row.rf.n}, ${matchDay(c.latest[0].row.m.time)}`}>{t('Watch the latest')}</button>
  </li>)}</ul>;
}
