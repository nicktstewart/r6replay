// Where videos come from: on the desktop, a folder or files the user chose, remembered between runs; in the browser, files
// picked or dropped, for as long as the page is open.
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { WEB } from '../../platform';
import type { Bytes } from './mp4';

export type Video = Bytes & {
  /** names it in what is remembered: its path, or a picked file's name, size and time */
  id: string; name: string;
  /** when it was last written (ms): the recording's end */
  modified: number;
  url: () => Promise<string>;
};
export const VIDEO = /\.(mp4|mov|m4v|mkv|webm)$/iu;

const DIR_KEY = 'r6replay.video.folder', FILES_KEY = 'r6replay.video.files';
const load = <T,>(k: string, or: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? or; } catch { return or; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export const folder = () => load<string | null>(DIR_KEY, null);
/** Asks for the folder (desktop); null when the user cancels. */
export async function pickFolder(): Promise<string | null> {
  const p = await open({ directory: true });
  if (typeof p !== 'string') return null;
  setFolder(p);
  return p;
}
export const setFolder = (dir: string | null) => save(DIR_KEY, dir);

const picked: Video[] = [];

type Found = { path: string; size: number; modified: number };
function onDisk(v: Found): Video {
  return {
    id: v.path, name: v.path.split(/[\\/]/u).pop() ?? v.path, size: v.size, modified: v.modified,
    read: async (ranges) => new Uint8Array(await invoke<ArrayBuffer>('video_read', { path: v.path, ranges })),
    url: async () => { await invoke('video_open', { path: v.path }); return convertFileSrc(v.path); },
  };
}

/** A file from a picker or a drop. */
export function addFile(f: File): Video {
  const id = `${f.name}|${f.size}|${f.lastModified}`, had = picked.find((x) => x.id === id);
  if (had) return had;
  let url = '';
  const v: Video = {
    id, name: f.name, size: f.size, modified: f.lastModified,
    read: async (ranges) => new Uint8Array(await new Blob(ranges.map(([at, n]) => f.slice(at, at + n))).arrayBuffer()),
    url: async () => (url ||= URL.createObjectURL(f)),
  };
  picked.push(v);
  return v;
}

/** A file chosen by its path (desktop), remembered. */
export async function addPath(path: string): Promise<Video> {
  const v = onDisk(await invoke<Found>('video_open', { path }));
  save(FILES_KEY, [path, ...load<string[]>(FILES_KEY, []).filter((x) => x !== path)].slice(0, 60));
  return v;
}

/** Every video known, those whose folder or file is gone left out. */
export async function videos(): Promise<Video[]> {
  if (WEB) return picked;
  const dir = folder(), list = dir ? await invoke<Found[]>('video_list', { dir }).catch(() => []) : [];
  const seen = new Set(list.map((x) => x.path));
  const single = await Promise.all(load<string[]>(FILES_KEY, []).filter((x) => !seen.has(x)).map((path) => invoke<Found>('video_open', { path }).catch(() => null)));
  return [...picked, ...[...list, ...single.filter((x): x is Found => !!x)].map(onDisk)];
}
