// One match, as a debrief: the header (map, result, rating against the player's usual) over the round line
// (RoundTape.tsx), what stood out against the player's own usual (store/home.ts), the moments to watch and the scoreboard. Home shows the
// last match with it; every match of Matches opens here.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { DEFAULT_FILTER, select, typeGroup, TYPE_LABEL, type Row } from '../store/coach';
import { AREA, fmtMeasure, progress, type Moment } from '../store/focus';
import { deathReview, goodShots, reviewable } from '../store/deaths';
import { matchReport, type Finding } from '../store/home';
import { DeathList, type Watch } from '../DeathReview';
import { useIndex, useLibraryRev, type MatchEntry, type Space } from '../store/library';
import { choosePlayer } from '../store/player';
import { halfOf, matchResult, playerOf, roundCells, scoreboard, teamOf, type Line } from '../store/match';
import { mapPlan } from '../store/plans';
import { useProfiles, type Person } from '../store/profiles';
import { openInViewer } from '../store/viewer';
import { RoundTape, TapeLegend } from '../RoundTape';
import { band, Delta, Empty, Icon, mmss } from '../ui';
import { teamName } from '../teamName';
import { mapName, when } from './Matches';
import { ExportButton } from '../ExportStats';

export const typeLabel = (m: MatchEntry, space: Space = 'mine') => TYPE_LABEL[typeGroup(m, space)] ?? 'Other';

/** The match page: a match of the library, from the side of the player of this computer when they played it. */
export function MatchScreen({ ctx }: { ctx: Ctx }) {
  const ref = ctx.coachMatch;
  return <div className="page match-page">
    <div className="crumbs"><button className="ghost back" onClick={ctx.back}><Icon name="left" size={16} />{t('Back')}</button></div>
    {ref ? <MatchView ctx={ctx} space={ref.space} matchKey={ref.key} /> : <Empty icon="list" title={t('No match chosen')} />}
  </div>;
}

