// SQLite store of the lots on sale, plus a small key-value table for collector state.

import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.ts';
import { giftKey } from './util.ts';

/** Where a lot is for sale. Matches the Market ids of the web app. */
export type Provider = 'telegram' | 'portals' | 'getgems' | 'marketapp' | 'fragment';
export const PROVIDERS: Provider[] = ['telegram', 'portals', 'getgems', 'marketapp', 'fragment'];
export const ONCHAIN: Provider[] = ['getgems', 'marketapp', 'fragment'];

export interface Attr {
  name: string;
  /** Percent, e.g. 1.5 means 1.5%. */
  rarity: number | null;
}

export interface Lot {
  provider: Provider;
  slug: string;
  collection: string;
  number: number;
  model: Attr | null;
  backdrop: Attr | null;
  symbol: Attr | null;
  crafted: boolean;
  priceTon: number;
  priceStars: number | null;
  link: string | null;
}

fs.mkdirSync(config.dataDir, { recursive: true });
export const db = new DatabaseSync(config.dbFile);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS lots (
    provider TEXT NOT NULL,
    slug TEXT NOT NULL,
    collection TEXT NOT NULL,
    ckey TEXT NOT NULL,
    number INTEGER NOT NULL,
    model TEXT, model_rarity REAL,
    backdrop TEXT, backdrop_rarity REAL,
    symbol TEXT, symbol_rarity REAL,
    crafted INTEGER NOT NULL DEFAULT 0,
    price_ton REAL NOT NULL,
    price_stars INTEGER,
    link TEXT,
    listed_at INTEGER,
    seen_at INTEGER NOT NULL,
    PRIMARY KEY (provider, slug)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS lots_price ON lots (price_ton);
  CREATE INDEX IF NOT EXISTS lots_listed ON lots (listed_at) WHERE listed_at IS NOT NULL;
  CREATE INDEX IF NOT EXISTS lots_ckey ON lots (ckey, price_ton);
  CREATE INDEX IF NOT EXISTS lots_ckey_number ON lots (ckey, number);
  CREATE INDEX IF NOT EXISTS lots_ckey_model ON lots (ckey, model);
  CREATE INDEX IF NOT EXISTS lots_sweep ON lots (provider, ckey, seen_at);
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`);

// ---------------------------------------------------------------- kv

const kvGet = db.prepare('SELECT value FROM kv WHERE key = ?');
const kvSet = db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');

export function getState<T>(key: string): T | undefined {
  const row = kvGet.get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as T) : undefined;
}

export function setState(key: string, value: unknown) {
  kvSet.run(key, JSON.stringify(value));
}

// ---------------------------------------------------------------- lots

const COLS = `provider, slug, collection, ckey, number, model, model_rarity, backdrop, backdrop_rarity,
  symbol, symbol_rarity, crafted, price_ton, price_stars, link, listed_at, seen_at`;
const VALS = '?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?';
const UPDATE = `collection = excluded.collection, ckey = excluded.ckey, number = excluded.number,
  model = excluded.model, model_rarity = COALESCE(excluded.model_rarity, lots.model_rarity),
  backdrop = excluded.backdrop, backdrop_rarity = COALESCE(excluded.backdrop_rarity, lots.backdrop_rarity),
  symbol = excluded.symbol, symbol_rarity = COALESCE(excluded.symbol_rarity, lots.symbol_rarity),
  crafted = MAX(excluded.crafted, lots.crafted), price_ton = excluded.price_ton, price_stars = excluded.price_stars,
  link = excluded.link, seen_at = excluded.seen_at`;

// "exact": the source tells when the lot was listed. "approx": the time we first
// saw a new lot stands for it, and a known lot keeps the time it already has.
const upsertExact = db.prepare(
  `INSERT INTO lots (${COLS}) VALUES (${VALS}) ON CONFLICT (provider, slug) DO UPDATE SET ${UPDATE}, listed_at = excluded.listed_at`,
);
const upsertApprox = db.prepare(`INSERT INTO lots (${COLS}) VALUES (${VALS}) ON CONFLICT (provider, slug) DO UPDATE SET ${UPDATE}`);

/**
 * Saves lots seen now. `listedAt`: the listing time per lot (exact), or for
 * approx, the time given to lots we did not know yet (null: unknown).
 */
export function saveLots(lots: Lot[], mode: 'exact' | 'approx', listedAt: (l: Lot) => number | null) {
  const stmt = mode === 'exact' ? upsertExact : upsertApprox;
  const now = Date.now();
  db.exec('BEGIN');
  try {
    for (const l of lots) {
      stmt.run(
        l.provider,
        l.slug,
        l.collection,
        giftKey(l.collection),
        l.number,
        l.model?.name ?? null,
        l.model?.rarity ?? null,
        l.backdrop?.name ?? null,
        l.backdrop?.rarity ?? null,
        l.symbol?.name ?? null,
        l.symbol?.rarity ?? null,
        l.crafted ? 1 : 0,
        l.priceTon,
        l.priceStars,
        l.link,
        listedAt(l),
        now,
      );
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Is this lot already stored? */
const hasStmt = db.prepare('SELECT 1 FROM lots WHERE provider = ? AND slug = ?');
export const hasLot = (provider: Provider, slug: string) => !!hasStmt.get(provider, slug);

/** After a full pass over one collection: lots not seen since `since` are gone (sold or taken off sale). */
export function dropUnseen(providers: Provider[], collection: string, since: number): number {
  const marks = providers.map(() => '?').join(', ');
  const r = db
    .prepare(`DELETE FROM lots WHERE provider IN (${marks}) AND ckey = ? AND seen_at < ?`)
    .run(...providers, giftKey(collection), since);
  return Number(r.changes);
}

/** Collections that no longer exist at a source: drop their lots. */
export function dropCollectionsExcept(provider: Provider, keep: string[]): number {
  const keys = keep.map(giftKey);
  const all = db.prepare('SELECT DISTINCT ckey FROM lots WHERE provider = ?').all(provider) as { ckey: string }[];
  let n = 0;
  for (const { ckey } of all) {
    if (!keys.includes(ckey)) n += Number(db.prepare('DELETE FROM lots WHERE provider = ? AND ckey = ?').run(provider, ckey).changes);
  }
  return n;
}

/**
 * On-chain lots come without rarity and without the "crafted" mark: borrow them
 * from lots of the same model, backdrop or symbol seen on Telegram or Portals.
 */
export function backfillAttributes() {
  db.exec(`
    UPDATE lots SET model_rarity = (
      SELECT MAX(o.model_rarity) FROM lots o WHERE o.ckey = lots.ckey AND o.model = lots.model AND o.model_rarity IS NOT NULL)
    WHERE model_rarity IS NULL AND model IS NOT NULL AND provider IN ('getgems', 'marketapp', 'fragment');
    UPDATE lots SET backdrop_rarity = (
      SELECT MAX(o.backdrop_rarity) FROM lots o WHERE o.ckey = lots.ckey AND o.backdrop = lots.backdrop AND o.backdrop_rarity IS NOT NULL)
    WHERE backdrop_rarity IS NULL AND backdrop IS NOT NULL AND provider IN ('getgems', 'marketapp', 'fragment');
    UPDATE lots SET symbol_rarity = (
      SELECT MAX(o.symbol_rarity) FROM lots o WHERE o.ckey = lots.ckey AND o.symbol = lots.symbol AND o.symbol_rarity IS NOT NULL)
    WHERE symbol_rarity IS NULL AND symbol IS NOT NULL AND provider IN ('getgems', 'marketapp', 'fragment');
    UPDATE lots SET crafted = 1 WHERE crafted = 0 AND model IS NOT NULL AND provider IN ('getgems', 'marketapp', 'fragment') AND EXISTS (
      SELECT 1 FROM lots o WHERE o.ckey = lots.ckey AND o.model = lots.model AND o.crafted = 1);
  `);
}

export function countByProvider(): Record<string, number> {
  const rows = db.prepare('SELECT provider, COUNT(*) AS n FROM lots GROUP BY provider').all() as { provider: string; n: number }[];
  return Object.fromEntries(rows.map((r) => [r.provider, Number(r.n)]));
}
