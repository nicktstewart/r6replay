// The player's own recording of the round on show: which video covers it, and where in the video the round starts.
// Everything is read on this computer.
import { useSyncExternalStore } from 'react';
import type { RoundState } from '../model';
import { recorderName } from '../model';
import { Machine } from '../../machine';
import { RECORDING, type RecordingState } from '../../states';
import { viewer } from '../session';
import { fit, onsets, sure } from './align';
import { addFile, addPath, videos, type Video } from './files';
import { decode, readTrack, type AudioTrack } from './mp4';

export type Recording = {
  video: Video; url: string;
  /** video time = round time + offset */
  offset: number;
  /** what set the offset: the player's own shots, the file's and replay's clocks alone, or the user */
  by: 'shots' | 'clock' | 'hand';
  /** seconds it plays; 0 when the file does not say */
  duration: number;
};

const OPEN_KEY = 'r6replay.video.open', OFFSET_KEY = 'r6replay.video.offsets', VOLUME_KEY = 'r6replay.video.volume';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

/** Offsets already found, by video and round, so that a match opens at once the next time. */
const known: Record<string, [number, Recording['by']]> = (() => { try { return JSON.parse(get(OFFSET_KEY) ?? '{}'); } catch { return {}; } })();
function remember(k: string, offset: number, by: Recording['by']) {
  known[k] = [Math.round(offset * 1000) / 1000, by];
  const keys = Object.keys(known);
  for (const x of keys.slice(0, Math.max(0, keys.length - 3000))) delete known[x];
  put(OFFSET_KEY, JSON.stringify(known));
}

const tracks = new Map<string, Promise<{ duration: number; audio: AudioTrack | null } | null>>();
const trackOf = (v: Video) => { let p = tracks.get(v.id); if (!p) tracks.set(v.id, p = readTrack(v).catch(() => null)); return p; };

/** The wall clock when the round's action phase began (ms), from the replay's header: it is written when the recording
 * starts, at the first moment of prep, in the computer's own time though it ends in Z. */
function startedAt(S: RoundState): number | null {
  const at = Date.parse(String(S.round.timestamp ?? '').replace(/Z$/u, ''));
  return Number.isFinite(at) ? at + Math.max(0, -S.tMin) * 1000 : null;
}
const roundKey = (S: RoundState) => `${S.round.matchID}|${S.round.roundNumber}|${S.round.recordingProfileID}`;
/** Seconds the clocks can be apart (up to 1.6 in the recordings measured). */
const CLOCK = 5;

class Recordings {
  private readonly m = new Machine<RecordingState>('recording', RECORDING, { kind: 'none', note: '' });
  get state() { return this.m.state; }
  /** The video on screen: this round's, or the one before's while this round's is looked for. */
  get rec(): Recording | null { return this.m.state.kind === 'none' ? null : this.m.state.rec; }
  shown = get(OPEN_KEY) === '1'; // closed until the user opens it
  volume = (() => { const v = Number(get(VOLUME_KEY) ?? 0.7); return v >= 0 && v <= 1 ? v : 0.7; })();
  private subs = new Set<() => void>();
  version = 0;
  private S: RoundState | null = null;
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  private emit() { this.version++; this.subs.forEach((f) => f()); }
  private to(s: RecordingState) { this.m.to(s); this.emit(); }
  private none(note = '') { this.to({ kind: 'none', note }); }

  /** Looks for the video of the round now on show. `only`: one the user just chose, wherever its clock says it belongs. */
  async look(S: RoundState | null, only?: Video) {
    if (S === this.S && !only) return;
    this.S = S;
    if (!S) return this.none();
    const began = startedAt(S), key = roundKey(S);
    // the next round of a match is usually in the same video: keep it on screen while its place is worked out
    this.to({ kind: 'looking', rec: this.rec });
    const mine = this.state, stale = () => this.state !== mine; // a later look has a state of its own
    const list = only ? [only] : await videos().catch(() => []);
    if (stale()) return;
    let best: { v: Video; duration: number; audio: AudioTrack | null; guess: number; cover: number } | null = null;
    for (const v of list) {
      const saved = known[`${v.id}|${key}`];
      // written before the round began, or a day after it: not worth opening
      if (!only && !saved && (began === null || v.modified < began - 6e4 || v.modified > began + 864e5)) continue;
      const tr = await trackOf(v);
      if (stale()) return;
      const duration = tr?.duration ?? 0;
      // without a length (MKV, or a file cut off) the video itself has to say it
      const long = duration || (await lengthOf(v).catch(() => 0));
      if (stale()) return;
      const guess = saved ? saved[0] : began === null ? NaN : (began - (v.modified - long * 1000)) / 1000;
      const cover = Math.min(long, S.tMax + guess) - Math.max(0, S.tMin + guess);
      if (only || saved || cover > 5) if (!best || cover > best.cover) best = { v, duration: long, audio: tr?.audio ?? null, guess, cover };
    }
    if (!best) return this.none();
    const { v, duration, audio } = best, saved = known[`${v.id}|${key}`];
    let offset = best.guess, by: Recording['by'] = 'clock';
    if (saved) [offset, by] = saved;
    else {
      const found = audio ? await this.listen(S, v, audio, best.guess, best.cover > 5).catch(() => null) : null;
      if (stale()) return;
      if (found !== null) { offset = found; by = 'shots'; }
      else if (!(best.cover > 5)) return this.none('That video does not seem to have this round in it.');
      remember(`${v.id}|${key}`, offset, by);
    }
    const url = await v.url().catch(() => '');
    if (stale()) return;
    if (!url) return this.none('The video could not be opened.');
    this.to({ kind: 'ready', rec: { video: v, url, offset, by, duration } });
  }

