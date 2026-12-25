// Lists the app's English strings that have no Japanese yet, as one prompt to paste into a translator (person or
// model), and drops Japanese entries no screen uses any more.
//   node scripts/i18n-missing.mjs            print the prompt
//   node scripts/i18n-missing.mjs --prune    also remove unused entries from src/i18n-ja.json
//   node scripts/i18n-missing.mjs --check    also fail when a string has no Japanese (the checks workflow)
// Paste the answer (a JSON object) into src/i18n-ja.json.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const src = new URL('../src/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const files = [];
const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) { if (e.name !== 'preview') walk(p); } else if (/\.tsx?$/.test(p)) files.push(p); } };
walk(src);
const code = files.map((f) => readFileSync(f, 'utf8')).join('\n');
const dictPath = join(src, 'i18n-ja.json');
const ja = JSON.parse(readFileSync(dictPath, 'utf8'));

// literal t('…') / tr('…') strings, and the label / plain / todo / practice / title / advice texts of the stores
const used = new Set();
for (const m of code.matchAll(/\bt[r]?\(\s*'((?:[^'\\]|\\.)*)'/g)) used.add(m[1].replace(/\\'/g, "'"));
for (const m of code.matchAll(/\b(?:label|plain|todo|practice|title|advice|what|hint)\s*:\s*'((?:[^'\\]|\\.)*)'/g)) used.add(m[1].replace(/\\'/g, "'"));
// the coaching stores: every sentence or label they hold is shown somewhere (measures pass theirs as arguments)
for (const f of files.filter((x) => /store[\\/](?:focus|deaths|gunfights|lessons|notes)\.ts$|viewer[\\/](?:VideoPane\.tsx|panels\.tsx|recording[\\/]recording\.ts)$/.test(x))) {
  const text = readFileSync(f, 'utf8').replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '').replace(/\bhint: '(?:[^'\\]|\\.)*',?/g, '');
  for (const m of text.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) if (/^[A-Z][a-z’-]*[ :,.]|^[A-Z][a-z]{3,}$/.test(m[1]) && !/^(?:Arrow|Digit|Escape|Attack$|Defense$|Kill$)/.test(m[1])) used.add(m[1].replace(/\\'/g, "'"));
}
const missing = [...used].filter((s) => s && !(s in ja) && /[A-Za-z]/.test(s));

if (process.argv.includes('--prune')) {
  const kept = Object.fromEntries(Object.entries(ja).filter(([k]) => code.includes(k)));
  writeFileSync(dictPath, JSON.stringify(kept, null, 2) + '\n');
  console.error(`pruned ${Object.keys(ja).length - Object.keys(kept).length} unused entries`);
}
if (!missing.length) { console.log('Every string has Japanese.'); process.exit(0); }

console.log(`Translate these UI strings of r6replay, a free desktop app that reads a Rainbow Six Siege player's match replays and coaches them (focus areas, gunfights, matches, settings), into natural Japanese for Japanese Siege players.

Rules:
- Keep {placeholders} exactly as they are.
- Use the Japanese Siege community's usual terms (for example ドローン, 防衛, 攻撃, ラウンド, 設置, 解除, クラッチ, 撃ち合い, トレード). Map names as in the Japanese client.
- Short labels stay short (buttons, menu items). Sentences are polite but plain (です・ます), no marketing tone.
- Answer with one JSON object only: each English string as the key, the Japanese as the value.

Strings (${missing.length}):
${JSON.stringify(missing, null, 2)}`);
if (process.argv.includes('--check')) process.exitCode = 1;
