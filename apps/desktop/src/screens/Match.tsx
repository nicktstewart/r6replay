// One match, as a debrief: the header (map, result, rating against the player's usual) over the round line
// (RoundTape.tsx), what stood out against the player's own usual (store/home.ts), the moments to watch and the scoreboard. Home shows the
// last match with it; every match of Matches opens here.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { DEFAULT_FILTER, select, typeGroup, TYPE_LABEL, type Row } from '../store/coach';
import { AREA, fmtMatch, fmtMeasure, progress } from '../store/focus';
import { deathReview, reviewable } from '../store/deaths';
import { noOpponents } from '../store/facts';
import { matchLesson, roundNotes } from '../store/notes';
import { matchReport, type Finding } from '../store/home';
import { LessonCard, RoundNotesCard } from '../CoachNotes';
import { DeathList, type Watch } from '../DeathReview';
import { useIndex, useLibraryRev, type MatchEntry, type Space } from '../store/library';
import { choosePlayer, useActivePlayer } from '../store/player';
import { rated, halfOf, matchResult, playerOf, roundCells, scoreboard, teamOf, type Line } from '../store/match';
import { mapPlan } from '../store/plans';
import { useProfiles, type Person } from '../store/profiles';
import { openInViewer } from '../store/viewer';
import { RoundTape, TapeLegend } from '../RoundTape';
import { band, Delta, Empty, Icon, mmss } from '../ui';
import { teamName } from '../teamName';
import { mapName, when } from './Matches';
import { ExportButton } from '../ExportStats';

export const typeLabel = (m: MatchEntry, space: Space = 'mine') => TYPE_LABEL[typeGroup(m, space)] ?? 'Other';

/** The match page: a match of the library, from the side of the chosen player, or whoever of this computer played it. */
export function MatchScreen({ ctx }: { ctx: Ctx }) {
  const ref = ctx.coachMatch;
  return <div className="page match-page">
    <div className="crumbs"><button className="ghost back" onClick={ctx.back}><Icon name="left" size={16} />{t('Back')}</button></div>
    {ref ? <MatchView ctx={ctx} space={ref.space} matchKey={ref.key} /> : <Empty icon="list" title={t('No match chosen')} />}
  </div>;
}

