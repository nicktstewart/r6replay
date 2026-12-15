// Home: the last match. Three findings against the player's own usual (store/home.ts), the focus and how it is
// going, the moments to review, and the recent matches. On first launch it walks through the setup instead.
import { useMemo } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { DEFAULT_FILTER, proRows, select, typeGroup, type Row } from '../store/coach';
import { AREA, evaluate, fmtMeasure, progress, type Moment } from '../store/focus';
import { lastMatch, recent, type Finding } from '../store/home';
import { useIndex, useLibraryRev } from '../store/library';
import { useProfiles, type Person } from '../store/profiles';
import { openInViewer } from '../store/viewer';
import { useWatch } from '../store/watcher';
import { ago } from '../api';
import { mapName, when } from './Matches';
import { Setup, useSetupDone } from './Setup';

const mmss = (s: number | null) => (s === null || s < 0 ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
const signed = (v: number) => (v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2));

export function HomeScreen({ ctx }: { ctx: Ctx }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const people = useProfiles();
  const rev = useLibraryRev();
  const w = useWatch();
  const [setupDone] = useSetupDone();
  const me: Person | undefined = people.find((p) => p.me) ?? people[0];

  const sel = useMemo(() => {
    if (!me || !mine) return null;
    return select({ mine, tier1 }, new Set(me.accounts), { ...DEFAULT_FILTER, spaces: ['mine'] });
  }, [mine, tier1, me, rev]);
  const ranked = useMemo(() => {
    if (!sel) return null;
    const keep = new Set(sel.matches.filter((m) => ['ranked', 'soloduo'].includes(typeGroup(m, 'mine'))).map((m) => m.key));
    return keep.size ? { subject: sel.subject.filter((r) => keep.has(r.m.key)), lobby: sel.lobby.filter((r) => keep.has(r.m.key)) } : sel;
  }, [sel]);
  const last = useMemo(() => (sel ? lastMatch(sel.subject, sel.matches) : null), [sel]);
  const list = useMemo(() => (sel ? recent(sel.subject, sel.matches) : []), [sel]);
  const pros = useMemo(() => proRows(tier1), [tier1, rev]);
  const focus = me?.focus;
  const prog = useMemo(() => (focus && ranked ? progress(focus, ranked.subject) : null), [focus, ranked]);
  const recommended = useMemo(() => (!focus && ranked ? evaluate(ranked.subject, ranked.lobby, pros).filter((a) => a.tag === 'recommended') : []), [focus, ranked, pros]);

  function open(r: Row, at?: number | null) {
    void openInViewer(r.space, r.m.key, `${mapName(r.m.map)} · ${when(r.m.time)} · R${r.rf.n}`, () => ctx.go('replays'), r.rf.n, at ?? undefined);
  }

  if (!setupDone || !mine) return <div className="page home"><Setup ctx={ctx} /></div>;
  if (!last) return <div className="page home">
    <header className="page-head"><div><h1>{t('Waiting for your first match')}</h1>
      <p className="muted">{t('Play a match: it shows up here a few minutes after it ends, with what went well and what to work on.')}</p></div></header>
    <WatchLine w={w} />
  </div>;

  const m = last.match;
  const area = focus ? AREA.get(focus.area) : undefined;
  const focusMoments = prog ? prog.moments.filter((x) => x.row.m.key === m.key).slice(0, 3) : [];
  const moments: { mo: Moment; tag: string }[] = [
    ...focusMoments.map((mo) => ({ mo, tag: t('Focus') })),
    ...last.findings.filter((f) => f.kind === 'bad').flatMap((f) => f.moments.slice(0, 2).map((mo) => ({ mo, tag: t(f.area.label) }))),
  ].slice(0, 5);

  return <div className="page home">
    <header className="page-head">
      <div>
        <p className="eyebrow">{t('Your last match')} · {when(m.time)}</p>
        <h1>{mapName(m.map)} <span className={last.win === null ? 'muted' : last.win ? 'ok-text' : 'bad-text'}>
          {last.win === null ? (last.live ? t('in progress') : t('unfinished')) : last.win ? t('won') : t('lost')} {last.won}–{last.lost}</span></h1>
        <p className="muted">{t(typeLabel(m))} · {t('{k} kills, {d} deaths', { k: last.kills, d: last.deaths })} · {last.ops.join(', ')}</p>
      </div>
      <div className="home-rating" title={t('One number for the match: kills, survival, rounds with impact, opening duels, trades, objective play and clutches. About 1.0 is average.')}>
        <span className="muted small">{t('Rating')}</span>
        <b>{last.rating.toFixed(2)}</b>
        {last.usualRating !== null && <span className={`small ${last.rating >= last.usualRating ? 'ok-text' : 'bad-text'}`}>{signed(last.rating - last.usualRating)} {t('against your usual')}</span>}
      </div>
    </header>

    <div className="home-top">
      <section className="card home-three">
        <h2>{last.findings.length ? t('From this match') : t('A normal match for you')}</h2>
        {last.findings.length ? <ol className="steps">{last.findings.map((f) => <FindingRow key={f.m.id} f={f} onOpen={open} />)}</ol>
          : <p className="muted">{last.earlier < 5 ? t('After five matches this compares each one with your usual and picks out what stood out.') : t('Nothing stood out from your usual numbers. Keep going with your focus.')}</p>}
      </section>

      <section className="card home-focus">
        {area && prog ? <>
          <p className="eyebrow">{t('Your focus')} · {t('{n} matches since you chose it', { n: prog.matches })}</p>
          <h2>{t(area.label)}</h2>
          <Dots p={prog.perMatch.slice(-8).map((x) => x.v)} base={prog.changes[0]?.base.v} better={area.measures[0].better} />
          <p className="small">{t(area.measures[0].label)}: <b>{fmtMeasure(area.measures[0], prog.changes[0]?.now.v ?? NaN)}</b>
            <span className="muted"> · {t('before')} {fmtMeasure(area.measures[0], prog.changes[0]?.base.v ?? NaN)}</span></p>
          <p className={`small verdict-${prog.verdict}`}><b>{t(VERDICT[prog.verdict])}</b></p>
          <p className="small"><b>{t('Next match')}:</b> {t(area.todo)}</p>
          <button className="ghost" onClick={() => ctx.go('improve')}>{t('Open your focus')}</button>
        </> : <>
          <p className="eyebrow">{t('Your focus')}</p>
          <h2>{t('Choose one thing to work on')}</h2>
          <p className="small">{recommended.length ? t('Recommended for you: {areas}.', { areas: recommended.map((a) => t(a.area.label)).join(', ') }) : t('The app ranks every area against the players in your matches.')}</p>
          <button className="primary" onClick={() => ctx.go('improve')}>{t('Choose a focus')}</button>
        </>}
      </section>
    </div>

    {moments.length > 0 && <section className="card">
      <h2>{t('Moments to review')}</h2>
      <p className="muted small">{t('Each opens the round 3 s before the moment.')}</p>
      <ul className="moments">{moments.map(({ mo, tag }, i) => <li key={i}>
        <button className="play" aria-label={t('Play')} onClick={() => open(mo.row, mo.t)}>▶</button>
        <div><b>R{mo.row.rf.n}{mo.t !== null ? ` · ${mmss(mo.t)}` : ''}</b> <span className="muted">{t(mo.what)}</span></div>
        <span className="chip">{tag}</span>
      </li>)}</ul>
    </section>}

    <section className="card flush">
      <div className="pad home-recent-head"><h2>{t('Recent matches')}</h2><button className="link" onClick={() => ctx.go('matches')}>{t('All matches')}</button></div>
      <table className="grid"><thead><tr><th>{t('When')}</th><th>{t('Map')}</th><th>{t('Type')}</th><th>{t('Rounds')}</th><th>{t('K–D')}</th><th>{t('Rating')}</th></tr></thead>
        <tbody>{list.map((x) => <tr key={x.m.key}>
          <td className="nowrap">{when(x.m.time)}</td><td>{mapName(x.m.map)}</td><td>{t(typeLabel(x.m))}</td>
          <td className={x.won > x.lost ? 'ok-text' : x.won < x.lost ? 'bad-text' : ''}>{x.won}–{x.lost}</td>
          <td>{x.k}–{x.d}</td><td>{Number.isFinite(x.rating) ? x.rating.toFixed(2) : '–'}</td>
        </tr>)}</tbody></table>
    </section>

    <WatchLine w={w} />
  </div>;
}

