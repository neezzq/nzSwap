// Lots from Telegram's resale market, Portals, Getgems, MarketApp and Fragment,
// read through our lots service (market/; the Cloudflare Worker in proxy/ speaks
// the same contract). When the service is not ready or fails, the static search
// keeps to the public sources.

import { PROXY_URL } from '../env.ts';
import { findGift, giftSlug } from './sources.ts';
import type { Attr, Market, NftItem } from '../../shared/types.ts';

export class ProxyError extends Error {
  readonly code: string;
  readonly retryAfter: number | null;
  constructor(code: string, retryAfter: number | null = null) {
    super(`proxy: ${code}`);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

// ---------------------------------------------------------------- transport

let ready: Promise<boolean> | null = null;
let readyAt = 0;
const READY_TTL = 5 * 60_000;
const KEY_ERRORS = new Set(['key_missing', 'key_inactive', 'key_rejected']);

/** True when the service answers and is ready (`key`). Asked at most every 5 minutes. */
export function proxyReady(): Promise<boolean> {
  if (!PROXY_URL) return Promise.resolve(false);
  if (!ready || Date.now() - readyAt > READY_TTL) {
    readyAt = Date.now();
    ready = fetch(`${PROXY_URL}/health`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? (r.json() as Promise<{ key?: boolean }>) : null))
      .then((j) => !!j?.key)
      .catch(() => false);
  }
  return ready;
}

async function post<T>(path: string, query: Record<string, number | undefined>, body: object): Promise<T> {
  const url = new URL(PROXY_URL + path);
  for (const [k, v] of Object.entries(query)) if (v !== undefined) url.searchParams.set(k, String(v));
  let res: Response;
  try {
    // text/plain keeps this a "simple" request, so the browser sends no preflight.
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new ProxyError('unreachable');
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; retry_after?: number }) | null;
  if (!res.ok || !data) {
    const code = data?.error ?? `http_${res.status}`;
    if (KEY_ERRORS.has(code)) {
      ready = Promise.resolve(false);
      readyAt = Date.now();
    }
    throw new ProxyError(code, data?.retry_after ?? null);
  }
  return data;
}

// ---------------------------------------------------------------- API

interface NormAttr {
  name: string | null;
  rarity_percent: number | null;
}

export interface ProxyItem {
  provider?: string;
  price?: number;
  seller_price_ton?: number;
  sale_price_ton?: number;
  price_ton?: number;
  title?: string;
  number?: number;
  slug?: string;
  link?: string;
  listed_at?: string;
  date?: string;
  is_crafted?: boolean;
  attributes?: Record<string, unknown>;
  event_id?: string;
  normalized?: {
    gift?: {
      collection?: string | null;
      number?: number | null;
      slug?: string | null;
      attributes?: { model?: NormAttr; symbol?: NormAttr; backdrop?: NormAttr };
    };
    price?: { ton?: number | null; total_ton?: number | null; seller_ton?: number | null };
    market?: { provider?: string | null };
  };
}

export type AggregatorSort =
  | 'price asc'
  | 'price desc'
  | 'listed_at desc'
  | 'external_collection_number asc'
  | 'external_collection_number desc'
  | 'model_rarity asc'
  | 'model_rarity desc'
  | 'name asc'
  | 'name desc';

export interface AggregatorQuery {
  collections?: string[];
  models?: string[];
  symbols?: string[];
  backdrops?: string[];
  item_num_from?: number;
  item_num_to?: number;
  min_price?: number;
  max_price?: number;
  market?: string[];
  sort_by?: AggregatorSort;
}

export interface AggregatorPage {
  total: number | null;
  has_more: boolean;
  items: ProxyItem[];
  meta: {
    partial?: boolean;
    sort_unordered_providers?: string[];
    item_num_range_unsupported_providers?: string[];
  } | null;
}

/** Lots on sale across markets, one page. */
export const aggregator = (q: AggregatorQuery, page: number, limit: number) =>
  post<AggregatorPage>('/aggregator', { page, limit }, q);

export interface ActionsQuery {
  type?: 'listing' | 'buy' | 'change_price';
  collection?: string;
  model?: string;
  symbol?: string;
  backdrop?: string;
  min_price?: number;
  max_price?: number;
}

