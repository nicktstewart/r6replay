// "Check now": looks in the replay folders for new matches at once (the watcher otherwise checks every 15 minutes,
// and every minute while a match is being played). On Home, My matches and in the sidebar.
import { t } from './i18n';
import { Icon } from './ui';
import { scanNow, useWatch } from './store/watcher';

export function CheckNow({ compact }: { compact?: boolean }) {
  const w = useWatch();
  const busy = w.status === 'scanning' || w.status === 'adding' || w.status === 'starting';
  const label = t('Check the replay folders for new matches now');
  return <button className={`check-now ${compact ? 'compact' : 'ghost small'}`} onClick={() => void scanNow()} disabled={busy} title={label} aria-label={label}>
    <Icon name="refresh" size={compact ? 14 : 15} className={busy ? 'spinning' : undefined} />{compact ? null : t(busy ? 'Checking…' : 'Check now')}
  </button>;
}