const VERDICT = { better: 'Getting better', worse: 'Getting worse', same: 'No clear change yet', early: 'Too early to tell' } as const;

const TYPE: Record<string, string> = { ranked: 'Ranked', soloduo: 'Ranked solo/duo', unranked: 'Unranked', quick: 'Quick match', custom: 'Custom game', deathmatch: 'Team deathmatch', arcade: 'Arcade', pro: 'Pro match', other: 'Other' };
const typeLabel = (m: { type: string; mode: string }) => TYPE[typeGroup(m, 'mine')] ?? 'Other';

function FindingRow({ f, onOpen }: { f: Finding; onOpen: (r: Row, at?: number | null) => void }) {
  const first = f.moments[0];
  return <li>
    <span className={f.kind === 'good' ? 's-good' : 's-bad'} aria-hidden>{f.kind === 'good' ? '▲' : '▼'}</span>
    <div>
      <b>{t(f.m.label)}</b>: {fmtMeasure(f.m, f.now)} <span className="muted">{t('this match, usually {v}', { v: fmtMeasure(f.m, f.usual) })}</span>
      <div className="muted small">{t(f.area.label)}{first ? <> · <button className="link" onClick={() => onOpen(first.row, first.t)}>{t('Watch round {n}', { n: first.row.rf.n })}{first.t !== null ? ` ${mmss(first.t)}` : ''}</button></> : null}</div>
    </div>
  </li>;
}

function Dots({ p, base, better }: { p: number[]; base?: number; better: 'high' | 'low' }) {
  const vals = p.filter(Number.isFinite);
  if (!vals.length) return <div className="dots empty" />;
  const max = Math.max(...vals, base ?? 0) || 1;
  return <div className="dots" aria-hidden>{vals.map((v, i) => {
    const up = base === undefined || !Number.isFinite(base) ? null : better === 'high' ? v > base : v < base;
    return <i key={i} className={up === null ? '' : up ? 'g' : 'b'} style={{ height: `${8 + (v / max) * 32}px` }} />;
  })}</div>;
}

function WatchLine({ w }: { w: ReturnType<typeof useWatch> }) {
  return <p className="muted small home-watch">
    <span className={`dot ${w.live ? 'run' : 'ok'}`} />{' '}
    {w.live ? t('A match is being played: it is added round by round.') : w.status === 'adding' && w.adding ? t('Adding rounds: {done}/{total}', { done: w.adding.done, total: w.adding.total }) : t('Watching your replay folders')}
    {w.lastScan ? ` · ${t('Last checked {ago}', { ago: ago(w.lastScan / 1000) })}` : ''}
  </p>;
}
