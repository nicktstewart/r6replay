// Reads the sound of a screen recording without a video library: finds the AAC track in an MP4 or MOV, fetches only the
// frames asked for, and has the browser decode them. Recordings run to gigabytes; a round's sound is a few megabytes.

/** A video on this computer. `read` fetches byte ranges [offset, length] and returns them joined. */
export type Bytes = { size: number; read: (ranges: [number, number][]) => Promise<Uint8Array> };

export type AudioTrack = {
  /** seconds the file plays */
  duration: number;
  rate: number; channels: number;
  /** AAC object type (2: LC) and sample-rate index, for the frames' headers */
  type: number; rateIndex: number;
  /** each frame's place in the file, and seconds a frame lasts */
  offsets: Float64Array; sizes: Uint32Array; frame: number;
  /** when frame 0 plays (negative: the encoder's lead-in, which players skip) */
  start: number;
};

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
type Box = { type: string; at: number; end: number };

function boxes(d: DataView, from: number, to: number): Box[] {
  const out: Box[] = [];
  for (let p = from; p + 8 <= to;) {
    let size = d.getUint32(p), head = 8;
    const type = String.fromCharCode(d.getUint8(p + 4), d.getUint8(p + 5), d.getUint8(p + 6), d.getUint8(p + 7));
    if (size === 1 && p + 16 <= to) { size = Number(d.getBigUint64(p + 8)); head = 16; } else if (size === 0) size = to - p;
    if (size < head) break;
    out.push({ type, at: p + head, end: Math.min(to, p + size) });
    p += size;
  }
  return out;
}

/** The file's index (its `moov` box), or null when it is not an MP4 or was never finished. */
async function moov(f: Bytes): Promise<DataView | null> {
  for (let p = 0, n = 0; p + 8 <= f.size && n < 4096; n++) {
    const h = await f.read([[p, Math.min(16, f.size - p)]]), d = new DataView(h.buffer, h.byteOffset, h.byteLength);
    if (h.byteLength < 8) return null;
    let size = d.getUint32(0);
    const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
    if (n === 0 && !['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip'].includes(type)) return null;
    if (size === 1 && h.byteLength >= 16) size = Number(d.getBigUint64(8)); else if (size === 0) size = f.size - p;
    if (size < 8) return null;
    if (type === 'moov') {
      if (size > 256e6) return null;
      const b = await f.read([[p, size]]);
      return new DataView(b.buffer, b.byteOffset, b.byteLength);
    }
    p += size;
  }
  return null;
}

/** An AAC track's AudioSpecificConfig inside an `esds` box: object type, sample-rate index and channels. */
function esds(d: DataView, at: number, end: number): { type: number; rateIndex: number; channels: number } | null {
  let p = at + 4;
  const len = () => { let n = 0; for (let i = 0; i < 4 && p < end; i++) { const b = d.getUint8(p++); n = (n << 7) | (b & 127); if (!(b & 128)) break; } return n; };
  while (p + 2 < end) {
    const tag = d.getUint8(p++), n = len();
    if (tag === 3) p += 3; // the stream's id and flags, then its parts
    else if (tag === 4) p += 13;
    else if (tag === 5) {
      if (n < 2 || p + 2 > end) return null;
      const v = d.getUint16(p), type = v >> 11;
      return type > 0 && type < 5 ? { type, rateIndex: (v >> 7) & 15, channels: (v >> 3) & 15 } : null;
    } else p += n;
  }
  return null;
}

