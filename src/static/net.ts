// Small fetch helpers for the static build: a concurrency pool per host,
// retries on 429/5xx/network errors, and promise caches.

export class Pool {
  private active = 0;
  private waiting: (() => void)[] = [];
  private readonly max: number;

  constructor(max: number) {
    this.max = max;
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.waiting.shift()?.();
    }
  }
}

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.status = status;
  }
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function getJson<T>(url: string, opts: { pool?: Pool; retries?: number; signal?: AbortSignal } = {}): Promise<T> {
  const { pool, retries = 2, signal } = opts;
  const once = async () => {
    const res = await fetch(url, { signal });
    if (!res.ok) throw new HttpError(res.status);
    return (await res.json()) as T;
  };
  for (let attempt = 0; ; attempt++) {
    try {
      return await (pool ? pool.run(once) : once());
    } catch (e) {
      if (signal?.aborted) throw e;
      const status = e instanceof HttpError ? e.status : 0;
      if (attempt >= retries || !(status === 0 || status === 429 || status >= 500)) throw e;
      await sleep(500 * 2 ** attempt);
    }
  }
}

/** Caches the loader's promise for `ttl` ms. A failed refresh falls back to the last good value. */
export function memo<T>(ttl: number, load: () => Promise<T>): () => Promise<T> {
  let at = 0;
  let current: Promise<T> | null = null;
  let good: Promise<T> | null = null;
  return () => {
    if (current && Date.now() - at < ttl) return current;
    at = Date.now();
    const next = load();
    const fallback = good;
    current = next.then(
      (v) => {
        good = Promise.resolve(v);
        return v;
      },
      (e: unknown) => {
        at = 0;
        if (fallback) return fallback;
        current = null;
        throw e;
      },
    );
    return current;
  };
}

/** `memo` per key, keeping at most `max` keys. */
export function memoBy<K, T>(ttl: number, load: (key: K) => Promise<T>, max = 500): (key: K) => Promise<T> {
  const map = new Map<K, () => Promise<T>>();
  return (key) => {
    let fn = map.get(key);
    if (!fn) {
      if (map.size >= max) map.delete(map.keys().next().value as K);
      fn = memo(ttl, () => load(key));
      map.set(key, fn);
    }
    return fn();
  };
}

export const encodeCursor = (c: unknown) => btoa(JSON.stringify(c));
export function decodeCursor<T>(s: string | null | undefined): T | null {
  if (!s) return null;
  try {
    return JSON.parse(atob(s)) as T;
  } catch {
    return null;
  }
}
