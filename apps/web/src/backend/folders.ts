// Replay folders in the browser. Chrome and Edge can keep a folder the user chose (the File System Access API): its
// handle is kept in IndexedDB, and the folder is read again while the tab is open, the way the desktop app watches
// it. After the browser restarts it may ask once more before reading it ("Allow" in the sidebar). Other browsers
// only hand over a folder's files once (<input webkitdirectory>): those folders are read for this visit only.
// Only folder listings and .rec files are read.
import * as idb from './idb';

type Perm = 'granted' | 'denied' | 'prompt';
type DirHandle = FileSystemDirectoryHandle & {
  queryPermission?: (o: { mode: 'read' }) => Promise<Perm>;
  requestPermission?: (o: { mode: 'read' }) => Promise<Perm>;
  values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle>;
};
type Saved = { name: string; handle: DirHandle; watched: boolean };
type Session = { name: string; files: Map<string, File>; watched: boolean };

export type RecFile = { name: string; path: string; size: number; mtime: number };
export type ReplayFolder = { root: string; source: string; path: string; name: string; newest: number; recs: RecFile[] };

const picker = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<DirHandle> }).showDirectoryPicker;
/** Whether this browser can keep a folder and read it again (Chrome, Edge, Opera). */
export const canKeep = typeof picker === 'function';

const saved = new Map<string, Saved>(); // by name, which is also the root of every path under it
const session = new Map<string, Session>();
let loaded: Promise<void> | null = null;
const load = () => (loaded ??= idb.entries<Saved>('folders').then((all) => { for (const [, v] of all) saved.set(v.name, v); }));

async function perm(h: DirHandle, ask = false): Promise<Perm> {
  try {
    const q = (await h.queryPermission?.({ mode: 'read' })) ?? 'granted';
    if (q === 'granted' || !ask) return q;
    return (await h.requestPermission?.({ mode: 'read' })) ?? 'denied';
  } catch { return 'denied'; }
}

function freeName(base: string): string {
  let name = base, i = 2;
  while (saved.has(name) || session.has(name)) name = `${base} (${i++})`;
  return name;
}

// Chrome and Edge never let a site keep a folder under Program Files (or Windows, or AppData): the picker refuses
// it. Those folders, the game's defaults included, are read through the one-time folder upload instead.
const blocked = (path: string) => /^[a-z]:\\(program files|windows)|\\appdata\\/i.test(path);
const LAST = 'r6replay.web.lastFolder';
/** The folder the user last chose (a path, when they chose it by its button), remembered in this browser. */
export function lastFolder(): string | null { try { return localStorage.getItem(LAST); } catch { return null; } }

/**
 * Lets the user choose a folder. With `path` (the game's default folder, or the last one): the path is copied, so
 * it can be pasted into the dialog's address bar; browsers cannot open their dialogs at a path. Returns the
 * folder's name, the root of the paths under it; null when cancelled.
 */
export async function chooseFolder(opts: { path?: string } = {}): Promise<string | null> {
  await load();
  const path = opts.path;
  if (path) {
    void navigator.clipboard?.writeText(path).catch(() => {});
    try { localStorage.setItem(LAST, path); } catch { /* private mode */ }
  }
  if (canKeep && !(path && blocked(path))) {
    let h: DirHandle;
    try { h = await picker!({ id: 'r6replay-replays', mode: 'read' }); } catch { return null; }
    for (const s of saved.values()) if (await s.handle.isSameEntry(h).catch(() => false)) return s.name;
    const entry: Saved = { name: freeName(h.name), handle: h, watched: false };
    saved.set(entry.name, entry);
    await idb.put('folders', entry.name, entry);
    return entry.name;
  }
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    (input as HTMLInputElement & { webkitdirectory: boolean }).webkitdirectory = true;
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', () => {
      const list = [...(input.files ?? [])].filter((f) => /\.rec$/i.test(f.name));
      if (!list.length) { resolve(null); return; }
      const rel = (f: File) => (f as File & { webkitRelativePath: string }).webkitRelativePath || f.name;
      const base = rel(list[0]).split('/')[0] || 'Replays';
      // the same folder chosen again keeps its name, so its rounds keep their paths and are not read twice
      const name = session.has(base) || !saved.has(base) ? base : freeName(base);
      const files = new Map(list.map((f) => [rel(f).split('/').slice(1).join('/') || f.name, f] as const));
      session.set(name, { name, files, watched: session.get(name)?.watched ?? false });
      resolve(name);
    });
    input.click();
  });
}

/** Whether a folder was chosen in this visit (the one-time kind is gone after a reload). */
export const hasSessionFolder = () => session.size > 0;

