// How the player's rounds are lost (store/losses.ts): one bar per story, against the rounds their opponents lost, with
// what to do about the most common one.
import { matchDay, t } from './i18n';
import type { Row } from './store/coach';
import { LOSS, type Loss } from './store/losses';
import { mapName } from './screens/Matches';
import { Icon, mmss } from './ui';

export function Losses({ list, onWatch }: { list: Loss[]; onWatch: (r: Row, at: number | null, follow?: string) => void }) {
  const pct = (v: number) => `${Math.round(v * 100)}%`, max = Math.max(...list.flatMap((l) => [l.share, l.usual || 0]));
  // what to work on: what happens to this team clearly more than to their opponents, else simply the most common
  const top = [...list].filter((l) => l.z >= 1.5 && l.n >= 4).sort((a, b) => b.z - a.z)[0] ?? list[0];
  return <>
    <ul className="causes">{list.map((l) => <li key={l.id}>
      <span title={t(LOSS[l.id].plain)}>{t(LOSS[l.id].label)}</span>
      <span className="cause-bar" title={`${t('You')} ${pct(l.share)}, ${t('Opponents')} ${pct(l.usual)}, ${t('{n} rounds', { n: l.n })}`}>
        <i className={l.z >= 2 ? 'bad' : l.z <= -2 ? 'ok' : ''} style={{ width: `${(l.share / max) * 100}%` }} />{Number.isFinite(l.usual) && <em style={{ left: `${(l.usual / max) * 100}%` }} />}</span>
      <b className={l.z >= 2 ? 'bad' : l.z <= -2 ? 'ok' : ''}>{pct(l.share)}</b>
      <span className="muted small">{t('{n} rounds', { n: l.n })}</span>
      <button className="link small" onClick={() => { const x = l.rounds[0]; onWatch(x.row, x.t, x.row.pf.u); }}
        title={`${mapName(l.rounds[0].row.rf.map)} R${l.rounds[0].row.rf.n}, ${matchDay(l.rounds[0].row.m.time)}`}>{t('Watch the latest')}</button>
    </li>)}</ul>
    <div className="loss-top">
      <h3>{t(LOSS[top.id].label)}</h3>
      <p>{t(LOSS[top.id].plain)} {t(LOSS[top.id].todo)}</p>
      <p className="muted small">{t('You were the first of your team to die in {p} of these rounds.', { p: pct(top.first) })}</p>
      <div className="examples"><span className="muted small">{t('Watch:')}</span>{top.rounds.slice(0, 4).map(({ row, t: at }) => <button key={`${row.m.key}${row.rf.n}`} className="chip" onClick={() => onWatch(row, at, row.pf.u)}>
        <Icon name="play" size={12} />{mapName(row.rf.map)} R{row.rf.n} {mmss(at)} <span className="muted">{matchDay(row.m.time)}</span></button>)}</div>
    </div>
  </>;
}
