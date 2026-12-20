// Builds the Microsoft Store package (MSIX) for Windows x64 with Microsoft's winapp CLI
// (winget install Microsoft.winappcli). The package is left unsigned: the Store signs it.
//
//   node scripts/build-msix.mjs               build the app, then the package
//   node scripts/build-msix.mjs --skip-build  package the app built last time
//
// Output: src-tauri/target/msix/R6Replay_<version>_x64.msix, and its folder layout in
// src-tauri/target/msix/layout (register that with Add-AppxPackage -Register to try it locally).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const tauri = join(app, 'src-tauri');
const pkg = join(app, 'packaging', 'msix');
const out = join(tauri, 'target', 'msix');
const layout = join(out, 'layout');
const run = (cmd, args, cwd = app) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });

const conf = JSON.parse(readFileSync(join(tauri, 'tauri.conf.json'), 'utf8'));
const id = JSON.parse(readFileSync(join(pkg, 'store.json'), 'utf8'));
// The Store wants four parts with the last one 0
const version = `${conf.version.split('-')[0]}.0`;

if (!process.argv.includes('--skip-build')) run('corepack', ['pnpm', 'tauri', 'build', '--no-bundle']);

rmSync(out, { recursive: true, force: true });
mkdirSync(layout, { recursive: true });
cpSync(join(tauri, 'target', 'release', 'r6replay-desktop.exe'), join(layout, 'r6replay-desktop.exe'));
cpSync(join(tauri, 'binaries', 'r6-dissect-x86_64-pc-windows-msvc.exe'), join(layout, 'r6-dissect.exe'));
cpSync(join(pkg, 'Assets'), join(layout, 'Assets'), { recursive: true });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const manifest = readFileSync(join(pkg, 'Package.appxmanifest'), 'utf8')
  .replace('{{NAME}}', esc(id.name))
  .replace('{{PUBLISHER}}', esc(id.publisher))
  .replace('{{PUBLISHER_DISPLAY_NAME}}', esc(id.publisherDisplayName))
  .replace('{{VERSION}}', version);
writeFileSync(join(layout, 'AppxManifest.xml'), manifest);

const file = join(out, `R6Replay_${version}_x64.msix`);
process.env.WINAPP_CLI_TELEMETRY_OPTOUT = '1';
run('winapp', ['pack', layout, '--manifest', join(layout, 'AppxManifest.xml'), '--executable', 'r6replay-desktop.exe', '--no-sign', '--output', file]);
console.log(`\n${file}`);
