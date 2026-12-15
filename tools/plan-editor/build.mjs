// Assembles the plan editor's files: the page, plus the simple plans' class grids and the current plans from a
// local plans folder (r6-sight --simple and --plan output). The plans are drawn from the user's own levels: they stay
// on this computer and in the private editor, never in this repository.
//   node tools/plan-editor/build.mjs <plans dir>      (writes <plans dir>/editor)
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2];
if (!root) { console.error('usage: build.mjs <plans dir>'); process.exit(1); }
const out = join(root, 'editor');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const simple = JSON.parse(readFileSync(join(root, 'simple', 'plans.json'), 'utf8')).maps;
let current = {};
try { current = JSON.parse(readFileSync(join(root, 'current', 'plans.json'), 'utf8')).maps; } catch { /* optional */ }
const maps = [], v = Date.now().toString(36); // a stamp on every file: a rebuilt plan is never served from cache
for (const [stem, m] of Object.entries(simple).sort()) {
  const key = stem.toLowerCase();
  const cur = current[stem]?.floors ?? [];
  const floors = m.floors.map((f, n) => {
    mkdirSync(join(out, 'cls', key), { recursive: true });
    cpSync(join(root, 'simple', f.classes), join(out, 'cls', key, `${n}.png`));
    const c = cur[n];
    if (c) { mkdirSync(join(out, 'cur', key), { recursive: true }); cpSync(join(root, 'current', c.file), join(out, 'cur', key, `${n}.png`)); }
    return { name: f.name, cls: `cls/${key}/${n}.png?v=${v}`, w: f.width, h: f.height, ppm: f.matrix[0][0], off: f.offset,
      cur: c ? { src: `cur/${key}/${n}.png?v=${v}`, w: c.width, h: c.height, ppm: c.matrix[0][0], off: c.offset } : null };
  });
  maps.push({ key, name: stem.replace(/-/g, ' '), floors });
}
writeFileSync(join(out, 'maps.json'), JSON.stringify(maps));
cpSync(join(dirname(fileURLToPath(import.meta.url)), 'index.html'), join(out, 'index.html'));
console.log(`${maps.length} maps, ${maps.reduce((a, m) => a + m.floors.length, 0)} floors → ${out}`);
