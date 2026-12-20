// One match, as a debrief: the header (map, result, rating against the player's usual), the rounds in order, what
// stood out against the player's own usual (store/home.ts), the moments to watch and the scoreboard. Home shows the
// last match with it; every match of Matches opens here.
import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { DEFAULT_FILTER, select, typeGroup, TYPE_LABEL, type Row } from '../store/coach';
import { AREA, fmtMeasure, progress, type Moment } from '../store/focus';
import { matchReport, type Finding } from '../store/home';
import { useIndex, useLibraryRev, type MatchEntry, type Space } from '../store/library';
import { choosePlayer } from '../store/player';
import { matchResult, playerOf, roundCells, scoreboard, teamOf, type Line, type RoundCell } from '../store/match';
import { mapPlan } from '../store/plans';
import { useProfiles, type Person } from '../store/profiles';
import { openInViewer } from '../store/viewer';
import { band, Delta, Empty, Icon, mmss, RoundStrip } from '../ui';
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

export function MatchView({ ctx, space, matchKey, compact }: { ctx: Ctx; space: Space; matchKey: string; compact?: boolean }) {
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

  if (!ix) return <p className="muted">{t('Loading…')}</p>;
  if (!match || !board) return <Empty icon="list" title={t('This match is no longer in the library')} />;

  const title = `${mapName(match.map)} · ${when(match.time)}`;
  const watch = (round?: number, at?: number | null) => void openInViewer(space, match.key, round ? `${title} · R${round}` : title, () => ctx.go('replays'), round, at ?? undefined);
  const r = matchResult(match, account);
  const us = teamOf(match, account) === 1 ? 1 : 0;
  const result = r.result, won = r.us, lost = r.them;
  const RESULT = { win: 'Victory', loss: 'Defeat', draw: 'Draw', unfinished: 'Unfinished', live: 'In progress' } as const;
  const half = Math.floor((match.rounds[0]?.facts.rpm || 0) / 2) || undefined;

  const area = me?.focus ? AREA.get(me.focus.area) : undefined;
  const moments: { mo: Moment; tag: string; focus?: boolean }[] = report ? [
    ...(prog ? prog.moments.filter((x) => x.row.m.key === match.key).slice(0, 3).map((mo) => ({ mo, tag: area ? t(area.label) : t('Focus'), focus: true })) : []),
    ...report.findings.filter((f) => f.kind === 'bad').flatMap((f) => f.moments.slice(0, 2).map((mo) => ({ mo, tag: t(f.area.label) }))),
  ].slice(0, 6) : [];

  return <div className={`mview ${compact ? 'compact' : ''}`}>
    <header className={`hero res-${result}`}>
      {plan && <img className="hero-plan" src={plan} alt="" />}
      <div className="hero-main">
        <p className="eyebrow">{space === 'tier1' ? (match.event ?? t('Pro match')) : t(typeLabel(match, space))} · {when(match.time)} · {t('{n} rounds', { n: match.rounds.length })}</p>
        <h1>{space === 'tier1' && match.title ? match.title : mapName(match.map)}</h1>
        <div className="hero-result">
          <span className={`pill res-${result}`}>{t(RESULT[result])}</span>
          <span className="hero-score"><b>{won}</b><i>–</i><b>{lost}</b></span>
          {space === 'tier1' && <span className="muted">{board.names[0]} {t('vs')} {board.names[1]}</span>}
        </div>
        {report && <p className="hero-meta">
          <span><b>{report.kills}</b> {t('kills')}</span><span><b>{report.deaths}</b> {t('deaths')}</span>
          {report.ops.length > 0 && <span className="ops">{report.ops.map((o) => <span key={o} className="op">{o}</span>)}</span>}
        </p>}
        <div className="hero-actions">
          <button className="primary" onClick={() => watch()}><Icon name="film" size={16} />{t('Watch the match')}</button>
          {compact && <button className="ghost" onClick={() => ctx.go('match', { match: { space, key: match.key } })}><Icon name="users" size={16} />{t('Scoreboard and full debrief')}</button>}
          <button className="ghost" onClick={() => ctx.go('coach', { match: { space, key: match.key } })}><Icon name="chart" size={16} />{t('Every number')}</button>
          {!compact && <ExportButton space={space} matches={[match]} what={`${mapName(match.map)} ${match.time.slice(0, 10)}`} />}
        </div>
      </div>
      {report && <div className="hero-rating" title={t('One number for the match: kills, survival, rounds with impact, opening duels, trades, objective play and clutches. About 1.0 is average.')}>
        <span className="eyebrow">{t('Your rating')}</span>
        <b className={band(report.rating)}>{report.rating.toFixed(2)}</b>
        <RatingBar v={report.rating} usual={report.usualRating} />
        {report.usualRating !== null && <span className="small"><Delta v={report.rating - report.usualRating} /> <span className="muted">{t('against your usual {v}', { v: report.usualRating.toFixed(2) })}</span></span>}
      </div>}
    </header>

    <section className="card">
      <div className="card-head"><h2>{t('Round by round')}</h2>
        <span className="legend muted small"><i className="lg won" />{t('won')} <i className="lg lost" />{t('lost')} <i className="tick" />{t('kill')} <i className="cross" />{t('death')} · {t('Click a round to watch it')}</span></div>
      <RoundStrip cells={cells} half={half} onOpen={(c: RoundCell) => watch(c.n)} />
    </section>

    {report && <div className="mstack">
      <section className="card">
        <div className="card-head"><h2>{report.findings.length ? t('What stood out') : t('A normal match for you')}</h2>
          <span className="muted small">{t('against your last {n} matches', { n: report.earlier })}</span></div>
        {report.findings.length ? <div className="findings">{report.findings.map((f) => <FindingCard key={f.m.id} f={f} onWatch={(r, at) => watch(r.rf.n, at)} />)}</div>
          : <p className="muted">{report.earlier < 5 ? t('After five matches this compares each one with your usual and picks out what stood out.') : t('Nothing stood out from your usual numbers. Keep going with your focus.')}</p>}
      </section>
      <section className="card">
        <div className="card-head"><h2>{t('Moments to review')}</h2><span className="muted small">{t('Each starts 3 s before')}</span></div>
        {moments.length ? <ul className="moments">{moments.map(({ mo, tag, focus }, i) => <li key={i}>
          <button className="play" aria-label={t('Play')} onClick={() => watch(mo.row.rf.n, mo.t)}><Icon name="play" size={14} /></button>
          <div><b>{t('Round {n}', { n: mo.row.rf.n })}{mo.t !== null ? ` · ${mmss(mo.t)}` : ''}</b><div className="muted small">{t(mo.what)}</div></div>
          <span className={`chip ${focus ? 'chip-focus' : ''}`}>{tag}</span>
        </li>)}</ul>
          : <p className="muted">{t('Nothing to review here: no first deaths left untraded and no moments from your focus.')}</p>}
      </section>
    </div>}

    {compact ? null : <section className="card flush">
      <div className="pad card-head"><h2>{t('Scoreboard')}</h2></div>
      <div className="board">{([us, 1 - us] as const).map((i) => <Team key={i} lines={board.teams[i]} name={board.names[i] || (i === us ? t('Your team') : t('Opponents'))}
        score={board.score[i]} mine={space === 'mine' && i === us} me={account} />)}</div>
    </section>}
  </div>;
}

