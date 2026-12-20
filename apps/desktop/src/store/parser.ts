// r6-dissect's WebAssembly parser (public/r6-dissect, copied by scripts/copy-parser.mjs), run in workers of the
// app window, one per spare processor core (each runs one round at a time; Go's WebAssembly is single-threaded).
// Its version is the hash of the .wasm: a round parsed by another build is stale and
// is parsed again from its .rec when one is at hand.

const WORKERS = Math.max(2, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
type Job = { id: number; buffer: ArrayBuffer; resolve: (json: string) => void; reject: (e: Error) => void };
const pool = { workers: [] as Worker[], idle: [] as Worker[], queue: [] as Job[], pending: new Map<number, Job>(), next: 1 };

function pump() {
  while (pool.idle.length && pool.queue.length) {
    const job = pool.queue.shift()!;
    pool.pending.set(job.id, job);
    pool.idle.pop()!.postMessage({ id: job.id, buffer: job.buffer, movement: true }, [job.buffer]);
  }
}

/** Parses one .rec into its round export (JSON text, with movement). */
export function parseRec(bytes: Uint8Array): Promise<string> {
  if (!pool.workers.length) {
    for (let i = 0; i < WORKERS; i++) {
      const w = new Worker('r6-dissect/worker.js');
      w.onmessage = (e: MessageEvent<{ id: number; json?: string; error?: string }>) => {
        const job = pool.pending.get(e.data.id);
        pool.pending.delete(e.data.id);
        pool.idle.push(w);
        if (job) { if (e.data.error) job.reject(new Error(e.data.error)); else job.resolve(e.data.json!); }
        pump();
      };
      pool.workers.push(w);
      pool.idle.push(w);
    }
  }
  const buffer = bytes.slice().buffer;
  return new Promise((resolve, reject) => { pool.queue.push({ id: pool.next++, buffer, resolve, reject }); pump(); });
}

let version: Promise<string> | null = null;
/** The parser's version: the first 12 hex digits of the SHA-256 of r6-dissect.wasm ('' when it is missing). */
export function parserVersion(): Promise<string> {
  version ??= (async () => {
    try {
      const res = await fetch('r6-dissect/r6-dissect.wasm', { cache: 'no-store' });
      if (!res.ok) return '';
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.arrayBuffer()));
      return [...hash.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch { return ''; }
  })();
  return version;
}
