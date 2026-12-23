// Long work cut into steps, so the screen goes on while a level loads: a generator that yields wherever it can wait.
export type Steps<T> = Generator<void, T, void>;

const SLICE = 10; // ms of work before the screen gets a turn

/** Does the work a slice at a time. Null when `gone` says it is no longer wanted. */
export async function spread<T>(work: Steps<T>, gone: () => boolean): Promise<T | null> {
  for (;;) {
    const until = performance.now() + SLICE;
    do {
      const s = work.next();
      if (s.done) return s.value;
    } while (performance.now() < until);
    // (a hidden window's timers come once a second, and nobody is waiting for its screen)
    if (!document.hidden) await new Promise<void>((f) => { setTimeout(f, 0); });
    if (gone()) return null;
  }
}

/** Does the work at once. */
export function atOnce<T>(work: Steps<T>): T {
  for (;;) { const s = work.next(); if (s.done) return s.value; }
}
