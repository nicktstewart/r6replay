// The top of Home: the one thing to work on, whether it is getting better, a moment that shows it, and what else is behind.
// The app picks it when the player has not (store/autofocus.ts); any other area is one click away.
import type { Row } from './store/coach';
import { matchDay, t } from './i18n';
import { alsoBehind } from './store/autofocus';
import { AREA, AREAS, cueOf, fmtMeasure, leadOf, type AreaId, type AreaResult, type Focus, type Progress } from './store/focus';
import { mapName } from './screens/Matches';
import { Icon, mmss, Popover } from './ui';

export const VERDICT = { better: 'Getting better', worse: 'Getting worse', same: 'No clear change yet', early: 'Too early to tell' } as const;

export function FocusBanner({ focus, areas, prog, line, rows, onChoose, onOpen, onWatch }: {
  focus: Focus | undefined; areas: AreaResult[]; prog: Progress | null;
  /** the focus in the last match */
  line: { value: string | null } | null;
  rows: Row[]; onChoose: (area: AreaId) => void; onOpen: () => void; onWatch: (row: Row, at: number | null) => void;
}) {
  const area = focus && AREA.get(focus.area), lead = focus && leadOf(focus), also = alsoBehind(areas, focus?.area);
  const change = <Popover className="ghost" label={area ? t('Change') : t('Choose a focus')}>{(close) => <ul className="focus-menu">{[...AREAS]
    .sort((a, b) => rank(areas, a.id) - rank(areas, b.id)).map((a) => <li key={a.id}><button className={`ghost ${a.id === focus?.area ? 'on' : ''}`} onClick={() => { onChoose(a.id); close(); }}>
      <span>{t(a.label)}</span>{areas.some((x) => x.area.id === a.id && x.tag === 'recommended') && <span className="st-tag bad">{t('Recommended')}</span>}</button></li>)}</ul>}</Popover>;
  if (!area || !lead || !prog) return <section className="card focus-now">
    <div className="focus-main">
      <h2>{t('Nothing is clearly behind')}</h2>
      <p>{t('Your numbers are like those of the players in your matches, or there are too few matches yet. The app picks a focus as soon as something stands out, or choose one yourself.')}</p>
      <div className="focus-act">{change}</div>
    </div>
    <Also list={also} onChoose={onChoose} />
  </section>;
  const c = prog.changes[0], started = prog.matches > 0, crowd = areas.find((a) => a.area.id === area.id)?.results.find((r) => r.m === lead)?.lobby ?? NaN;
  const moment = lead.moments(prog.rows)[0] ?? lead.moments(rows)[0] ?? prog.moments[0] ?? area.measures.flatMap((m) => m.moments(rows))[0];
  return <section className="card focus-now">
    <div className="focus-main">
      <p className="focus-by"><b>{t(area.label)}</b> <span className="muted">{focus.auto ? t('Picked for you. Change it whenever you like.') : t('Your focus')}</span></p>
      <h2>{t(cueOf(focus))}</h2>
      <p>{t(lead.advice ?? area.todo)}</p>
      <div className="focus-act">
        {moment && <button className="primary" onClick={() => onWatch(moment.row, moment.t)} title={t(moment.what)}><Icon name="play" size={15} />
          {t('See it happen')}<span className="focus-where">{mapName(moment.row.rf.map)}, {matchDay(moment.row.m.time)}{moment.t !== null && moment.t >= 0 ? `, ${mmss(moment.t)}` : ''}</span></button>}
        <button className="ghost" onClick={onOpen}>{t('How to get better at this')}</button>
        {change}
      </div>
    </div>
    <div className="focus-stat">
      <span className="muted small">{t(lead.label)}</span>
      <div className="focus-num"><b>{fmtMeasure(lead, started && Number.isFinite(c.now.v) ? c.now.v : c.base.v)}</b>
        <span className="muted">{started ? t('was {v}', { v: fmtMeasure(lead, c.base.v) }) : ''}{started ? ', ' : ''}{t('lobby {v}', { v: fmtMeasure(lead, crowd) })}</span></div>
      <span className={`focus-verdict v-${prog.verdict}`}>{prog.verdict === 'better' || prog.verdict === 'worse' ? <Icon name={prog.verdict === 'worse' ? 'down' : 'up'} size={15} /> : null}
        {started ? t(VERDICT[prog.verdict]) : t('Starts with your next match')}</span>
      {started && line?.value && <span className="muted small">{t('Last match: {v}', { v: line.value })}</span>}
      {started && <span className="muted small">{t(prog.matches === 1 ? '{n} match with this focus' : '{n} matches with this focus', { n: prog.matches })}</span>}
    </div>
    <Also list={also} onChoose={onChoose} />
  </section>;
}

const rank = (areas: AreaResult[], id: AreaId) => { const i = areas.findIndex((a) => a.area.id === id); return i < 0 ? 99 : i; };

/** The rest of what is behind the lobby: not left out, only second. */
function Also({ list, onChoose }: { list: AreaResult[]; onChoose: (area: AreaId) => void }) {
  if (!list.length) return null;
  return <div className="focus-also">
    <h3>{t('Also worth an eye')}</h3>
    <ul>{list.map((a) => <li key={a.area.id}>
      <span><b>{t(a.area.label)}</b> <span className="muted small">{t(a.worst!.m.label)} <b className="bad">{fmtMeasure(a.worst!.m, a.worst!.me.v)}</b>, {t('lobby {v}', { v: fmtMeasure(a.worst!.m, a.worst!.lobby) })}</span></span>
      <button className="link" onClick={() => onChoose(a.area.id)}>{t('Focus on this')}</button></li>)}</ul>
  </div>;
}
