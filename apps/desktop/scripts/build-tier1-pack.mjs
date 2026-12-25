// Builds the Tier 1 pack: a folder of pro match replays (--esports <folder>, one subfolder per match), parsed with
// r6-dissect and turned into the app's Tier 1 space (the same index
// format the app writes for the user's own matches, src/store/library.ts). By default only the facts go in: they
// feed the pro comparison and pro analytics and fit in a few MB. With --full the round exports go in too (about
// 1.4 MB per round, several GB in all), so every pro round opens in the viewer from the store; without it a pro
// round opens from its .rec when that is on this computer.
//
//   npm --prefix apps/desktop run tier1-pack -- --esports <folder>   into the app's data folder
//   npm --prefix apps/desktop run tier1-pack -- --full --limit 20 --out <folder>
//
// Line of sight and space (r6-sight, apps/desktop/sight) are added from the 3D levels the app built from this
// computer's own Siege install (<data dir>/levels, or --levels): only the numbers go into the pack, never a level.
// --sight-every N does it for every Nth round only (a pro baseline needs a sample, not every round); 0 turns it off.
//
// Runs at most 3 parsers at below-normal priority. Rerunning resumes: rounds already in the
// pack with this parser and facts version are kept. The parser is r6-dissect next to this repository (R6_DISSECT_DIR,
// else <projects>/r6-dissect-full), built here into a private executable.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(app, '../..');
const projects = resolve(repo, '..');
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const full = args.includes('--full');
const limit = Number(opt('--limit', '0'));
const workers = Math.min(3, Number(opt('--workers', '3')));
const esportsArg = opt('--esports', process.env.R6REPLAY_ESPORTS);
if (!esportsArg) throw new Error('give the folder of pro match replays: --esports <folder>');
const esports = resolve(esportsArg);
const dataDir = process.env.R6REPLAY_DATA_DIR || (process.platform === 'win32'
  ? join(process.env.APPDATA ?? join(os.homedir(), 'AppData', 'Roaming'), 'com.r6replay.desktop')
  : process.platform === 'darwin' ? join(os.homedir(), 'Library', 'Application Support', 'com.r6replay.desktop')
  : join(os.homedir(), '.local', 'share', 'com.r6replay.desktop'));
const out = resolve(opt('--out', join(dataDir, 'matches', 'tier1')));

const { roundFacts, withSight, FACTS_VERSION } = await import(pathToFileURL(join(app, 'src', 'store', 'facts.ts')).href);
const { readRound } = await import(pathToFileURL(join(app, 'src', 'store', 'roundCheck.ts')).href);

// ------------------------------------------------------------------ the parser
const dissect = [process.env.R6_DISSECT_DIR, join(projects, 'r6-dissect-full'), join(projects, 'r6-dissect')]
  .filter(Boolean).find((d) => existsSync(join(d, 'go.mod')) && existsSync(join(d, 'viewer', 'r6-dissect.wasm')));
if (!dissect) throw new Error('r6-dissect (with viewer/r6-dissect.wasm) not found next to this repository; set R6_DISSECT_DIR');
// the app names a parser by the hash of its WebAssembly build; this pack is parsed by the same source
const parser = createHash('sha256').update(readFileSync(join(dissect, 'viewer', 'r6-dissect.wasm'))).digest('hex').slice(0, 12);
const exe = join(os.tmpdir(), `r6-dissect-tier1-${parser}${process.platform === 'win32' ? '.exe' : ''}`);
if (!existsSync(exe)) {
  console.log(`building r6-dissect from ${dissect}`);
  execFileSync('go', ['build', '-o', exe, '.'], { cwd: dissect, stdio: 'inherit' });
}

// ------------------------------------------------------------------ line of sight (r6-sight)
const levels = resolve(opt('--levels', join(dataDir, 'levels')));
const sightEvery = existsSync(levels) ? Number(opt('--sight-every', '1')) : 0;
let sightExe = null, sightV = 0;
if (sightEvery > 0) {
  const target = join(os.tmpdir(), 'r6-sight-tier1-target');
  execFileSync('cargo', ['build', '--release', '--quiet'], { cwd: join(app, 'sight'), stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: target } });
  sightExe = join(target, 'release', `r6-sight${process.platform === 'win32' ? '.exe' : ''}`);
  sightV = Number(/pub const VERSION: u32 = (\d+)/.exec(readFileSync(join(app, 'sight', 'src', 'lib.rs'), 'utf8'))?.[1] ?? 0);
}
const wantSight = (rec) => sightEvery > 0 && parseInt(createHash('sha1').update(rec.toLowerCase()).digest('hex').slice(0, 8), 16) % sightEvery === 0;

/** One resident r6-sight per worker: it keeps the last level loaded, and rounds come a match (a map) at a time. */
function sightServer() {
  const child = spawn(sightExe, ['--serve', levels], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* run as is */ }
  let buf = '';
  const waiting = [];
  child.stdout.on('data', (c) => {
    buf += c;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); waiting.shift()?.(line); }
  });
  return {
    ask: (path) => new Promise((res) => { waiting.push((line) => { try { res(JSON.parse(line)); } catch { res(null); } }); child.stdin.write(path + '\n'); }),
    close: () => child.stdin.end(),
  };
}

