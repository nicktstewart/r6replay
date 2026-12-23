// The player's own recording beside the map, kept in step with the round: it plays, pauses, jumps and changes speed with
// the viewer, and its sound is the game's real one.
import { useEffect, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { t } from '../i18n';
import { WEB } from '../platform';
import { Icon } from '../ui';
import { viewer } from './session';
import { folder, pickFolder as askFolder, setFolder, VIDEO } from './recording/files';
import { recordings, useRecording } from './recording/recording';

/** Over this, the recording goes silent: fast speech and gunfire help nobody. */
const SOUND_MAX = 2;

/** How to add a video: the menu of the toolbar's button. */
export function VideoMenu({ done }: { done?: () => void }) {
  const r = useRecording(), file = useRef<HTMLInputElement>(null), [dir, setDir] = useState(folder);
  const { rec, state } = r;
  const pickFile = async () => {
    if (WEB) { file.current?.click(); return; }
    const p = await open({ multiple: false, filters: [{ name: t('Video'), extensions: ['mp4', 'mov', 'm4v', 'mkv', 'webm'] }] });
    if (typeof p === 'string') { void r.choose(p); done?.(); }
  };
  const pickFolder = async () => {
    const p = await askFolder();
    if (!p) return;
    setDir(p); r.show(true); void r.again();
  };
  return <div className="rv-video-menu">
    <p>{t('Watch your own recording (OBS, ShadowPlay and the like) next to the map, in step with it. Your shots in its sound line it up.')}</p>
    {rec && <p className="small"><b>{rec.video.name}</b><br /><span className="muted">{t(HOW[rec.by])}</span></p>}
    {state.kind === 'looking' && <p className="muted small">{t('Looking for this round in your videos…')}</p>}
    {state.kind === 'none' && state.note && <p className="warn small">{t(state.note)}</p>}
    <div className="actions">
      <button className={rec ? 'ghost' : 'primary'} onClick={() => void pickFile()}>{t('Choose a video…')}</button>
      {!WEB && <button className="ghost" onClick={() => void pickFolder()}>{t(dir ? 'Change folder…' : 'Choose your recordings folder…')}</button>}
    </div>
    {dir && !WEB && <p className="small"><code>{dir}</code> <button className="link" onClick={() => { setFolder(null); setDir(null); void r.again(); }}>{t('Forget')}</button></p>}
    <p className="muted small">{t(WEB ? 'The video is played by your browser. Nothing is uploaded.' : 'With a folder, every round you recorded finds its video by itself. Videos are only read, never copied or uploaded.')}</p>
    <input ref={file} type="file" accept="video/*,.mkv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f && VIDEO.test(f.name)) { void r.choose(f); done?.(); } e.target.value = ''; }} />
  </div>;
}
const HOW = {
  shots: 'Lined up by your shots.', hand: 'Lined up by you.',
  clock: 'Lined up by the clock only: it can be a second or two off. Use the arrows to move it.',
};

export function VideoPane() {
  const r = useRecording(), video = useRef<HTMLVideoElement>(null), [unplayable, setUnplayable] = useState(''); // the address of the video the browser cannot play
  const { rec } = r;

  // while it plays, the video's clock leads, so its sound never stutters; a jump of the viewer moves the video
  useEffect(() => {
    if (!rec) return;
    const el = () => video.current;
    const inside = (v: HTMLVideoElement) => { const w = viewer.t + rec.offset; return w >= 0 && w <= (v.duration || Infinity) && r.state.kind === 'ready'; };
    // after a jump or a start the picture still stands at `from`, until it moves
    let picture: { kind: 'running' } | { kind: 'starting'; from: number } = { kind: 'running' };
    const follow = () => {
      const v = el();
      if (!v || v.readyState < 1) return;
      const want = Math.max(0, viewer.t + rec.offset), ok = inside(v), playing = viewer.playing && ok;
      v.volume = r.volume;
      v.muted = r.volume === 0 || viewer.speed > SOUND_MAX;
      if (v.playbackRate !== viewer.speed) v.playbackRate = viewer.speed;
      if (ok && !v.seeking && Math.abs(want - v.currentTime) > (playing ? 0.25 * Math.max(1, viewer.speed) : 0.012)) { v.currentTime = want; picture = { kind: 'starting', from: want }; }
      if (playing && v.paused) { picture = { kind: 'starting', from: v.currentTime }; void v.play().catch(() => { /* the browser wants a click first */ }); }
      else if (!playing && !v.paused) v.pause();
    };
    const lead = () => {
      const v = el();
      if (!v || v.error || !inside(v)) return null;
      follow();
      // pressed play or jumped: the round waits until the picture moves
      if (v.seeking || v.readyState < 3 || (picture.kind === 'starting' && v.currentTime === picture.from)) return 'wait' as const;
      picture = { kind: 'running' };
      return v.currentTime - rec.offset;
    };
    viewer.lead = lead;
    follow();
    const v = el(), off = viewer.subscribe(follow);
    v?.addEventListener('loadedmetadata', follow); v?.addEventListener('seeked', follow);
    return () => { off(); if (viewer.lead === lead) viewer.lead = null; v?.removeEventListener('loadedmetadata', follow); v?.removeEventListener('seeked', follow); };
  }, [rec, r, r.volume]);
  // a video starts at the speed people talk and shoot; the speed chosen for the map alone is kept for next time
  useEffect(() => { if (rec && viewer.speed > SOUND_MAX) viewer.setSpeed(1, true); }, [rec?.url]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!rec) return null;
  const at = viewer.t + rec.offset;
  const cover = unplayable === rec.url ? t('This video’s format cannot be played here. MP4 with H.264 works everywhere.')
    : r.state.kind === 'looking' ? t('Looking for this round in your videos…')
    : at < 0 ? t('Your recording had not started yet.') : rec.duration && at > rec.duration ? t('Your recording had ended by now.') : '';
  return <section className="rv-video" aria-label={t('Your recording')}>
    <video ref={video} src={rec.url} preload="auto" playsInline onClick={() => viewer.togglePlay()} onError={() => setUnplayable(rec.url)} />
    {cover && <div className="rv-video-cover"><span>{cover}</span></div>}
    <div className="rv-video-bar">
      <span className="rv-video-name" title={`${rec.video.name}. ${t(HOW[rec.by])}`}>{rec.by === 'clock' ? t('May be a second off') : rec.video.name}</span>
      <div className="seg" role="group" aria-label={t('Move the video against the round')}>
        <button title={t('The video is ahead of the round: 0.1 s back (Shift: 1 s)')} aria-label={t('Video back')} onClick={(e) => r.nudge(e.shiftKey ? -1 : -0.1)}><Icon name="left" size={14} /></button>
        <button title={t('The video is behind the round: 0.1 s on (Shift: 1 s)')} aria-label={t('Video on')} onClick={(e) => r.nudge(e.shiftKey ? 1 : 0.1)}><Icon name="right" size={14} /></button>
      </div>
      <label className="rv-vol" title={viewer.speed > SOUND_MAX ? t('Silent above 2× speed') : t('Volume')}><Icon name={r.volume && viewer.speed <= SOUND_MAX ? 'sound' : 'mute'} size={16} />
        <input type="range" min={0} max={1} step={0.05} value={r.volume} aria-label={t('Volume')} onChange={(e) => r.setVolume(Number(e.target.value))} /></label>
      <button className="icon-btn" title={t('Hide the video')} aria-label={t('Hide the video')} onClick={() => recordings.show(false)}><Icon name="x" size={16} /></button>
    </div>
  </section>;
}
