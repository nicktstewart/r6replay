// The web app's backend: it stands in for @tauri-apps/api/core, so the desktop app's screens (apps/desktop/src) run
// in a browser unchanged. Each command of the desktop app's Rust backend has a browser counterpart here:
// the match store and data files live in IndexedDB, replay folders are read through the browser (folders.ts), and
// the 3D levels and line of sight, which need the user's own game install, are absent (desktop only).
import * as idb from './idb';
import * as folders from './folders';

idb.persist();

const bytes = (b: unknown): Uint8Array => (b instanceof Uint8Array ? b : typeof b === 'string' ? new TextEncoder().encode(b) : new Uint8Array(0));

async function storeSize(space: string): Promise<number> {
  let n = 0;
  for (const [, v] of await idb.entries<Uint8Array>('files', `store:${space}/`)) n += bytes(v).byteLength;
  return n;
}

export async function invoke<T>(cmd: string, args?: unknown, opts?: { headers?: Record<string, string> }): Promise<T> {
  const a = (args ?? {}) as Record<string, unknown>;
  const r = (v: unknown) => v as T;
  switch (cmd) {
    // the store of parsed rounds (src-tauri/src/replays.rs: store_*)
    case 'store_read': {
      const v = await idb.get<Uint8Array>('files', `store:${String(a.path)}`);
      const b = bytes(v);
      return r(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
    }
    case 'store_write': {
      const path = opts?.headers?.path;
      if (!path) throw new Error('no path');
      await idb.put('files', `store:${path}`, bytes(args).slice());
      return r(undefined);
    }
    case 'store_remove': {
      const p = String(a.path);
      await idb.del('files', `store:${p}`);
      await idb.delPrefix('files', `store:${p}/`);
      return r(undefined);
    }
    case 'store_info': return r({ dir: 'this browser', spaces: [{ space: 'mine', bytes: await storeSize('mine') }, { space: 'tier1', bytes: await storeSize('tier1') }] });
    // profiles.json and the like
    case 'read_data_file': return r((await idb.get<string>('files', `data:${String(a.name)}`)) ?? null);
    case 'write_data_file': await idb.put('files', `data:${String(a.name)}`, String(a.contents)); return r(undefined);
    // replay folders
    case 'replay_roots': return r(await folders.roots());
    case 'replay_add_folder': await folders.setWatched(String(a.path), true); return r(await folders.roots());
    case 'replay_remove_folder': await folders.setWatched(String(a.path), false); return r(await folders.roots());
    case 'replay_scan': return r(await folders.scan(a.paths as string[] | null));
    case 'replay_read': return r(await folders.read(String(a.path)));
    // web only: folders the browser wants allowed again
    case 'web_access': return r({ pending: await folders.needsPermission(), canKeep: folders.canKeep, last: folders.lastFolder(), loaded: folders.hasSessionFolder() || (await folders.roots()).some((x) => x.exists) });
    case 'web_allow': return r(await folders.allowAll());
    // 3D levels and line of sight: desktop only
    case 'maps_status': return r({ installs: [], levels: [], last: null, web: true });
    case 'maps_plans': return r(null);
    case 'maps_level': return r(new Uint8Array(0));
    case 'sight_version': return r(0);
    case 'sight_round': return r(null);
    default: throw new Error(`${cmd} is only in the desktop app`);
  }
}

// the round viewer's frame finds the backend through window.__TAURI_INTERNALS__ (its desktop.js)
(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ ??= { invoke };
/** Desktop only: the browser plays the files it was given. */
export const convertFileSrc = (p: string) => p;
