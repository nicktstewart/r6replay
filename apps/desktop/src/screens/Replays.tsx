import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';
import { useAsync } from '../api';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { dismissLoading, onOpenRequest, openInViewer, takeRequest, useLoading } from '../store/viewer';
import { clearPlanCache } from '../viewer/floors';
import { useViewer, viewer } from '../viewer/session';
import { view3d } from '../viewer/Stage3D';
import { Viewer } from '../viewer/Viewer';
import { useIndex } from '../store/library';
import { Icon } from '../ui';
import { mapName, score, when } from './Matches';
import { DOWNLOAD_URL, WEB } from '../platform';
import { typeLabel } from './Match';

type MapsStatus = {
  installs: { source: string; path: string }[];
  dir: string;
  levels: { map: string; bytes: number; breakables?: number; stale?: boolean }[];
  last: null | { source: string; game: string; built: string[]; failed: { map: string; error: string }[]; empty: string[]; seconds: number; time: number };
  building: boolean;
};

const SOURCE: Record<string, string> = { ubisoft: 'Ubisoft Connect', steam: 'Steam', chosen: 'a chosen folder' };

// the match last opened from the library, while the viewer still shows it (viewer.opens when it was opened)
let opened: { title: string; at: number } | null = null;

/**
 * Replays: the round viewer (src/viewer), 2D and, in the desktop app, 3D. r6-dissect only parses the rounds; the app
 * draws them. With 3D maps built from the user's own game install (r6-maps, src-tauri/src/maps.rs), the 3D view draws
 * the real level.
 */
