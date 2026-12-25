// Lets node --test load the app's modules as Vite does: imports without an extension, JSON, and import.meta.env.
//   node --import ./scripts/app-modules.mjs --test scripts/*.test.mjs
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(spec, ctx, next) {
    if (/^\.\.?\//.test(spec) && ctx.parentURL && !/\.\w+$/.test(spec)) {
      const url = new URL(`${spec}.ts`, ctx.parentURL);
      if (existsSync(url)) return next(url.href, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith('.json')) return { format: 'module', shortCircuit: true, source: `export default ${readFileSync(fileURLToPath(url), 'utf8')}` };
    const m = next(url, ctx);
    if (/\/src\/.*\.ts$/.test(url) && m.source) m.source = String(m.source).replaceAll('import.meta.env', "({ MODE: 'test' })");
    return m;
  },
});
