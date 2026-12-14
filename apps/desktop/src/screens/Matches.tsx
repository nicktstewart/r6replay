import { useEffect, useMemo, useState } from 'react';
import { ask, open } from '@tauri-apps/plugin-dialog';
import type { Ctx } from '../App';
import { ago } from '../api';
import { t, askLabels } from '../i18n';
import { TYPE_LABEL, typeGroup, type TypeGroup } from '../store/coach';
import { addReplayFolder, removeReplayFolder, storeInfo } from '../store/io';
import { removeMatch, setTags, staleRounds, useIndex, useLibraryRev, type MatchEntry, type Space } from '../store/library';
import { openInViewer } from '../store/viewer';
import { displayName, useNames } from '../store/names';
import { useProfiles } from '../store/profiles';
import { importFolders, scanNow, useWatch, LIVE_MS, IDLE_MS } from '../store/watcher';

const SOURCE: Record<string, string> = { ubisoft: 'Ubisoft Connect', steam: 'Steam', added: 'added by you' };

export const when = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};
export const mapName = (m: string) => m.replace(/Y\d+$/u, '').replace(/([a-z])([A-Z])/gu, '$1 $2');

/** The match's score from the recorder's side (or team 0 for pro matches), after its last round. */
export function score(m: MatchEntry): { text: string; won: boolean | null } {
  const last = m.rounds[m.rounds.length - 1]?.facts;
  if (!last || last.teams.length !== 2) return { text: '–', won: null };
  if (/deathmatch/iu.test(last.mode)) {
    const me = last.players.find((p) => p.p === m.rec)?.t ?? 0;
    return { text: `${last.teams[me].score}–${last.teams[1 - me].score}`, won: last.teams[me].won };
  }
  const me = last.players.find((p) => p.p === m.rec)?.t ?? 0;
  const a = last.teams[me].score, b = last.teams[1 - me].score;
  return { text: `${a}–${b}`, won: m.over ? a > b : null };
}

/** My matches: every match found in the game's replay folders (watched while the app is open) or imported, and the
 * Tier 1 pro matches, kept apart. Opening one reads the stored rounds, not the replay files. */
