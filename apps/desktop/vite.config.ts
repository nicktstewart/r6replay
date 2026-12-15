import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize } from 'node:path';

// Tauri loads the dev server at a fixed port and the built files from dist/.
// `vite --mode preview` runs the screens in a normal browser against src/preview (a stand-in backend that reads
// R6REPLAY_PREVIEW_DIR, an app data folder, read-only).
export default defineConfig(({ mode }) => {
  const preview = mode === 'preview';
  const dir = process.env.R6REPLAY_PREVIEW_DIR ?? join(process.env.APPDATA ?? '', 'com.r6replay.desktop');
  const stubs = new URL('./src/preview/stubs.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
  return {
    plugins: [react(), preview && {
      name: 'r6replay-preview-data',
      configureServer(server: { middlewares: { use: (f: (req: { url?: string }, res: { statusCode: number; end: () => void; setHeader: (k: string, v: string) => void } & NodeJS.WritableStream, next: () => void) => void) => void } }) {
        server.middlewares.use((req, res, next) => {
          if (!req.url?.startsWith('/__preview/')) return next();
          const rel = normalize(decodeURIComponent(req.url.slice('/__preview/'.length).split('?')[0]));
          const p = join(dir, rel);
          if (!dir || rel.startsWith('..') || !existsSync(p) || !statSync(p).isFile()) { res.statusCode = 404; return res.end(); }
          res.setHeader('content-type', 'application/octet-stream');
          createReadStream(p).pipe(res);
        });
      },
    }],
    resolve: preview ? {
      alias: [
        { find: '@tauri-apps/api/core', replacement: new URL('./src/preview/core.ts', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') },
        { find: /^@tauri-apps\/(api\/app|api\/event|api\/window|plugin-dialog|plugin-process|plugin-updater|plugin-notification|plugin-autostart|plugin-opener)$/, replacement: stubs },
      ],
    } : undefined,
    clearScreen: false,
    server: { port: preview ? 1431 : 1430, strictPort: true, host: '127.0.0.1', watch: { ignored: ['**/src-tauri/**'] } },
    build: { target: 'es2022', outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  };
});
