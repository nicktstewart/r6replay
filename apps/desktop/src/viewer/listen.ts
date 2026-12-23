// "Listen": plays the round from the followed player's ears. The replay says when and where each step, shot, explosion and
// breaking barricade was, not what it sounded like, so every sound here is made from filtered noise; none is the game's.
// Direction is the browser's head model (HRTF), loudness by distance follows the measured ranges in sounds.ts.
import { useSyncExternalStore } from 'react';
import { earOf, loudness, type Sound } from './sounds';
import { firstAfter } from './model';
import { viewer } from './session';
import { recordings } from './recording/recording';

const KEY = 'r6replay.viewer.listen', VOL = 'r6replay.viewer.listen.volume';
/** Faster than this, steps and shots run together. */
export const LISTEN_MAX = 2;

/** A short sound: noise through one or two filters, fading out. */
function make(ctx: BaseAudioContext, seconds: number, f: (t: number, noise: number) => number): AudioBuffer {
  const b = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate), d = b.getChannelData(0);
  // the same noise each time, so a sound does not change between openings
  let s = 1234567;
  for (let i = 0; i < d.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; d[i] = f(i / ctx.sampleRate, s / 0x3fffffff - 1); }
  let top = 0;
  for (const x of d) top = Math.max(top, Math.abs(x));
  for (let i = 0; i < d.length; i++) d[i] *= 0.9 / (top || 1);
  return b;
}
const lowpass = (hz: number, rate: number) => { let y = 0; const k = 1 - Math.exp((-2 * Math.PI * hz) / rate); return (x: number) => (y += k * (x - y)); };

