// Choosing the replay folder: one button per launcher, each opening at (desktop) or copying (web) the game's
// default MatchReplay folder, and one for any other folder. Used by Setup and Settings.
import { open } from '@tauri-apps/plugin-dialog';
import { t } from './i18n';
import { DEFAULT_REPLAY_FOLDERS, WEB } from './platform';
import { addReplayFolder } from './store/io';
import { scanNow } from './store/watcher';

/** Opens the folder dialog (at `path` when given), then watches and reads the chosen folder. */
export async function chooseReplayFolder(path?: string): Promise<boolean> {
  const p = await open({ directory: true, defaultPath: path, title: t('The folder your replays are saved in (MatchReplay)') });
  if (typeof p !== 'string') return false;
  await addReplayFolder(p);
  await scanNow();
  return true;
}

export function FolderButtons() {
  return <div className="folder-buttons">
    <div className="row">
      <button className="primary" onClick={() => void chooseReplayFolder(DEFAULT_REPLAY_FOLDERS.ubisoft)}>Ubisoft Connect</button>
      <button className="primary" onClick={() => void chooseReplayFolder(DEFAULT_REPLAY_FOLDERS.steam)}>Steam</button>
      <button className="ghost" onClick={() => void chooseReplayFolder()}>{t('Another folder…')}</button>
    </div>
    {WEB && <p className="muted small">{t('Browsers cannot open a folder by its path, so the button copies it: paste it into the address bar of the window that opens (Ctrl+V, then Enter), then confirm. Your browser may call this uploading; nothing leaves your computer. Your choice is remembered in this browser.')}</p>}
    <details className="muted small">
      <summary>{t('Where the replays are')}</summary>
      <p>Ubisoft Connect: <code>{DEFAULT_REPLAY_FOLDERS.ubisoft}</code></p>
      <p>Steam: <code>{DEFAULT_REPLAY_FOLDERS.steam}</code></p>
      <p>{t('Older Ubisoft installs have no “X” in the folder name. Installed somewhere else: the MatchReplay folder is inside the game’s own folder.')}</p>
    </details>
  </div>;
}
