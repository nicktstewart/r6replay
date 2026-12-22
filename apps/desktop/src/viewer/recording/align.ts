// Finds where a round starts in the player's own recording. The replay's clock and the file's times agree to about a
// second (docs/VIEWER.md, "Your recording"); the player's own shots, heard in the recording, give the rest to 0.02 s.

/** Onsets per 10 ms: how much louder it got, over the whole sound and over its high part, each cut at 12 dB so that one
 * bang does not outweigh a burst. */
export function onsets(pcm: Float32Array, rate: number): [Float32Array, Float32Array] {
  const hop = Math.round(rate / 100), n = Math.floor(pcm.length / hop);
  const lo = new Float32Array(n), hi = new Float32Array(n);
  let was = 0;
  for (let i = 0, p = 0; i < n; i++) {
    let a = 0, b = 0;
    for (let k = 0; k < hop; k++, p++) { const x = pcm[p], d = x - was; was = x; a += x * x; b += d * d; }
    lo[i] = 10 * Math.log10(a / hop + 1e-9); hi[i] = 10 * Math.log10(b / hop + 1e-10);
  }
  const rise = (m: Float32Array) => m.map((x, i) => (i < 2 ? 0 : Math.max(0, Math.min(12, x - Math.max(m[i - 1], m[i - 2])))));
  return [rise(lo), rise(hi)];
}

export type Fit = {
  /** video time = round time + offset */
  offset: number;
  /** how far it stands out from the other places tried, in standard deviations, and the best of those */
  z: number; next: number; shots: number;
};

/** The offset within `window` seconds of `guess` at which the shots (round times) fall on onsets of the sound, which
 * starts at `at` seconds of the video. Null when too few shots fall inside it. */
export function fit(on: [Float32Array, Float32Array], at: number, shots: number[], guess: number, window: number): Fit | null {
  const n = on[0].length, K = Math.round(window * 100), m = 2 * K + 1;
  const base = Math.round((guess - at) * 100) - K, ev = shots.map((t) => Math.round(t * 100)).sort((a, b) => a - b);
  const total = new Float64Array(m);
  let used = 0;
  for (const f of on) {
    let mean = 0;
    for (let i = 0; i < n; i++) mean += f[i];
    mean /= n || 1;
    // three frames together: the replay's times and the sound's are each off by up to one
    const g = f.map((x, i) => (x + (f[i - 1] ?? mean) + (f[i + 1] ?? mean)) / 3 - mean), c = new Float64Array(m);
    for (let k = 0; k < m; k++) {
      let s = 0, inside = 0;
      for (const e of ev) { const j = e + base + k; if (j >= 0 && j < n) { s += g[j]; inside++; } }
      if (inside >= 5 && inside >= ev.length * 0.3) { c[k] = s / Math.sqrt(inside); if (k === K) used = inside; }
    }
    let av = 0, sq = 0;
    for (const x of c) { av += x; sq += x * x; }
    const sd = Math.sqrt(Math.max(1e-12, sq / m - (av / m) ** 2));
    for (let k = 0; k < m; k++) total[k] += (c[k] - av / m) / sd;
  }
  let best = 0;
  for (let k = 1; k < m; k++) if (total[k] > total[best]) best = k;
  let av = 0, sq = 0, next = 0;
  for (let k = 0; k < m; k++) { av += total[k]; sq += total[k] ** 2; }
  const sd = Math.sqrt(sq / m - (av / m) ** 2);
  if (!(sd > 1e-6)) return null;
  for (let k = 0; k < m; k++) if (Math.abs(k - best) > 12) next = Math.max(next, (total[k] - av / m) / sd);
  return { offset: at + (base + best) / 100, z: (total[best] - av / m) / sd, next, shots: used || ev.length };
}

/** Sure enough to use: the shots stand out, and no other place comes close. */
export const sure = (f: Fit | null, window: number): f is Fit => !!f && f.z >= (window > 20 ? 7 : 4.2) && f.z >= f.next * 1.2;
