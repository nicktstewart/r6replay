// A small IndexedDB key-value store: the web app's stand-in for the desktop app's data folder. One database, two
// object stores: "files" (the match store and data files, by path) and "folders" (replay folders the user chose).
const DB = 'r6replay';
let db: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('files');
      r.result.createObjectStore('folders');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return db;
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

async function tx(store: string, mode: IDBTransactionMode) {
  return (await open()).transaction(store, mode).objectStore(store);
}

export async function get<T>(store: string, key: string): Promise<T | undefined> {
  return req((await tx(store, 'readonly')).get(key)) as Promise<T | undefined>;
}
export async function put(store: string, key: string, value: unknown): Promise<void> {
  await req((await tx(store, 'readwrite')).put(value, key));
}
export async function del(store: string, key: string): Promise<void> {
  await req((await tx(store, 'readwrite')).delete(key));
}
/** Deletes every key that starts with `prefix`. */
export async function delPrefix(store: string, prefix: string): Promise<void> {
  await req((await tx(store, 'readwrite')).delete(IDBKeyRange.bound(prefix, prefix + '\uffff')));
}
/** Every [key, value] pair, optionally under a key prefix. */
export async function entries<T>(store: string, prefix = ''): Promise<[string, T][]> {
  const s = await tx(store, 'readonly');
  const range = prefix ? IDBKeyRange.bound(prefix, prefix + '\uffff') : undefined;
  const [keys, values] = await Promise.all([req(s.getAllKeys(range)), req(s.getAll(range))]);
  return keys.map((k, i) => [String(k), values[i] as T]);
}

/** Asks the browser to keep this site's data when space runs low (granted silently by Chrome for engaged sites). */
export function persist() {
  void navigator.storage?.persist?.().catch(() => false);
}
