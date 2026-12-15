// Browser preview (vite --mode preview): stands in for the Tauri backend so the screens can be developed and
// checked in a normal browser. It reads the app data folder named by R6REPLAY_PREVIEW_DIR through the dev
// server (read-only); everything the app writes stays in memory and is gone on reload.
const mem = new Map<string, Uint8Array | string>();
const get = async (url: string) => { const r = await fetch(url); return r.ok ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array(); };

export async function invoke<T>(cmd: string, args?: unknown, opts?: { headers?: Record<string, string> }): Promise<T> {
  const a = (args ?? {}) as Record<string, unknown>;
  switch (cmd) {
    case 'store_read': {
      const p = String(a.path);
      const m = mem.get('store:' + p);
      return ((m instanceof Uint8Array ? m : await get('/__preview/matches/' + p)).buffer) as T;
    }
    case 'store_write': mem.set('store:' + (opts?.headers?.path ?? ''), args as Uint8Array); return undefined as T;
    case 'read_data_file': {
      const n = String(a.name);
      if (mem.has('data:' + n)) return mem.get('data:' + n) as T;
      const b = await get('/__preview/' + n);
      return (b.byteLength ? new TextDecoder().decode(b) : null) as T;
    }
    case 'write_data_file': mem.set('data:' + String(a.name), String(a.contents)); return undefined as T;
    case 'replay_roots': return [{ source: 'ubisoft', path: 'C:\\Users\\you\\Documents\\My Games\\Rainbow Six - Siege\\MatchReplay', exists: true }] as T;
    case 'replay_scan': return [] as T;
    case 'replay_add_folder': case 'replay_remove_folder': return [] as T;
    case 'maps_status': return { levels: [{ map: 'Bank' }], game: null } as T;
    case 'sight_version': return 1 as T;
    case 'store_info': return { dir: '(preview)', spaces: [] } as T;
    default: throw new Error(`preview: ${cmd} is not available in the browser`);
  }
}
