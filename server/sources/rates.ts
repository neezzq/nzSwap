// TON/USD rate for price conversion. Stars use Telegram's withdrawal rate.

import { cached, fetchJson } from '../http.ts';
import type { Rates } from '../../shared/types.ts';

/** USD paid out per Star when withdrawing (Telegram's published rate). */
export const STAR_USD = 0.013;

export const getRates = cached(5 * 60_000, async (): Promise<Rates> => {
  try {
    const r = await fetchJson<{ rates: { TON: { prices: { USD: number } } } }>(
      'https://tonapi.io/v2/rates?tokens=ton&currencies=usd',
      { retries: 1, timeoutMs: 8000 },
    );
    return { tonUsd: r.rates.TON.prices.USD, starUsd: STAR_USD };
  } catch {
    try {
      const r = await fetchJson<{ 'the-open-network': { usd: number } }>(
        'https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd',
        { retries: 1, timeoutMs: 8000 },
      );
      return { tonUsd: r['the-open-network'].usd, starUsd: STAR_USD };
    } catch {
      return { tonUsd: null, starUsd: STAR_USD };
    }
  }
});

/** Converts an amount to TON. Returns null when the TON rate is unknown. */
export function toTon(amount: number, currency: 'TON' | 'USDT' | 'STARS', rates: Rates): number | null {
  if (currency === 'TON') return amount;
  if (!rates.tonUsd) return null;
  const usd = currency === 'USDT' ? amount : amount * rates.starUsd;
  return usd / rates.tonUsd;
}
