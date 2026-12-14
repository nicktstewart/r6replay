// Sets the desktop app version in tauri.conf.json, Cargo.toml (and Cargo.lock) and package.json, and writes the
// release notes the update banner shows to RELEASE_NOTES.md.
//   node apps/desktop/scripts/bump.mjs 0.2.0 "What changed"
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const v = process.argv[2];
const notes = process.argv[3] ?? '';
if (!/^\d+\.\d+\.\d+$/.test(v ?? '') || !notes.trim()) { console.error('usage: node apps/desktop/scripts/bump.mjs X.Y.Z "release notes"'); process.exit(1); }
const app = join(dirname(fileURLToPath(import.meta.url)), '..');

function edit(rel, re, to) {
  const p = join(app, rel), s = readFileSync(p, 'utf8');
  if (!re.test(s)) { console.error(`no version found in ${rel}`); process.exit(1); }
  writeFileSync(p, s.replace(re, to));
}
edit('src-tauri/tauri.conf.json', /("version": ")[^"]+(")/, `$1${v}$2`);
edit('package.json', /("version": ")[^"]+(")/, `$1${v}$2`);
edit('src-tauri/Cargo.toml', /^(version = ")[^"]+(")/m, `$1${v}$2`);
edit('src-tauri/Cargo.lock', /(name = "r6replay-desktop"\r?\nversion = ")[^"]+(")/, `$1${v}$2`);
writeFileSync(join(app, 'RELEASE_NOTES.md'), notes.trim() + '\n');
console.log(`desktop app version ${v}`);
