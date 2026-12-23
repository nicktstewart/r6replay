// The 3D maps, built from the player's own game install (store/maps.ts): the setting that builds them, and the line
// above the viewer when they need attention.
import { t } from './i18n';
import { buildMaps, useMaps } from './store/maps';
import { Icon } from './ui';

const SOURCE: Record<string, string> = { ubisoft: 'Ubisoft Connect', steam: 'Steam', chosen: 'a chosen folder' };
const HOW = "Reads your own game files on disk (read-only; never the running game) and builds every map, about 2 minutes. Best done with the game closed. The levels stay on this computer.";

function Progress({ p }: { p: { msg: string; done: number; total: number } | null }) {
  return <>
    <p className="muted">{p?.total ? `${Math.min(p.done + 1, p.total)}/${p.total} ` : ''}{p?.msg ?? t('Building…')}</p>
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={p?.total || 1} aria-valuenow={p?.done ?? 0}><i style={{ width: `${p?.total ? (p.done / p.total) * 100 : 3}%` }} /></div>
  </>;
}

export function MapsBuild() {
  const { status: s, progress, error, building } = useMaps();
  const install = s?.installs?.[0];
  const n = s?.levels.length ?? 0, stale = s?.levels.some((l) => l.stale);
  const mb = s ? Math.round(s.levels.reduce((a, l) => a + l.bytes, 0) / 1e6) : 0;
  return <>
    <p className="muted">{t('Built once from your own Siege install, and kept on this computer. They add line of sight and walking distances to your coaching, and the 3D view of rounds.')} {t("They are Ubisoft's: do not share them.")}</p>
    {!s ? null : building ? <Progress p={progress} />
      : <p title={s.dir}><b>{n ? t(n === 1 ? '1 map built ({mb} MB)' : '{n} maps built ({mb} MB)', { n, mb }) : install ? t('Not built yet. Found Rainbow Six Siege ({source}).', { source: t(SOURCE[install.source] ?? install.source) })
        : t('Rainbow Six Siege was not found: the 3D view uses the floor plans.')}</b></p>}
    {!building && stale && <span className="tag warn">{t('Built by an older version: rebuild them')}</span>}
    {!building && s?.last?.empty.length ? <span className="tag warn" title={s.last.empty.join(', ')}>{t('{n} maps came out empty: this game build may be newer than r6-maps', { n: s.last.empty.length })}</span> : null}
    {error && <p className="error">{error}</p>}
    {install && <button className={n && !stale ? 'ghost' : 'primary'} disabled={building} onClick={() => void buildMaps()} title={t(HOW)}>{n ? t('Rebuild 3D maps') : t('Build 3D maps')}</button>}
  </>;
}

/** Nothing while the maps are fine: the map on screen needs the room more. */
export function MapsNotice({ go }: { go: () => void }) {
  const { status: s, progress, error, building } = useMaps();
  if (!s) return null;
  const n = s.levels.length, stale = s.levels.some((l) => l.stale);
  if (building) return <p className="maps-note"><Icon name="cube" size={16} className="muted" />{t('Building the 3D maps')} {progress?.total ? `${Math.min(progress.done + 1, progress.total)}/${progress.total}` : ''}</p>;
  const text = error ?? (n && stale ? t('Your 3D maps were built by an older version.') : !n && s.installs.length ? t('Build the 3D maps once to watch rounds in the real level.') : null);
  return text ? <p className="maps-note"><Icon name="cube" size={16} className="muted" />{text}<button className="link" onClick={go}>{t('Open Settings')}</button></p> : null;
}
