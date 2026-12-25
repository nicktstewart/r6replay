// First launch: where the replays are, which accounts are the player's, and whether the app keeps running in the
// background. Shown on Home until finished; existing users who already marked themselves skip it.
import { useMemo, useState, useSyncExternalStore } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { useIndex, useLibraryRev } from '../store/library';
import { mergePeople, savePerson, useProfiles } from '../store/profiles';
import { checking, useWatch } from '../store/watcher';
import { BackgroundOptions, WebNote } from './Settings';
import { WEB } from '../platform';
import { FolderButtons } from '../FolderButtons';
import { SampleButton } from '../SampleButton';
import { Unreadable } from '../Unreadable';

const KEY = 'r6replay.setup';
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
  const mine = useIndex('mine'), rev = useLibraryRev(); // the index is changed in place: rev says when
  const people = useProfiles();
  const [picked, setPicked] = useState<string[] | null>(null);
  const counts = useMemo(() => {
    const c = new Map<string, number>();
    for (const m of mine?.matches ?? []) if (m.fromThisPC) c.set(m.rec, (c.get(m.rec) ?? 0) + 1);
    return c;
  }, [mine, rev]);
  // only accounts that recorded matches on this computer (friends added by hand are not candidates)
  const found = people.map((p) => ({ p, n: p.accounts.reduce((s, a) => s + (counts.get(a) ?? 0), 0) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  const chosen = picked ?? found.filter((x) => x.p.me).map((x) => x.p.id);
  const folders = w.roots.filter((r) => r.exists);
  const scanning = checking(w);

  async function finish() {
    const [first, ...rest] = chosen;
    const me = people.find((p) => p.id === first);
    if (me) {
      for (const id of rest) await mergePeople(me.id, id);
      await savePerson({ ...me, me: true });
    }
    finishSetup();
    ctx.go('home');
  }

  return <div>
    <header className="page-head"><div>
      <h1>{t('Three steps, then play')}</h1>
      <p className="muted">{t(WEB ? 'R6 Replay reads the replays Siege saves after each match, in this browser only, and tells you what to work on. Nothing is uploaded.' : 'R6 Replay reads the replays Siege saves after each match, on this computer only, and tells you what to work on. It never touches the running game.')}</p>
    </div></header>

    <SampleButton ctx={ctx} />
    <ol className="setup-steps">
      <li className={folders.length && mine?.matches.length ? 'done' : ''}>
        <h2>{t('Your replay folder')}</h2>
        {folders.length ? <ul className="paths">{folders.map((r) => <li key={r.path}><code>{r.path}</code></li>)}</ul>
          : !WEB && <p>{t('No Siege install found.')}</p>}
        <p className="muted small">{scanning ? (w.scan.kind === 'adding' ? t('Reading your matches: {done}/{total} rounds', { done: w.scan.done, total: w.scan.total }) : t('Looking for replays…'))
          : t('{n} matches found.', { n: mine?.matches.length ?? 0 })} {t('Turn on “Match Replay” in Siege’s settings (Options → General) if it is off.')}</p>
        <Unreadable />
        <FolderButtons quiet={folders.length > 0} />
      </li>

      <li className={chosen.length ? 'done' : ''}>
        <h2>{t('Which accounts are you?')}</h2>
        {found.length ? <>
          <p className="muted small">{t('These accounts recorded matches on this computer. Tick every one that is yours; they become one player.')}</p>
          <ul className="setup-people">{found.map(({ p, n }) => <li key={p.id}><label>
            <input type="checkbox" checked={chosen.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))} />
            <b>{p.name}</b> <span className="muted small">{t('{n} matches', { n })}</span></label></li>)}</ul>
        </> : <p className="muted">{t('Accounts appear here once a match is found.')}</p>}
      </li>

      <li>
        <h2>{t(WEB ? 'The desktop app' : 'In the background')}</h2>
        {WEB ? <WebNote /> : <BackgroundOptions />}
      </li>
    </ol>
    <div className="setup-go">
      <button className="primary" disabled={!chosen.length} onClick={() => void finish()}>{t('Done: show me what to work on')}</button>
      <button className="link" onClick={finishSetup}>{t('Skip for now')}</button>
    </div>
  </div>;
}
