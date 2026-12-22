// The player's own recording beside the map, kept in step with the round: it plays, pauses, jumps and changes speed with
// the viewer, and its sound is the game's real one.
import { useEffect, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { t } from '../i18n';
import { WEB } from '../platform';
import { Icon } from '../ui';
import { viewer } from './session';
import { folder, setFolder, VIDEO } from './recording/files';
import { recordings, useRecording } from './recording/recording';

/** Over this, the recording goes silent: fast speech and gunfire help nobody. */
const SOUND_MAX = 2;

/** How to add a video: the menu of the toolbar's button. */
export function VideoMenu({ done }: { done?: () => void }) {
  const r = useRecording(), file = useRef<HTMLInputElement>(null), [dir, setDir] = useState(folder);
  const { rec, status, note } = r.state;
  const pickFile = async () => {
    if (WEB) { file.current?.click(); return; }
    const p = await open({ multiple: false, filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'm4v', 'mkv', 'webm'] }] });
    if (typeof p === 'string') { void r.choose(p); done?.(); }
  };
  const pickFolder = async () => {
    const p = await open({ directory: true });
    if (typeof p !== 'string') return;
    setFolder(p); setDir(p); r.show(true); void r.again();
  };
  return <div className="rv-video-menu">
    <p>{t('Watch your own recording (OBS, ShadowPlay and the like) next to the map, in step with it. Your shots in its sound line it up.')}</p>
    {rec && <p className="small"><b>{rec.video.name}</b><br /><span className="muted">{t(HOW[rec.by])}</span></p>}
    {status === 'looking' && <p className="muted small">{t('Looking for this round in your videos…')}</p>}
    {note && <p className="warn small">{t(note)}</p>}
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
  const r = useRecording(), video = useRef<HTMLVideoElement>(null), [bad, setBad] = useState(false);
  const { rec, status } = r.state;
  useEffect(() => { setBad(false); }, [rec?.url]);

  // the viewer's clock leads: small drifts are caught up by playing a touch faster or slower, big ones by jumping
  useEffect(() => {
    if (!rec) return;
    const follow = () => {
      const v = video.current;
      if (!v || v.readyState < 1) return;
      const want = viewer.t + rec.offset, inside = want >= 0 && want <= (v.duration || Infinity) && r.state.status === 'ready';
      const playing = viewer.playing && inside;
      if (!playing) { if (!v.paused) v.pause(); }
      const off = want - v.currentTime;
      if (inside && !v.seeking && Math.abs(off) > (playing ? 0.12 * Math.max(1, viewer.speed) + 0.06 : 0.012)) v.currentTime = Math.max(0, want);
      if (playing) {
        const rate = Math.min(16, Math.max(0.1, viewer.speed * (Math.abs(off) > 0.025 && !v.seeking ? 1 + Math.max(-0.08, Math.min(0.08, off)) : 1)));
        if (Math.abs(v.playbackRate - rate) > 0.004) v.playbackRate = rate;
        if (v.paused) void v.play().catch(() => { /* the browser wants a click first */ });
      }
      v.volume = r.volume;
      v.muted = r.volume === 0 || viewer.speed > SOUND_MAX;
    };
    follow();
    const v = video.current, off = viewer.subscribe(follow);
    v?.addEventListener('loadedmetadata', follow); v?.addEventListener('seeked', follow);
    return () => { off(); v?.removeEventListener('loadedmetadata', follow); v?.removeEventListener('seeked', follow); };
  }, [rec, r, r.volume]);

  if (!rec) return null;
  const at = viewer.t + rec.offset;
  const cover = bad ? t('This video’s format cannot be played here. MP4 with H.264 works everywhere.')
    : status === 'looking' ? t('Looking for this round in your videos…')
    : at < 0 ? t('Your recording had not started yet.') : rec.duration && at > rec.duration ? t('Your recording had ended by now.') : '';
  return <section className="rv-video" aria-label={t('Your recording')}>
    <video ref={video} src={rec.url} preload="auto" playsInline onClick={() => viewer.togglePlay()} onError={() => setBad(true)} />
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