class Listen {
  on = (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })();
  volume = (() => { try { const v = Number(localStorage.getItem(VOL) ?? 0.7); return v >= 0 && v <= 1 ? v : 0.7; } catch { return 0.7; } })();
  /** The sound output, made the first time it is needed. */
  private audio: { ctx: AudioContext; out: GainNode; bank: Record<string, AudioBuffer> } | null = null;
  private last = NaN;
  private live = 0;
  private subs = new Set<() => void>();
  version = 0;
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  private emit() { this.version++; this.subs.forEach((f) => f()); }

  set(on: boolean) {
    this.on = on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ }
    if (on) {
      this.start();
      if (!viewer.follow && viewer.S) viewer.setFollow(viewer.recorder ?? viewer.S.players[0]?.name ?? null);
      if (viewer.speed > LISTEN_MAX) viewer.setSpeed(1);
    }
    this.emit();
  }
  setVolume(v: number) {
    this.volume = v;
    if (this.audio) this.audio.out.gain.value = v;
    try { localStorage.setItem(VOL, String(v)); } catch { /* private mode */ }
    this.emit();
  }

  private start() {
    if (this.audio) { void this.audio.ctx.resume(); return this.audio; }
    const ctx = new AudioContext({ latencyHint: 'interactive' }), r = ctx.sampleRate;
    // a burst next to the ear must not clip
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -14; limit.ratio.value = 8; limit.attack.value = 0.002; limit.release.value = 0.12;
    const out = ctx.createGain();
    out.gain.value = this.volume;
    out.connect(limit).connect(ctx.destination);
    // the head model loads on first use: ask for it now, so the first sound already has a direction
    new PannerNode(ctx, { panningModel: 'HRTF' }).connect(ctx.destination);
    const step = (hz: number, body: number, len: number) => { const a = lowpass(hz, r), b = lowpass(110, r); return make(ctx, len, (t, n) => (a(n) * (1 - body) + b(n) * 4 * body) * Math.exp(-t * (5 / len)) * Math.min(1, t * 700)); };
    const bank = {
      soft: step(420, 0.6, 0.11), hard: step(1500, 0.4, 0.1), wood: step(800, 0.65, 0.13), metal: step(3200, 0.25, 0.16),
      gun: (() => { const a = lowpass(5200, r), b = lowpass(190, r); return make(ctx, 0.34, (t, n) => a(n) * Math.exp(-t * 34) + b(n) * 3.2 * Math.exp(-t * 15)); })(),
      blast: (() => { const a = lowpass(900, r), b = lowpass(80, r); return make(ctx, 1.4, (t, n) => a(n) * Math.exp(-t * 6) + b(n) * 7 * Math.exp(-t * 3)); })(),
      break: (() => { const a = lowpass(2600, r); return make(ctx, 0.45, (t, n) => a(n) * [0, 0.05, 0.11, 0.2, 0.26].reduce((s, x) => s + (t >= x ? Math.exp(-(t - x) * 55) : 0), 0)); })(),
    };
    return this.audio = { ctx, out, bank };
  }

  /** Called on every change of the viewer: plays what happened since the last one. */
  frame = () => {
    const S = viewer.S, t = viewer.t, from = this.last;
    this.last = t;
    // the player's own recording has the real sound
    if (!this.on || !S || !viewer.playing || viewer.speed > LISTEN_MAX || (recordings.shown && recordings.rec && recordings.volume > 0)) return;
    if (!(t > from && t - from < 0.5)) return; // a jump, not playback
    const audio = this.start();
    const ear = earOf(S, viewer.follow, t);
    if (!ear) return;
    for (let i = firstAfter(S.sounds, from + 1e-6); i < S.sounds.length && S.sounds[i].t <= t; i++) {
      const q = S.sounds[i], l = loudness(ear, q);
      if (l && this.live < 28) this.play(audio, q, l, ear, q.player === viewer.follow && !ear.away);
    }
  };

  private play({ ctx, out, bank }: { ctx: AudioContext; out: GainNode; bank: Record<string, AudioBuffer> }, q: Sound, l: { near: number; dist: number; other: boolean }, ear: { x: number; y: number; z: number; yaw: number }, own: boolean) {
    const s = ctx.createBufferSource(), g = ctx.createGain();
    const step = q.kind === 'sprint' || q.kind === 'walk';
    s.buffer = bank[!step ? q.kind : /metal/u.test(q.surface) ? 'metal' : /wood/u.test(q.surface) ? 'wood' : /carpet|grass|dirt|gravel|sand|snow/u.test(q.surface) ? 'soft' : 'hard'];
    // guns differ a little by name, and no two steps are quite the same
    let h = 0;
    for (const c of q.weapon) h = (h * 31 + c.charCodeAt(0)) % 997;
    s.playbackRate.value = q.kind === 'gun' ? 0.85 + (h / 997) * 0.35 : step ? 0.94 + ((q.t * 7.3) % 1) * 0.12 : 1;
    // gunfire fell 15 dB from 7 to 37 m; steps fade to nothing at their reach
    const loud = q.kind === 'gun' ? 0.75 / (1 + l.dist / 6) : q.kind === 'blast' ? 1.1 / (1 + l.dist / 9) : q.kind === 'break' ? 0.5 * l.near : (q.kind === 'sprint' ? 0.34 : 0.16) * l.near ** 1.3;
    g.gain.value = 1.5 * loud * (own ? (step ? 0.45 : 0.6) : 1) * (l.other ? 0.6 : 1);
    let node: AudioNode = s.connect(g);
    if (l.other) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; node = node.connect(f); }
    if (!own) {
      const dx = q.pos.x - ear.x, dy = q.pos.y - ear.y, a = (ear.yaw * Math.PI) / 180;
      const ahead = dx * Math.cos(a) + dy * Math.sin(a), right = dx * Math.sin(a) - dy * Math.cos(a);
      const p = new PannerNode(ctx, { panningModel: 'HRTF', rolloffFactor: 0, positionX: right, positionY: q.pos.z - ear.z, positionZ: -ahead });
      node = node.connect(p);
    }
    node.connect(out);
    this.live++;
    s.onended = () => { this.live--; node.disconnect(); };
    s.start();
  }
}

export const listen = new Listen();
viewer.subscribe(listen.frame);
export function useListen(): Listen {
  useSyncExternalStore(listen.subscribe, () => listen.version);
  return listen;
}
