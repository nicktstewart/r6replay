// The web app's sidebar card: the replay folder to read again on a new visit (folders under Program Files, the
// game's default place, can only be handed over once per visit), folders the browser wants allowed again after a
// restart, and the desktop app.
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { t } from './i18n';
import { DOWNLOAD_URL } from './platform';
import { chooseReplayFolder } from './FolderButtons';
import type { WebFolder } from './states';
import { scanNow } from './store/watcher';
import { Icon } from './ui';

type Access = { pending: string[]; folder: WebFolder };

export function WebAccess() {
  const [a, setA] = useState<Access>({ pending: [], folder: 'none' });
  const look = () => invoke<Access>('web_access').then(setA, () => {});
  useEffect(() => { void look(); const id = setInterval(look, 30_000); return () => clearInterval(id); }, []);
  return <div className="web-card">
    {a.folder === 'again' && <button className="primary" onClick={() => void chooseReplayFolder().then(look)}><Icon name="folder" size={15} />{t('Read new matches')}</button>}
    {a.pending.length > 0 && <button className="primary" onClick={() => void invoke('web_allow').then(look).then(() => scanNow())}>{t('Allow {names}', { names: a.pending.join(', ') })}</button>}
    <a className="small" href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('Get the desktop app')}</a>
  </div>;
}