  /** The offset from the player's own shots, or null when they do not settle it. */
  private async listen(S: RoundState, v: Video, a: AudioTrack, guess: number, trusted: boolean): Promise<number | null> {
    const me = recorderName(S), shots = me ? S.shots.filter((q) => q.player === me).map((q) => q.t) : [];
    if (shots.length < 5) return null;
    // the clocks place the round within seconds; a video that was copied, cut or edited can have it anywhere
    const w = trusted ? CLOCK : Math.max(60, a.duration), g = trusted ? guess : a.duration / 2;
    const from = trusted ? Math.max(0, g + shots[0] - w - 1) : 0, to = trusted ? g + shots[shots.length - 1] + w + 1 : a.duration;
    const on = await this.hear(v, a, from, to);
    if (!on) return null;
    const f = fit(on.on, on.at, shots, g, w);
    return f && (trusted ? f.z >= 3.8 : sure(f, w)) ? f.offset : null;
  }

  /** The onsets between two moments of a video, decoded a few minutes at a time: an hour of sound does not fit in memory. */
  private async hear(v: Video, a: AudioTrack, from: number, to: number) {
    const parts: [Float32Array, Float32Array][] = [];
    let at = NaN;
    for (let t = from; t < Math.min(to, a.duration); t += 240) {
      const pcm = await decode(v, a, t, Math.min(to, t + 240));
      if (!pcm) break;
      if (Number.isNaN(at)) at = pcm.at;
      const on = onsets(pcm.pcm, pcm.rate), skip = Math.round((at - pcm.at) * 100) + parts.reduce((n, x) => n + x[0].length, 0);
      parts.push(skip > 0 ? [on[0].subarray(skip), on[1].subarray(skip)] : on);
    }
    const join = (k: 0 | 1) => { const out = new Float32Array(parts.reduce((n, x) => n + x[k].length, 0)); let p = 0; for (const x of parts) { out.set(x[k], p); p += x[k].length; } return out; };
    return parts.length ? { at, on: [join(0), join(1)] as [Float32Array, Float32Array] } : null;
  }

  async choose(f: File | string) {
    try { await this.look(viewer.S, typeof f === 'string' ? await addPath(f) : addFile(f)); this.show(true); }
    catch { this.none('The video could not be opened.'); }
  }
  /** Looks again, after the recordings folder changed. */
  again() { this.S = null; return this.look(viewer.S); }
  nudge(d: number) {
    if (this.state.kind !== 'ready' || !this.S) return;
    const { rec } = this.state;
    const offset = rec.offset + d;
    remember(`${rec.video.id}|${roundKey(this.S)}`, offset, 'hand');
    this.to({ kind: 'ready', rec: { ...rec, offset, by: 'hand' } });
  }
  show(on: boolean) { this.shown = on; put(OPEN_KEY, on ? '1' : '0'); this.emit(); }
  setVolume(v: number) { this.volume = v; put(VOLUME_KEY, String(v)); this.emit(); }
}

/** How long a video plays, from the browser's own player. */
async function lengthOf(v: Video): Promise<number> {
  const el = document.createElement('video');
  el.preload = 'metadata';
  el.muted = true;
  try {
    el.src = await v.url();
    return await new Promise<number>((ok) => {
      const end = setTimeout(() => ok(0), 8000);
      el.onloadedmetadata = () => { clearTimeout(end); ok(Number.isFinite(el.duration) ? el.duration : 0); };
      el.onerror = () => { clearTimeout(end); ok(0); };
    });
  } finally { el.removeAttribute('src'); el.load(); }
}

export const recordings = new Recordings();
export function useRecording(): Recordings {
  useSyncExternalStore(recordings.subscribe, () => recordings.version);
  return recordings;
}
