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
    case 'maps_status': return { installs: [], levels: [{ map: 'Bank', bytes: 0 }], last: null } as T;
    case 'sight_version': return 1 as T;
    // the level built by the app, read from the app data folder (levels/<Map>.glb; dev only, never copied anywhere)
    case 'maps_level': return (await get(`/__preview/levels/${String(a.map).replace(/Y\d+$/u, '').replace(/([a-z])([A-Z])/gu, '$1-$2').replace('Club-House', 'Clubhouse')}.glb`)) as T;
    case 'maps_gadgets': return (await get('/__preview/levels/Gadgets.glb')) as T;
    case 'maps_plans': {
      const r = await fetch('/__plans/plans.json');
      if (!r.ok) return null as T;
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/y\d+$/, '');
      const want = norm(String(a.map));
      const hit = Object.entries((await r.json()).maps as Record<string, { floors: unknown[]; clean?: unknown[] }>).find(([k]) => norm(k).startsWith(want) || want.startsWith(norm(k)));
      return (hit ? { floors: hit[1].floors, clean: hit[1].clean ?? [] } : null) as T;
    }
    case 'maps_plan_image': {
      const r = await fetch('/__plans/' + String(a.file));
      if (!r.ok) throw new Error('no plan image');
      return new Uint8Array(await r.arrayBuffer()) as T;
    }
    case 'video_list': return (await (await fetch('/__video/')).json()) as T;
    case 'video_open': return ((await (await fetch('/__video/')).json()) as { path: string }[]).find((v) => v.path === a.path) as T;
    case 'video_read': return (await (await fetch('/__video/' + encodeURIComponent(String(a.path)), { method: 'POST', body: JSON.stringify(a.ranges) })).arrayBuffer()) as T;
    case 'store_info': return { dir: '(preview)', spaces: [] } as T;
    default: throw new Error(`preview: ${cmd} is not available in the browser`);
  }
}
export const convertFileSrc = (p: string) => '/__video/' + encodeURIComponent(p);