function usePlan(map?: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let on = true; setUrl(null); if (map) void mapPlan(map).then((u) => { if (on) setUrl(u); }); return () => { on = false; }; }, [map]);
  return url;
}

function RatingBar({ v, usual }: { v: number; usual: number | null }) {
  const pos = (x: number) => `${Math.max(0, Math.min(100, ((x - 0.4) / 1.2) * 100))}%`;
  return <div className="rbar" aria-hidden>
    <i className="rbar-fill" style={{ width: pos(v) }} />
    <i className="rbar-avg" style={{ left: pos(1) }} title="1.00" />
    {usual !== null && <i className="rbar-usual" style={{ left: pos(usual) }} />}
  </div>;
}

function FindingCard({ f, onWatch }: { f: Finding; onWatch: (r: Row, at: number | null) => void }) {
  const first = f.moments[0];
  const max = Math.max(Math.abs(f.now), Math.abs(f.usual)) || 1;
  return <article className={`finding ${f.kind}`}>
    <div className="finding-head">
      <span className={`finding-icon ${f.kind}`}><Icon name={f.kind === 'good' ? 'up' : 'down'} size={16} /></span>
      <div>
        <h3>{t(f.m.label)}</h3>
        <p className="muted small">{t(f.kind === 'good' ? 'Better than your usual' : 'Worse than your usual')} · {t(f.area.label)}</p>
      </div>
    </div>
    <div className="finding-bars">
      <div><span>{t('This match')}</span><i style={{ width: `${(Math.abs(f.now) / max) * 100}%` }} className={f.kind} /><b>{fmtMeasure(f.m, f.now)}</b></div>
      <div><span>{t('Usual')}</span><i style={{ width: `${(Math.abs(f.usual) / max) * 100}%` }} /><b>{fmtMeasure(f.m, f.usual)}</b></div>
    </div>
    {f.m.plain && <p className="small muted">{t(f.m.plain)}</p>}
    {first && <button className="ghost small" onClick={() => onWatch(first.row, first.t)}><Icon name="play" size={12} />{t('Watch round {n}', { n: first.row.rf.n })}{first.t !== null ? ` · ${mmss(first.t)}` : ''}</button>}
  </article>;
}

function Team({ lines, name, score, mine, me }: { lines: Line[]; name: string; score: number; mine: boolean; me?: string }) {
  return <table className={`grid board-team ${mine ? 'ours' : 'theirs'}`}>
    <thead><tr><th className="team-name">{name} <b>{score}</b></th><th className="num">{t('K')}</th><th className="num">{t('D')}</th><th className="num">{t('A')}</th>
      <th className="num">+/−</th><th className="num">{t('HS')}</th><th className="num" title={t('Rounds with a kill, an assist, survival or a trade')}>{t('KOST')}</th>
      <th className="num" title={t('First kills – first deaths')}>{t('Entry')}</th><th className="num">{t('Rating')}</th></tr></thead>
    <tbody>{lines.map((l) => <tr key={l.p} className={l.p === me ? 'me' : ''}>
      <td><b>{l.u}</b> <span className="ops small">{l.ops.slice(0, 4).map((o) => <span key={o} className="op">{o}</span>)}</span></td>
      <td className="num">{l.k}</td><td className="num">{l.d}</td><td className="num">{l.a}</td>
      <td className={`num ${l.k - l.d > 0 ? 'ok' : l.k - l.d < 0 ? 'bad' : ''}`}>{l.k - l.d > 0 ? '+' : ''}{l.k - l.d}</td>
      <td className="num">{l.k ? `${Math.round((100 * l.hs) / l.k)}%` : '–'}</td>
      <td className="num">{Math.round(l.kost * 100)}%</td>
      <td className="num">{l.entryK}–{l.entryD}</td>
      <td className="num"><b className={`rating ${band(l.rating)}`}>{Number.isFinite(l.rating) ? l.rating.toFixed(2) : '–'}</b></td>
    </tr>)}</tbody>
  </table>;
}
