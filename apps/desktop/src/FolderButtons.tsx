// Choosing the replay folder. Desktop: a button per launcher opens the folder dialog at the game's default
// MatchReplay folder. Web: browsers cannot open a dialog at a path, so the default paths are shown to copy, and one
// button opens the folder dialog.
import { copyText } from './clipboard';
import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { t } from './i18n';
import { Icon } from './ui';
import { DEFAULT_REPLAY_FOLDERS, WEB } from './platform';
import { addReplayFolder } from './store/io';
import { scanNow } from './store/watcher';

/** Opens the folder dialog (at `path` on desktop), then watches and reads the chosen folder. */
export async function chooseReplayFolder(path?: string): Promise<boolean> {
  const p = await open({ directory: true, defaultPath: path, title: t('The folder your replays are saved in (MatchReplay)') });
  if (typeof p !== 'string') return false;
  await addReplayFolder(p);
  await scanNow();
  return true;
}

const LAUNCHERS = [['Ubisoft Connect', DEFAULT_REPLAY_FOLDERS.ubisoft], ['Steam', DEFAULT_REPLAY_FOLDERS.steam]] as const;

function CopyPath({ path }: { path: string }) {
  const [done, setDone] = useState(false);
  const copy = () => void copyText(path).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); });
  return <button className="ghost small" onClick={copy} title={path}><Icon name={done ? 'check' : 'copy'} size={14} />{t(done ? 'Copied' : 'Copy')}</button>;
}

/** `quiet`: a folder is already watched, so adding another is not the main thing to do. */
export function FolderButtons({ quiet }: { quiet?: boolean }) {
  if (!WEB) return <div className="folder-buttons row">
    {LAUNCHERS.map(([name, path]) => <button key={name} className={quiet ? 'ghost' : 'primary'} title={path} onClick={() => void chooseReplayFolder(path)}>{name}</button>)}
    <button className="ghost" onClick={() => void chooseReplayFolder()}>{t('Other folder…')}</button>
  </div>;
  return <div className="folder-buttons">
    <dl className="folder-paths">
      {LAUNCHERS.map(([name, path]) => <div key={name}><dt>{name}</dt><dd><code>{path}</code><CopyPath path={path} /></dd></div>)}
    </dl>
    <button className={quiet ? 'ghost' : 'primary'} onClick={() => void chooseReplayFolder()}><Icon name="folder" size={16} />{t('Open folder')}</button>
  </div>;
}