export function MatchView({ ctx, space, matchKey, compact }: { ctx: Ctx; space: Space; matchKey: string; compact?: boolean }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1'), sample = useIndex('sample');
  const isSample = space === 'sample', pro = space !== 'mine';
  const rev = useLibraryRev();
  const people = useProfiles();
  const ix = { mine, tier1, sample }[space];
  const match = useMemo(() => ix?.matches.find((m) => m.key === matchKey) ?? null, [ix, matchKey, rev]);
  // the player every screen is about, when they were in this match; else whoever of this computer played it
  const active: Person | undefined = useActivePlayer(people, mine?.matches);
  const there = !!active && !!match?.rounds.some((r) => r.facts.players.some((x) => active.accounts.includes(x.p)));
  const guest = useMemo((): Person | undefined => (isSample && match ? { id: 'sample', name: match.recName, accounts: [match.rec] } : undefined), [isSample, match]);
  const me: Person | undefined = isSample ? guest : pro ? undefined : there ? active : playerOf(people, match);
  useEffect(() => { if (!compact && !isSample) choosePlayer(me?.id); }, [me?.id, compact, isSample]);

  const sel = useMemo(() => (me && ix && space !== 'tier1' ? select({ [space]: ix }, new Set(me.accounts), { ...DEFAULT_FILTER, spaces: [space] }) : null), [ix, me, rev, space]);
  const report = useMemo(() => (sel && match ? matchReport(sel.subject, sel.matches, match.key) : null), [sel, match]);
  const account = report?.rows[0]?.pf.p;
  const board = useMemo(() => (match ? scoreboard(match) : null), [match, rev]);
  const cells = useMemo(() => (match ? roundCells(match, account) : []), [match, account, rev]);
  const prog = useMemo(() => (me?.focus && sel ? progress(me.focus, sel.subject, sel.lobby) : null), [me, sel]);
  const plan = usePlan(match?.map);
  const deaths = useMemo(() => (report && reviewable(report.rows) ? deathReview(report.rows) : null), [report]);
  const notes = useMemo(() => (report && !uncoached(report.rows) ? roundNotes(report.rows) : []), [report]);
  const lesson = useMemo(() => (report && reviewable(report.rows) && !uncoached(report.rows) ? matchLesson(report.rows, me?.focus?.area) : null), [report, me?.focus?.area]);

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
  // the focus's moments in this match, once each, without the ones the round notes already show
  const noted = new Set(notes.flatMap((r) => r.notes.map((n) => `${r.row.rf.n}/${Math.round(n.t)}`)));
  const seenMoments = new Set<string>();
  const focusMoments = (prog?.moments ?? []).filter((x) => {
    const k = `${x.row.rf.n}/${x.what}`;
    if (x.row.m.key !== match.key || seenMoments.has(k) || (x.t !== null && noted.has(`${x.row.rf.n}/${Math.round(x.t)}`))) return false;
    seenMoments.add(k);
    return true;
  }).slice(0, 4);
  const watchAt = (row: Row, at: number | null) => watch(row.rf.n, at, row.pf.u);

  const watchDeath: Watch = (row, at, follow, eyes) => watch(row.rf.n, at, follow, eyes);
  const seen = report && report.earlier < 5
    ? t('After five matches this compares each one with your usual and picks out what stood out.')
    : t('Nothing stood out from your usual numbers. Keep going with your focus.');
  return <div className="mview">
    {isSample && <p className="note">{t('A sample match: this is what you get after each match you play. You see it as {name}, so “you” means them. It is not part of your numbers.', { name: match.recName })}</p>}
    <section className="mtop">
      {plan && <img className="mplan" src={plan} alt="" />}
      <header className="mhead">
        <div>
          <div className="mline">
            <h1>{pro && match.title ? match.title : mapName(match.map)}</h1>
            <span className="mscore">{won}<i>–</i>{lost}</span>
            <span className={`pill res-${result}`}>{t(RESULT[result])}</span>
          </div>
          <p className="mmeta">
            {report && <span><b>{t(report.kills === 1 ? '{n} kill' : '{n} kills', { n: report.kills })}</b>, <b>{t(report.deaths === 1 ? '{n} death' : '{n} deaths', { n: report.deaths })}</b></span>}
            {pro && <span>{board.names[0]} {t('vs')} {board.names[1]}</span>}
            <span>{pro ? (match.event ?? t('Pro match')) : t(typeLabel(match, space))}</span><span>{when(match.time)}</span>
          </p>
          <div className="mactions">
            <button className="primary" onClick={() => watch()}><Icon name="play" size={15} />{t('Watch the match')}</button>
            {compact && <button className="ghost" onClick={() => ctx.go('match', { match: { space, key: match.key } })}>{t('Scoreboard')}</button>}
            {!isSample && <button className="ghost" onClick={() => ctx.go('coach', { match: { space, key: match.key } })}>{t('Every number')}</button>}
            {!compact && !isSample && <ExportButton space={space} matches={[match]} what={`${mapName(match.map)} ${match.time.slice(0, 10)}`} />}
          </div>
        </div>
        {report && rated(match) && <div className="mrating" title={t('One number for the match: kills, survival, rounds with impact, opening duels, trades, objective play and clutches. About 1.0 is average.')}>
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

    {report && !compact && <>
      {lesson && <LessonCard l={lesson} rounds={report.rows.length} focus={me?.focus?.area} onWatch={watchAt} onFocus={isSample ? undefined : () => ctx.go('improve')} />}
      <section className="card">
        <div className="card-head"><h2>{t('Your deaths')}</h2><span className="muted small">{t('Most avoidable first')}</span></div>
        {deaths ? deaths.length ? <DeathList deaths={deaths} onWatch={watchDeath} /> : <p className="muted">{t('You did not die to an enemy in this match.')}</p>
          : <p className="muted">{t('This match is being read again for the death review. It appears here in a few minutes.')}</p>}
      </section>
      <div className="mcols">
        <RoundNotesCard list={notes} focus={focusMoments} focusLabel={area?.label} onWatch={watchAt} />
        <section className="card">
          <div className="card-head"><h2>{report.findings.length ? t('What stood out') : t('A normal match for you')}</h2>
            {report.findings.length > 0 && <span className="muted small">{t('against your last {n} matches', { n: report.earlier })}</span>}</div>
          {report.findings.length ? <div className="findings">{report.findings.map((f) => <FindingRow key={f.m.id} f={f} onWatch={watchAt} />)}</div>
            : <p className="muted">{seen}</p>}
        </section>
      </div>
    </>}
    {report && compact ? <div className="mcols">
      <section className="card lesson-short">
        <div className="card-head"><h2>{lesson ? t('One thing from this match') : report.findings.length ? t('What stood out') : t('A normal match for you')}</h2></div>
        {lesson && <LessonCard short l={lesson} rounds={report.rows.length} focus={me?.focus?.area} onWatch={watchAt} onFocus={() => ctx.go('improve')} />}
        {report.findings.length ? <ul className="fshort">{report.findings.map((f) => <li key={f.m.id} title={t(f.m.plain)}>
          <Icon name={f.kind === 'good' ? 'up' : 'down'} size={16} className={f.kind === 'good' ? 'ok' : 'bad'} /><span>{t(f.m.label)}</span>
          <b className={f.kind === 'good' ? 'ok' : 'bad'}>{fmtMatch(f.m, { v: f.now, n: f.n })}</b><span className="muted small">{t('usually {v}', { v: fmtMeasure(f.m, f.usual) })}</span></li>)}</ul>
          : !lesson && <p className="muted">{seen}</p>}
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('Deaths to learn from')}</h2>
          {deaths && deaths.length > 0 && <button className="link" onClick={() => ctx.go('match', { match: { space, key: match.key } })}>{t('All {n}', { n: deaths.length })}<Icon name="right" size={14} /></button>}</div>
        {deaths ? deaths.length ? <DeathList deaths={deaths} onWatch={watchDeath} max={3} short /> : <p className="muted">{t('You did not die to an enemy in this match.')}</p>
          : <p className="muted">{t('This match is being read again for the death review. It appears here in a few minutes.')}</p>}
      </section>
    </div> : null}

    {compact ? null : <section className="card flush">
      <div className="card-head"><h2>{t('Scoreboard')}</h2></div>
      <div className="board-wrap"><div className="board">{([us, 1 - us] as const).map((i) => <Team key={i} lines={board.teams[i]} name={teamName(board.names[i]) || (i === us ? t('Your team') : t('Opponents'))}
        score={board.score[i]} me={account} />)}</div></div>
    </section>}
  </div>;
}

/** Deathmatch, where players come back, and games with no one on the other team: nothing to coach. */
const uncoached = (rows: Row[]) => rows.some((r) => typeGroup(r.m) === 'deathmatch' || noOpponents(r.m));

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
      <b className={f.kind === 'good' ? 'ok' : 'bad'}>{fmtMatch(f.m, { v: f.now, n: f.n })}</b><span className="muted small">{t('usually {v}', { v: fmtMeasure(f.m, f.usual) })}</span>
    </div>
    <div className="finding-bar" aria-hidden><i className={f.kind} style={{ width: w(f.now) }} /><em style={{ left: w(f.usual) }} /></div>
    <p className="small muted">{t(f.m.plain)}</p>
    {f.kind === 'bad' && f.m.advice && <p className="small">{t(f.m.advice)}</p>}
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
