// Puts the sample match (docs/HOSTING.md) where the app looks for it. Runs before dev and build:
//   node scripts/copy-sample.mjs [--out <folder>]   (the web app passes its own public folder)
// One made here (scripts/build-sample.mjs) comes first, else the published one is downloaded. Without either the build
// goes on: the app then shows no sample button.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const FROM = 'https://github.com/nicktstewart/r6replay/releases/download/sample-match/';
const here = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sample');
const i = process.argv.indexOf('--out'), out = i > 0 ? resolve(process.argv[i + 1]) : here;

if (!existsSync(resolve(here, 'index.bin'))) {
  const get = async (name) => {
    const res = await fetch(FROM + name, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  };
  try {
    const index = await get('index.bin');
    const names = JSON.parse(gunzipSync(index).toString('utf8')).rounds.map((r) => r.file.replace('sample/', ''));
    if (names.some((n) => !/^R\d\d\.bin$/.test(n))) throw new Error('unexpected file names');
    const rounds = await Promise.all(names.map(get));
    mkdirSync(here, { recursive: true });
    names.forEach((n, k) => writeFileSync(resolve(here, n), rounds[k]));
    writeFileSync(resolve(here, 'index.bin'), index); // last: with it the sample counts as complete
    console.log(`sample match ${FROM} -> ${here}`);
  } catch (e) { console.warn(`copy-sample: no sample match in this build (${e.message})`); }
}
if (out !== here) {
  rmSync(out, { recursive: true, force: true });
  if (existsSync(resolve(here, 'index.bin'))) {
    mkdirSync(out, { recursive: true });
    for (const n of readdirSync(here)) copyFileSync(resolve(here, n), resolve(out, n));
  }
}
