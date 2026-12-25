import { useEffect, useState } from 'react';
import { getIdentifier, getVersion } from '@tauri-apps/api/app';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { t } from './i18n';
import { STORE } from './platform';
import { UPDATE, type UpdateState } from './states';
import { useMachine } from './useMachine';

const RECHECK_MS = 6 * 3600 * 1000;
/** Only the official app takes the official updates: they would replace a modified copy (tauri.mine.conf.json). */
const OFFICIAL = 'com.r6replay.desktop';

/** The app version in the sidebar, and an "Update to vX" button when the releases repository has a newer signed build. */
export function Updates({ busy }: { busy: boolean }) {
  const [version, setVersion] = useState('');
  const found = useMachine<UpdateState>('update', UPDATE, { kind: 'none' }), state = found.state;

  useEffect(() => {
    getVersion().then(setVersion, () => {});
    let stop = false;
    // offline or no release yet: stay quiet and try again later; the Store build is updated by the Store
    const look = () => Promise.all([STORE, getIdentifier()]).then(([store, id]) => store || id !== OFFICIAL ? null : check()).then(u => { // a later look can find a newer one than the one on offer
      if (!stop && u && found.state.kind !== 'installing') found.to({ kind: 'available', update: u }); }, () => {});
    look();
    const t = setInterval(look, RECHECK_MS);
    return () => { stop = true; clearInterval(t); };
  }, [found]);

  async function install(update: Update) {
    let got = 0, total: number | undefined;
    if (!found.to({ kind: 'installing', update, got })) return;
    try {
      await update.downloadAndInstall(e => {
        if (e.event === 'Started') total = e.data.contentLength;
        if (e.event === 'Progress') got += e.data.chunkLength;
        found.to({ kind: 'installing', update, got, total });
      });
      // Windows closes the app to run the installer; macOS swapped the app in place and needs a restart
      await relaunch();
    } catch (e) {
      found.to({ kind: 'failed', update, error: String(e) });
    }
  }

  const update = state.kind === 'none' ? undefined : state.update;
  return <div className="updates">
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
