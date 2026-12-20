import { useEffect, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { t } from './i18n';
import { STORE } from './platform';

const RECHECK_MS = 6 * 3600 * 1000;

type State =
  | { kind: 'idle' }
  | { kind: 'available'; update: Update }
  | { kind: 'installing'; update: Update; got: number; total?: number }
  | { kind: 'failed'; update: Update; error: string };

/** The app version in the sidebar, and an "Update to vX" button when the releases repository has a newer signed build. */
export function Updates({ busy }: { busy: boolean }) {
  const [version, setVersion] = useState('');
  const [state, setState] = useState<State>({ kind: 'idle' });

  useEffect(() => {
    getVersion().then(setVersion, () => {});
    let stop = false;
    // offline or no release yet: stay quiet and try again later; the Store build is updated by the Store
    const look = () => STORE.then((store) => store ? null : check()).then(u => { if (!stop && u) setState(s => s.kind === 'idle' ? { kind: 'available', update: u } : s); }, () => {});
    look();
    const t = setInterval(look, RECHECK_MS);
    return () => { stop = true; clearInterval(t); };
  }, []);

  async function install(update: Update) {
    let got = 0, total: number | undefined;
    setState({ kind: 'installing', update, got });
    try {
      await update.downloadAndInstall(e => {
        if (e.event === 'Started') total = e.data.contentLength;
        if (e.event === 'Progress') got += e.data.chunkLength;
        setState({ kind: 'installing', update, got, total });
      });
      // Windows closes the app to run the installer; macOS swapped the app in place and needs a restart
      await relaunch();
    } catch (e) {
      setState({ kind: 'failed', update, error: String(e) });
    }
  }

  const update = state.kind === 'idle' ? undefined : state.update;
  return <div className="updates">
    <div className="kv"><span>{t('App')}</span><b>{version ? `v${version}` : '…'}</b></div>
    {update && <div className="update">
      <b>{t('v{version} is available', { version: update.version })}</b>
      {update.body && <p>{update.body}</p>}
      {state.kind === 'installing'
        ? <p>{state.total ? t('Downloading {pct} %', { pct: Math.round(100 * state.got / state.total) }) : t('Downloading…')}</p>
        : <button className="primary" disabled={busy} title={busy ? t('Wait for the running jobs to finish') : undefined} onClick={() => install(update)}>
          {t('Update and restart')}
        </button>}
      {busy && state.kind !== 'installing' && <p>{t('Wait for the running jobs to finish first.')}</p>}
      {state.kind === 'failed' && <p className="err">{t('Update failed: {error}', { error: state.error })}</p>}
    </div>}
  </div>;
}
