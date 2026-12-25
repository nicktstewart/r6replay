import { useEffect, useMemo, useState } from 'react';
import { ask, open } from '@tauri-apps/plugin-dialog';
import type { Ctx } from '../App';
import { ago } from '../api';
import { locale, playedAt, t, askLabels } from '../i18n';
import { TYPE_LABEL, typeGroup, type TypeGroup } from '../store/coach';
import { addReplayFolder, removeReplayFolder, storeInfo } from '../store/io';
import { removeMatch, setTags, staleRounds, useIndex, useLibraryRev, type MatchEntry, type Space } from '../store/library';
import { openInViewer } from '../store/viewer';
import { displayName, useNames } from '../store/names';
import { useProfiles } from '../store/profiles';
import { checking, importFolders, scanNow, useWatch } from '../store/watcher';
import { IMPORT, type ImportState } from '../states';
import { useMachine } from '../useMachine';
import type { PlayerFacts } from '../store/facts';
import type { Row } from '../store/coach';
import { rating } from '../store/home';
import { rated, halfOf, matchResult, roundCells, type Result } from '../store/match';
import { RoundPips } from '../RoundTape';
import { CheckNow } from '../CheckNow';
import { band, Empty, Icon, Seg } from '../ui';
import { ExportButton } from '../ExportStats';
import { SampleButton } from '../SampleButton';
import { Unreadable } from '../Unreadable';
import { mapName } from '../mapNames';

const SOURCE: Record<string, string> = { ubisoft: 'Ubisoft Connect', steam: 'Steam', added: 'added by you' };

export const when = (iso: string) => {
  const d = new Date(playedAt(iso));
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};
export { mapName } from '../mapNames';

/** The match's score from the recorder's side (or team 0 for pro matches), after its last round; won is null while
 * it is on or when it did not finish. */