export function MatchesScreen({ ctx }: { ctx: Ctx }) {
  const [space, setSpace] = useState<Space>('mine');
  const mine = useIndex('mine'), tier1 = useIndex('tier1');
  const ix = space === 'mine' ? mine : tier1;
  const rev = useLibraryRev(); // the indexes change in place: memos follow this
  const names = useNames([mine, tier1]);
  const people = useProfiles();
  const w = useWatch();
  const [type, setType] = useState<'' | TypeGroup>('');
  const [map, setMap] = useState('');
  const [tag, setTag] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [stale, setStale] = useState<{ parse: number; facts: number } | null>(null);
  const [disk, setDisk] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(id); }, []);
  const settled = w.status === 'waiting';
  useEffect(() => { void staleRounds(space).then(setStale); void storeInfo().then((i) => setDisk(i.spaces.find((s) => s.space === space)?.bytes ?? 0)).catch(() => setDisk(null)); }, [space, ix, settled]);

  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (ix?.matches ?? [])
      .filter((m) => !type || typeGroup(m, space) === type)
      .filter((m) => !map || m.map === map)
      .filter((m) => !tag || m.tags.includes(tag))
      .filter((m) => !s || (m.title ?? '').toLowerCase().includes(s) || (m.event ?? '').toLowerCase().includes(s)
        || m.rounds.some((r) => r.facts.players.some((p) => p.u.toLowerCase().includes(s))))
      .sort((a, b) => b.time.localeCompare(a.time));
  }, [ix, rev, type, map, tag, q, space]);
  const maps = useMemo(() => [...new Set((ix?.matches ?? []).map((m) => m.map))].sort(), [ix, rev]);
  const types = useMemo(() => [...new Set((ix?.matches ?? []).map((m) => typeGroup(m, space)))], [ix, rev, space]);
  const tags = useMemo(() => [...new Set((ix?.matches ?? []).flatMap((m) => m.tags))].sort(), [ix, rev]);

  function openIt(m: MatchEntry) {
    setErr('');
    void openInViewer(space, m.key, `${m.title ?? mapName(m.map)} · ${when(m.time)}`, () => ctx.go('replays'));
  }
  async function importIt() {
    const picked = await open({ directory: true, multiple: true, title: t('Folders with replays to add (match folders, or a folder of them)') });
    const paths = !picked ? [] : Array.isArray(picked) ? picked : [picked];
    if (!paths.length) return;
    setErr(''); setBusy('import');
    try {
      const keys = await importFolders(paths, (d, n) => setBusy(`import ${d}/${n}`));
      if (!keys.length) setErr(t('No rounds of a match were found there.'));
    } catch (e) { setErr(String(e)); } finally { setBusy(null); }
  }
  async function watchIt() {
    const picked = await open({ directory: true, title: t('A replay folder to watch (e.g. another MatchReplay folder)') });
    if (typeof picked !== 'string') return;
    try { await addReplayFolder(picked); await scanNow(); } catch (e) { setErr(String(e)); }
  }
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  async function saveTags() {
    if (!editing) return;
    await setTags(space, editing.key, editing.text.split(','));
    setEditing(null);
  }
  async function remove(m: MatchEntry) {
    if (!await ask(t('Remove this match from the library? Its replay files stay where they are; it will not be added again unless they change.'), { title: t('Remove match'), kind: 'warning', ...askLabels })) return;
    await removeMatch(space, m.key);
  }

  const live = w.live;
  const next = w.nextScan ? Math.max(0, Math.round((w.nextScan - Date.now()) / 60_000)) : null;
  return <div className="page">
    <header className="page-head">
      <div><p className="eyebrow">{t('Library')}</p><h1>{space === 'mine' ? t('My matches') : t('Tier 1 matches')}</h1>
        <p className="muted">{space === 'mine'
          ? t('Every match from your replay folders, parsed once and kept here: opening one is instant.')
          : t('Pro matches from the Tier 1 pack, kept apart from yours. Their numbers feed the pro comparison in Playstyle.')}</p></div>
      <div className="actions">
        <div className="seg">
          <button aria-pressed={space === 'mine'} onClick={() => setSpace('mine')}>{t('Mine')} <small>{mine?.matches.length ?? '…'}</small></button>
          <button aria-pressed={space === 'tier1'} onClick={() => setSpace('tier1')}>{t('Tier 1')} <small>{tier1?.matches.length ?? '…'}</small></button>
        </div>
      </div>
    </header>

    {space === 'mine' && <section className={`card watch ${live ? 'live' : ''}`}>
      <div className="watch-row">
        <div className="grow">
          <b>{w.status === 'adding' && w.adding ? t('Adding rounds: {done}/{total}', { done: w.adding.done, total: w.adding.total })
            : w.status === 'scanning' || w.status === 'starting' ? t('Looking for new replays…')
            : live ? t('A match is being played: checking every minute') : t('Watching your replay folders')}</b>
          <div className="muted small">
            {w.lastScan ? t('Last checked {ago}', { ago: ago(w.lastScan / 1000) }) : ''}
            {w.status === 'waiting' && next !== null ? ` · ${t('next check in {n} min', { n: next || '<1' })}` : ''}
            {` · ${t('every {idle} min, every {live} min during a match', { idle: IDLE_MS / 60_000, live: LIVE_MS / 60_000 })}`}
            {w.added ? ` · ${t('{n} rounds added since the app started', { n: w.added })}` : ''}
            {w.updating ? ` · ${t('updating rounds to the new parser ({n})', { n: w.updating.done })}` : ''}
          </div>
          {w.error && <p className="error">{w.error}</p>}
        </div>
        <button onClick={() => void scanNow()} disabled={w.status === 'scanning' || w.status === 'adding'}>{t('Refresh')}</button>
        <button className="ghost" onClick={() => void importIt()} disabled={!!busy}>{busy?.startsWith('import') ? busy.replace('import', t('Adding')) : t('Import a folder…')}</button>
      </div>
      <details>
        <summary>{t('Watched folders')} <small>{w.roots.filter((r) => r.exists).length}</small></summary>
        <ul className="paths">
          {w.roots.map((r) => <li key={r.path}><code>{r.path}</code><span className="muted small">{t(SOURCE[r.source] ?? r.source)}{r.exists ? '' : ` · ${t('not there')}`}</span>
            {r.source === 'added' && <button className="link danger" onClick={() => void removeReplayFolder(r.path).then(() => scanNow())}>{t('Stop watching')}</button>}</li>)}
          {!w.roots.length && <li className="muted">{t('No game install found yet. Add the folder your replays are saved in.')}</li>}
        </ul>
        <button className="ghost" onClick={() => void watchIt()}>{t('Watch another folder…')}</button>
      </details>
    </section>}

    {space === 'tier1' && !tier1?.matches.length && <section className="card">
      <h2>{t('No Tier 1 pack yet')}</h2>
      <p>{t('The pack holds the pro matches from the Esports World Cup 2026 on, parsed with this parser. Build it on a computer that has the pro replays:')}</p>
      <pre className="cmd">corepack pnpm --dir apps/desktop tier1-pack</pre>
    </section>}

    {stale && (stale.parse > 0 || stale.facts > 0) && <p className="note phase">{t('{n} rounds were read by an older parser or analysis; they are updated in the background between matches, and at once when you open them.', { n: stale.parse + stale.facts })}</p>}
    {err && <p className="error">{err}</p>}

    <div className="filters">
      <input placeholder={t(space === 'mine' ? 'Find a player…' : 'Find a team, event or player…')} value={q} onChange={(e) => setQ(e.target.value)} />
      <select value={type} onChange={(e) => setType(e.target.value as TypeGroup | '')}><option value="">{t('Every type')}</option>{types.map((g) => <option key={g} value={g}>{t(TYPE_LABEL[g])}</option>)}</select>
      <select value={map} onChange={(e) => setMap(e.target.value)}><option value="">{t('Every map')}</option>{maps.map((m) => <option key={m} value={m}>{mapName(m)}</option>)}</select>
      {tags.length > 0 && <select value={tag} onChange={(e) => setTag(e.target.value)}><option value="">{t('Every group')}</option>{tags.map((g) => <option key={g}>{g}</option>)}</select>}
      <span className="grow" />
      <span className="muted small">{t('{n} matches', { n: matches.length })}{disk !== null ? ` · ${Math.round(disk / 1e6)} MB` : ''}</span>
    </div>

    <section className="card flush">
      {!ix ? <p className="muted pad">{t('Loading…')}</p> : !matches.length ? <p className="muted pad">{space === 'mine'
        ? (ix.matches.length ? t('No match fits these filters.') : t('No matches yet. Play one, or import a folder of replays: new matches in your replay folders are added by themselves.'))
        : t('No match fits these filters.')}</p>
        : <table className="grid matches">
          <thead><tr><th>{t('When')}</th><th>{space === 'tier1' ? t('Match') : t('Type')}</th><th>{t('Map')}</th><th className="num">{t('Score')}</th><th className="num">{t('Rounds')}</th><th>{space === 'tier1' ? t('Event') : t('Recorded by')}</th><th>{t('Groups')}</th><th /></tr></thead>
          <tbody>{matches.map((m) => {
            const s = score(m);
            const inProgress = space === 'mine' && !m.over;
            return <tr key={m.key} className={w.newMatches.includes(m.key) ? 'fresh' : ''}>
              <td className="nowrap">{when(m.time)}</td>
              <td>{space === 'tier1' ? (m.title ?? m.key) : t(TYPE_LABEL[typeGroup(m, space)])}{inProgress && <b className="tag warn">{t('in progress')}</b>}</td>
              <td>{mapName(m.map)}</td>
              <td className={`num ${s.won === true ? 'ok' : s.won === false ? 'bad' : ''}`}>{s.text}</td>
              <td className="num">{m.rounds.length}</td>
              <td>{space === 'tier1' ? (m.event ?? '') : m.rec ? <span title={m.recName ? t('Shown in this match as {name}', { name: m.recName }) : undefined}>{displayName(m.rec, names, people)}</span> : '–'}</td>
              <td>{editing?.key === m.key
                ? <input className="tag-edit" autoFocus value={editing.text} placeholder={t('e.g. scrims, with Alex')} title={t('Groups, separated by commas. Enter saves, Esc cancels.')}
                  onChange={(e) => setEditing({ key: m.key, text: e.target.value })} onBlur={() => void saveTags()}
                  onKeyDown={(e) => { if (e.key === 'Enter') void saveTags(); if (e.key === 'Escape') setEditing(null); }} />
                : <>{m.tags.map((g) => <span key={g} className="chip">{g}</span>)}<button className="link" onClick={() => setEditing({ key: m.key, text: m.tags.join(', ') })}>{m.tags.length ? t('edit') : t('add')}</button></>}</td>
              <td className="row-actions">
                <button className="link" onClick={() => openIt(m)}>{t('Open')}</button>
                <button className="link" onClick={() => ctx.go('coach', { match: { space, key: m.key } })}>{t('Playstyle')}</button>
                <button className="link danger" onClick={() => void remove(m)}>{t('Remove')}</button>
              </td>
            </tr>;
          })}</tbody>
        </table>}
    </section>
  </div>;
}
