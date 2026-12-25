// R6 Replay's round viewer: rounds parsed by r6-dissect (its JSON only), drawn by the app itself in 2D and, in the
// desktop app, in 3D. The session (session.ts) keeps the open match and the moment between visits to the screen.
// Ported from r6-dissect's viewer (MIT, nicktstewart; see NOTICE.md), with the app's own panels and look.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { WEB } from '../platform';
import { Icon } from '../ui';
import { fmtT } from './model';
import { Map2D } from './Map2D';
import { MapCheck } from './MapCheck';
import { Feed, Hud, LayersMenu, MatchStats, Name, PlayerCard, Pop, RoundInfo, RoundsBar, Timeline } from './panels';
import { droppedFiles, fileSources, useViewer, viewer } from './session';
import { SoundCompass } from './SoundCompass';
import { Stage3D } from './Stage3D';
import { VideoMenu, VideoPane } from './VideoPane';
import { addFile, folder as videoFolder, VIDEO } from './recording/files';
import { useRecording } from './recording/recording';
import { CAMERAS, FLY_SPEEDS, type Camera, type Ui3D } from './three/api';
import type { View3D } from './three/View3D';
import './viewer.css';
import { setWatching } from '../store/watching';

const CAMERA_LABELS: Record<Camera, string> = { orbit: 'Free', follow: 'Follow', eyes: 'Eyes', drone: 'Drone', top: 'Top' };
const CAMERA_TITLES: Record<Camera, string> = {
  orbit: "As in the game's replay: drag to look around, W A S D to move, wheel (or Q and E) down and up, - and = for the speed, Alt slower, Shift and Ctrl a floor up and down. Double-click a spot to go to it, F to frame the round. V cycles cameras",
  follow: 'Behind the followed player, looking where they aim (click a player to follow). While they are on a camera or drone, it goes there with them. Drag to swing around, wheel for distance, double-click to reset',
  eyes: "The followed player's own view: along their aim, or through the camera or drone they are on",
  drone: "A drone: from just behind it, or through its own camera (C switches). Up and Down (or the arrows in the panel) flip through the drones out at this moment. Drag to look around, wheel for distance, double-click to reset",
  top: 'Straight down: drag to pan, wheel to zoom',
};