export function score(m: MatchEntry): { text: string; won: boolean | null; result: Result } {
  const r = matchResult(m);
  return { text: m.rounds.length ? `${r.us}–${r.them}` : '–', won: r.result === 'win' ? true : r.result === 'loss' ? false : null, result: r.result };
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
  const adding = useMachine<ImportState>('import', IMPORT, { kind: 'idle' }), job = adding.state;
  const failed = (e: unknown) => adding.to({ kind: 'failed', error: String(e) });
  const [folders, setFolders] = useState(false);
  const [stale, setStale] = useState<{ parse: number; facts: number } | null>(null);
  const [disk, setDisk] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(id); }, []);
  const settled = !checking(w);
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
    if (adding.state.kind === 'failed') adding.to({ kind: 'idle' });
    void openInViewer(space, m.key, `${m.title ?? mapName(m.map)}, ${when(m.time)}`, () => ctx.go('replays'));
  }
  async function importIt() {
    const picked = await open({ directory: true, multiple: true, title: t('Folders with replays to add (match folders, or a folder of them)') });
    const paths = !picked ? [] : Array.isArray(picked) ? picked : [picked];
    if (!paths.length) return;
    if (!adding.to({ kind: 'adding', done: 0, total: 0 })) return;
    try {
      const keys = await importFolders(paths, (done, total) => adding.to({ kind: 'adding', done, total }));
      if (keys.length) adding.to({ kind: 'idle' }); else failed(t('No rounds of a match were found there.'));
    } catch (e) { failed(e); }
  }
  async function watchIt() {
    const picked = await open({ directory: true, title: t('A replay folder to watch (e.g. another MatchReplay folder)') });
    if (typeof picked !== 'string') return;
    try { await addReplayFolder(picked); await scanNow(); } catch (e) { failed(e); }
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

  const live = w.played.kind === 'live';
  const days = useMemo(() => {
    const out: { day: string; label: string; list: MatchEntry[]; won: number; lost: number }[] = [];
    for (const m of matches) {
      const d = new Date(playedAt(m.time));
      const day = Number.isNaN(d.getTime()) ? m.time.slice(0, 10) : d.toDateString();
      let g = out[out.length - 1];
      if (!g || g.day !== day) out.push(g = { day, label: dayLabel(d), list: [], won: 0, lost: 0 });
      g.list.push(m);
      const sc = score(m);
      if (sc.won === true) g.won++; else if (sc.won === false) g.lost++;
    }
    return out;
  }, [matches]);
  const recRating = useMemo(() => {
    const out = new Map<string, { r: number; k: number; d: number }>();
    for (const m of matches) {
      const pfs = m.rounds.map((r) => r.facts.players.find((p) => p.p === m.rec)).filter((x): x is PlayerFacts => !!x);
      if (pfs.length) out.set(m.key, { r: rated(m) ? rating(pfs.map((pf) => ({ pf }) as Row)) : NaN, k: pfs.reduce((a, x) => a + x.k, 0), d: pfs.reduce((a, x) => a + x.d, 0) });
    }
    return out;
  }, [matches]);
  const [menu, setMenu] = useState<string | null>(null);
  // the first rows at once, the rest a moment later, so the screen shows without waiting for every row
  const [limit, setLimit] = useState(40);
  useEffect(() => { if (limit < matches.length) { const id = setTimeout(() => setLimit(Infinity), 30); return () => clearTimeout(id); } }, [limit, matches.length]);
  let shownRows = 0;
  useEffect(() => { if (!menu) return; const close = () => setMenu(null); addEventListener('click', close); return () => removeEventListener('click', close); }, [menu]);

  return <div className="page matches-page">
    <header className="page-head">
      <div><h1>{space === 'mine' ? t('My matches') : t('Pro matches')}</h1>
        {space === 'mine' ? <div className="watchline">
          <span className={`dot ${live || w.scan.kind === 'adding' ? 'run' : 'ok'}`} />
          <span>{w.scan.kind === 'adding' ? t('Adding rounds: {done}/{total}', { done: w.scan.done, total: w.scan.total })
            : checking(w) ? t('Looking for new replays…')
            : live ? t('A match is being played: checking every minute')
            : w.lastScan ? t('Watching your replay folders, last checked {ago}', { ago: ago(w.lastScan / 1000) }) : t('Watching your replay folders')}</span>
          <CheckNow compact />
          {w.upkeep.kind === 'running' ? <span>{t('updating rounds to the new parser ({n})', { n: w.upkeep.done })}</span> : null}
        </div> : <p className="muted">{t('Pro matches, kept apart from yours. Their numbers are the “Pros” you are compared with.')}</p>}
      </div>
      <div className="actions">
        <Seg value={space} onChange={setSpace} label={t('Library')} options={[['mine', <>{t('Mine')} <small>{mine?.matches.length ?? '…'}</small></>], ['tier1', <>{t('Pros')} <small>{tier1?.matches.length ?? '…'}</small></>]]} />
        {space === 'mine' && <button className="ghost" onClick={() => setFolders((f) => !f)} aria-expanded={folders}><Icon name="folder" size={16} />{t('Folders')}</button>}
        {space === 'mine' && <button className="ghost" onClick={() => void importIt()} disabled={job.kind === 'adding'}><Icon name="import" size={16} />{job.kind === 'adding' ? `${t('Adding')}${job.total ? ` ${job.done}/${job.total}` : ''}` : t('Import…')}</button>}
        <ExportButton space={space} matches={matches} what={[space === 'tier1' ? 'pro' : '', type && TYPE_LABEL[type], map && mapName(map), tag, q.trim()].filter(Boolean).join(' ') || 'matches'} />
      </div>
    </header>
    {w.scan.kind === 'waiting' && w.scan.error && <p className="error">{w.scan.error}</p>}

    {space === 'mine' && folders && <section className="card folders">
      <ul className="paths">
        {w.roots.map((r) => <li key={r.path}><Icon name="folder" size={16} className="muted" /><code>{r.path}</code><span className="muted small">{t(SOURCE[r.source] ?? r.source)}{r.exists ? '' : ` · ${t('not there')}`}</span>
          {r.source === 'added' && <button className="link danger" onClick={() => void removeReplayFolder(r.path).then(() => scanNow())}>{t('Stop watching')}</button>}</li>)}
        {!w.roots.length && <li className="muted">{t('No game install found yet. Add the folder your replays are saved in.')}</li>}
      </ul>
      <button className="ghost" onClick={() => void watchIt()}>{t('Watch another folder…')}</button>
    </section>}

    {space === 'tier1' && !tier1?.matches.length && <Empty icon="users" title={t('No pro matches yet')}><p className="muted">{t('They come with the app. Update the app to get them back.')}</p></Empty>}

    {stale && (stale.parse > 0 || stale.facts > 0) && <p className="note">{t('{n} rounds are being brought up to date with the new version of the app, in the background between matches.', { n: stale.parse + stale.facts })}</p>}
    {job.kind === 'failed' && <p className="error">{job.error}</p>}
    {space === 'mine' && <Unreadable />}

    <div className="filters sticky">
      <label className="search"><Icon name="search" size={16} /><input placeholder={t(space === 'mine' ? 'Find a player…' : 'Find a team, event or player…')} value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <select aria-label={t('Match type')} value={type} onChange={(e) => setType(e.target.value as TypeGroup | '')}><option value="">{t('Every type')}</option>{types.map((g) => <option key={g} value={g}>{t(TYPE_LABEL[g])}</option>)}</select>
      <select aria-label={t('Map')} value={map} onChange={(e) => setMap(e.target.value)}><option value="">{t('Every map')}</option>{maps.map((m) => <option key={m} value={m}>{mapName(m)}</option>)}</select>
      {tags.length > 0 && <select aria-label={t('Group')} value={tag} onChange={(e) => setTag(e.target.value)}><option value="">{t('Every group')}</option>{tags.map((g) => <option key={g}>{g}</option>)}</select>}
      {(q || type || map || tag) && <button className="link" onClick={() => { setQ(''); setType(''); setMap(''); setTag(''); }}>{t('Clear')}</button>}
      <span className="grow" />
      <span className="muted small">{t('{n} matches', { n: matches.length })}{disk ? ` (${Math.round(disk / 1e6)} MB)` : ''}</span>
    </div>

    {!ix ? <p className="muted">{t('Loading…')}</p> : !matches.length ? <Empty icon="list" title={ix.matches.length ? t('No match fits these filters') : t('No matches yet')}>
      {space === 'mine' && !ix.matches.length && <p className="muted">{t('Play one, or import a folder of replays: new matches in your replay folders are added by themselves.')}</p>}
      {space === 'mine' && !ix.matches.length && <SampleButton ctx={ctx} />}
    </Empty>
      : <div className="days">
        <div className="mrow acts cols" aria-hidden><span>{t('Time')}</span><span>{t('Map')}</span><span>{t('Rounds')}</span><span /><span>{t('Score')}</span><span>{space === 'mine' ? t('K–D') : ''}</span><span>{space === 'mine' ? t('Rating') : ''}</span><span /></div>
        {days.map((g) => shownRows >= limit ? null : <section key={g.day} className={`day ${g.list.some((m) => m.key === menu) ? 'menu-day' : ''}`}>
        <h2 className="day-head"><span>{g.label}</span><small className="muted">{t('{n} matches', { n: g.list.length })}{g.won + g.lost ? `, ${t('{w} won, {l} lost', { w: g.won, l: g.lost })}` : ''}</small></h2>
        <ul className="mlist">{g.list.filter(() => shownRows++ < limit).map((m) => {
          const s = score(m);
          const res = s.result;
          const rr = recRating.get(m.key);
          const d = new Date(playedAt(m.time));
          return <li key={m.key} className={`${w.newMatches.includes(m.key) ? 'fresh' : ''} ${menu === m.key ? 'menu-open' : ''}`}>
            <div className={`mrow acts res-${res}`} role="button" tabIndex={0} onClick={() => ctx.go('match', { match: { space, key: m.key } })}
              onKeyDown={(e) => { if (e.key === 'Enter') ctx.go('match', { match: { space, key: m.key } }); }}>
              <span className="mrow-time muted">{Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="mrow-map"><b>{space === 'tier1' && m.title ? m.title : mapName(m.map)}</b>
                <small className="muted">{space === 'tier1' ? `${mapName(m.map)}${m.event ? `, ${m.event}` : ''}` : t(TYPE_LABEL[typeGroup(m, space)])}{res === 'live' ? `, ${t('in progress')}` : res === 'unfinished' ? `, ${t('unfinished')}` : ''}</small></span>
              <RoundPips cells={roundCells(m)} half={halfOf(m)} />
              <span className="mrow-tags">{m.tags.map((g) => <span key={g} className="chip">{g}</span>)}</span>
              <span className="mrow-score">{s.text}</span>
              {space !== 'mine' ? <span /> : <span className="mrow-kd muted" title={t(rated(m) ? 'Kills–deaths of {name}' : 'Kills of {name}', { name: m.rec ? displayName(m.rec, names, people) : '' })}>{!rr ? '–' : rated(m) ? `${rr.k}–${rr.d}` : rr.k}</span>}
              {space !== 'mine' ? <span /> : <b className={`mrow-rating ${band(rr?.r ?? NaN)}`}>{rr && Number.isFinite(rr.r) ? rr.r.toFixed(2) : '–'}</b>}
              <span className="mrow-acts" onClick={(e) => e.stopPropagation()}>
                <button className="icon-btn" title={t('Watch')} aria-label={t('Watch')} onClick={() => openIt(m)}><Icon name="film" size={16} /></button>
                <button className="icon-btn" title={t('Every number')} aria-label={t('Every number')} onClick={() => ctx.go('coach', { match: { space, key: m.key } })}><Icon name="chart" size={16} /></button>
                <button className="icon-btn" title={t('More')} aria-label={t('More')} aria-expanded={menu === m.key} onClick={(e) => { e.stopPropagation(); setMenu(menu === m.key ? null : m.key); }}><Icon name="more" size={16} /></button>
                {menu === m.key && <div className="menu" role="menu">
                  <button role="menuitem" onClick={() => setEditing({ key: m.key, text: m.tags.join(', ') })}><Icon name="tag" size={14} />{m.tags.length ? t('Edit groups') : t('Add to a group')}</button>
                  <button role="menuitem" className="danger" onClick={() => void remove(m)}><Icon name="trash" size={14} />{t('Remove from library')}</button>
                </div>}
              </span>
            </div>
            {editing?.key === m.key && <div className="tag-row">
              <Icon name="tag" size={14} className="muted" />
              <input className="tag-edit" autoFocus value={editing.text} placeholder={t('e.g. scrims, with Alex')}
                onChange={(e) => setEditing({ key: m.key, text: e.target.value })} onBlur={() => void saveTags()}
                onKeyDown={(e) => { if (e.key === 'Enter') void saveTags(); if (e.key === 'Escape') setEditing(null); }} />
              <span className="muted small">{t('Groups, separated by commas. Enter saves, Esc cancels.')}</span>
            </div>}
          </li>;
        })}</ul>
      </section>)}</div>}
  </div>;
}

function dayLabel(d: Date): string {
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - that.getTime()) / 86400000);
  if (diff === 0) return t('Today');
  if (diff === 1) return t('Yesterday');
  return d.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric', ...(today.getFullYear() !== d.getFullYear() ? { year: 'numeric' } : {}) });
}
