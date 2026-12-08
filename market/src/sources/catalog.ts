// Gift names from @GiftChanges — https://api.changes.tg (thanks to @GiftChanges for this API),
// and the TON/USD rate from tonapi.io for pricing lots listed in Stars.

import { config } from '../config.ts';
import { HttpError, Pacer, getJson, log } from '../util.ts';

/** USD paid out per Star when withdrawing (Telegram's published rate); the web app uses the same. */
export const STAR_USD = 0.013;

const changesPacer = new Pacer(500);
let names: string[] = [];
let namesAt = 0;

/** All gift names, refreshed every 6 hours. Keeps the last list when the API fails. */
export async function giftNames(): Promise<string[]> {
  if (!names.length || Date.now() - namesAt > 6 * 3600_000) {
    try {
      const list = await getJson<string[]>('https://api.changes.tg/gifts', changesPacer);
      if (Array.isArray(list) && list.length) names = list.filter((s) => typeof s === 'string' && s.trim());
      namesAt = Date.now();
    } catch (e) {
      log('catalog', 'gift names failed:', e instanceof Error ? e.message : e);
      namesAt = Date.now() - 5 * 3600_000; // try again in an hour
    }
  }
  return names;
}

// ---------------------------------------------------------------- tonapi.io

/** One pacer for every tonapi.io call: about 1 request per second without a key. */
export const tonapiPacer = new Pacer(config.tonapiGapMs);

/** GET https://tonapi.io/v2{path}, paced; retries a few times after 429. */
export async function tonapi<T>(path: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    await tonapiPacer.wait();
    const res = await fetch(`https://tonapi.io/v2${path}`, {
      headers: {
        Accept: 'application/json',
        ...(config.tonapiKey ? { Authorization: `Bearer ${config.tonapiKey}` } : {}),
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok) return (await res.json()) as T;
    await res.body?.cancel();
    if (res.status === 429 && attempt < 4) {
      tonapiPacer.cool(3000 * (attempt + 1));
      continue;
    }
    throw new HttpError(res.status, null);
  }
}

let tonUsd: number | null = null;
let rateAt = 0;

/** USD per TON, refreshed every 10 minutes. */
export async function refreshRate() {
  if (tonUsd && Date.now() - rateAt < 10 * 60_000) return;
  rateAt = Date.now();
  try {
    const j = await tonapi<{ rates?: { TON?: { prices?: { USD?: number } } } }>('/rates?tokens=ton&currencies=usd');
    const usd = j.rates?.TON?.prices?.USD;
    if (typeof usd === 'number' && usd > 0) tonUsd = usd;
  } catch (e) {
    log('catalog', 'TON rate failed:', e instanceof Error ? e.message : e);
  }
}

/** Stars -> TON at the current rate; null while the rate is unknown. */
export const starsToTon = (stars: number): number | null => (tonUsd ? (stars * STAR_USD) / tonUsd : null);
export const currentTonUsd = () => tonUsd;
