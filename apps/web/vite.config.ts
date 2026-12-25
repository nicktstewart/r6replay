// r6replay.com: a static site. `/` is the landing page (index.html); `/app/` is the web app, which is the desktop
// app's screens (apps/desktop/src) built with the browser backend in src/backend instead of Tauri. Everything runs
// in the browser: replays are parsed with r6-dissect's WebAssembly build and never uploaded.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const version = JSON.parse(readFileSync(here('../desktop/package.json'), 'utf8')).version as string;

export default defineConfig({
  mode: 'web',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  resolve: {
    alias: [
      { find: '@tauri-apps/api/core', replacement: here('./src/backend/core.ts') },
      { find: './three/View3D', replacement: here('./src/backend/no3d.ts') }, // 2D only
      { find: /^@tauri-apps\/(api\/app|api\/event|api\/window|plugin-dialog|plugin-process|plugin-updater|plugin-notification|plugin-autostart|plugin-opener)$/, replacement: here('./src/backend/plugins.ts') },
    ],
    dedupe: ['react', 'react-dom'],
  },
  server: { port: 1433, strictPort: true, host: '127.0.0.1', fs: { allow: ['../..'] } },
  preview: { port: 1434, strictPort: true, host: '127.0.0.1' },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: { index: here('./index.html'), privacy: here('./privacy.html'), modify: here('./modify.html'), app: here('./app/index.html') } },
  },
});
