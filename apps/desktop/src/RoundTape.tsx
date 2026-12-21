// The round line: a match's rounds in order, each drawn as who had the numbers. The line steps up when the player's
// team is a man up and down when it is a man down, on one time scale for the whole match, with the player's kills and
// death where they happened. A click watches the round; a click on a mark goes to that moment.
import { t } from './i18n';
import { roundTape, type RoundCell, type Tape } from './store/match';
import { mmss } from './ui';

const HOW: Record<RoundCell['how'], string> = { elim: 'Eliminated', plant: 'Defuser planted', defuse: 'Defuser disabled', time: 'Time ran out', other: '' };
const MAX = 5;

/** The man advantage as bars from the middle line, drawn to fill its box. */
export function Advantage({ steps, span, from = 0 }: { steps: Tape['steps']; span: number; from?: number }) {
  return <svg className="adv" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
    {steps.filter((s) => s.diff).map((s, i) => {
      const h = (Math.min(MAX, Math.abs(s.diff)) / MAX) * 50;
      return <rect key={i} className={s.diff > 0 ? 'up' : 'down'} x={((s.from - from) / span) * 100} width={((s.to - s.from) / span) * 100} y={s.diff > 0 ? 50 - h : 50} height={h} />;
    })}
  </svg>;
}

export function RoundTape({ cells, half, onOpen }: { cells: RoundCell[]; half?: number; onOpen: (round: number, at?: number) => void }) {
  const tapes = cells.map(roundTape);
  const span = Math.max(180, ...tapes.map((x) => x.end));
  const left = (s: number) => `${(Math.min(span, s) / span) * 100}%`;
  return <ol className="tape">{cells.map((c, i) => {
    const x = tapes[i], me = c.me;
    const result = c.won === null ? '' : c.won ? t('Won') : t('Lost');
    const side = c.side === 'A' ? t('Attack') : c.side === 'D' ? t('Defence') : '';
    const did = !me ? t('not played') : [me.op, me.k ? t(me.k === 1 ? '{n} kill' : '{n} kills', { n: me.k }) : '', me.cw ? t('won a 1v{n}', { n: me.cv }) : ''].filter(Boolean).join(', ');
    const name = `${t('Round {n}', { n: c.n })}${c.ot ? ` (${t('overtime')})` : ''}`;
    const tip = [`${name}: ${side}, ${result}`, [c.site, HOW[c.how] ? t(HOW[c.how]) : ''].filter(Boolean).join(', '), did].filter(Boolean).join('\n');
    return <li key={c.n} className={`tape-round ${c.won === null ? '' : c.won ? 'won' : 'lost'} ${half && i === half ? 'half' : ''}`}>
      <button className="tape-open" title={tip} aria-label={`${t('Watch')}: ${tip.replace(/\n/gu, '. ')}`} onClick={() => onOpen(c.n)} />
      <div className="tape-head"><b>{c.n}</b><span className={`side-${c.side ?? 'x'}`}>{side}</span><span className="tape-res">{result}</span></div>
      <div className="tape-plot">
        <Advantage steps={x.steps} span={span} />
        <i className="tape-mid" style={{ width: left(x.end) }} />
        {x.plant !== null && <i className="tape-plant" style={{ left: left(x.plant) }} title={`${t('Defuser planted')} ${mmss(x.plant)}`} />}
        {x.deaths.filter((d) => d.mine).map((d, j) => <button key={j} className={d.us ? 'tape-death' : 'tape-kill'} style={{ left: left(d.t) }}
          title={`${d.us ? t('You died') : t('Your kill')} ${mmss(d.t)}`} aria-label={`${name}: ${d.us ? t('You died') : t('Your kill')} ${mmss(d.t)}`} onClick={() => onOpen(c.n, d.t)} />)}
      </div>
      <div className="tape-foot">{did}</div>
    </li>;
  })}</ol>;
}

/** What the marks mean, beside the title. */
export function TapeLegend() {
  return <span className="tape-legend muted small">
    <span><i className="k up" />{t('players up')}</span><span><i className="k down" />{t('players down')}</span>
    <span><i className="k kill" />{t('your kill')}</span><span><i className="k death" />{t('your death')}</span>
  </span>;
}

/** A match's rounds as small marks for a list row: up for a won round, down for a lost one. */
export function RoundPips({ cells, half }: { cells: { won: boolean | null; side: 'A' | 'D' | null }[]; half?: number }) {
  const won = cells.filter((c) => c.won).length, lost = cells.filter((c) => c.won === false).length;
  return <span className="pips" role="img" aria-label={t('{w} rounds won, {l} lost', { w: won, l: lost })}>{cells.map((c, i) =>
    <i key={i} className={`${c.won === null ? '' : c.won ? 'won' : 'lost'} ${half && i === half ? 'half' : ''}`} title={`${t('Round {n}', { n: i + 1 })}: ${c.side === 'A' ? t('Attack') : c.side === 'D' ? t('Defence') : ''}${c.won === null ? '' : `, ${c.won ? t('Won') : t('Lost')}`}`} />)}</span>;
}
