// The map checker's button on the viewer's toolbar (store/mapCheck.ts): F2 for a numbered picture, and every map's latest match.
import { useEffect } from 'react';
import type { Ctx } from '../App';
import { t } from '../i18n';
import { mapName } from '../mapNames';
import { useIndex } from '../store/library';
import { keepShot, latestPerMap, tickMap, useMapCheck } from '../store/mapCheck';
import { openInViewer } from '../store/viewer';
import { toast } from '../Toasts';
import { Icon } from '../ui';
import { fmtT } from './model';
import { Pop } from './panels';
import { viewer } from './session';
import type { View3D } from './three/View3D';

async function shoot(v: View3D | null) {
  const S = viewer.S;
  if (!v || !S) { toast({ title: t('Open a match in 3D to take a picture'), icon: 'cube' }, 3000); return; }
  const map = mapName(S.round.map?.name ?? ''), shot = v.picture();
  try {
    const n = await keepShot(map, async (k) => {
      const c = document.createElement('canvas'), img = await shot.image;
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!, px = Math.max(16, Math.round(c.height / 45));
      g.drawImage(img, 0, 0);
      const text = `${k}  ${map}  ${S.floors[viewer.floor]?.name ?? ''}`;
      g.font = `600 ${px}px sans-serif`;
      g.fillStyle = 'rgba(0,0,0,.65)';
      g.fillRect(0, c.height - px * 1.8, g.measureText(text).width + px * 1.4, px * 1.8);
      g.fillStyle = '#fff';
      g.fillText(text, px * 0.7, c.height - px * 0.6);
      return new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
    }, { ...shot.place, floor: S.floors[viewer.floor]?.name, match: S.round.matchID, round: S.round.roundNumber, time: fmtT(viewer.t) });
    toast({ title: t('Picture {n}', { n }), body: map, icon: 'check', tone: 'good' }, 2500);
  } catch (e) {
    toast({ title: t('The picture could not be saved'), body: String((e as Error).message ?? e), tone: 'bad' });
  }
}

export function MapCheck({ v3 }: { v3: View3D | null }) {
  const check = useMapCheck(), on = !!check;
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => { if (e.code === 'F2') { e.preventDefault(); if (!e.repeat) void shoot(v3); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [on, v3]);
  if (!check) return null;
  return <Pop label={<><Icon name="check" size={14} />{t('Map check')}</>} title={t('Every map with its latest match. F2 takes a numbered picture')}><MapList /></Pop>;
}

/** The same list as a screen of its own, from the sidebar. */
export function MapCheckScreen({ ctx }: { ctx: Ctx }) {
  if (!useMapCheck()) return null;
  return <div className="rv-check-screen"><header className="page-head"><h1>{t('Map check')}</h1></header><MapList go={() => ctx.go('replays')} /></div>;
}

function MapList({ go = () => {} }: { go?: () => void }) {
  const check = useMapCheck()!, mine = useIndex('mine'), pros = useIndex('tier1');
  const rows = latestPerMap(mine?.matches ?? [], pros?.matches ?? []), now = viewer.S ? mapName(viewer.S.round.map?.name ?? '') : '';
  return <div className="rv-check">
    <p className="muted small">{t('{d} of {n} checked. F2 takes a numbered picture ({k} so far).', { d: rows.filter((r) => check.done.includes(r.map)).length, n: rows.length, k: check.shots })}</p>
    {rows.map(({ map, space, match }) => <div key={map} className={map === now ? 'now' : undefined}>
      <input type="checkbox" aria-label={t('{map} checked', { map })} checked={check.done.includes(map)} onChange={(e) => void tickMap(map, e.target.checked)} />
      <button onClick={() => { if (viewer.mode !== '3d') viewer.setMode('3d'); void openInViewer(space, match.key, map, go); }}>{map}
        <small className="muted">{match.time.slice(0, 10)}{space === 'tier1' ? ` · ${t('Pro')}` : ''}{check.taken[map] ? ` · ${t('Pictures: {n}', { n: check.taken[map] })}` : ''}</small></button>
    </div>)}
  </div>;
}
