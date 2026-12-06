// Outbound HTTP helpers: per-host rate limiting with two priority lanes,
// timeouts, retries on 429/5xx and a small TTL cache.

const USER_AGENT = 'nzSwap/0.1 (+gift search)';

interface Job {
  run: () => Promise<void>;
}

/**
 * Limits concurrency and request rate to one upstream host. User-facing
 * requests ("high") always go before background crawling ("low").
 */
export class Limiter {
  private active = 0;
  private lastStart = 0;
  private high: Job[] = [];
  private low: Job[] = [];
  private timer: NodeJS.Timeout | null = null;
  private pausedUntil = 0;

  private readonly maxConcurrent: number;
  private readonly minIntervalMs: number;

  constructor(maxConcurrent: number, minIntervalMs: number) {
    this.maxConcurrent = maxConcurrent;
    this.minIntervalMs = minIntervalMs;
  }

  schedule<T>(fn: () => Promise<T>, priority: 'high' | 'low' = 'high'): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const job: Job = {
        run: () => fn().then(resolve, reject),
      };
      (priority === 'high' ? this.high : this.low).push(job);
      this.pump();
    });
  }

  /** Stop starting new requests for a while (after a 429). */
  pause(ms: number) {
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + ms);
  }

  get pending() {
    return this.high.length + this.low.length;
  }

  get highPending() {
    return this.high.length;
  }

  private pump() {
    if (this.timer) return;
    while (this.active < this.maxConcurrent && (this.high.length || this.low.length)) {
      const now = Date.now();
      const wait = Math.max(this.pausedUntil - now, this.lastStart + this.minIntervalMs - now);
      if (wait > 0) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.pump();
        }, wait);
        return;
      }
      // Background work may use at most half of the slots.
      const job = this.high.shift() ?? (this.active < Math.ceil(this.maxConcurrent / 2) ? this.low.shift() : undefined);
      if (!job) return;
      this.active++;
      this.lastStart = now;
      job.run().finally(() => {
        this.active--;
        this.pump();
      });
    }
  }
}

export class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface FetchOptions {
  limiter?: Limiter;
  priority?: 'high' | 'low';
  timeoutMs?: number;
  retries?: number;
  /** Return the response even for this status instead of throwing. */
  acceptStatus?: number[];
  redirect?: 'follow' | 'manual' | 'error';
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
}

export interface FetchResult {
  status: number;
  text: string;
}

export async function fetchText(url: string, opts: FetchOptions = {}): Promise<FetchResult> {
  const { limiter, priority = 'high', timeoutMs = 15000, retries = 2, acceptStatus = [], redirect = 'follow' } = opts;
  let attempt = 0;
  for (;;) {
    const exec = async (): Promise<FetchResult> => {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          method: opts.method ?? 'GET',
          signal: ctrl.signal,
          redirect,
          headers: { 'user-agent': USER_AGENT, accept: '*/*', ...opts.headers },
        });
        const text = await res.text();
        if (res.ok || acceptStatus.includes(res.status)) return { status: res.status, text };
        if (res.status === 429 && limiter) {
          const retryAfter = Number(res.headers.get('retry-after')) || 5;
          limiter.pause(retryAfter * 1000);
        }
        throw new HttpError(res.status, `${res.status} for ${url}`);
      } finally {
        clearTimeout(t);
      }
    };
    try {
      return await (limiter ? limiter.schedule(exec, priority) : exec());
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 0;
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable || attempt >= retries) throw err;
      attempt++;
      await sleep(500 * 2 ** attempt);
    }
  }
}

export async function fetchJson<T>(url: string, opts: FetchOptions = {}): Promise<T> {
  const { text } = await fetchText(url, { ...opts, headers: { accept: 'application/json', ...opts.headers } });
  return JSON.parse(text) as T;
}

export async function fetchBuffer(url: string, opts: FetchOptions = {}): Promise<Buffer> {
  const { limiter, priority = 'high', timeoutMs = 15000 } = opts;
  const exec = async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': USER_AGENT } });
      if (!res.ok) throw new HttpError(res.status, `${res.status} for ${url}`);
      return Buffer.from(await res.arrayBuffer());
    } finally {
      clearTimeout(t);
    }
  };
  return limiter ? limiter.schedule(exec, priority) : exec();
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Memoises an async loader for ttlMs and shares in-flight calls. */
export function cached<T>(ttlMs: number, load: () => Promise<T>) {
  let value: T | undefined;
  let at = 0;
  let inflight: Promise<T> | null = null;
  const get = async (): Promise<T> => {
    if (value !== undefined && Date.now() - at < ttlMs) return value;
    if (inflight) return value !== undefined ? value : inflight;
    inflight = load()
      .then((v) => {
        value = v;
        at = Date.now();
        return v;
      })
      .finally(() => {
        inflight = null;
      });
    // Serve stale data while refreshing in the background.
    if (value !== undefined) {
      inflight.catch(() => {});
      return value;
    }
    return inflight;
  };
  return get;
}

/** Keyed version of `cached`, with a size cap. */
export function cachedBy<K, T>(ttlMs: number, load: (key: K) => Promise<T>, max = 500) {
  const map = new Map<K, { value: T; at: number }>();
  const inflight = new Map<K, Promise<T>>();
  return async (key: K): Promise<T> => {
    const hit = map.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.value;
    const running = inflight.get(key);
    if (running) return running;
    const p = load(key)
      .then((value) => {
        map.delete(key);
        map.set(key, { value, at: Date.now() });
        if (map.size > max) map.delete(map.keys().next().value as K);
        return value;
      })
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Strips tags, keeping the text of emoji <b> glyphs that t.me wraps in <i class="emoji">. */
export function htmlToText(s: string): string {
  return decodeEntities(s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
    .replace(/[⁠-⁯]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
