import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../App';
import { matchDay, t } from '../i18n';
import { playerOf } from '../store/match';
import { choosePlayer, useActivePlayer } from '../store/player';
import {
  breakdown, DEFAULT_FILTER, fmt, METRICS, proRows, select, stat, TYPE_LABEL, typeGroup, zScore,
  type Filter, type Row, type TypeGroup,
} from '../store/coach';
import { useIndex, useLibraryRev, type Space } from '../store/library';
import { addPerson, findAccounts, mergePeople, removePerson, savePerson, splitAccount, useProfiles, type Person } from '../store/profiles';
import { Gunfights } from './Gunfights';
import { causes, reviewable } from '../store/deaths';
import { losses, LOSS_MIN } from '../store/losses';
import { Losses } from '../Losses';
import { Sites } from '../Sites';
import { SpawnPeeks } from '../SpawnPeeks';
import { evaluate, fmtMeasure, toWorkOn } from '../store/focus';
import { Causes } from '../DeathReview';
import { openInViewer } from '../store/viewer';
import { displayName, shortId, useNames, type AccountNames } from '../store/names';
import { mapName, when } from './Matches';
import { Empty, Icon, Popover, Seg, Tabs } from '../ui';

type Subject = { name: string; accounts: string[]; person?: Person };
const FILTER_KEY = 'r6replay.playstyle.filter';
export const loadFilter = (): Filter => { try { return { ...DEFAULT_FILTER, ...JSON.parse(localStorage.getItem(FILTER_KEY) ?? '{}') }; } catch { return DEFAULT_FILTER; } };
type Tab = 'overview' | 'gunfights' | 'where' | 'peeks';
const TAB_KEY = 'r6replay.stats.tab';
const loadTab = (): Tab => { try { const x = sessionStorage.getItem(TAB_KEY); return x === 'gunfights' || x === 'where' || x === 'peeks' ? x : 'overview'; } catch { return 'overview'; } };
const PARTY_LABEL = { all: 'Any party', solo: 'Solo queue', duo: 'Duo', stack: 'Stack (3–5)', pro: 'Pro' } as const;
const mmss = (s: number | null) => {
  if (s === null) return '';
  if (s < 0) return `prep ${Math.round(-s)} s`;
  const x = Math.floor(s);
  return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
};
const day = matchDay;

/** Stats: one player's numbers from their replays, compared with the players they met and with pros, in four tabs
 * (overview and advice, gunfights, operators and maps, spawn peeks). The player is a person (one or more accounts) or any account found by name. */
