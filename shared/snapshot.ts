// Data the static (GitHub Pages) build reads from data/*.json. A scheduled
// GitHub Actions job (scripts/snapshot.ts) refreshes it, because the browser
// cannot read t.me or fragment.com pages itself.

export interface Snapshot {
  v: 1;
  updatedAt: number;
  /** Per gift name: highest issued number and total supply (from t.me, when known). */
  gifts: Record<string, { issued: number; total: number | null }>;
  /** Newly issued numbers seen between runs, newest first: [gift, from, to, seenAt]. */
  upgrades: [string, number, number, number][];
}

/** data/fragment.json: fixed-price Fragment lots per gift, [number, price in TON]. */
export interface FragmentLots {
  v: 1;
  updatedAt: number;
  lots: Record<string, [number, number][]>;
}
