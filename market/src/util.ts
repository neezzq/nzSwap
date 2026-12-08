// Small helpers shared by the collectors: logging, pacing, JSON over HTTP.

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function log(scope: string, ...args: unknown[]) {
  console.log(new Date().toISOString(), `[${scope}]`, ...args);
}

/** Gift name -> the key used in slugs and for matching names across sources ("Durov's Cap" -> "durovscap"). */
export const giftSlug = (name: string) => name.replace(/[^\p{L}\p{N}]/gu, '');
export const giftKey = (name: string) => giftSlug(name).toLowerCase();

/**
 * Keeps calls to one upstream at least `gap` ms apart, and holds them all back
 * after the upstream asked us to wait (429, FLOOD_WAIT).
 */
export class Pacer {
  private next = 0;
  private readonly gap: number;
  constructor(gap: number) {
    this.gap = gap;
  }
  async wait() {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + this.gap;
    if (at > now) await sleep(at - now);
  }
  cool(ms: number) {
    this.next = Math.max(this.next, Date.now() + ms);
  }
}

export class HttpError extends Error {
  readonly status: number;
  readonly retryAfter: number | null;
  constructor(status: number, retryAfter: number | null) {
    super(`http ${status}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const UA = 'nzswap-market/0.1 (+https://github.com/neezzq/nzSwap)';

/** GET a JSON document, paced. A 429 pauses the pacer and is thrown as HttpError. */
export async function getJson<T>(url: string, pacer: Pacer, timeoutMs = 20_000): Promise<T> {
  await pacer.wait();
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    const ra = Number(res.headers.get('Retry-After'));
    const retryAfter = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 600) : null;
    if (res.status === 429) pacer.cool((retryAfter ?? 10) * 1000);
    await res.body?.cancel();
    throw new HttpError(res.status, retryAfter);
  }
  return (await res.json()) as T;
}

/** Runs `fn` forever; a failed round is logged and retried after `errorPause` ms. */
export async function forever(scope: string, fn: () => Promise<number>, errorPause = 30_000): Promise<never> {
  for (;;) {
    try {
      await sleep(await fn());
    } catch (e) {
      log(scope, 'error:', e instanceof Error ? e.message : e);
      await sleep(errorPause);
    }
  }
}