export function CoachScreen({ ctx }: { ctx: Ctx }) {
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const people = useProfiles();
  const rev = useLibraryRev(); // the indexes change in place: memos follow this
  const names = useNames([mine, tier1]);
  const pick = (acc: string) => {
    const owner = people.find((p) => p.accounts.includes(acc));
    setSubject(owner ? { name: owner.name, accounts: owner.accounts, person: owner } : { name: displayName(acc, names, people), accounts: [acc] });
    setOnlyMatch(null);
  };
  const [subject, setSubject] = useState<Subject | null>(null);
  const [filter, setFilterState] = useState<Filter>(loadFilter);
  const setFilter = (f: Filter) => { setFilterState(f); localStorage.setItem(FILTER_KEY, JSON.stringify(f)); };
  const [q, setQ] = useState('');
  const [onlyMatch, setOnlyMatch] = useState<{ space: Space; key: string } | null>(ctx.coachMatch ?? null);
  useEffect(() => { if (ctx.coachMatch) setOnlyMatch(ctx.coachMatch); }, [ctx.coachMatch]);

  // the player: the one of the match Stats was opened for ('Every number'), else the app's player (store/player.ts),
  // which Home, the sidebar and My focus share; a player found by name stays until another is picked
  const active = useActivePlayer(people, mine?.matches);
  useEffect(() => {
    if (!people.length) return;
    const ref = ctx.coachMatch;
    const m = ref ? (ref.space === 'mine' ? mine : tier1)?.matches.find((x) => x.key === ref.key) : undefined;
    if (m && ref?.space === 'mine') { const p = playerOf(people, m); if (p) { choosePlayer(p.id); setSubject({ name: p.name, accounts: p.accounts, person: p }); return; } }
    if (m && ref?.space === 'tier1') {
      // a pro match: its first player, until one is picked from the scoreboard or the list
      const f = m.rounds[0]?.facts.players[0];
      if (f) { setSubject({ name: f.u, accounts: [f.p] }); return; }
    }
    if (active && (!subject || subject.person)) setSubject({ name: active.name, accounts: active.accounts, person: active });
  }, [people, active, ctx.coachMatch, mine, tier1]);
  const current = subject?.person ? people.find((p) => p.id === subject.person!.id) : undefined;
  const accounts = useMemo(() => new Set(current?.accounts ?? subject?.accounts ?? []), [current, subject]);

  const indexes = useMemo(() => ({ mine, tier1 }), [mine, tier1, rev]);
  const sel = useMemo(() => {
    if (!accounts.size) return null;
    const f = onlyMatch ? { ...filter, spaces: [onlyMatch.space], types: [], maps: [], tags: [], lastMatches: 0, party: 'all' as const } : filter;
    const s = select(indexes, accounts, f);
    if (onlyMatch) {
      const keep = (r: Row) => r.m.key === onlyMatch.key;
      return { ...s, subject: s.subject.filter(keep), lobby: s.lobby.filter(keep), matches: s.matches.filter((m) => m.key === onlyMatch.key) };
    }
    return s;
  }, [indexes, accounts, filter, onlyMatch]);
  const pros = useMemo(() => proRows(tier1), [tier1, rev]);
  const [tab, setTabState] = useState<Tab>(loadTab);
  const setTab = (x: Tab) => { setTabState(x); document.querySelector('.main')?.scrollTo({ top: 0 }); try { sessionStorage.setItem(TAB_KEY, x); } catch { /* private mode */ } };
  // the same areas and measures as My focus, over the matches these filters keep
  const areas = useMemo(() => (sel ? evaluate(sel.subject, sel.lobby, pros, current?.tier) : []), [sel, pros, current?.tier]);
  const work = useMemo(() => (sel ? toWorkOn(areas, sel.subject) : []), [areas, sel]);
  const judged = areas.reduce((n, a) => n + a.judged, 0);
  const dying = useMemo(() => (sel && reviewable(sel.subject) ? causes(sel.subject, sel.lobby) : []), [sel]);

  const lost = useMemo(() => (sel ? losses(sel.subject) : []), [sel]);

  const found = useMemo(() => findAccounts([mine, tier1].filter(Boolean) as NonNullable<typeof mine>[], q), [mine, tier1, rev, q]);
  const allMaps = useMemo(() => [...new Set([...(mine?.matches ?? []), ...(tier1?.matches ?? [])].map((m) => m.map))].sort(), [mine, tier1, rev]);
  const allTags = useMemo(() => [...new Set((mine?.matches ?? []).flatMap((m) => m.tags))].sort(), [mine, rev]);
  const allTypes = useMemo(() => [...new Set((mine?.matches ?? []).map((m) => typeGroup(m, 'mine')))], [mine, rev]);

  function openRound(r: Row, at?: number | null, follow?: string, eyes?: boolean) {
    void openInViewer(r.space, r.m.key, `${r.m.title ?? mapName(r.m.map)}, ${when(r.m.time)}, R${r.rf.n}`, () => ctx.go('replays'), r.rf.n, at ?? undefined, follow, eyes);
  }

  const s = sel?.subject ?? [];
  const tile = (id: string) => { const m = METRICS.find((x) => x.id === id)!; return fmt(m, stat(s, m).value); };
  const lobbyTile = (id: string) => { const m = METRICS.find((x) => x.id === id)!; return fmt(m, stat(sel?.lobby ?? [], m).value); };
  const oneMatch = onlyMatch ? (onlyMatch.space === 'mine' ? mine : tier1)?.matches.find((m) => m.key === onlyMatch.key) : undefined;
  const narrowed = filter.types.length + filter.maps.length + filter.tags.length + filter.lastMatches > 0 || filter.party !== 'all' || filter.side !== 'all';
  const kd = s.reduce((a, r) => a + r.pf.k, 0) / Math.max(1, s.reduce((a, r) => a + r.pf.d, 0));
  const parties = s.reduce((a, r) => { a[r.party] = (a[r.party] ?? 0) + 1; return a; }, {} as Record<string, number>);

  const pickPerson = (p: Person) => { choosePlayer(p.id); setSubject({ name: p.name, accounts: p.accounts, person: p }); setOnlyMatch(null); };
  const share = (n: number) => `${Math.round((n / s.length) * 100)}%`;

  return <div className="page coach">
    <header className="page-head">
      <Popover className="who-btn" title={t('Choose a player')} label={<h1>{subject ? subject.name : t('Choose a player')}</h1>}>{(close) => <div className="who-menu">
        <label className="search"><Icon name="search" size={16} /><input autoFocus placeholder={t('A name from a match, or a profile ID')} value={q} onChange={(e) => setQ(e.target.value)} /></label>
        {q.trim().length >= 2 ? <ul className="plist">
          {found.map((a) => <li key={a.account}>
            <button className="pbtn" onClick={() => { pick(a.account); setQ(''); close(); }}>
              {displayName(a.account, names, people)}<small>{t('{r} rounds, {m} matches', { r: a.rounds, m: a.matches })}
                {a.matched.length && !a.matched.includes(a.name ?? '') ? `, ${t('shown as {names}', { names: a.matched.slice(0, 3).join(', ') })}` : ''}
                {`, ID ${shortId(a.account)}`}</small></button>
          </li>)}
          {!found.length && <li className="muted small pad-item">{t('No one by that name in your matches.')}</li>}
        </ul> : <>
          <h3>{t('Players on this computer')}</h3>
          {!people.length && <p className="muted small">{t('Each account that recorded matches on this computer appears here once its matches are in the library.')}</p>}
          <ul className="plist">{people.map((p) => <li key={p.id}>
            <button className={`pbtn ${current?.id === p.id ? 'on' : ''}`} onClick={() => { pickPerson(p); close(); }}>
              {p.name}<small>{p.me ? t('you') : p.accounts.length > 1 ? t('{n} accounts', { n: p.accounts.length }) : ''}</small></button>
          </li>)}</ul>
          {sel && sel.mates.size > 0 && <>
            <h3>{t('Often in a team with {name}', { name: subject?.name ?? '' })}</h3>
            <ul className="plist">{[...sel.mates.entries()].sort((a, b) => b[1].matches - a[1].matches).slice(0, 8).map(([acc, m]) => <li key={acc}>
              <button className="pbtn" onClick={() => { pick(acc); close(); }}>
                {displayName(acc, names, people)}<small>{t('{n} matches', { n: m.matches })}</small></button></li>)}</ul>
          </>}
        </>}
      </div>}</Popover>
      {current ? <PersonTools person={current} people={people} names={names} onRemoved={() => setSubject(null)} />
        : subject ? <button className="ghost" onClick={() => void addPerson(subject.name, subject.accounts).then((p) => setSubject({ ...subject, person: p }))}>{t('Save as a player')}</button> : null}
    </header>

    <Tabs value={tab} onChange={setTab} label={t('Stats')} options={[['overview', t('Overview')], ['gunfights', t('Gunfights')], ['where', t('Operators and maps')], ['peeks', t('Spawn peeks')]]} />

    <div className="filters sticky">
      {onlyMatch ? <><b>{oneMatch ? `${mapName(oneMatch.map)}, ${when(oneMatch.time)}` : t('One match')}</b><button className="link" onClick={() => setOnlyMatch(null)}>{t('Show all matches')}</button></> : <>
        <div className="seg" role="group" aria-label={t('Library')}>
          {(['mine', 'tier1'] as Space[]).map((sp) => <button key={sp} aria-pressed={filter.spaces.includes(sp)}
            onClick={() => setFilter({ ...filter, spaces: filter.spaces.includes(sp) ? filter.spaces.filter((x) => x !== sp) : [...filter.spaces, sp] })}>{sp === 'mine' ? t('My matches') : t('Pros')}</button>)}
        </div>
        <select aria-label={t('Match type')} value={filter.types[0] ?? ''} onChange={(e) => setFilter({ ...filter, types: e.target.value ? [e.target.value as TypeGroup] : [] })}>
          <option value="">{t('Every type')}</option>{allTypes.filter((g) => g !== 'deathmatch').map((g) => <option key={g} value={g}>{t(TYPE_LABEL[g])}</option>)}</select>
        <select aria-label={t('Party')} value={filter.party} onChange={(e) => setFilter({ ...filter, party: e.target.value as Filter['party'] })}>
          {(['all', 'solo', 'duo', 'stack'] as const).map((p) => <option key={p} value={p}>{t(PARTY_LABEL[p])}</option>)}</select>
        <select aria-label={t('Side')} value={filter.side} onChange={(e) => setFilter({ ...filter, side: e.target.value as Filter['side'] })}>
          <option value="all">{t('Both sides')}</option><option value="A">{t('Attack')}</option><option value="D">{t('Defence')}</option></select>
        <select aria-label={t('Map')} value={filter.maps[0] ?? ''} onChange={(e) => setFilter({ ...filter, maps: e.target.value ? [e.target.value] : [] })}>
          <option value="">{t('Every map')}</option>{allMaps.map((m) => <option key={m} value={m}>{mapName(m)}</option>)}</select>
        {allTags.length > 0 && <select aria-label={t('Group')} value={filter.tags[0] ?? ''} onChange={(e) => setFilter({ ...filter, tags: e.target.value ? [e.target.value] : [] })}>
          <option value="">{t('Every group')}</option>{allTags.map((g) => <option key={g}>{g}</option>)}</select>}
        <select aria-label={t('Matches')} value={filter.lastMatches} onChange={(e) => setFilter({ ...filter, lastMatches: Number(e.target.value) })}>
          {[0, 5, 10, 20, 50].map((n) => <option key={n} value={n}>{n ? t('Last {n} matches', { n }) : t('All matches')}</option>)}</select>
        {narrowed && <button className="link" onClick={() => setFilter({ ...DEFAULT_FILTER, spaces: filter.spaces })}>{t('Clear')}</button>}
      </>}
      <span className="grow" />
      {s.length > 0 && <span className="muted small">{t('{m} matches, {r} rounds', { m: sel!.matches.length, r: s.length })}</span>}
    </div>

    {!subject ? <Empty icon="chart" title={t('Choose a player')}><p className="muted">{t('Pick a player, or find one by name.')}</p></Empty>
      : !s.length ? <Empty icon="chart" title={t('No rounds fit these filters')}><p className="muted">{t('No rounds of {name} fit these filters.', { name: subject.name })}</p></Empty>
      : tab === 'gunfights' ? <Gunfights subject={s} lobby={sel!.lobby} pros={pros} name={subject.name} />
      : tab === 'peeks' ? <SpawnPeeks matches={sel!.matches} mine={mine} tier1={tier1} accounts={accounts} map={onlyMatch ? undefined : filter.maps[0]} go={() => ctx.go('replays')} />
      : tab === 'where' ? <><Sites rows={s} onWatch={openRound} /><div className="two">
        <Breakdowns title={t('By operator')} rows={breakdown(s, (r) => r.pf.op || '?')} />
        <Breakdowns title={t('By map')} rows={breakdown(s, (r) => mapName(r.rf.map))} />
      </div></> : <>
        <section className="card strip">
          <div><span>{t('Rounds won')}</span><b>{tile('win')}</b><small>{t('Played as:')} {Object.entries(parties).map(([k, v]) => `${t(PARTY_LABEL[k as keyof typeof PARTY_LABEL])} ${share(v)}`).join(', ')}</small></div>
          <div><span>{t('K/D')}</span><b>{kd.toFixed(2)}</b><small>{tile('kpr')} {t('kills per round')}</small></div>
          <div title={t('Share of rounds with a kill, an assist, survival, a trade or the plant.')}><span>KOST</span><b>{tile('kost')}</b><small>{t('lobby {v}', { v: lobbyTile('kost') })}</small></div>
          <div><span>{t('Opening duels won')}</span><b>{tile('openingWin')}</b><small>{t('in {p} of rounds', { p: tile('opening') })}</small></div>
          <div><span>{t('Deaths traded')}</span><b>{tile('traded')}</b><small>{t('lobby {v}', { v: lobbyTile('traded') })}</small></div>
        </section>

        <section className="card">
          <div className="card-head"><h2>{t('What to work on')}</h2>
            {s.length > 0 && <span className="muted small">{t('{n} measures had enough rounds to judge.', { n: judged })}</span>}
            {current && <button className="link" onClick={() => ctx.go('improve')}>{t('Choose one as your focus')}<Icon name="right" size={14} /></button>}</div>
          {!work.length ? <p className="muted">{t('Nothing stands out against the players in these rounds. Play more rounds, or widen the filters, for more checks.')}</p>
            : work.map(({ area, r, moments }) => <article key={area.id} className="advice">
              <div className="advice-head"><h3>{t(r.m.label)}</h3><span className="nums"><b>{fmtMeasure(r.m, r.me.v)}</b> <span className="muted">{t('lobby {v}', { v: fmtMeasure(r.m, r.lobby) })}, {r.m.per === 'fight' ? t('{n} fights', { n: r.me.n }) : r.m.per === 'time' ? t('{n} times', { n: r.me.n }) : t('{n} rounds', { n: r.me.n })}</span></span></div>
              <p>{t(r.m.advice ?? area.todo)}</p>
              <p className="muted small">{t(r.m.plain)}</p>
              {r.m.drill && <p className="small"><b>{t('Practice')}:</b> {t(r.m.drill)}</p>}
              {moments.length > 0 && <div className="examples"><span className="muted small">{t('Watch:')}</span>
                {moments.map((x) => <button key={`${x.row.m.key}${x.row.rf.n}${x.t}`} className="chip" onClick={() => openRound(x.row, x.t, x.row.pf.u)}
                  title={`${when(x.row.m.time)}, ${mapName(x.row.rf.map)}, ${x.row.pf.op}`}>{mapName(x.row.rf.map)} R{x.row.rf.n}{x.t !== null ? ` ${mmss(x.t)}` : ''} <span className="muted">{day(x.row.m.time)}</span></button>)}</div>}
            </article>)}
        </section>

        {dying.length > 0 && <section className="card">
          <div className="card-head"><h2>{t('How you die')}</h2><span className="muted small">{t('Share of your deaths with each reason. The mark is the lobby.')}</span></div>
          <Causes list={dying} onWatch={openRound} />
        </section>}

        {!onlyMatch && <section className="card">
          <div className="card-head"><h2>{t('How your rounds are lost')}</h2><span className="muted small">{t('Each lost round by what decided it. The mark is the rounds your opponents lost.')}</span></div>
          {lost.length ? <Losses list={lost} onWatch={openRound} /> : <p className="muted">{t('This needs {n} lost rounds.', { n: LOSS_MIN })}</p>}
        </section>}

        <EveryNumber s={s} lobby={sel!.lobby} pros={pros} name={subject.name} />
      </>}
  </div>;
}