export function Viewer({ title }: { title?: string | null }) {
  useViewer();
  const S = viewer.S;
  const is3d = !WEB && viewer.mode === '3d';
  const [ui, setUi] = useState<Ui3D | null>(null);
  const [v3, setV3] = useState<View3D | null>(null);
  const [over, setOver] = useState(false);
  const [split, setSplit] = useState(() => { const v = Number(localStorage.getItem(SPLIT_KEY)); return v >= 20 && v <= 80 ? v : 50; });
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const model = useRef<HTMLInputElement>(null);

  // playback stops when the viewer leaves the screen
  useEffect(() => () => viewer.pause(), []);
  useEffect(() => { setWatching(!!S); return () => setWatching(false); }, [!!S]); // eslint-disable-line react-hooks/exhaustive-deps

  // keys: Space play, ← → 1 s, , . 0.1 s, [ ] round, 1–9 floor, Esc stop following (the 3D view adds its own)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el instanceof HTMLInputElement && el.type !== 'range' && el.type !== 'checkbox') return;
      if (el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!viewer.S) return;
      if (e.code === 'Space') { e.preventDefault(); viewer.togglePlay(); }
      else if (e.code === 'ArrowRight') { e.preventDefault(); viewer.seek(viewer.t + 1); }
      else if (e.code === 'ArrowLeft') { e.preventDefault(); viewer.seek(viewer.t - 1); }
      else if (e.code === 'Period') viewer.seek(viewer.t + 0.1);
      else if (e.code === 'Comma') viewer.seek(viewer.t - 0.1);
      else if (e.code === 'BracketRight' || e.code === 'PageDown') viewer.stepRound(1);
      else if (e.code === 'BracketLeft' || e.code === 'PageUp') viewer.stepRound(-1);
      else if (e.code === 'Escape') { if (viewer.statsOpen) viewer.setStats(false); else viewer.setFollow(null); }
      else if (/^Digit[1-9]$/u.test(e.code)) { const i = Number(e.code.slice(5)) - 1; if (i < viewer.S.floors.length) { viewer.setFollow(null); viewer.setFloor(i); } }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);

  const rec = useRecording();
  useEffect(() => { void rec.look(S); }, [S, rec]);
  const openFiles = (list: FileList | File[] | null) => {
    if (!list?.length) return;
    const films = [...list].filter((f) => VIDEO.test(f.name)), rest = [...list].filter((f) => !VIDEO.test(f.name));
    if (films.length && viewer.S && !rest.length) { void rec.choose(films[0]); return; }
    films.forEach(addFile);
    viewer.open(fileSources(rest));
  };
  const video = rec.shown && !!rec.rec && !!S;
  const open = <Pop label={<><Icon name="folder" size={15} />{t('Open')}</>} title={t('Open round replays (.rec), exports (.json) or a match folder')} align="right">
    <div className="rv-menu">
      <button onClick={() => files.current?.click()}>{t('Round files (.rec, .json)…')}</button>
      <button onClick={() => folder.current?.click()}>{t('A match folder…')}</button>
      <p className="muted small">{t('Or drop them on the viewer.')}</p>
    </div>
  </Pop>;

  return <div className={`rv ${over ? 'over' : ''}`}
    onDragOver={(e) => { e.preventDefault(); setOver(true); }}
    onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
    onDrop={(e) => { e.preventDefault(); setOver(false); droppedFiles(e.dataTransfer).then(openFiles, (err) => viewer.setStatus(t('Could not read the drop: {error}', { error: String(err?.message ?? err) }))); }}>
    <input ref={files} type="file" accept=".rec,.json" multiple hidden onChange={(e) => { openFiles(e.target.files); e.target.value = ''; }} />
    <input ref={folder} type="file" multiple hidden onChange={(e) => { openFiles(e.target.files); e.target.value = ''; }} {...{ webkitdirectory: '' }} />
    <RoundsBar title={title} statusText={viewer.status} extra={open} />
    {S && <Hud S={S} />}
    <div className={`rv-main ${video ? 'with-video' : ''}`} style={video ? { ['--split' as string]: `${split}%` } : undefined}>
    {video && <VideoPane />}
    {video && <Divider split={split} set={setSplit} />}
    <section className={`rv-stage ${is3d ? 'is3d' : ''}`}>
      {is3d ? <Stage3D onUi={setUi} onReady={setV3} /> : <Map2D />}
      {S && <div className="rv-bar rv-bar-left">
        <div className="seg rv-floors" role="group" aria-label={t('Floors')}>{S.floors.map((f, i) =>
          <button key={i} aria-pressed={i === viewer.floor} title={t('Floor {n} (key {k})', { n: f.name, k: i + 1 })} onClick={() => { viewer.setFollow(null); viewer.setFloor(i); }}>{f.name === 'All floors' ? t('All floors') : f.name}</button>)}</div>
        <Pop label={t('Round')}><RoundInfo S={S} /></Pop>
        <Pop label={t('Layers')}><LayersMenu S={S} is3d={is3d} /></Pop>
        <MapCheck v3={v3} />
      </div>}
      {S && <div className="rv-bar rv-bar-right">
        {!rec.rec && !videoFolder() ? null : rec.rec && !rec.shown ? <button className="rv-btn" title={t('Your recording of this round, next to the map')} onClick={() => rec.show(true)}><Icon name="video" size={15} />{t('Your video')}</button>
          : <Pop label={<><Icon name="video" size={15} />{t('Your video')}</>} title={t('Your recording of this round, next to the map')} align="right"><VideoMenu /></Pop>}
        {!WEB && <div className="seg" role="group" aria-label={t('View')}>
          <button aria-pressed={!is3d} onClick={() => viewer.setMode('2d')}>2D</button>
          <button aria-pressed={is3d} onClick={() => viewer.setMode('3d')} title={t('The round in 3D, in the level built from your own game when there is one')}>3D</button>
        </div>}
        {is3d && v3 && ui && <>
          <div className="seg" role="group" aria-label={t('Camera')}>{CAMERAS.map((c) =>
            <button key={c} aria-pressed={ui.camera === c} title={t(CAMERA_TITLES[c])} onClick={() => v3.setCamera(c)}>{t(CAMERA_LABELS[c])}</button>)}</div>
          {ui.camera === 'orbit' && <label className="rv-chk" title={t('How fast the free camera moves (keys - and =)')}>{t('Move')}
            <select value={ui.flySpeed} onChange={(e) => { v3.setFlySpeed(Number(e.target.value)); e.target.blur(); }}>{FLY_SPEEDS.map((v) => <option key={v} value={v}>{v / 6}×</option>)}</select></label>}
          {ui.hasModel && <label className="rv-chk"><input type="checkbox" checked={ui.planUnder} onChange={(e) => v3.setPlanUnder(e.target.checked)} />{t('Floor plan')}</label>}
          <label className="rv-chk" title={t('Players behind walls or on other floors show as outlines')}><input type="checkbox" checked={ui.xray} onChange={(e) => v3.setXray(e.target.checked)} />{t('See through')}</label>
          <button className="rv-btn" title={t('A map model you built from your own game files (.glb). It stays on this computer.')} onClick={() => model.current?.click()}>{t('Map model…')}</button>
          <input ref={model} type="file" accept=".glb" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void v3.loadModelFile(f); e.target.value = ''; }} />
        </>}
      </div>}
      {S && is3d && (ui?.camera === 'follow' || ui?.camera === 'eyes') && <SoundCompass />}
      {S && <Feed S={S} />}
      {S && viewer.follow && S.byName.has(viewer.follow) && <PlayerCard S={S} name={viewer.follow} />}
      {S && is3d && v3 && ui?.camera === 'drone' && <DronePanel ui={ui} v={v3} />}
      {S && viewer.statsOpen && <MatchStats />}
      {!S && <div className="rv-empty">
        <span className="empty-icon"><Icon name="film" size={26} /></span>
        <b>{t('Drop a match folder, or a .rec or .json, here')}</b>
        <span className="muted">{WEB ? t('Replays are read in your browser. Nothing is uploaded.') : t('Replays are read on this computer. Nothing is uploaded.')}</span>
      </div>}
      {over && <div className="rv-drop"><b>{t('Drop to open')}</b></div>}
    </section>
    </div>
    {S && <Timeline S={S} />}
  </div>;
}