/** The first AAC track of a finished MP4 or MOV. `duration` comes back even when there is no such track. */
export async function readTrack(f: Bytes): Promise<{ duration: number; audio: AudioTrack | null } | null> {
  const d = await moov(f);
  if (!d) return null;
  const top = boxes(d, 8 + (d.getUint32(0) === 1 ? 8 : 0), d.byteLength);
  const find = (list: Box[], type: string) => list.find((b) => b.type === type);
  const inside = (b: Box | undefined) => (b ? boxes(d, b.at, b.end) : []);
  /** version-1 boxes hold 64-bit times */
  const times = (b: Box | undefined, short: number, long: number) => !b ? null : d.getUint8(b.at) === 1
    ? { scale: d.getUint32(b.at + long), length: Number(d.getBigUint64(b.at + long + 4)) } : { scale: d.getUint32(b.at + short), length: d.getUint32(b.at + short + 4) };
  const movie = times(find(top, 'mvhd'), 12, 20);
  const duration = movie?.scale ? movie.length / movie.scale : 0;
  for (const trak of top.filter((b) => b.type === 'trak')) {
    const tr = inside(trak), mdia = inside(find(tr, 'mdia')), hdlr = find(mdia, 'hdlr');
    if (!hdlr || d.getUint32(hdlr.at + 8) !== 0x736f756e /* soun */) continue;
    const stbl = inside(find(inside(find(mdia, 'minf')), 'stbl')), md = times(find(mdia, 'mdhd'), 12, 20);
    const stsd = find(stbl, 'stsd'), stsz = find(stbl, 'stsz'), stsc = find(stbl, 'stsc'), stts = find(stbl, 'stts'), stco = find(stbl, 'stco') ?? find(stbl, 'co64');
    if (!md?.scale || !stsd || !stsz || !stsc || !stco || !stts) continue;
    const entry = boxes(d, stsd.at + 8, stsd.end)[0];
    if (entry?.type !== 'mp4a') continue;
    // QuickTime sound descriptions of version 1 and 2 are longer
    const ver = d.getUint16(entry.at + 8), kids = boxes(d, entry.at + 28 + (ver === 1 ? 16 : ver === 2 ? 36 : 0), entry.end);
    const es = find(kids, 'esds') ?? find(inside(find(kids, 'wave')), 'esds'), cfg = es && esds(d, es.at, es.end);
    if (!cfg || cfg.rateIndex >= RATES.length || !cfg.channels) continue;
    const one = d.getUint32(stsz.at + 4), n = d.getUint32(stsz.at + 8);
    if (!n || !d.getUint32(stts.at + 4)) continue;
    const sizes = new Uint32Array(n), offsets = new Float64Array(n);
    for (let i = 0; i < n; i++) sizes[i] = one || d.getUint32(stsz.at + 12 + i * 4);
    const wide = stco.type === 'co64', chunks = d.getUint32(stco.at + 4), runs = d.getUint32(stsc.at + 4);
    let s = 0;
    for (let r = 0; r < runs && s < n; r++) {
      const at = stsc.at + 8 + r * 12, first = d.getUint32(at) - 1, per = d.getUint32(at + 4), last = r + 1 < runs ? d.getUint32(at + 12) - 1 : chunks;
      for (let c = first; c < last && s < n; c++) {
        let o = wide ? Number(d.getBigUint64(stco.at + 8 + c * 8)) : d.getUint32(stco.at + 8 + c * 4);
        for (let k = 0; k < per && s < n; k++) { offsets[s] = o; o += sizes[s++]; }
      }
    }
    // an edit list says how much of the encoder's lead-in to skip, and any silence before the sound starts
    let start = 0;
    const elst = find(inside(find(tr, 'edts')), 'elst');
    if (elst && movie?.scale) {
      const v1 = d.getUint8(elst.at) === 1, step = v1 ? 20 : 12;
      for (let i = 0, wait = 0; i < d.getUint32(elst.at + 4); i++) {
        const q = elst.at + 8 + i * step, len = v1 ? Number(d.getBigUint64(q)) : d.getUint32(q), from = v1 ? Number(d.getBigInt64(q + 8)) : d.getInt32(q + 4);
        if (from < 0) { wait += len / movie.scale; continue; }
        start = wait - from / md.scale;
        break;
      }
    }
    return { duration: duration || md.length / md.scale, audio: { duration: duration || md.length / md.scale, rate: RATES[cfg.rateIndex], channels: cfg.channels, type: cfg.type, rateIndex: cfg.rateIndex, offsets, sizes, frame: d.getUint32(stts.at + 12) / md.scale, start } };
  }
  return { duration, audio: null };
}

/** The sound between two moments of the video, one channel, with the time of its first sample. */
export async function decode(f: Bytes, a: AudioTrack, from: number, to: number): Promise<{ at: number; rate: number; pcm: Float32Array } | null> {
  const i0 = Math.max(0, Math.floor((from - a.start) / a.frame)), i1 = Math.min(a.sizes.length, Math.ceil((to - a.start) / a.frame));
  if (i1 - i0 < 8) return null;
  // frames lie between the picture's: join the ones that touch
  const ranges: [number, number][] = [];
  for (let i = i0; i < i1; i++) {
    const l = ranges[ranges.length - 1];
    if (l && l[0] + l[1] === a.offsets[i]) l[1] += a.sizes[i]; else ranges.push([a.offsets[i], a.sizes[i]]);
  }
  const raw = await f.read(ranges);
  let total = 0;
  for (let i = i0; i < i1; i++) total += a.sizes[i] + 7;
  // each frame gets the ADTS header a bare AAC stream needs
  const out = new Uint8Array(total);
  for (let i = i0, p = 0, q = 0; i < i1; i++) {
    const n = a.sizes[i] + 7;
    out[p] = 0xff; out[p + 1] = 0xf1;
    out[p + 2] = ((a.type - 1) << 6) | (a.rateIndex << 2) | (a.channels >> 2);
    out[p + 3] = ((a.channels & 3) << 6) | (n >> 11); out[p + 4] = (n >> 3) & 255; out[p + 5] = ((n & 7) << 5) | 31; out[p + 6] = 0xfc;
    out.set(raw.subarray(q, q + a.sizes[i]), p + 7);
    p += n; q += a.sizes[i];
  }
  const buf = await new OfflineAudioContext(1, 1, a.rate).decodeAudioData(out.buffer);
  const pcm = new Float32Array(buf.length);
  for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) { const x = buf.getChannelData(c); for (let i = 0; i < pcm.length; i++) pcm[i] += x[i] / 2; }
  return { at: a.start + i0 * a.frame, rate: buf.sampleRate, pcm };
}