export function ReplaysScreen({ ctx }: { ctx: Ctx }) {
  const [picking, setPicking] = useState(!viewer.S);
  const status = useAsync(() => invoke<MapsStatus>('maps_status'), []);
  const [progress, setProgress] = useState<{ msg: string; done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const off = listen<{ msg: string; done: number; total: number }>('maps-progress', e => setProgress(e.payload));
    return () => { off.then(f => f()); };
  }, []);
  // a match opened from My matches (or Playstyle, Coach, a match page) arrives here and opens in the viewer
  useViewer();
  useEffect(() => {
    const take = () => {
      const req = takeRequest();
      if (!req) return;
      setPicking(false);
      viewer.open(req.rounds.map((r) => ({ name: r.name, read: async () => r.json })), { select: req.select, at: req.at });
      opened = { title: req.title, at: viewer.opens };
    };
    take();
    return onOpenRequest(take);
  }, []);
  const loading = useLoading();
  const title = opened && opened.at === viewer.opens ? opened.title : null;
  // the cover stays up from the click until the match's first round is on show: reading its rounds, then (the first
  // time a map opens) drawing its floor plans
  const cover = loading ?? (viewer.opening ? { title: title ?? t('Opening…'), done: 0, total: 0, error: undefined } : null);

  const s = status.value;
  const building = !!progress || !!s?.building;
  const install = s?.installs?.[0];
  const build = async () => {
    setError(null);
    setProgress({ msg: t('Starting…'), done: 0, total: 0 });
    try {
      await invoke('maps_build');
      clearPlanCache();
      void viewer.reloadFloors();
      view3d.current?.refreshLevel();
    } catch (e) { setError(String(e)); }
    setProgress(null);
    status.reload();
  };
  const mb = s ? Math.round(s.levels.reduce((a, l) => a + l.bytes, 0) / 1e6) : 0;

  return <div className="report-wrap">
    {WEB ? <p className="maps-note muted">{title ? <><b>{title}</b> · </> : null}{t('The web app shows rounds in 2D.')} <a href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('The desktop app')}</a> {t('adds 3D, built from your own game install.')}</p> : <>
    <div className="report-bar">
      <b>{t('3D maps')}</b>
      {!s ? <span className="muted">…</span>
        : building ? <span className="muted">{progress?.total ? `${progress.done + 1}/${progress.total} · ` : ''}{progress?.msg ?? t('Building…')}</span>
        : s.levels.length ? <span className="muted" title={s.dir}>{t('{n} maps built ({mb} MB), from {source}', { n: s.levels.length, mb, source: t(SOURCE[s.last?.source ?? ''] ?? 'your game') })}</span>
        : install ? <span className="muted">{t('Not built yet. Found Rainbow Six Siege ({source}).', { source: t(SOURCE[install.source] ?? install.source) })}</span>
        : <span className="muted">{t('Rainbow Six Siege was not found: the 3D view uses the floor plans.')}</span>}
      {s?.last?.empty.length ? <b className="tag warn" title={s.last.empty.join(', ')}>{t('{n} maps came out empty: this game build may be newer than r6-maps', { n: s.last.empty.length })}</b> : null}
      {!building && s?.levels.some(l => l.stale) && <b className="tag warn">{t('Built by an older version: rebuild them')}</b>}
      {error && <b className="tag warn">{error}</b>}
      <span className="grow" />
      {install && <button className={s?.levels.length ? 'ghost' : 'primary'} disabled={building} onClick={build}
        title={t('Reads your own game files on disk (read-only; never the running game) and builds every map, about 2 minutes. Best done with the game closed. The levels stay on this computer.')}>
        {s?.levels.length ? t('Rebuild 3D maps') : t('Build 3D maps')}
      </button>}
    </div>
    <p className="maps-note muted">{title ? <><b>{title}</b> · {t('from the library: opens at once, without reading the replay files again.')} </> : null}{t("3D maps are built from your own copy of the game and stay on this computer. They are Ubisoft's: do not share them.")}</p>
    </>}
    <div className="frame-wrap">
      <Viewer />
      {picking && !viewer.S && !cover && <Pick onPick={(space, key, title) => { setPicking(false); void openInViewer(space, key, title, () => ctx.go('replays')); }} onClose={() => setPicking(false)} />}
      {cover && <div className="frame-loading">
        {cover.error
          ? <div className="box"><b>{cover.title}</b><span className="warn">{cover.error}</span><button className="ghost" onClick={dismissLoading}>{t('Close')}</button></div>
          : <div className="box"><span className="spinner" /><b>{cover.title}</b>
            <span className="muted">{loading ? (loading.total ? t('Reading round {d} of {n}…', { d: Math.min(loading.done + 1, loading.total), n: loading.total }) : t('Opening…')) : viewer.status || t('Opening…')}</span></div>}
      </div>}
    </div>
  </div>;
}

/** Before a match is open: the latest matches, one click each, over the viewer (which still takes dropped files). */
function Pick({ onPick, onClose }: { onPick: (space: 'mine', key: string, title: string) => void; onClose: () => void }) {
  const mine = useIndex('mine');
  const list = [...(mine?.matches ?? [])].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 6);
  return <div className="pick">
    <div className="pick-box">
      <span className="empty-icon"><Icon name="film" size={26} /></span>
      <h2>{t(WEB ? 'Watch a match in 2D' : 'Watch a match in 2D or 3D')}</h2>
      <p className="muted">{t('Pick one of your latest matches, or drop a match folder or .rec files on the viewer.')}</p>
      {list.length > 0 && <ul className="mlist">{list.map((m) => {
        const s = score(m);
        return <li key={m.key}><button className={`mrow res-${s.result}`} onClick={() => onPick('mine', m.key, `${mapName(m.map)} · ${when(m.time)}`)}>
          <i className="mrow-bar" />
          <span className="mrow-map"><b>{mapName(m.map)}</b><small className="muted">{t(typeLabel(m))} · {when(m.time)}</small></span>
          <span className="mrow-score">{s.text}</span>
          <span /><span />
          <Icon name="play" size={14} className="muted" />
        </button></li>;
      })}</ul>}
      <button className="ghost" onClick={onClose}>{t('Open the empty viewer')}</button>
    </div>
  </div>;
}