/** `aside`: one more panel beside what stood out and the moments (Home puts the focus there). */
export function MatchView({ ctx, space, matchKey, compact, aside }: { ctx: Ctx; space: Space; matchKey: string; compact?: boolean; aside?: ReactNode }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const rev = useLibraryRev();
  const people = useProfiles();
  const ix = space === 'mine' ? mine : tier1;
  const match = useMemo(() => ix?.matches.find((m) => m.key === matchKey) ?? null, [ix, matchKey, rev]);
  const me: Person | undefined = space === 'mine' ? playerOf(people, match) : undefined;
  useEffect(() => { if (!compact) choosePlayer(me?.id); }, [me?.id, compact]);

  const sel = useMemo(() => (me && mine && space === 'mine' ? select({ mine, tier1 }, new Set(me.accounts), { ...DEFAULT_FILTER, spaces: ['mine'] }) : null), [mine, tier1, me, rev, space]);
  const report = useMemo(() => (sel && match ? matchReport(sel.subject, sel.matches, match.key) : null), [sel, match]);
  const account = report?.rows[0]?.pf.p;
  const board = useMemo(() => (match ? scoreboard(match) : null), [match, rev]);
  const cells = useMemo(() => (match ? roundCells(match, account) : []), [match, account, rev]);
  const prog = useMemo(() => (me?.focus && sel ? progress(me.focus, sel.subject) : null), [me, sel]);
  const plan = usePlan(match?.map);
  const deaths = useMemo(() => (report && reviewable(report.rows) ? deathReview(report.rows) : null), [report]);
  const good = useMemo(() => (report ? goodShots(report.rows) : []), [report]);

  if (!ix) return <p className="muted">{t('Loading…')}</p>;
  if (!match || !board) return <Empty icon="list" title={t('This match is no longer in the library')} />;

  const title = `${mapName(match.map)}, ${when(match.time)}`;
  const watch = (round?: number, at?: number | null, follow?: string, eyes?: boolean) => void openInViewer(space, match.key, round ? `${title}, R${round}` : title, () => ctx.go('replays'), round, at ?? undefined, follow, eyes);
  const r = matchResult(match, account);
  const us = teamOf(match, account) === 1 ? 1 : 0;
  const result = r.result, won = r.us, lost = r.them;
  const RESULT = { win: 'Victory', loss: 'Defeat', draw: 'Draw', unfinished: 'Unfinished', live: 'In progress' } as const;
  const half = halfOf(match);

  const area = me?.focus ? AREA.get(me.focus.area) : undefined;
  const moments: { mo: Moment; tag: string; focus?: boolean }[] = report ? [
    ...(prog ? prog.moments.filter((x) => x.row.m.key === match.key).slice(0, 3).map((mo) => ({ mo, tag: area ? t(area.label) : t('Focus'), focus: true })) : []),
    ...report.findings.filter((f) => f.kind === 'bad').flatMap((f) => f.moments.slice(0, 2).map((mo) => ({ mo, tag: t(f.area.label) }))),
  ].slice(0, 6) : [];

  const watchDeath: Watch = (row, at, follow, eyes) => watch(row.rf.n, at, follow, eyes);
  const seen = report && report.earlier < 5
    ? t('After five matches this compares each one with your usual and picks out what stood out.')
    : t('Nothing stood out from your usual numbers. Keep going with your focus.');
  return <div className="mview">
    <section className="mtop">
      {plan && <img className="mplan" src={plan} alt="" />}
      <header className="mhead">
        <div>
          <div className="mline">
            <h1>{space === 'tier1' && match.title ? match.title : mapName(match.map)}</h1>
            <span className="mscore">{won}<i>–</i>{lost}</span>
            <span className={`pill res-${result}`}>{t(RESULT[result])}</span>
          </div>
          <p className="mmeta">
            {report && <span><b>{t(report.kills === 1 ? '{n} kill' : '{n} kills', { n: report.kills })}</b>, <b>{t(report.deaths === 1 ? '{n} death' : '{n} deaths', { n: report.deaths })}</b></span>}
            {space === 'tier1' && <span>{board.names[0]} {t('vs')} {board.names[1]}</span>}
            <span>{space === 'tier1' ? (match.event ?? t('Pro match')) : t(typeLabel(match, space))}</span><span>{when(match.time)}</span>
          </p>
          <div className="mactions">
            <button className="primary" onClick={() => watch()}><Icon name="play" size={15} />{t('Watch the match')}</button>
            {compact && <button className="ghost" onClick={() => ctx.go('match', { match: { space, key: match.key } })}>{t('Scoreboard')}</button>}
            <button className="ghost" onClick={() => ctx.go('coach', { match: { space, key: match.key } })}>{t('Every number')}</button>
            {!compact && <ExportButton space={space} matches={[match]} what={`${mapName(match.map)} ${match.time.slice(0, 10)}`} />}
          </div>
        </div>
        {report && <div className="mrating" title={t('One number for the match: kills, survival, rounds with impact, opening duels, trades, objective play and clutches. About 1.0 is average.')}>
          <b className={band(report.rating)}>{report.rating.toFixed(2)}</b>
          <span>{t('Your rating')}</span>
          {report.usualRating !== null && <span className="muted small"><Delta v={report.rating - report.usualRating} /> {t('against your usual {v}', { v: report.usualRating.toFixed(2) })}</span>}
        </div>}
      </header>
      <div className="mtape">
        <div className="card-head"><h2>{t('Round by round')}</h2><TapeLegend /></div>
        <RoundTape cells={cells} half={half} onOpen={(n, at) => watch(n, at)} />
      </div>
    </section>

    {report ? <div className={`mcols ${aside ? 'three' : ''}`}>
      <section className="card">
        <div className="card-head"><h2>{report.findings.length ? t('What stood out') : t('A normal match for you')}</h2>
          {report.findings.length > 0 && <span className="muted small">{t('against your last {n} matches', { n: report.earlier })}</span>}</div>
        {report.findings.length ? <div className="findings">{report.findings.map((f) => <FindingRow key={f.m.id} f={f} onWatch={(r, at) => watch(r.rf.n, at)} />)}</div>
          : <p className="muted">{seen}</p>}
      </section>
      {compact ? <section className="card">
        <div className="card-head"><h2>{t('Deaths to learn from')}</h2>
          {deaths && deaths.length > 0 && <button className="link" onClick={() => ctx.go('match', { match: { space, key: match.key } })}>{t('All {n}', { n: deaths.length })}<Icon name="right" size={14} /></button>}</div>
        {deaths ? deaths.length ? <DeathList deaths={deaths} onWatch={watchDeath} max={3} short /> : <p className="muted">{t('You did not die to an enemy in this match.')}</p>
          : <p className="muted">{t('This match is being read again for the death review. It appears here in a few minutes.')}</p>}
      </section> : <Moments moments={moments} good={good} onWatch={watch} />}
      {aside}
    </div> : aside}

    {!compact && report && <section className="card">
      <div className="card-head"><h2>{t('Your deaths')}</h2><span className="muted small">{t('Most avoidable first')}</span></div>
      {deaths ? deaths.length ? <DeathList deaths={deaths} onWatch={watchDeath} /> : <p className="muted">{t('You did not die to an enemy in this match.')}</p>
        : <p className="muted">{t('This match is being read again for the death review. It appears here in a few minutes.')}</p>}
    </section>}

    {compact ? null : <section className="card flush">
      <div className="card-head"><h2>{t('Scoreboard')}</h2></div>
      <div className="board-wrap"><div className="board">{([us, 1 - us] as const).map((i) => <Team key={i} lines={board.teams[i]} name={teamName(board.names[i]) || (i === us ? t('Your team') : t('Opponents'))}
        score={board.score[i]} me={account} />)}</div></div>
    </section>}
  </div>;
}

