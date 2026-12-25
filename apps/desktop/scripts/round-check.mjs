// Runs the app's check of r6-dissect's output (src/store/roundCheck.ts) over stored rounds, to see what a new parser or
// a change to the check does to real matches. Reads only; prints counts, never names.
//   node apps/desktop/scripts/round-check.mjs [folder of matches with R01.json.gz files]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';

if (isMainThread) {
  const dir = process.argv[2] ?? join(process.env.APPDATA ?? '', 'com.r6replay.desktop', 'matches', 'mine');
  const files = readdirSync(dir).filter((x) => statSync(join(dir, x)).isDirectory()).flatMap((m) => readdirSync(join(dir, m)).filter((x) => x.endsWith('.json.gz')).map((x) => join(dir, m, x)));
  const n = Math.max(1, Math.min(6, os.cpus().length - 2)), all = new Map();
  let left = n;
  for (let i = 0; i < n; i++) new Worker(new URL(import.meta.url), { workerData: files.filter((_, k) => k % n === i) }).on('message', (list) => {
    for (const x of list) all.set(x, (all.get(x) ?? 0) + 1);
    if (--left) return;
    console.log(`${files.length} rounds`);
    for (const [x, c] of [...all].sort((a, b) => b[1] - a[1])) console.log(`${String(c).padStart(6)}  ${x}`);
  });
} else {
  const { readRound } = await import('../src/store/roundCheck.ts');
  parentPort.postMessage(workerData.map((f) => {
    try { const { gaps } = readRound(gunzipSync(readFileSync(f)).toString('utf8')); return gaps.length ? `without ${gaps.join(', ')}` : 'complete'; }
    catch (e) { return `refused: ${e.message.replace(/\[\d+\]/g, '[…]')}`; }
  }));
}
