// The web app's sidebar card: folders the browser wants allowed again after a restart, and the desktop app.
import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { t } from './i18n';
import { DOWNLOAD_URL } from './platform';
import { scanNow } from './store/watcher';

export function WebAccess() {
  const [pending, setPending] = useState<string[]>([]);
  const look = () => invoke<{ pending: string[] }>('web_access').then((a) => setPending(a.pending), () => {});
  useEffect(() => { void look(); const id = setInterval(look, 30_000); return () => clearInterval(id); }, []);
  return <div className="web-card">
    {pending.length > 0 && <>
      <span>{t('Allow R6 Replay to read {names} again.', { names: pending.join(', ') })}</span>
      <button className="primary" onClick={() => void invoke('web_allow').then(look).then(() => scanNow())}>{t('Allow')}</button>
    </>}
    <span className="muted small">{t('New matches are read while this tab is open.')} <a href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('The desktop app')}</a> {t('reads them in the background and adds 3D.')}</span>
  </div>;
}