/** The moments of a match beside what stood out: the ones to fix, and the shots worth repeating. */
function Moments({ moments, good, onWatch }: { moments: { mo: Moment; tag: string; focus?: boolean }[]; good: Moment[]; onWatch: (round: number, at: number | null) => void }) {
  const row = (mo: Moment, key: string, tag: string, focus?: boolean, ok?: boolean) => <li key={key}>
    <button className="moment" onClick={() => onWatch(mo.row.rf.n, mo.t)} title={`${tag}. ${t('Watch from 3 s before')}`}><Icon name="play" size={18} className={ok ? 'ok' : ''} />
      <span><b>{t('Round {n}', { n: mo.row.rf.n })}{mo.t !== null && mo.t >= 0 ? `, ${mmss(mo.t)}` : ''}</b><span className="muted small">{t(mo.what)}</span></span>
      {focus && <><span className="grow" /><span className="muted small nowrap" title={tag}>{t('Your focus')}</span></>}</button>
  </li>;
  return <section className="card">
    <div className="card-head"><h2>{t('Moments to review')}</h2></div>
    {moments.length ? <ul className="moments">{moments.map(({ mo, tag, focus }, i) => row(mo, `m${i}`, tag, focus))}</ul>
      : <p className="muted">{t('Nothing to review here beyond your deaths.')}</p>}
    {good.length > 0 && <><h3 className="good-head">{t('Worth repeating')}</h3><ul className="moments">{good.slice(0, 4).map((mo, i) => row(mo, `g${i}`, t('Worth repeating'), false, true))}</ul></>}
  </section>;
}

function usePlan(map?: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let on = true; setUrl(null); if (map) void mapPlan(map).then((u) => { if (on) setUrl(u); }); return () => { on = false; }; }, [map]);
  return url;
}

/** One number that was off the player's usual: a bar for this match, a mark where they usually are. */
function FindingRow({ f, onWatch }: { f: Finding; onWatch: (r: Row, at: number | null) => void }) {
  const first = f.moments[0];
  const max = f.m.unit === '%' ? 1 : (Math.max(Math.abs(f.now), Math.abs(f.usual)) || 1) * 1.15;
  const w = (v: number) => `${Math.min(100, (Math.abs(v) / max) * 100)}%`;
  return <article className="finding">
    <div className="finding-head">
      <Icon name={f.kind === 'good' ? 'up' : 'down'} size={16} className={f.kind === 'good' ? 'ok' : 'bad'} />
      <h3>{t(f.m.label)}</h3>
      <b className={f.kind === 'good' ? 'ok' : 'bad'}>{fmtMeasure(f.m, f.now)}</b><span className="muted small">{t('usually {v}', { v: fmtMeasure(f.m, f.usual) })}</span>
    </div>
    <div className="finding-bar" aria-hidden><i className={f.kind} style={{ width: w(f.now) }} /><em style={{ left: w(f.usual) }} /></div>
    {f.m.plain && <p className="small muted">{t(f.m.plain)}</p>}
    {first && <button className="link small" onClick={() => onWatch(first.row, first.t)}>{t('Watch round {n}', { n: first.row.rf.n })}{first.t !== null && first.t >= 0 ? `, ${mmss(first.t)}` : ''}</button>}
  </article>;
}

function Team({ lines, name, score, me }: { lines: Line[]; name: string; score: number; me?: string }) {
  return <table className="grid board-team">
    <thead><tr><th className="team-name">{name} <b>{score}</b></th><th className="num">{t('K')}</th><th className="num">{t('D')}</th><th className="num">{t('A')}</th>
      <th className="num">+/−</th><th className="num">{t('HS')}</th><th className="num" title={t('Rounds with a kill, an assist, survival or a trade')}>{t('KOST')}</th>
      <th className="num" title={t('First kills – first deaths')}>{t('Entry')}</th><th className="num">{t('Rating')}</th></tr></thead>
    <tbody>{lines.map((l) => <tr key={l.p} className={l.p === me ? 'me' : ''}>
      <td><b>{l.u}</b> <span className="ops" title={l.ops.join(', ')}>{l.ops.join(', ')}</span></td>
      <td className="num">{l.k}</td><td className="num">{l.d}</td><td className="num">{l.a}</td>
      <td className={`num ${l.k - l.d > 0 ? 'ok' : l.k - l.d < 0 ? 'bad' : ''}`}>{l.k - l.d > 0 ? '+' : ''}{l.k - l.d}</td>
      <td className="num">{l.k ? `${Math.round((100 * l.hs) / l.k)}%` : '–'}</td>
      <td className="num">{Math.round(l.kost * 100)}%</td>
      <td className="num">{l.entryK}–{l.entryD}</td>
      <td className="num"><b className={`rating ${band(l.rating)}`}>{Number.isFinite(l.rating) ? l.rating.toFixed(2) : '–'}</b></td>
    </tr>)}</tbody>
  </table>;
}
