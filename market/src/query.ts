// The two read routes, with the same request and answer shapes as the
// Cloudflare proxy (proxy/worker.js), so the web app reads either one.

import { db, ONCHAIN, PROVIDERS, type Provider } from './db.ts';
import { status } from './status.ts';
import { giftKey } from './util.ts';

type Body = Record<string, unknown>;

// ---------------------------------------------------------------- input

function str(v: unknown, max = 200): string | undefined {
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t && t.length <= max ? t : undefined;
}

function strs(v: unknown, maxItems = 40): string[] | undefined {
  const list = typeof v === 'string' ? [v] : Array.isArray(v) ? v : [];
  const out: string[] = [];
  for (const s of list) {
    const t = str(s, 120);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= maxItems) break;
  }
  return out.length ? out : undefined;
}

function num(v: unknown, min: number, max: number): number | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

const int = (v: unknown, min: number, max: number) => {
  const n = num(v, min, max);
  return n !== undefined && Number.isInteger(n) ? n : undefined;
};

/** Market names the web app and the Swift Gifts API use -> our providers. */
function providers(v: unknown): Provider[] {
  const out = new Set<Provider>();
  for (const m of strs(v, 12) ?? []) {
    const k = m.toLowerCase();
    if ((PROVIDERS as string[]).includes(k)) out.add(k as Provider);
    else if (k === 'onchain') ONCHAIN.forEach((p) => out.add(p));
    else if (k === 'offchain') ['telegram', 'portals'].forEach((p) => out.add(p as Provider));
    else if (k === 'markets') PROVIDERS.forEach((p) => out.add(p));
  }
  return out.size ? [...out] : PROVIDERS;
}

const SORTS: Record<string, string> = {
  'price asc': 'price_ton ASC',
  'price desc': 'price_ton DESC',
  'listed_at desc': 'listed_at DESC NULLS LAST',
  'external_collection_number asc': 'number ASC',
  'external_collection_number desc': 'number DESC',
  'model_rarity asc': 'model_rarity ASC NULLS LAST',
  'model_rarity desc': 'model_rarity DESC NULLS LAST',
  'name asc': 'collection ASC, number ASC',
  'name desc': 'collection DESC, number DESC',
};

/** WHERE clause and its parameters for the filters both routes share. */
function filters(b: Body, list: boolean) {
  const where: string[] = [];
  const args: (string | number)[] = [];
  const any = (col: string, values: string[] | undefined) => {
    if (!values) return;
    where.push(`${col} IN (${values.map(() => '?').join(', ')})`);
    args.push(...values);
  };
  if (list) {
    any('ckey', strs(b.collections)?.map(giftKey));
    any('model', strs(b.models));
    any('symbol', strs(b.symbols));
    any('backdrop', strs(b.backdrops));
  } else {
    any('ckey', strs(b.collection)?.map(giftKey));
    any('model', strs(b.model));
    any('symbol', strs(b.symbol));
    any('backdrop', strs(b.backdrop));
  }
  const from = int(b.item_num_from, 0, 1e7);
  const to = int(b.item_num_to, 0, 1e7);
  const exact = int(b.number, 1, 1e7);
  if (from !== undefined) where.push('number >= ?'), args.push(from);
  if (to !== undefined) where.push('number <= ?'), args.push(to);
  if (exact !== undefined) where.push('number = ?'), args.push(exact);
  const min = num(b.min_price, 0, 1e9);
  const max = num(b.max_price, 0, 1e9);
  if (min !== undefined) where.push('price_ton >= ?'), args.push(min);
  if (max !== undefined) where.push('price_ton <= ?'), args.push(max);
  return { where, args };
}

// ---------------------------------------------------------------- output

