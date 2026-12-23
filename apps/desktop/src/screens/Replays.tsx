import { useEffect, useState } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { dismissFailed, onHandover, openInViewer, takeReady, useHandover } from '../store/viewer';
import { useViewer, viewer } from '../viewer/session';
import { Viewer } from '../viewer/Viewer';
import { useIndex } from '../store/library';
import { Icon } from '../ui';
import { mapName, score, when } from './Matches';
import { DOWNLOAD_URL, WEB } from '../platform';
import { typeLabel } from './Match';
import { MapsNotice } from '../MapsBuild';
import { RoundPips } from '../RoundTape';
import { halfOf, roundCells } from '../store/match';

// the match last opened from the library, while the viewer still shows it (viewer.opens when it was opened)
let opened: { title: string; at: number } | null = null;

/**
 * Replays: the round viewer (src/viewer), 2D and, in the desktop app, 3D. r6-dissect only parses the rounds; the app
 * draws them. With 3D maps built from the user's own game install (Settings, MapsBuild.tsx), the 3D view draws the
 * real level.
 */
export function ReplaysScreen({ ctx }: { ctx: Ctx }) {
  const [picking, setPicking] = useState(!viewer.S);
  // a match opened from My matches (or Playstyle, Coach, a match page) arrives here and opens in the viewer
  useViewer();
  useEffect(() => {
    const take = () => {
      const req = takeReady();
      if (!req) return;
      setPicking(false);
      viewer.open(req.rounds.map((r) => ({ name: r.name, read: async () => r.json })), { select: req.select, at: req.at, follow: req.follow, eyes: req.eyes });
      opened = { title: req.title, at: viewer.opens };
    };
    take();
    return onHandover(take);
  }, []);
  const coming = useHandover();
  const title = opened && opened.at === viewer.opens ? opened.title : null;
  // the cover stays up from the click until the match's first round is on show: reading its rounds, then (the first
  // time a map opens) drawing its floor plans
  const cover = coming.kind !== 'none' ? coming : viewer.stage.state.kind === 'opening' ? { kind: 'opening' as const, title: title ?? t('Opening…') } : null;
  const doing = !cover || cover.kind === 'failed' ? '' : cover.kind === 'opening' ? viewer.status || t('Opening…')
    : cover.kind === 'reading' && cover.total ? t('Reading round {d} of {n}…', { d: Math.min(cover.done + 1, cover.total), n: cover.total }) : t('Opening…');

  return <div className="report-wrap">
    {WEB ? <p className="maps-note"><span className="muted">{t('The web app shows rounds in 2D.')}</span> <a href={DOWNLOAD_URL} target="_blank" rel="noopener">{t('The desktop app adds 3D, built from your own game install.')}</a></p>
      : <MapsNotice go={() => ctx.go('settings')} />}
    <div className="frame-wrap">
      <Viewer title={title} />
      {picking && !viewer.S && !cover && <Pick onPick={(space, key, title) => { setPicking(false); void openInViewer(space, key, title, () => ctx.go('replays')); }} onClose={() => setPicking(false)} />}
      {cover && <div className="frame-loading">
        {cover.kind === 'failed'
          ? <div className="box"><b>{cover.title}</b><span className="warn">{cover.error}</span><button className="ghost" onClick={dismissFailed}>{t('Close')}</button></div>
          : <div className="box"><span className="spinner" /><b>{cover.title}</b>
            <span className="muted">{doing}</span></div>}
      </div>}
    </div>
  </div>;
}

/** Before a match is open: the latest matches, one click each, over the viewer (which still takes dropped files). */
function Pick({ onPick, onClose }: { onPick: (space: 'mine', key: string, title: string) => void; onClose: () => void }) {
  const mine = useIndex('mine');
  const list = [...(mine?.matches ?? [])].sort((a, b) => b.time.localeCompare(a.time)).slice(0, 8);
  return <div className="pick">
    <div className="pick-box">
      <h1>{t(WEB ? 'Watch a match in 2D' : 'Watch a match in 2D or 3D')}</h1>
      <p className="muted">{t('Pick one of your latest matches, or drop a match folder or .rec files on the viewer.')}</p>
      {list.length > 0 && <ul className="mlist">{list.map((m) => {
        const s = score(m);
        return <li key={m.key}><button className={`mrow short res-${s.result}`} onClick={() => onPick('mine', m.key, `${mapName(m.map)}, ${when(m.time)}`)}>
          <span className="mrow-map"><b>{mapName(m.map)}</b><small className="muted">{t(typeLabel(m))}, {when(m.time)}</small></span>
          <RoundPips cells={roundCells(m)} half={halfOf(m)} />
          <span className="mrow-score">{s.text}</span>
          <Icon name="play" size={14} className="muted" />
        </button></li>;
      })}</ul>}
      <button className="ghost" onClick={onClose}>{t('Open the empty viewer')}</button>
    </div>
  </div>;
}
