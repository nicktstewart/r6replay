import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../App';
import { matchDay, t } from '../i18n';
import { playerOf } from '../store/match';
import { choosePlayer, useActivePlayer } from '../store/player';
import {
  breakdown, DEFAULT_FILTER, fmt, mainContext, METRICS, proRows, select, stat, TYPE_LABEL, typeGroup, zScore,
  type Filter, type Row, type TypeGroup,
} from '../store/coach';
import { useIndex, useLibraryRev, type Space } from '../store/library';
import { addPerson, findAccounts, mergePeople, removePerson, savePerson, splitAccount, useProfiles, type Person } from '../store/profiles';
import { Gunfights } from './Gunfights';
import { coach } from '../store/rules';
import { openInViewer } from '../store/viewer';
import { displayName, shortId, useNames, type AccountNames } from '../store/names';
import { mapName, when } from './Matches';

type Subject = { name: string; accounts: string[]; person?: Person };
const FILTER_KEY = 'r6replay.playstyle.filter';
export const loadFilter = (): Filter => { try { return { ...DEFAULT_FILTER, ...JSON.parse(localStorage.getItem(FILTER_KEY) ?? '{}') }; } catch { return DEFAULT_FILTER; } };
const PARTY_LABEL = { all: 'Any party', solo: 'Solo queue', duo: 'Duo', stack: 'Stack (3–5)', pro: 'Pro' } as const;
const mmss = (s: number | null) => {
  if (s === null) return '';
  if (s < 0) return `prep ${Math.round(-s)} s`;
  const x = Math.floor(s);
  return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
};
const day = matchDay;

