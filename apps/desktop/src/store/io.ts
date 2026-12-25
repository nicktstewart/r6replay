// The Rust side of the replay store (src-tauri/src/replays.rs): watched folders, .rec files and stored files, plus
// gzip in the webview (CompressionStream), so big round exports cross the bridge compressed.
import { invoke } from '@tauri-apps/api/core';

export type Root = { source: 'ubisoft' | 'steam' | 'added' | string; path: string; exists: boolean };
export type RecFile = { name: string; path: string; size: number; mtime: number };
export type ReplayFolder = { root: string; source: string; path: string; name: string; newest: number; recs: RecFile[] };

export const replayRoots = () => invoke<Root[]>('replay_roots');
export const addReplayFolder = (path: string) => invoke<Root[]>('replay_add_folder', { path });
export const removeReplayFolder = (path: string) => invoke<Root[]>('replay_remove_folder', { path });
export const scanReplays = (paths?: string[]) => invoke<ReplayFolder[]>('replay_scan', { paths: paths ?? null });
export const readRec = async (path: string) => new Uint8Array(await invoke<ArrayBuffer>('replay_read', { path }));
export const storeInfo = () => invoke<{ dir: string; spaces: { space: string; bytes: number }[] }>('store_info');
export const storeRemove = (path: string) => invoke<void>('store_remove', { path });

export async function storeRead(path: string): Promise<Uint8Array | null> {
  if (path.startsWith('sample/')) { // the sample match comes with the app (sample.ts)
    const res = await fetch(path);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  }
  const b = new Uint8Array(await invoke<ArrayBuffer>('store_read', { path }));
  return b.byteLength ? b : null;
}
/** Sight facts for a round export (JSON text) from its map's 3D level; null when the map has no level built. */
export async function sightRound(json: string): Promise<unknown | null> {
  return invoke('sight_round', new TextEncoder().encode(json));
}
export const sightVersion = () => invoke<number>('sight_version');

export async function storeWrite(path: string, bytes: Uint8Array): Promise<void> {
  await invoke('store_write', bytes, { headers: { path } });
}

async function pipe(bytes: BlobPart, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}
export const gzip = (text: string) => pipe(new TextEncoder().encode(text), new CompressionStream('gzip'));
export async function gunzip(bytes: Uint8Array): Promise<string> {
  return new TextDecoder().decode(await pipe(bytes as BlobPart, new DecompressionStream('gzip')));
}

export async function readJsonGz<T>(path: string): Promise<T | null> {
  const b = await storeRead(path);
  return b ? (JSON.parse(await gunzip(b)) as T) : null;
}
export async function writeJsonGz(path: string, value: unknown): Promise<void> {
  await storeWrite(path, await gzip(JSON.stringify(value)));
}
