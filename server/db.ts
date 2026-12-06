// SQLite storage (node:sqlite, built into Node 22.13+).
// Holds every NFT we have read from t.me (the search index), issued counts
// per collection, recently detected upgrades and model colour histograms.

import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const DB_PATH = resolve(process.env.DB_PATH || 'data/nzswap.db');
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS nfts (
  slug TEXT PRIMARY KEY COLLATE NOCASE,
  gift TEXT NOT NULL,
  num INTEGER NOT NULL,
  model TEXT,
  backdrop TEXT,
  symbol TEXT,
  model_rarity REAL,
  backdrop_rarity REAL,
  symbol_rarity REAL,
  owner_kind TEXT,
  owner_name TEXT,
  owner_address TEXT,
  footer TEXT,
  source TEXT NOT NULL,
  owner_at INTEGER,
  fetched_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS nfts_gift_num ON nfts (gift, num);
CREATE INDEX IF NOT EXISTS nfts_num ON nfts (num);
CREATE INDEX IF NOT EXISTS nfts_combo ON nfts (gift, model, backdrop, symbol);
CREATE INDEX IF NOT EXISTS nfts_backdrop ON nfts (backdrop);

CREATE TABLE IF NOT EXISTS collections (
  gift TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  issued INTEGER,
  total INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS upgrades (
  slug TEXT PRIMARY KEY COLLATE NOCASE,
  gift TEXT NOT NULL,
  num INTEGER NOT NULL,
  seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS upgrades_seen ON upgrades (seen_at DESC);

CREATE TABLE IF NOT EXISTS crawl_state (
  gift TEXT PRIMARY KEY,
  next_num INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS model_colors (
  gift TEXT NOT NULL,
  model TEXT NOT NULL,
  hist TEXT NOT NULL,
  PRIMARY KEY (gift, model)
);
`);

export interface NftRow {
  slug: string;
  gift: string;
  num: number;
  model: string | null;
  backdrop: string | null;
  symbol: string | null;
  model_rarity: number | null;
  backdrop_rarity: number | null;
  symbol_rarity: number | null;
  owner_kind: string | null;
  owner_name: string | null;
  owner_address: string | null;
  footer: string | null;
  /** Where the attributes came from: 'telegram' | 'fragment' | 'portals'. */
  source: string;
  /** When the owner was last read from t.me (null: never). */
  owner_at: number | null;
  fetched_at: number;
}

const upsertNftStmt = db.prepare(`
INSERT INTO nfts (slug, gift, num, model, backdrop, symbol, model_rarity, backdrop_rarity, symbol_rarity,
                  owner_kind, owner_name, owner_address, footer, source, owner_at, fetched_at)
VALUES (:slug, :gift, :num, :model, :backdrop, :symbol, :model_rarity, :backdrop_rarity, :symbol_rarity,
        :owner_kind, :owner_name, :owner_address, :footer, :source, :owner_at, :fetched_at)
ON CONFLICT (slug) DO UPDATE SET
  gift = excluded.gift, num = excluded.num, model = excluded.model, backdrop = excluded.backdrop,
  symbol = excluded.symbol,
  model_rarity = COALESCE(excluded.model_rarity, nfts.model_rarity),
  backdrop_rarity = COALESCE(excluded.backdrop_rarity, nfts.backdrop_rarity),
  symbol_rarity = COALESCE(excluded.symbol_rarity, nfts.symbol_rarity),
  owner_kind = CASE WHEN excluded.owner_at IS NOT NULL THEN excluded.owner_kind ELSE nfts.owner_kind END,
  owner_name = CASE WHEN excluded.owner_at IS NOT NULL THEN excluded.owner_name ELSE nfts.owner_name END,
  owner_address = CASE WHEN excluded.owner_at IS NOT NULL THEN excluded.owner_address ELSE nfts.owner_address END,
  footer = CASE WHEN excluded.owner_at IS NOT NULL THEN excluded.footer ELSE nfts.footer END,
  owner_at = COALESCE(excluded.owner_at, nfts.owner_at),
  source = CASE WHEN excluded.source = 'telegram' THEN 'telegram' ELSE nfts.source END,
  fetched_at = excluded.fetched_at
`);

export function upsertNft(row: NftRow) {
  upsertNftStmt.run({ ...row });
}

const getNftStmt = db.prepare('SELECT * FROM nfts WHERE slug = ?');
export function getNftRow(slug: string): NftRow | undefined {
  return getNftStmt.get(slug) as NftRow | undefined;
}

export function getNftRows(slugs: string[]): Map<string, NftRow> {
  const out = new Map<string, NftRow>();
  for (let i = 0; i < slugs.length; i += 200) {
    const chunk = slugs.slice(i, i + 200);
    const rows = db
      .prepare(`SELECT * FROM nfts WHERE slug IN (${chunk.map(() => '?').join(',')})`)
      .all(...chunk) as unknown as NftRow[];
    for (const r of rows) out.set(r.slug.toLowerCase(), r);
  }
  return out;
}

const countByGiftStmt = db.prepare('SELECT gift, COUNT(*) AS n FROM nfts WHERE model IS NOT NULL GROUP BY gift');
export function indexedCounts(): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of countByGiftStmt.all() as unknown as { gift: string; n: number }[]) m.set(r.gift, r.n);
  return m;
}

export interface CollectionRow {
  gift: string;
  slug: string;
  issued: number | null;
  total: number | null;
  updated_at: number;
}

export function getCollections(): Map<string, CollectionRow> {
  const rows = db.prepare('SELECT * FROM collections').all() as unknown as CollectionRow[];
  return new Map(rows.map((r) => [r.gift, r]));
}

const upsertCollectionStmt = db.prepare(`
INSERT INTO collections (gift, slug, issued, total, updated_at) VALUES (?, ?, ?, ?, ?)
ON CONFLICT (gift) DO UPDATE SET slug = excluded.slug, issued = excluded.issued,
  total = COALESCE(excluded.total, collections.total), updated_at = excluded.updated_at
`);
export function upsertCollection(gift: string, slug: string, issued: number | null, total: number | null) {
  upsertCollectionStmt.run(gift, slug, issued, total, Date.now());
}

export function upsertCollectionTotal(gift: string, total: number) {
  db.prepare('UPDATE collections SET total = ? WHERE gift = ?').run(total, gift);
}

const insertUpgradeStmt = db.prepare('INSERT OR IGNORE INTO upgrades (slug, gift, num, seen_at) VALUES (?, ?, ?, ?)');
export function insertUpgrades(gift: string, slug: string, from: number, to: number, at: number) {
  db.exec('BEGIN');
  try {
    for (let n = from; n <= to; n++) insertUpgradeStmt.run(`${slug}-${n}`, gift, n, at);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function pruneUpgrades(keep: number) {
  db.prepare(
    'DELETE FROM upgrades WHERE slug NOT IN (SELECT slug FROM upgrades ORDER BY seen_at DESC, num DESC LIMIT ?)',
  ).run(keep);
}

export function getCrawlNext(gift: string): number {
  const r = db.prepare('SELECT next_num FROM crawl_state WHERE gift = ?').get(gift) as { next_num: number } | undefined;
  return r?.next_num ?? 1;
}

export function setCrawlNext(gift: string, next: number) {
  db.prepare(
    'INSERT INTO crawl_state (gift, next_num) VALUES (?, ?) ON CONFLICT (gift) DO UPDATE SET next_num = excluded.next_num',
  ).run(gift, next);
}

export function getModelHists(): Map<string, number[]> {
  const rows = db.prepare('SELECT gift, model, hist FROM model_colors').all() as unknown as {
    gift: string;
    model: string;
    hist: string;
  }[];
  return new Map(rows.map((r) => [`${r.gift}\u0000${r.model}`, JSON.parse(r.hist) as number[]]));
}

export function saveModelHist(gift: string, model: string, hist: number[]) {
  db.prepare(
    'INSERT INTO model_colors (gift, model, hist) VALUES (?, ?, ?) ON CONFLICT (gift, model) DO UPDATE SET hist = excluded.hist',
  ).run(gift, model, JSON.stringify(hist));
}