/** Playstyle: one player's numbers from their replays, compared with the players they met and with pros, and the
 * coaching advice they lead to. The player is a person (one or more accounts) or any account found by name. */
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
  const [err, setErr] = useState('');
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
  const context = sel ? mainContext(sel.subject) : 'solo';
  const advice = useMemo(() => (sel ? coach(sel.subject, sel.lobby, context) : null), [sel, context]);

  const found = useMemo(() => findAccounts([mine, tier1].filter(Boolean) as NonNullable<typeof mine>[], q), [mine, tier1, rev, q]);
  const allMaps = useMemo(() => [...new Set([...(mine?.matches ?? []), ...(tier1?.matches ?? [])].map((m) => m.map))].sort(), [mine, tier1, rev]);
  const allTags = useMemo(() => [...new Set((mine?.matches ?? []).flatMap((m) => m.tags))].sort(), [mine, rev]);
  const allTypes = useMemo(() => [...new Set((mine?.matches ?? []).map((m) => typeGroup(m, 'mine')))], [mine, rev]);

  function openRound(r: Row, at?: number | null) {
    void openInViewer(r.space, r.m.key, `${r.m.title ?? mapName(r.m.map)} · ${when(r.m.time)} · R${r.rf.n}`, () => ctx.go('replays'), r.rf.n, at ?? undefined);
  }

  const s = sel?.subject ?? [];
  const tile = (id: string) => { const m = METRICS.find((x) => x.id === id)!; return fmt(m, stat(s, m).value); };
  const kd = s.reduce((a, r) => a + r.pf.k, 0) / Math.max(1, s.reduce((a, r) => a + r.pf.d, 0));
  const parties = s.reduce((a, r) => { a[r.party] = (a[r.party] ?? 0) + 1; return a; }, {} as Record<string, number>);

  return <div className="page coach">
    <header className="page-head">
      <div><p className="eyebrow">{t('Stats')}</p><h1>{subject ? subject.name : t('Your playstyle')}</h1>
        <p className="muted">{t('Measured from the replays: each number is compared with the other players in the same rounds and with pros. No guesses, no AI.')}</p></div>
    </header>

    <div className="coach-grid">
      <aside className="card people">
        <h2>{t('Players')}</h2>
        {!people.length && <p className="muted small">{t('Each account that recorded matches on this computer appears here once its matches are in the library.')}</p>}
        <ul className="plist">{people.map((p) => <li key={p.id}>
          <button className={`pbtn ${current?.id === p.id ? 'on' : ''}`} onClick={() => { choosePlayer(p.id); setSubject({ name: p.name, accounts: p.accounts, person: p }); setOnlyMatch(null); }}>
            {p.name}{p.me && <b className="tag">{t('you')}</b>}<small>{p.accounts.length === 1 ? t('1 account') : t('{n} accounts', { n: p.accounts.length })}</small></button>
        </li>)}</ul>
        <h3>{t('Find a player')}</h3>
        <input placeholder={t('A name from a match, or a profile ID')} value={q} onChange={(e) => setQ(e.target.value)} />
        {q.trim().length >= 2 && <ul className="plist found">
          {found.map((a) => <li key={a.account}>
            <button className="pbtn" onClick={() => pick(a.account)}>
              {displayName(a.account, names, people)}<small>{t('{r} rounds, {m} matches', { r: a.rounds, m: a.matches })}
                {a.matched.length && !a.matched.includes(a.name ?? '') ? ` · ${t('shown as {names}', { names: a.matched.slice(0, 3).join(', ') })}` : ''}
                {` · ID ${shortId(a.account)}`}</small></button>
          </li>)}
          {!found.length && <li className="muted small">{t('No one by that name in your matches.')}</li>}
        </ul>}
        {subject && !current && <button className="ghost" onClick={() => void addPerson(subject.name, subject.accounts).then((p) => setSubject({ ...subject, person: p }))}>{t('Save as a player')}</button>}
        {current && <PersonTools person={current} people={people} names={names} onRemoved={() => setSubject(null)} />}
        {sel && sel.mates.size > 0 && <>
          <h3>{t('You often play with')}</h3>
          <ul className="plist">{[...sel.mates.entries()].sort((a, b) => b[1].matches - a[1].matches).slice(0, 8).map(([acc, m]) => <li key={acc}>
            <button className="pbtn" onClick={() => pick(acc)}>
              {displayName(acc, names, people)}<small>{t('{n} matches together', { n: m.matches })}</small></button></li>)}</ul>
        </>}
      </aside>

      <div className="coach-main">
        <div className="filters">
          {onlyMatch ? <><b>{t('One match')}</b><button className="link" onClick={() => setOnlyMatch(null)}>{t('Show all matches')}</button></> : <>
            <div className="seg">
              {(['mine', 'tier1'] as Space[]).map((sp) => <button key={sp} aria-pressed={filter.spaces.includes(sp)}
                onClick={() => setFilter({ ...filter, spaces: filter.spaces.includes(sp) ? filter.spaces.filter((x) => x !== sp) : [...filter.spaces, sp] })}>{sp === 'mine' ? t('My matches') : t('Pros')}</button>)}
            </div>
            <select value={filter.types[0] ?? ''} onChange={(e) => setFilter({ ...filter, types: e.target.value ? [e.target.value as TypeGroup] : [] })}>
              <option value="">{t('Every type')}</option>{allTypes.filter((g) => g !== 'deathmatch').map((g) => <option key={g} value={g}>{t(TYPE_LABEL[g])}</option>)}</select>
            <select value={filter.party} onChange={(e) => setFilter({ ...filter, party: e.target.value as Filter['party'] })}>
              {(['all', 'solo', 'duo', 'stack'] as const).map((p) => <option key={p} value={p}>{t(PARTY_LABEL[p])}</option>)}</select>
            <select value={filter.side} onChange={(e) => setFilter({ ...filter, side: e.target.value as Filter['side'] })}>
              <option value="all">{t('Both sides')}</option><option value="A">{t('Attack')}</option><option value="D">{t('Defence')}</option></select>
            <select value={filter.maps[0] ?? ''} onChange={(e) => setFilter({ ...filter, maps: e.target.value ? [e.target.value] : [] })}>
              <option value="">{t('Every map')}</option>{allMaps.map((m) => <option key={m} value={m}>{mapName(m)}</option>)}</select>
            {allTags.length > 0 && <select value={filter.tags[0] ?? ''} onChange={(e) => setFilter({ ...filter, tags: e.target.value ? [e.target.value] : [] })}>
              <option value="">{t('Every group')}</option>{allTags.map((g) => <option key={g}>{g}</option>)}</select>}
            <select value={filter.lastMatches} onChange={(e) => setFilter({ ...filter, lastMatches: Number(e.target.value) })}>
              {[0, 5, 10, 20, 50].map((n) => <option key={n} value={n}>{n ? t('Last {n} matches', { n }) : t('All matches')}</option>)}</select>
          </>}
        </div>

        {err && <p className="error">{err}</p>}
        {!subject ? <section className="card"><p className="muted">{t('Pick a player, or find one by name.')}</p></section>
          : !s.length ? <section className="card"><p className="muted">{t('No rounds of {name} fit these filters.', { name: subject.name })}</p></section> : <>
          <section className="tiles six">
            <div className="tile"><span>{t('Matches · rounds')}</span><b>{sel!.matches.length} · {s.length}</b>
              <small>{Object.entries(parties).map(([k, v]) => `${t(PARTY_LABEL[k as keyof typeof PARTY_LABEL])} ${Math.round((v / s.length) * 100)}%`).join(' · ')}</small></div>
            <div className="tile"><span>{t('Rounds won')}</span><b>{tile('win')}</b></div>
            <div className="tile"><span>{t('K/D')}</span><b>{kd.toFixed(2)}</b><small>{tile('kpr')} {t('kills per round')}</small></div>
            <div className="tile"><span>KOST</span><b>{tile('kost')}</b></div>
            <div className="tile"><span>{t('Opening duels won')}</span><b>{tile('openingWin')}</b><small>{t('in {p} of rounds', { p: tile('opening') })}</small></div>
            <div className="tile"><span>{t('Deaths traded')}</span><b>{tile('traded')}</b></div>
          </section>

          <section className="card">
            <h2>{t('What to work on')}</h2>
            <p className="muted small">{context === 'stack' ? t('Mostly played in a stack: team-play advice comes first.') : context === 'pro' ? t('Pro matches.') : t('Mostly solo queue (alone or as a duo): advice for solo queue comes first.')}
              {advice ? ` ${t('{n} checks had enough rounds to judge.', { n: advice.checked })}` : ''}</p>
            {!advice?.findings.length ? <p>{t('Nothing stands out against the players in these rounds. Play more rounds, or widen the filters, for more checks.')}</p>
              : advice.findings.slice(0, 6).map((f) => <article key={f.id} className="advice">
                <div className="advice-head"><h3>{t(f.title)}</h3><span className="nums"><b>{f.value}</b> <span className="muted">{t('lobby {v}', { v: f.base })} · {t('{n} rounds', { n: f.n })}</span></span></div>
                <p>{t(f.advice)}</p>
                {f.examples.length > 0 && <div className="examples"><span className="muted small">{t('Watch:')}</span>
                  {f.examples.map((r) => <button key={`${r.m.key}${r.rf.n}`} className="chip" onClick={() => openRound(r)}
                    title={`${when(r.m.time)} · ${mapName(r.rf.map)} · ${r.pf.op}`}>{day(r.m.time)} · {mapName(r.rf.map)} R{r.rf.n}{r.pf.dt !== null ? ` · ${mmss(r.pf.dt)}` : ''}</button>)}</div>}
                <p className="muted small src">{t('From')}: {f.source}</p>
              </article>)}
          </section>

          <section className="card">
            <h2>{t('Every number')}</h2>
            <table className="grid">
              <thead><tr><th>{t('Measure')}</th><th className="num">{subject.name}</th><th className="num">{t('Lobby')}</th><th className="num">{t('Pros')}</th><th className="num">{t('Rounds')}</th><th /></tr></thead>
              <tbody>{METRICS.map((m) => {
                const a = stat(s, m), b = stat(sel!.lobby, m), p = stat(pros, m);
                if (!a.n) return null;
                const z = zScore(a, b), good = m.better === 'none' ? 0 : (m.better === 'high' ? z : -z);
                return <tr key={m.id} title={t(m.hint)}>
                  <td>{t(m.label)}{m.side && <span className="muted small"> · {m.side === 'A' ? t('attack') : t('defence')}</span>}</td>
                  <td className={`num ${good > 2 ? 'ok' : good < -2 ? 'bad' : ''}`}><b>{fmt(m, a.value)}</b></td>
                  <td className="num">{fmt(m, b.value)}</td>
                  <td className="num muted">{p.n ? fmt(m, p.value) : '–'}</td>
                  <td className="num muted">{a.n}</td>
                  <td className="muted small">{good > 2 ? t('better than the lobby') : good < -2 ? t('worse than the lobby') : ''}</td>
                </tr>;
              })}</tbody>
            </table>
            {!pros.length && <p className="muted small">{t('Pro numbers are missing: update the app to get them back.')}</p>}
          </section>

          <Gunfights subject={s} lobby={sel!.lobby} pros={pros} name={subject.name} onOpen={openRound} />

          <div className="two">
            <Breakdowns title={t('By operator')} rows={breakdown(s, (r) => r.pf.op || '?')} />
            <Breakdowns title={t('By map')} rows={breakdown(s, (r) => mapName(r.rf.map))} />
          </div>
        </>}
      </div>
    </div>
  </div>;
}

/** Duel numbers (store/gunfights.ts): the player against the lobby with the same weapon classes and pros with the
 * same guns. Shown once the player's rounds carry duels (a parser that exports them). */
function Breakdowns({ title, rows }: { title: string; rows: ReturnType<typeof breakdown> }) {
  return <section className="card">
    <h2>{title}</h2>
    <table className="grid">
      <thead><tr><th /><th className="num">{t('Rounds')}</th><th className="num">{t('Won')}</th><th className="num">K/D</th><th className="num">KOST</th><th className="num">{t('Opening')}</th></tr></thead>
      <tbody>{rows.slice(0, 12).map((b) => <tr key={b.key}>
        <td>{b.key}</td><td className="num">{b.rounds}</td><td className="num">{Math.round((b.won / b.rounds) * 100)}%</td>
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
      <option value="">{t('Add another account of this player…')}</option>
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
