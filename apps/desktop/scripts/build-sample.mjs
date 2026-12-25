// Makes the sample match (src/store/sample.ts) from one match of a full pack (build-tier1-pack.mjs --full):
//   node scripts/build-sample.mjs --pack <folder of the pack> --player "<name in the match>" [--match <key>]
// Writes public/sample: index.bin (the match with its facts) and R01.bin… (its rounds), all gzip under a name no web
// server unpacks by itself. Account IDs become made-up ones, parts no screen reads are left out, and positions keep
// millimetres, which halves the size. The files stay out of Git (AGENTS.md); docs/HOSTING.md says how they are published.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const opt = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const pack = opt('--pack'), player = opt('--player');
if (!pack || !player) throw new Error('usage: build-sample.mjs --pack <folder> --player <name> [--match <key>]');
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/sample');
const read = (p) => JSON.parse(gunzipSync(readFileSync(p)).toString('utf8'));
const DROP = new Set(['destructionHits', 'surfaceEffects', 'gmSettings', 'additionalTags', 'playlistCategory', 'rappels', 'recordingPlayerID']);

const { matches } = read(join(pack, 'index.json.gz')), key = opt('--match');
const m = key ? matches.find((x) => x.key === key) : matches[0];
if (!m) throw new Error('no such match in the pack');
const ids = new Map();
for (const r of m.rounds) for (const p of r.facts.players) if (p.p && !ids.has(p.p)) ids.set(p.p, `sample-${ids.size + 1}`);
const me = m.rounds.flatMap((r) => r.facts.players).find((p) => p.u === player);
if (!me) throw new Error(`no ${player} in ${m.title}: ${[...new Set(m.rounds.flatMap((r) => r.facts.players.map((p) => p.u)))].join(', ')}`);
// the players first, then any other ID in the files: the observer who recorded it, the match
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const swap = (text) => text.replace(UUID, (id) => { if (!ids.has(id)) ids.set(id, `sample-${ids.size + 1}`); return ids.get(id); });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
let size = 0;
const put = (name, value) => {
  if (value.search(UUID) >= 0) throw new Error(`${name} still holds an account ID`);
  writeFileSync(join(out, name), gzipSync(value, { level: 9 })); size += statSync(join(out, name)).size;
};
const rounds = m.rounds.map((r) => {
  const name = `R${String(r.n).padStart(2, '0')}.bin`;
  const json = JSON.stringify(read(join(pack, m.key, `${name.slice(0, 3)}.json.gz`)), (k, v) => (DROP.has(k) ? undefined : typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v));
  put(name, swap(json));
  return { n: r.n, file: `sample/${name}`, rec: null, parser: r.parser, facts: { ...r.facts, rec: me.p, recName: me.u } };
});
const index = swap(JSON.stringify({ ...m, key: 'sample', matchID: 'sample', rec: me.p, recName: me.u, folders: [], tags: [], added: 0, over: true, rounds }));
put('index.bin', index);
console.log(`${m.title}, ${m.map}, ${rounds.length} rounds, from the side of ${me.u}: ${(size / 1e6).toFixed(1)} MB -> ${out}`);