interface Row {
  provider: Provider;
  slug: string;
  collection: string;
  number: number;
  model: string | null;
  model_rarity: number | null;
  backdrop: string | null;
  backdrop_rarity: number | null;
  symbol: string | null;
  symbol_rarity: number | null;
  crafted: number;
  price_ton: number;
  price_stars: number | null;
  link: string | null;
  listed_at: number | null;
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;
const attr = (name: string | null, rarity: number | null) => ({ name, rarity_percent: rarity });

function item(r: Row) {
  const price = round(r.price_ton);
  const listed = r.listed_at != null ? new Date(r.listed_at).toISOString() : undefined;
  return {
    provider: r.provider,
    price,
    price_ton: price,
    price_stars: r.price_stars ?? undefined,
    title: `${r.collection} #${r.number}`,
    number: r.number,
    slug: r.slug,
    link: r.link ?? undefined,
    listed_at: listed,
    is_crafted: !!r.crafted,
    event_id: listed ? `${r.provider}:${r.slug}:${r.listed_at}` : undefined,
    normalized: {
      gift: {
        collection: r.collection,
        number: r.number,
        slug: r.slug,
        attributes: {
          model: attr(r.model, r.model_rarity),
          backdrop: attr(r.backdrop, r.backdrop_rarity),
          symbol: attr(r.symbol, r.symbol_rarity),
        },
      },
      price: { ton: price },
      market: { provider: r.provider },
    },
  };
}

const SOURCE_OF: Record<Provider, keyof typeof status> = {
  telegram: 'telegram',
  portals: 'portals',
  getgems: 'tonapi',
  marketapp: 'tonapi',
  fragment: 'tonapi',
};

/** Providers asked for whose first full round is not done yet. */
function incomplete(list: Provider[]): Provider[] {
  return list.filter((p) => {
    const s = status[SOURCE_OF[p]];
    return s.enabled && !s.ready;
  });
}

// ---------------------------------------------------------------- routes

export function aggregator(params: URLSearchParams, b: Body) {
  const page = int(params.get('page'), 0, 1000) ?? 0;
  const limit = int(params.get('limit'), 1, 100) ?? 60;
  const list = providers(b.market);
  const { where, args } = filters(b, true);
  where.unshift(`provider IN (${list.map(() => '?').join(', ')})`);
  args.unshift(...list);
  const order = SORTS[String(b.sort_by)] ?? SORTS['listed_at desc'];
  const w = `WHERE ${where.join(' AND ')}`;
  const total = Number((db.prepare(`SELECT COUNT(*) AS n FROM lots ${w}`).get(...args) as { n: number }).n);
  const rows = db
    .prepare(`SELECT * FROM lots ${w} ORDER BY ${order}, slug, provider LIMIT ? OFFSET ?`)
    .all(...args, limit, page * limit) as unknown as Row[];
  const partial = incomplete(list);
  return {
    total,
    has_more: (page + 1) * limit < total,
    items: rows.map(item),
    meta: {
      partial: partial.length > 0,
      partial_providers: partial,
      // Listing time is known exactly on Portals, and as "first seen" elsewhere.
      sort_unordered_providers: [] as string[],
      item_num_range_unsupported_providers: [] as string[],
    },
  };
}

/** Newest listings first. Only "listing" is kept; buys and price changes are not tracked. */
export function actions(params: URLSearchParams, b: Body) {
  const type = str(b.type) ?? 'listing';
  if (type !== 'listing') return { type, page: 0, items: [] };
  const page = int(params.get('page'), 0, 35) ?? 0;
  const limit = int(params.get('limit'), 1, 100) ?? 50;
  const market = str(b.market);
  const list = market ? providers(market) : PROVIDERS;
  const { where, args } = filters(b, false);
  where.unshift('listed_at IS NOT NULL', `provider IN (${list.map(() => '?').join(', ')})`);
  args.unshift(...list);
  const rows = db
    .prepare(`SELECT * FROM lots WHERE ${where.join(' AND ')} ORDER BY listed_at DESC, slug LIMIT ? OFFSET ?`)
    .all(...args, limit, page * limit) as unknown as Row[];
  return { type, page, items: rows.map(item) };
}
