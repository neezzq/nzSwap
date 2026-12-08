// Data the static (GitHub Pages) build reads from data/*.json. A scheduled
// GitHub Actions job (scripts/snapshot.ts) refreshes it, because the browser
// cannot read t.me or fragment.com pages itself.

export interface Snapshot {
  v: 1;
  updatedAt: number;
  /** Per gift name: highest issued number and total supply (from t.me, when known). */
  gifts: Record<string, { issued: number; total: number | null }>;
  /**
   * Newly issued numbers seen between runs, newest first:
   * [gift, from, to, seenAt, sinceAt]. The numbers appeared between sinceAt
   * (the previous run; missing in older files) and seenAt.
   */
  upgrades: UpgradeRange[];
}

export type UpgradeRange = [string, number, number, number, number?];

/** data/fragment.json: fixed-price Fragment lots per gift, [number, price in TON]. */
export interface FragmentLots {
  v: 1;
  updatedAt: number;
  lots: Record<string, [number, number][]>;
}

/** data/fp.json: what the job needs to carry the fingerprint index over to its next run. */
export interface FingerprintIndex {
  v: 1;
  /** Pattern (symbol) name -> fingerprint; a symbol looks the same in every gift. */
  symbols: Record<string, string>;
  /** Per gift: the signature of its model and symbol lists, and model fingerprint -> name. */
  gifts: Record<string, { sig: string; m: Record<string, string> }>;
}

/** data/upgrades.json: model, backdrop and symbol names of numbers in the feed. */
export interface UpgradeAttrs {
  v: 1;
  updatedAt: number;
  /** gift -> number -> [model, backdrop, symbol]. */
  attrs: Record<string, Record<string, [string, string, string]>>;
}