export async function roots(): Promise<{ source: string; path: string; exists: boolean }[]> {
  await load();
  const out: { source: string; path: string; exists: boolean }[] = [];
  for (const s of saved.values()) if (s.watched) out.push({ source: 'added', path: s.name, exists: (await perm(s.handle)) === 'granted' });
  for (const s of session.values()) if (s.watched) out.push({ source: 'added', path: s.name, exists: true });
  return out;
}

export async function setWatched(name: string, watched: boolean) {
  await load();
  const s = saved.get(name);
  if (s) {
    if (watched) { s.watched = true; await idb.put('folders', name, s); } else { saved.delete(name); await idb.del('folders', name); }
  }
  const m = session.get(name);
  if (m) { if (watched) m.watched = true; else session.delete(name); }
}

/** Kept folders the browser wants the user to allow again before reading them. */
export async function needsPermission(): Promise<string[]> {
  await load();
  const out: string[] = [];
  for (const s of saved.values()) if (s.watched && (await perm(s.handle)) === 'prompt') out.push(s.name);
  return out;
}
/** Asks for every one of them (needs a click). Returns how many can be read now. */
export async function allowAll(): Promise<number> {
  let n = 0;
  for (const name of await needsPermission()) if ((await perm(saved.get(name)!.handle, true)) === 'granted') n++;
  return n;
}

const isRec = (n: string) => /\.rec$/i.test(n);

/** Every folder holding .rec files under a root, down to 3 levels (like the desktop app's replay_scan). */
async function walkHandle(root: string, h: DirHandle, rel: string, depth: number, out: ReplayFolder[]) {
  const recs: RecFile[] = [];
  const dirs: [string, DirHandle][] = [];
  for await (const e of h.values()) {
    if (e.kind === 'file' && isRec(e.name)) {
      const f = await (e as FileSystemFileHandle).getFile();
      recs.push({ name: e.name, path: [root, rel, e.name].filter(Boolean).join('/'), size: f.size, mtime: Math.floor(f.lastModified / 1000) });
    } else if (e.kind === 'directory' && depth > 0) dirs.push([e.name, e as DirHandle]);
  }
  if (recs.length) {
    recs.sort((a, b) => a.name.localeCompare(b.name));
    out.push({ root, source: 'added', path: [root, rel].filter(Boolean).join('/'), name: rel.split('/').pop() || h.name, newest: Math.max(...recs.map((r) => r.mtime)), recs });
  }
  dirs.sort((a, b) => a[0].localeCompare(b[0]));
  for (const [n, d] of dirs) await walkHandle(root, d, rel ? `${rel}/${n}` : n, depth - 1, out);
}

function walkSession(s: Session): ReplayFolder[] {
  const by = new Map<string, RecFile[]>();
  for (const [rel, f] of s.files) {
    const dir = rel.split('/').slice(0, -1).join('/');
    const list = by.get(dir) ?? [];
    list.push({ name: f.name, path: `${s.name}/${rel}`, size: f.size, mtime: Math.floor(f.lastModified / 1000) });
    by.set(dir, list);
  }
  return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([dir, recs]) => {
    recs.sort((a, b) => a.name.localeCompare(b.name));
    return { root: s.name, source: 'added', path: dir ? `${s.name}/${dir}` : s.name, name: dir.split('/').pop() || s.name, newest: Math.max(...recs.map((r) => r.mtime)), recs };
  });
}

/** Lists the match folders of the watched folders, or of the named ones. Only listings: no .rec is read. */
export async function scan(paths?: string[] | null): Promise<ReplayFolder[]> {
  await load();
  const names = paths ?? [...[...saved.values()].filter((s) => s.watched).map((s) => s.name), ...[...session.values()].filter((s) => s.watched).map((s) => s.name)];
  const out: ReplayFolder[] = [];
  for (const name of names) {
    const s = saved.get(name);
    if (s) { if ((await perm(s.handle)) === 'granted') await walkHandle(name, s.handle, '', 3, out); continue; }
    const m = session.get(name);
    if (m) out.push(...walkSession(m));
  }
  return out;
}

/** The bytes of one .rec file listed by scan(). */
export async function read(path: string): Promise<ArrayBuffer> {
  await load();
  const [root, ...rest] = path.split('/');
  if (!isRec(path)) throw new Error('only .rec files can be read');
  const m = session.get(root);
  if (m) {
    const f = m.files.get(rest.join('/'));
    if (f) return f.arrayBuffer();
  }
  const s = saved.get(root);
  if (!s) throw new Error(`${path}: this folder is not open in this browser any more`);
  if ((await perm(s.handle)) !== 'granted') throw new Error(`${path}: allow R6 Replay to read ${root} again (sidebar)`);
  let dir: DirHandle = s.handle;
  for (const part of rest.slice(0, -1)) dir = (await dir.getDirectoryHandle(part)) as DirHandle;
  return (await (await dir.getFileHandle(rest[rest.length - 1])).getFile()).arrayBuffer();
}
