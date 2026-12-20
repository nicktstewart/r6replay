// First launch: where the replays are, which accounts are the player's, and whether the app keeps running in the
// background. Shown on Home until finished; existing users who already marked themselves skip it.
import { useMemo, useState, useSyncExternalStore } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { addReplayFolder } from '../store/io';
import { useIndex } from '../store/library';
import { mergePeople, savePerson, useProfiles } from '../store/profiles';
import { scanNow, useWatch } from '../store/watcher';
import { BackgroundOptions, WebNote } from './Settings';
import { WEB } from '../platform';

const KEY = 'r6replay.setup';
// the web app: whether this browser can keep a folder and read it again (the File System Access API)
const canKeep = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
const subs = new Set<() => void>();
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function finishSetup() { try { localStorage.setItem(KEY, '1'); } catch { /* private mode */ } subs.forEach((f) => f()); }

/** Setup is done once finished here, or when the user already chose who they are (existing installs). */
export function useSetupDone(): [boolean] {
  const flag = useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, read);
  const people = useProfiles();
  // the browser preview can show setup again with ?setup
  if (import.meta.env.MODE === 'preview' && location.search.includes('setup')) return [flag];
  return [flag || people.some((p) => p.me && !p.auto)];
}

export function Setup({ ctx }: { ctx: Ctx }) {
  const w = useWatch();
  const mine = useIndex('mine');
  const people = useProfiles();
  const [picked, setPicked] = useState<string[] | null>(null);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const m of mine?.matches ?? []) if (m.fromThisPC) c.set(m.rec, (c.get(m.rec) ?? 0) + 1);
    return c;
  }, [mine]);
  // only accounts that recorded matches on this computer (friends added by hand are not candidates)
  const found = people.map((p) => ({ p, n: p.accounts.reduce((s, a) => s + (counts.get(a) ?? 0), 0) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const chosen = picked ?? found.filter((x) => x.p.me).map((x) => x.p.id);
  const folders = w.roots.filter((r) => r.exists);
  const scanning = w.status === 'scanning' || w.status === 'adding' || w.status === 'starting';

  async function addFolder() {
    const p = await open({ directory: true, title: t('The folder your replays are saved in (MatchReplay)') });
    if (typeof p === 'string') { await addReplayFolder(p); await scanNow(); }
  }
  async function finish() {
    const [first, ...rest] = chosen;
    const me = people.find((p) => p.id === first);
    if (me) {
      for (const id of rest) await mergePeople(me.id, id);
      await savePerson({ ...me, me: true });
    }
    finishSetup();
    ctx.go('improve');
  }

  return <div className="setup">
    <header className="page-head"><div>
      <p className="eyebrow">{t('Welcome to R6 Replay')}</p>
      <h1>{t('Three steps, then play')}</h1>
      <p className="muted">{t(WEB ? 'R6 Replay reads the replays Siege saves after each match, in this browser only, and tells you what to work on. Nothing is uploaded.' : 'R6 Replay reads the replays Siege saves after each match, on this computer only, and tells you what to work on. It never touches the running game.')}</p>
    </div></header>

    <ol className="setup-steps">
      <li className="card">
        <h2>{t('Your replay folder')}</h2>
        {folders.length ? <ul className="paths">{folders.map((r) => <li key={r.path}><code>{r.path}</code></li>)}</ul>
          : <p>{t(WEB ? 'Choose the folder your replays are saved in: usually Documents\\My Games\\Rainbow Six - Siege\\<id>\\MatchReplay. Your browser asks before R6 Replay can read it.' : 'No Siege install found. Add the folder your replays are saved in: usually Documents\\My Games\\Rainbow Six - Siege\\<id>\\MatchReplay.')}</p>}
        {WEB && !canKeep && <p className="muted small">{t('This browser hands over a folder once: choose it again on your next visit to read new matches. Chrome and Edge can keep reading it.')}</p>}
        <p className="muted small">{scanning ? (w.adding ? t('Reading your matches: {done}/{total} rounds', { done: w.adding.done, total: w.adding.total }) : t('Looking for replays…'))
          : t('{n} matches found.', { n: mine?.matches.length ?? 0 })} {t('Turn on “Match Replay” in Siege’s settings (Options → General) if it is off.')}</p>
        <button className="ghost" onClick={() => void addFolder()}>{t('Add a folder…')}</button>
      </li>

      <li className="card">
        <h2>{t('Which accounts are you?')}</h2>
        {found.length ? <>
          <p className="muted small">{t('These accounts recorded matches on this computer. Tick every one that is yours; they become one player.')}</p>
          <ul className="setup-people">{found.map(({ p, n }) => <li key={p.id}><label>
            <input type="checkbox" checked={chosen.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))} />
            <b>{p.name}</b> <span className="muted small">{t('{n} matches', { n })}</span></label></li>)}</ul>
        </> : <p className="muted">{t('Accounts appear here once a match is found.')}</p>}
      </li>

      <li className="card">
        <h2>{t(WEB ? 'On the web' : 'In the background')}</h2>
        {WEB ? <WebNote /> : <BackgroundOptions />}
      </li>
    </ol>
    <div className="setup-go">
      <button className="primary" disabled={!chosen.length} onClick={() => void finish()}>{t('Done: choose what to work on')}</button>
      <button className="link" onClick={finishSetup}>{t('Skip for now')}</button>
    </div>
  </div>;
}