/**
 * Latest listings, newest first.
 * Leave limit out when paging: it caps each merged page, so the events past the
 * cap would never be served.
 */
export const actions = (q: ActionsQuery, page: number, limit?: number) =>
  post<{ items: ProxyItem[] }>('/actions', { page, limit }, q);

// ---------------------------------------------------------------- items

const PROVIDERS: Record<string, Market> = {
  telegram: 'telegram',
  portals: 'portals',
  portal: 'portals',
  tonnel: 'tonnel',
  mrkt: 'mrkt',
  getgems: 'getgems',
  marketapp: 'marketapp',
  fragment: 'fragment',
};

export function providerMarket(p: string | null | undefined): Market | null {
  return p ? (PROVIDERS[p.toLowerCase().replace(/[^a-z]/g, '')] ?? null) : null;
}

/** Where "Open on …" leads when the lot comes without its own link. */
const HOME: Record<Market, (slug: string) => string> = {
  telegram: (s) => `https://t.me/nft/${s}`,
  portals: () => 'https://t.me/portals',
  tonnel: () => 'https://t.me/tonnel_network_bot',
  mrkt: () => 'https://t.me/mrkt',
  getgems: () => 'https://getgems.io',
  marketapp: () => 'https://marketapp.ws',
  fragment: (s) => `https://fragment.com/gift/${s.toLowerCase()}`,
};

const finite = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const positive = (...vs: unknown[]): number | null => {
  for (const v of vs) {
    const n = finite(v);
    if (n != null && n > 0) return n;
  }
  return null;
};

function attrOf(it: ProxyItem, kind: 'model' | 'backdrop' | 'symbol'): Attr | null {
  const n = it.normalized?.gift?.attributes?.[kind];
  if (n?.name) return { name: n.name, rarity: finite(n.rarity_percent) };
  const raw = it.attributes?.[kind] ?? (kind === 'symbol' ? it.attributes?.pattern : undefined);
  if (typeof raw === 'string' && raw) return { name: raw, rarity: null };
  if (raw && typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name : typeof o.value === 'string' ? o.value : null;
    const permille = finite(o.rarity_permille);
    if (name) return { name, rarity: finite(o.rarity_percent) ?? (permille != null ? permille / 10 : null) };
  }
  return null;
}

/** Collection names as the aggregator writes them -> names in our catalog. */
const nameCache = new Map<string, string>();

async function catalogName(name: string): Promise<string> {
  const hit = nameCache.get(name);
  if (hit) return hit;
  const g = await findGift(name).catch(() => undefined);
  const out = g?.name ?? name;
  nameCache.set(name, out);
  return out;
}

/**
 * One lot or action -> NftItem with a listing. `kind` says which price to read:
 * a lot's ask, or the price recorded with a listing action.
 */
export async function toNftItem(it: ProxyItem, kind: 'lot' | 'action'): Promise<NftItem | null> {
  const market = providerMarket(it.normalized?.market?.provider ?? it.provider);
  if (!market) return null;
  const g = it.normalized?.gift;
  const rawName = g?.collection ?? it.title?.replace(/\s*#\d+\s*$/, '');
  const num = g?.number ?? it.number;
  if (!rawName || !num || !Number.isInteger(num)) return null;
  const gift = await catalogName(rawName);
  const slugIn = g?.slug ?? it.slug;
  const slug = slugIn && /^[\p{L}\p{N}]+-\d+$/u.test(slugIn) ? slugIn : `${giftSlug(gift)}-${num}`;
  const price =
    kind === 'lot'
      ? positive(it.seller_price_ton, it.sale_price_ton, it.price_ton, it.price, it.normalized?.price?.ton)
      : positive(it.price_ton, it.price, it.normalized?.price?.ton);
  if (price == null) return null;
  const link = typeof it.link === 'string' && /^https:\/\//.test(it.link) ? it.link : HOME[market](slug);
  return {
    slug,
    gift,
    num,
    model: attrOf(it, 'model'),
    backdrop: attrOf(it, 'backdrop'),
    symbol: attrOf(it, 'symbol'),
    crafted: !!it.is_crafted,
    listing: {
      market,
      price,
      currency: 'TON',
      priceTon: price,
      listedAt: it.listed_at ?? it.date ?? null,
      url: link,
    },
  };
}
