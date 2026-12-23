// Settings for players: replay folders, running in the background, language and theme, 3D maps, and about.
import { useEffect, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { t } from '../i18n';
import { LangPicker } from '../LangPicker';
import { autostartOn, setAutostart, setPrefs, usePrefs } from '../store/background';
import { removeReplayFolder, storeInfo } from '../store/io';
import { FolderButtons } from '../FolderButtons';
import { scanNow, useWatch } from '../store/watcher';
import { SWITCH, type SwitchState } from '../states';
import { useMachine } from '../useMachine';
import { saveTheme, storedTheme, type Theme } from '../theme';
import { DOWNLOAD_URL, WEB } from '../platform';
import { MapsBuild } from '../MapsBuild';
import { Seg, Switch } from '../ui';
import { folder, pickFolder, setFolder } from '../viewer/recording/files';

const SOURCE: Record<string, string> = { ubisoft: 'Ubisoft Connect', steam: 'Steam', added: 'Added by you', default: 'Default folder' };

export function WebNote() {
  return <div className="opts">
    <p>{t('Reads new matches by itself, and adds 3D.')}</p>
    <a className="ghost btn-link" href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('Get the desktop app')}</a>
  </div>;
}

export function BackgroundOptions() {
  const p = usePrefs();
  const auto = useMachine<SwitchState>('start with Windows', SWITCH, { kind: 'reading' }), start = auto.state;
  useEffect(() => { void autostartOn().then((on) => { if (auto.state.kind === 'reading') auto.to({ kind: 'set', on }); }); }, [auto]);
  const change = (on: boolean) => { if (auto.to({ kind: 'changing', on })) void setAutostart(on).then(() => auto.to({ kind: 'set', on }), () => auto.to({ kind: 'set', on: !on })); };
  return <div className="opts">
    <Switch on={p.tray} onChange={(tray) => setPrefs({ tray })} title={t('Keep running when the window is closed')}>{t('The app stays in the tray and reads each match as it ends. Quit from the tray icon.')}</Switch>
    <Switch on={start.kind !== 'reading' && start.on} disabled={start.kind !== 'set'} onChange={change} title={t('Start with Windows')}>{t('Starts in the tray, without opening the window.')}</Switch>
    <Switch on={p.notify} onChange={(notify) => setPrefs({ notify })} title={t('Tell me after each match')}>{t('A notification with what stood out, a few minutes after the match ends.')}</Switch>
  </div>;
}

function Recordings() {
  const [dir, setDir] = useState(folder);
  return <div>
    <p className="muted">{t('If you record your games (OBS, ShadowPlay and the like), choose the folder. The viewer then gets a “Your video” button that plays your recording next to the map, in step with the round: your own screen and sound beside where everyone really was. Optional. Videos are only read, never copied or uploaded.')}</p>
    {dir && <ul className="paths"><li><code>{dir}</code> <button className="link danger" onClick={() => { setFolder(null); setDir(null); }}>{t('Forget')}</button></li></ul>}
    <div className="actions"><button className="ghost" onClick={() => void pickFolder().then((p) => { if (p) setDir(p); })}>{t(dir ? 'Change folder…' : 'Choose your recordings folder…')}</button></div>
  </div>;
}

export function SettingsScreen() {
  const w = useWatch();
  const [theme, setTheme] = useState<Theme>(storedTheme);
  const [version, setVersion] = useState('');
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => { void getVersion().then(setVersion); void storeInfo().then((s) => setSize(s.spaces.reduce((a, b) => a + b.bytes, 0))).catch(() => {}); }, []);
  return <div className="page settings">
    <header className="page-head"><h1>{t('Settings')}</h1></header>
    <div>
      <section className="set">
        <h2>{t('Replay folders')}</h2>
        <div>
          <p className="muted">{t('Only finished replay files are read. The app never touches the running game.')}</p>
          <ul className="paths">
            {w.roots.map((r) => <li key={r.path}><code>{r.path}</code> <span className="muted small">{t(SOURCE[r.source] ?? r.source)}{r.exists ? '' : `, ${t('not there')}`}</span>
              {r.source === 'added' && <button className="link danger" onClick={() => void removeReplayFolder(r.path).then(() => scanNow())}>{t('Stop watching')}</button>}</li>)}
            {!w.roots.length && <li className="muted">{t('No game install found yet. Add the folder your replays are saved in.')}</li>}
          </ul>
          <FolderButtons quiet={w.roots.length > 0} />
        </div>
      </section>

      {!WEB && <section className="set">
        <h2>{t('Your recordings')}</h2>
        <Recordings />
      </section>}

      <section className="set">
        <h2>{t(WEB ? 'The desktop app' : 'In the background')}</h2>
        <div>{WEB ? <WebNote /> : <BackgroundOptions />}</div>
      </section>

      <section className="set">
        <h2>{t('Look and language')}</h2>
        <div>
          <div className="set-row"><b>{t('Theme')}</b><Seg<Theme> value={theme} onChange={(x) => { saveTheme(x); setTheme(x); }} label={t('Theme')} options={[['dark', t('Dark')], ['light', t('Light')]]} /></div>
          <div className="set-row"><b>{t('Language')}</b><LangPicker /></div>
        </div>
      </section>

      {!WEB && <section className="set">
        <h2>{t('3D maps')}</h2>
        <div><MapsBuild /></div>
      </section>}

      <section className="set">
        <h2>{t('About')}</h2>
        <div>
          <p>R6 Replay {version}{WEB ? ` (${t('web')})` : ''}, {t('free and open source (AGPL-3.0)')}{size ? `. ${t('{mb} MB of matches stored', { mb: Math.round(size / 1e6) })}` : ''}</p>
          <p className="muted">{t('Replays are read on this computer and never uploaded. Not affiliated with Ubisoft.')}</p>
          <div className="actions">
            <button className="ghost" onClick={() => void openUrl('https://github.com/nicktstewart/r6replay/issues')}>{t('Report a problem')}</button>
            <button className="ghost" onClick={() => void openUrl('https://github.com/nicktstewart/r6replay')}>{t('Source code')}</button>
            <button className="ghost" onClick={() => void openUrl('https://github.com/nicktstewart/r6-dissect')}>{t('The parser, r6-dissect')}</button>
          </div>
        </div>
      </section>
    </div>
  </div>;
}