const GROUPS: [string, string[]][] = [
  ['Results', ['win', 'kpr', 'survival', 'kost', 'hs', 'clutch', 'late', 'plant']],
  ['Opening and dying', ['opening', 'openingWin', 'firstDeath', 'early', 'earlyD', 'deathTime', 'downs', 'damage']],
  ['With the team', ['traded', 'trades', 'alone', 'spacing', 'farD']],
  ['Information and utility', ['droneA', 'obsA', 'camsD', 'util', 'reinforce']],
  ['Habits', ['reloadHalf', 'diedReloading', 'killDist', 'moved']],
];

/** Every measure against the lobby and pros: by topic, or the biggest gaps to the lobby first. The bar is how sure
 * the gap is (z, held to ±4): left behind the lobby, right ahead; context-only measures have none. */
function EveryNumber({ s, lobby, pros, name }: { s: Row[]; lobby: Row[]; pros: Row[]; name: string }) {
  const [order, setOrder] = useState<'topic' | 'gap'>('topic');
  const rows = useMemo(() => METRICS.map((m) => {
    const a = stat(s, m), b = stat(lobby, m), p = stat(pros, m), z = zScore(a, b);
    return { m, a, b, p, good: m.better === 'none' || !Number.isFinite(z) ? null : m.better === 'high' ? z : -z };
  }).filter((x) => x.a.n), [s, lobby, pros]);
  type R = (typeof rows)[number];
  const known = new Set(GROUPS.flatMap(([, ids]) => ids));
  const groups: [string, R[]][] = order === 'gap' ? [['Biggest gaps first', rows.filter((r) => r.good !== null).sort((x, y) => Math.abs(y.good!) - Math.abs(x.good!))]]
    : [...GROUPS.map(([label, ids]): [string, R[]] => [label, rows.filter((r) => ids.includes(r.m.id))]), ['Other', rows.filter((r) => !known.has(r.m.id))]];
  const bar = (g: number) => { const w = (Math.min(4, Math.abs(g)) / 4) * 50; return <span className="gapbar" title={g > 2 ? t('better than the lobby') : g < -2 ? t('worse than the lobby') : t('like the lobby')}>
    <i className={g > 2 ? 'ok' : g < -2 ? 'bad' : ''} style={g < 0 ? { right: '50%', width: `${w}%` } : { left: '50%', width: `${w}%` }} /></span>; };
  return <section className="card">
    <div className="card-head"><h2>{t('Every number')}</h2>
      <Seg value={order} onChange={setOrder} label={t('Order')} options={[['topic', t('By topic')], ['gap', t('Biggest gaps')]]} /></div>
    <div className={`mgroups ${order === 'gap' ? 'one' : ''}`}>{groups.filter(([, r]) => r.length).map(([label, list]) => <table key={label} className="grid mtable">
      <thead><tr><th>{t(label)}</th><th className="gapcol">{t('Behind / ahead')}</th><th className="num" title={name}>{t('You')}</th><th className="num">{t('Lobby')}</th><th className="num">{t('Pros')}</th></tr></thead>
      <tbody>{list.map(({ m, a, b, p, good }) => <tr key={m.id} title={`${t(m.hint)} ${t('{n} rounds', { n: a.n })}`}>
        <td>{t(m.label)}</td>
        <td className="gapcol">{good === null ? null : bar(good)}</td>
        <td className={`num ${good !== null && good > 2 ? 'ok' : good !== null && good < -2 ? 'bad' : ''}`}><b>{fmt(m, a.value)}</b></td>
        <td className="num">{fmt(m, b.value)}</td>
        <td className="num muted">{p.n ? fmt(m, p.value) : '–'}</td>
      </tr>)}</tbody>
    </table>)}</div>
    {!pros.length && <p className="muted small">{t('Pro numbers are missing: update the app to get them back.')}</p>}
  </section>;
}