// ------------------------------------------------------------------ what to parse
const manifest = JSON.parse(readFileSync(join(esports, 'manifest.json'), 'utf8'));
// every .rec under a match folder (a series: one folder per map, each with its Match-… folder)
const recsIn = (dir) => {
  let ents = [];
  try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  ents.sort((x, y) => x.name.localeCompare(y.name));
  return ents.flatMap((e) => (e.isDirectory() ? recsIn(join(dir, e.name)) : /\.rec$/i.test(e.name) ? [join(dir, e.name)] : []));
};
const jobs = [];
let matches = manifest.filter((m) => m.path && existsSync(join(esports, m.path)));
if (limit) matches = matches.slice(0, limit);
for (const m of matches) {
  const dir = join(esports, m.path);
  for (const rec of recsIn(dir)) jobs.push({ m, rec });
}

const indexFile = join(out, 'index.json.gz');
const index = existsSync(indexFile) ? JSON.parse(gunzipSync(readFileSync(indexFile)).toString('utf8')) : { v: 1, matches: [], skipped: {} };
const recKey = (p) => p.toLowerCase().replace(/\//g, '\\');
const have = new Map();
for (const m of index.matches) for (const r of m.rounds) if (r.rec) have.set(recKey(r.rec.path), r);
const todo = jobs.filter(({ rec }) => {
  const r = have.get(recKey(rec));
  return !(r && r.parser === parser && r.facts?.v === FACTS_VERSION && (!full || r.file) && (!wantSight(rec) || r.facts?.sv === sightV));
}).filter(({ rec }) => !index.skipped[recKey(rec)]);
console.log(`${matches.length} matches, ${jobs.length} rounds; ${todo.length} to parse with ${workers} workers (parser ${parser}${full ? ', full exports' : ', facts only'}${sightEvery ? `, sight every ${sightEvery} from ${levels}` : ''}) -> ${out}`);

const matchKey = (id, folder) => (id || folder).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'match';
const pad = (n) => String(n).padStart(2, '0');
function save() {
  mkdirSync(out, { recursive: true });
  writeFileSync(indexFile + '.tmp', gzipSync(JSON.stringify(index)));
  renameSync(indexFile + '.tmp', indexFile);
}

function parse(rec) {
  return new Promise((res, rej) => {
    const child = spawn(exe, ['-m', rec], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed: run as is */ }
    const chunks = [];
    let err = '';
    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (code) => (code === 0 ? res(Buffer.concat(chunks).toString('utf8')) : rej(new Error(err.trim().split('\n').pop() || `exit ${code}`))));
  });
}

function file(m, f, rec, json) {
  const key = matchKey(f.matchID, rec.replace(/[\\/][^\\/]*$/, '').replace(/^.*[\\/]/, ''));
  let e = index.matches.find((x) => x.key === key);
  if (!e) {
    e = { key, matchID: f.matchID, time: m.date || f.time, map: f.map, type: f.type, mode: f.mode, rec: f.rec, recName: f.recName,
      folders: [], rounds: [], over: true, tags: [], added: Date.now(), event: m.competition, title: (m.teams ?? []).join(' vs ') };
    index.matches.push(e);
  }
  const folder = dirname(rec);
  if (!e.folders.includes(folder)) e.folders.push(folder);
  const st = statSync(rec);
  let path = null;
  if (full) {
    path = `tier1/${key}/R${pad(f.n)}.json.gz`;
    mkdirSync(join(out, key), { recursive: true });
    writeFileSync(join(out, key, `R${pad(f.n)}.json.gz`), gzipSync(json));
  }
  const round = { n: f.n, file: path, rec: { path: rec, name: rec.replace(/^.*[\\/]/, ''), size: st.size, mtime: Math.round(st.mtimeMs / 1000) }, parser, facts: f };
  const i = e.rounds.findIndex((r) => r.n === f.n);
  if (i >= 0) e.rounds[i] = round; else e.rounds.push(round);
  e.rounds.sort((a, b) => a.n - b.n);
}

let done = 0, failed = 0, next = 0;
const t0 = Date.now();
async function worker(w) {
  const sight = sightExe ? sightServer() : null;
  const tmp = join(os.tmpdir(), `r6-sight-tier1-${process.pid}-${w}.json`);
  while (next < todo.length) {
    const { m, rec } = todo[next++];
    try {
      const json = await parse(rec);
      const r = readRound(json).round;
      let f = roundFacts(r);
      if (sight && wantSight(rec)) {
        writeFileSync(tmp, json);
        const s = await sight.ask(tmp);
        if (s && !s.error) f = withSight(f, r, s);
      }
      file(m, f, rec, json);
    } catch (e) {
      failed++;
      index.skipped[recKey(rec)] = { why: 'unreadable', size: statSync(rec).size, error: String(e.message ?? e) };
    }
    done++;
    if (done % 50 === 0 || done === todo.length) {
      const rate = done / ((Date.now() - t0) / 1000);
      console.log(`${done}/${todo.length} rounds (${failed} skipped), ${rate.toFixed(1)}/s, about ${Math.round((todo.length - done) / rate / 60)} min left`);
      save();
    }
  }
  sight?.close();
}
await Promise.all(Array.from({ length: workers }, (_, w) => worker(w)));
save();
const rounds = index.matches.reduce((a, m) => a + m.rounds.length, 0);
console.log(`Tier 1 pack: ${index.matches.length} matches, ${rounds} rounds, ${(statSync(indexFile).size / 1e6).toFixed(1)} MB index -> ${indexFile}`);
console.log('Restart the app (or reopen My matches, Tier 1) to see it.');
