// The web app's sidebar card: the replay folder to read again on a new visit (folders under Program Files, the
// game's default place, can only be handed over once per visit), folders the browser wants allowed again after a
// restart, and the desktop app.
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { t } from './i18n';
import { DOWNLOAD_URL } from './platform';
import { chooseReplayFolder } from './FolderButtons';
import { scanNow } from './store/watcher';

type Access = { pending: string[]; last: string | null; loaded: boolean };

export function WebAccess() {
  const [a, setA] = useState<Access>({ pending: [], last: null, loaded: true });
  const look = () => invoke<Access>('web_access').then(setA, () => {});
  useEffect(() => { void look(); const id = setInterval(look, 30_000); return () => clearInterval(id); }, []);
  return <div className="web-card">
    {!a.loaded && a.last && <>
      <span>{t('Read your new matches: choose your replay folder again (its path is copied for you).')}</span>
      <button className="primary" onClick={() => void chooseReplayFolder(a.last!).then(look)}>{t('Read new matches')}</button>
    </>}
    {a.pending.length > 0 && <>
      <span>{t('Allow R6 Replay to read {names} again.', { names: a.pending.join(', ') })}</span>
      <button className="primary" onClick={() => void invoke('web_allow').then(look).then(() => scanNow())}>{t('Allow')}</button>
    </>}
    <span className="muted small">{t('New matches are read while this tab is open.')} <a href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('The desktop app')}</a> {t('reads them in the background and adds 3D.')}</span>
  </div>;
}
