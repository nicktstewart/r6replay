// The replay files the parser could not read, with its reason: on Home and in Setup while there is nothing else to
// show, and in My matches. A scan tries them again by itself once the app has a new parser (store/indexFile.ts).
import { openUrl } from '@tauri-apps/plugin-opener';
import { t } from './i18n';
import { forgetUnreadable, useIndex, useLibraryRev } from './store/library';
import { unreadable } from './store/indexFile';
import { when } from './screens/Matches';
import { checking, scanNow, useWatch } from './store/watcher';

export function Unreadable() {
  const ix = useIndex('mine'), busy = checking(useWatch());
  useLibraryRev();
  const files = ix ? unreadable(ix) : [];
  const partly = ix ? ix.matches.flatMap((m) => m.rounds.flatMap((r) => (r.gaps?.length ? [{ m, r }] : []))) : [];
  return <>{partly.length > 0 && <details className="unreadable">
    <summary>{t('Rounds with some data missing: {n}', { n: partly.length })}</summary>
    <p>{t('The replay reader could not find everything in these rounds, so some of their numbers are too low. Kills and results still count.')}</p>
    <ul>{partly.slice(0, 20).map(({ m, r }) => <li key={`${m.key}/${r.n}`}>{when(m.time)}, R{r.n} <span className="muted small">{r.gaps!.join(', ')}</span></li>)}</ul>
  </details>}{files.length > 0 && <details className="unreadable">
    <summary>{t('Replay files that could not be read: {n}', { n: files.length })}</summary>
    <p>{t('This can happen right after a Siege update. They are tried again by themselves when the app gets a new replay reader.')}</p>
    <ul>{files.slice(0, 20).map(({ path, error }) => <li key={path}><code>{path.split(/[\\/]/).slice(-2).join('\\')}</code> <span className="muted small">{error}</span></li>)}</ul>
    <div className="actions">
      <button className="ghost" disabled={busy} onClick={() => void forgetUnreadable('mine').then(() => scanNow())}>{t('Try again')}</button>
      <button className="ghost" onClick={() => void openUrl('https://github.com/nicktstewart/r6replay/issues')}>{t('Report a problem')}</button>
    </div>
  </details>}</>;
}