const SPLIT_KEY = 'r6replay.video.split';
/** Between the video and the map: drag it, or use the arrow keys. */
function Divider({ split, set }: { split: number; set: (v: number) => void }) {
  const to = (v: number) => { const x = Math.max(20, Math.min(80, v)); set(x); try { localStorage.setItem(SPLIT_KEY, String(Math.round(x))); } catch { /* private mode */ } };
  return <div className="rv-divider" role="separator" tabIndex={0} aria-label={t('Size of the video')} aria-valuenow={Math.round(split)} aria-valuemin={20} aria-valuemax={80}
    onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={(e) => {
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
      const box = e.currentTarget.parentElement!.getBoundingClientRect(), down = getComputedStyle(e.currentTarget.parentElement!).flexDirection === 'column';
      to(down ? ((e.clientY - box.top) / box.height) * 100 : ((e.clientX - box.left) / box.width) * 100);
    }}
    onKeyDown={(e) => { const d = { ArrowLeft: -2, ArrowUp: -2, ArrowRight: 2, ArrowDown: 2 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); to(split + d); } }} />;
}

/** The drone camera's panel: which drone, whose, when it was out, and who is in its camera's line of sight. */
function DronePanel({ ui, v }: { ui: Ui3D; v: View3D }) {
  const S = viewer.S!;
  const d = ui.drone;
  let name: ReactNode = t('No drones in this round'), when = '', sees: ReactNode = null;
  if (d && d.index >= 0) {
    name = <><b>{d.out ? t('Drone {i} of {n} out', { i: d.index + 1, n: d.count }) : t('Drone {i} of {n}', { i: d.index + 1, n: d.count })}</b> · {d.owner ? <Name S={S} n={d.owner} /> : <span className="muted">{t('unknown owner')}</span>}{d.type !== 'drone' ? <span className="muted"> ({d.type})</span> : null}</>;
    const gone = (x: number) => d.removed ? t('gone at {t}', { t: fmtT(x) }) : t('last seen at {t}', { t: fmtT(x) });
    when = (d.floor ? `${d.floor} · ` : '') + (d.when === 'before' ? t('Not out yet: out at {t}', { t: fmtT(d.start) })
      : d.when === 'after' ? t('{gone}: showing where it was then', { gone: gone(d.end) })
      : `${t('Out since {t}', { t: fmtT(d.start) })}${d.end !== Infinity && d.end !== null ? ` · ${gone(d.end)}` : ''}`);
    if (d.when === 'out' && d.sees) sees = d.sees.length ? <>{t('In view:')} {d.sees.map((n, i) => <span key={n}>{i ? ', ' : ''}<Name S={S} n={n} /></span>)}</> : t('No one in view');
  }
  return <div className="rv-drone">
    <button className="icon-btn" title={t('Previous drone (Up)')} aria-label={t('Previous drone')} onClick={() => v.stepDrone(-1)}><Icon name="left" size={16} /></button>
    <div className="rv-drone-who">
      <div className="seg" role="group" aria-label={t('Drone camera')}>
        <button aria-pressed={ui.droneMode === 'over'} title={t('Just behind and above the drone: drag to swing around it, wheel for distance (C switches)')} onClick={() => v.setDroneMode('over')}>{t('Over the drone')}</button>
        <button aria-pressed={ui.droneMode === 'pov'} title={t("Through the drone's own camera: drag to look around (C switches)")} onClick={() => v.setDroneMode('pov')}>{t("Drone's view")}</button>
      </div>
      <div>{name}</div>
      {when && <div className="muted small">{when}</div>}
      {sees && <div className="small" title={t('Players with nothing of the level between them and the drone\'s camera. Holes blown in walls and floors are not counted')}>{sees}</div>}
    </div>
    <button className="icon-btn" title={t('Next drone (Down)')} aria-label={t('Next drone')} onClick={() => v.stepDrone(1)}><Icon name="right" size={16} /></button>
    {ui.prep && <button className="ghost small" title={t('The moment the action phase starts: every prep drone where it was left')} onClick={() => viewer.seek(-0.05)}>{t('End of prep')}</button>}
  </div>;
}
