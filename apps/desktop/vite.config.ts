import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { closeSync, createReadStream, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';

// Tauri loads the dev server at a fixed port and the built files from dist/.
// `vite --mode preview` runs the screens in a normal browser against src/preview (a stand-in backend that reads
// R6REPLAY_PREVIEW_DIR, an app data folder, read-only).
export default defineConfig(({ mode }) => {
  const preview = mode === 'preview';
  const dir = process.env.R6REPLAY_PREVIEW_DIR ?? join(process.env.APPDATA ?? '', 'com.r6replay.desktop');
  // floor plans drawn with `r6-sight --plan` (plans.json and PNGs), standing in for the app's maps_plans
  const plans = process.env.R6REPLAY_PREVIEW_PLANS ?? '';
  const stubs = new URL('./src/preview/stubs.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  type Middleware = (req: { url?: string }, res: { statusCode: number; end: () => void; setHeader: (k: string, v: string) => void } & NodeJS.WritableStream, next: () => void) => void;
  const serve: Middleware = (req, res, next) => {
    const root = req.url?.startsWith('/__preview/') ? dir : req.url?.startsWith('/__plans/') ? plans : null;
    if (root === null || !req.url) return next();
    const rel = normalize(decodeURIComponent(req.url.replace(/^\/__\w+\//, '').split('?')[0]));
    const p = join(root, rel);
    if (!root || rel.startsWith('..') || !existsSync(p) || !statSync(p).isFile()) { res.statusCode = 404; return res.end(); }
    res.setHeader('content-type', 'application/octet-stream');
    createReadStream(p).pipe(res);
  };
  // screen recordings to try the video pane with (R6REPLAY_PREVIEW_VIDEOS, a folder), listed, played and read in ranges
  const films = process.env.R6REPLAY_PREVIEW_VIDEOS ?? '';
  const film: Middleware = (rq, rs, next) => {
    const req = rq as unknown as NodeJS.ReadableStream & { url?: string; method?: string; headers: Record<string, string> };
    const res = rs as unknown as NodeJS.WritableStream & { statusCode: number; setHeader: (k: string, v: string | number) => void };
    if (!films || !req.url?.startsWith('/__video/')) return next();
    const name = decodeURIComponent(req.url.slice(9));
    const list = readdirSync(films).filter((f) => /\.(mp4|mkv)$/i.test(f)).map((f) => { const s = statSync(join(films, f)); return { path: f, size: s.size, modified: Math.round(s.mtimeMs) }; });
    if (!name) { res.end(JSON.stringify(list)); return; }
    const v = list.find((x) => x.path === name);
    if (!v) { res.statusCode = 404; res.end(); return; }
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (d) => { body += d; }).on('end', () => {
        const ranges = JSON.parse(body) as [number, number][], out = Buffer.alloc(ranges.reduce((n, r) => n + r[1], 0)), fd = openSync(join(films, name), 'r');
        let p = 0;
        for (const [at, n] of ranges) p += readSync(fd, out, p, n, at);
        closeSync(fd);
        res.end(out.subarray(0, p));
      });
      return;
    }
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? ''), from = m ? Number(m[1]) : 0, to = m?.[2] ? Number(m[2]) : Math.min(v.size - 1, from + 4e6);
    res.statusCode = 206;
    res.setHeader('content-type', 'video/mp4'); res.setHeader('accept-ranges', 'bytes'); res.setHeader('content-length', to - from + 1);
    res.setHeader('content-range', `bytes ${from}-${to}/${v.size}`);
    createReadStream(join(films, name), { start: from, end: to }).pipe(res);
  };
  return {
    plugins: [react(), preview && {
      name: 'r6replay-preview-data',
      configureServer(server: { middlewares: { use: (f: Middleware) => void } }) { server.middlewares.use(serve); server.middlewares.use(film); },
      // `vite build --mode preview --outDir dist-preview` then `vite preview --mode preview --outDir dist-preview`:
      // the same screens in a production build, for timing
      configurePreviewServer(server: { middlewares: { use: (f: Middleware) => void } }) { server.middlewares.use(serve); },
    }],
    resolve: preview ? {
      alias: [
        { find: '@tauri-apps/api/core', replacement: new URL('./src/preview/core.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') },
        { find: /^@tauri-apps\/(api\/app|api\/event|api\/window|plugin-dialog|plugin-process|plugin-updater|plugin-notification|plugin-autostart|plugin-opener)$/, replacement: stubs },
      ],
    } : undefined,
    clearScreen: false,
    server: { port: preview ? 1431 : 1430, strictPort: true, host: '127.0.0.1', watch: { ignored: ['**/src-tauri/**'] } },
    preview: { port: 1432, strictPort: true, host: '127.0.0.1' },
    build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  };
});
