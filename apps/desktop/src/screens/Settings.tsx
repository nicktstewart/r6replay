// Settings for players: replay folders, running in the background, language and theme, 3D maps, and about.
import { useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { LangPicker } from '../LangPicker';
import { autostartOn, setAutostart, setPrefs, usePrefs } from '../store/background';
import { addReplayFolder, removeReplayFolder, storeInfo } from '../store/io';
import { scanNow, useWatch } from '../store/watcher';
import { saveTheme, storedTheme, type Theme } from '../theme';
import { DOWNLOAD_URL, WEB } from '../platform';

const SOURCE: Record<string, string> = { ubisoft: 'Ubisoft Connect', steam: 'Steam', added: 'Added by you', default: 'Default folder' };

export function WebNote() {
  return <div className="opts">
    <p>{t('The web app reads your replay folder while this tab is open, and keeps your matches in this browser. Nothing is uploaded.')}</p>
    <p className="muted small">{t('The desktop app also reads matches in the background, starts with Windows, tells you after each match, and adds 3D views with line of sight. It is free and open source too.')}</p>
    <a className="ghost btn-link" href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('Get the desktop app')}</a>
  </div>;
}

export function BackgroundOptions() {
  const p = usePrefs();
  const [auto, setAuto] = useState<boolean | null>(null);
  useEffect(() => { void autostartOn().then(setAuto); }, []);
  return <div className="opts">
    <label><input type="checkbox" checked={p.tray} onChange={(e) => setPrefs({ tray: e.target.checked })} />
      <span><b>{t('Keep running when the window is closed')}</b><br /><span className="muted small">{t('The app stays in the tray and reads each match as it ends. Quit from the tray icon.')}</span></span></label>
    <label><input type="checkbox" checked={!!auto} disabled={auto === null} onChange={(e) => { const on = e.target.checked; setAuto(on); void setAutostart(on).catch(() => setAuto(!on)); }} />
      <span><b>{t('Start with Windows')}</b><br /><span className="muted small">{t('Starts in the tray, without opening the window.')}</span></span></label>
    <label><input type="checkbox" checked={p.notify} onChange={(e) => setPrefs({ notify: e.target.checked })} />
      <span><b>{t('Tell me after each match')}</b><br /><span className="muted small">{t('A notification with what stood out, a few minutes after the match ends.')}</span></span></label>
  </div>;
}

export function SettingsScreen({ ctx }: { ctx: Ctx }) {
  const w = useWatch();
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const [version, setVersion] = useState('');
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => { void getVersion().then(setVersion); void storeInfo().then((s) => setSize(s.spaces.reduce((a, b) => a + b.bytes, 0))).catch(() => {}); }, []);
  async function addFolder() {
    const p = await open({ directory: true, title: t('A replay folder to watch') });
    if (typeof p === 'string') { await addReplayFolder(p); await scanNow(); }
  }
  return <div className="page settings">
    <header className="page-head"><div><h1>{t('Settings')}</h1></div></header>

    <section className="card">
      <h2>{t('Replay folders')}</h2>
      <ul className="paths">
        {w.roots.map((r) => <li key={r.path}><code>{r.path}</code> <span className="muted small">{t(SOURCE[r.source] ?? r.source)}{r.exists ? '' : ` · ${t('not there')}`}</span>
          {r.source === 'added' && <button className="link danger" onClick={() => void removeReplayFolder(r.path).then(() => scanNow())}>{t('Stop watching')}</button>}</li>)}
        {!w.roots.length && <li className="muted">{t('No game install found yet. Add the folder your replays are saved in.')}</li>}
      </ul>
      <button className="ghost" onClick={() => void addFolder()}>{t('Watch another folder…')}</button>
      <p className="muted small">{t('Only finished replay files are read. The app never touches the running game.')}</p>
    </section>

    <section className="card">
      <h2>{t(WEB ? 'The desktop app' : 'In the background')}</h2>
      {WEB ? <WebNote /> : <BackgroundOptions />}
    </section>

    <section className="card">
      <h2>{t('Look and language')}</h2>
      <div className="opts-row">
        <LangPicker />
        <div className="seg">
          <button aria-pressed={theme === 'dark'} onClick={() => { saveTheme('dark'); setTheme('dark'); }}>{t('Dark')}</button>
          <button aria-pressed={theme === 'light'} onClick={() => { saveTheme('light'); setTheme('light'); }}>{t('Light')}</button>
        </div>
      </div>
    </section>

    {!WEB && <section className="card">
      <h2>{t('3D maps')}</h2>
      <p className="small">{t('Built once from your own Siege install, and kept on this computer. They add line of sight and walking distances to your coaching, and the 3D view of rounds.')}</p>
      <button className="ghost" onClick={() => ctx.go('replays')}>{t('Build or update the 3D maps')}</button>
    </section>}

    <section className="card">
      <h2>{t('About')}</h2>
      <p className="small">R6 Replay {version}{WEB ? ` (${t('web')})` : ''} · {t('free and open source (AGPL-3.0)')} · {size !== null ? t('{mb} MB of matches stored', { mb: Math.round(size / 1e6) }) : ''}</p>
      <p className="small muted">{t('Replays are read on this computer and never uploaded. Not affiliated with Ubisoft.')}</p>
      <p className="small"><button className="link" onClick={() => void openUrl('https://github.com/nicktstewart/r6replay')}>GitHub</button> · <button className="link" onClick={() => void openUrl('https://github.com/nicktstewart/r6replay/issues')}>{t('Report a problem')}</button> · {t('Parser:')} <button className="link" onClick={() => void openUrl('https://github.com/nicktstewart/r6-dissect')}>r6-dissect</button></p>
    </section>
  </div>;
}