function Breakdowns({ title, rows }: { title: string; rows: ReturnType<typeof breakdown> }) {
  return <section className="card">
    <table className="grid mtable">
      <thead><tr><th>{title}</th><th className="num">{t('Rounds')}</th><th className="num">{t('Won')}</th><th className="num">K/D</th><th className="num">KOST</th><th className="num">{t('Opening')}</th></tr></thead>
      <tbody>{rows.slice(0, 30).map((b) => <tr key={b.key}>
        <td>{b.key}</td><td className="num">{b.rounds}</td><td className="num"><span className="wonbar"><i style={{ ['--w' as string]: `${(b.won / b.rounds) * 100}%` }} />{Math.round((b.won / b.rounds) * 100)}%</span></td>
        <td className="num">{(b.k / Math.max(1, b.d)).toFixed(2)}</td><td className="num">{Math.round((b.kost / b.rounds) * 100)}%</td>
        <td className="num">{b.ek}–{b.ed}</td>
      </tr>)}</tbody>
    </table>
  </section>;
}

function PersonTools({ person, people, names, onRemoved }: { person: Person; people: Person[]; names: Map<string, AccountNames>; onRemoved: () => void }) {
  const others = people.filter((p) => p.id !== person.id);
  const [name, setName] = useState<string | null>(null);
  const [showAccounts, setShowAccounts] = useState(false);
  const accountName = (a: string) => names.get(a)?.name ?? `Account ${shortId(a)}`;
  const done = () => { if (name?.trim() && name.trim() !== person.name) void savePerson({ ...person, name: name.trim() }); setName(null); };
  if (name !== null) return <div className="ptools"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={done}
    onKeyDown={(e) => { if (e.key === 'Enter') done(); if (e.key === 'Escape') setName(null); }} /></div>;
  return <div className="ptools">
    <button className="link" onClick={() => setName(person.name)}>{t('Rename')}</button>
    {!person.me && <button className="link" onClick={() => void savePerson({ ...person, me: true })}>{t('This is me')}</button>}
    {others.length > 0 && <select value="" onChange={(e) => { if (e.target.value) void mergePeople(person.id, e.target.value); }}>
      <option value="">{t('Add another account…')}</option>
      {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
    {person.accounts.length > 1 && <button className="link" onClick={() => setShowAccounts(!showAccounts)}>
      {showAccounts ? t('Hide accounts') : t('Accounts ({n})', { n: person.accounts.length })}</button>}
    <button className="link danger" onClick={() => { void removePerson(person.id); onRemoved(); }}>{t('Forget')}</button>
    {showAccounts && person.accounts.length > 1 && <ul className="paccounts">
      {person.accounts.map((a) => {
        const n = names.get(a);
        return <li key={a}>
          <b>{accountName(a)}</b> <span className="muted small">{shortId(a)}{n ? ` · ${t('{n} matches', { n: n.matches })}` : ''}</span>
          <button className="link" title={t('Take this account out of {name} and make it a player of its own.', { name: person.name })}
            onClick={() => void splitAccount(person.id, a, accountName(a))}>{t('Split out')}</button>
        </li>;
      })}
      <li className="muted small">{t('Split out an account that was added by mistake: it becomes a player of its own, and you can add it back later.')}</li>
    </ul>}
  </div>;
}
