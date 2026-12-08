// Client for our server (/api) and the public catalog at api.changes.tg.
// Thanks to @GiftChanges for this API (api.changes.tg).
// In the static build (GitHub Pages) the same calls run in the browser: src/static.

import type { MetaResponse, NftItem, RecentFilters, SearchQuery, SearchResponse } from '../shared/types.ts';
import { STATIC } from './env.ts';

const local = () => import('./static/search.ts');

export const CHANGES = 'https://api.changes.tg';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as T;
}

export function fetchMeta(signal?: AbortSignal): Promise<MetaResponse> {
  if (STATIC) return local().then((m) => m.fetchMeta());
  return getJson<MetaResponse>('/api/meta', signal);
}

export function queryToParams(q: SearchQuery): URLSearchParams {
  const p = new URLSearchParams();
  const set = (k: string, v: string | number | boolean | undefined | null) => {
    if (v === undefined || v === null || v === '' || v === false) return;
    p.set(k, v === true ? '1' : String(v));
  };
  set('tab', q.tab);
  set('gift', q.gift);
  set('model', q.model);
  set('backdrop', q.backdrop);
  set('symbol', q.symbol);
  set('num', q.num);
  set('sort', q.sort);
  set('order', q.order);
  set('forSale', q.forSale);
  if (q.markets?.length) set('markets', q.markets.join(','));
  set('priceMin', q.priceMin);
  set('priceMax', q.priceMax);
  if (q.priceMin != null || q.priceMax != null) set('priceCurrency', q.priceCurrency);
  if (q.payCurrencies?.length) set('pay', q.payCurrencies.join(','));
  set('crafted', q.crafted);
  set('mono', q.monochrome);
  set('stale', q.stale);
  set('copies', q.copies);
  set('unique', q.unique);
  set('chain', q.blockchain);
  if (q.ownerKinds?.length) set('owners', q.ownerKinds.join(','));
  return p;
}

export function search(q: SearchQuery, cursor: string | null, signal?: AbortSignal): Promise<SearchResponse> {
  if (STATIC) return local().then((m) => m.search(q, cursor));
  const p = queryToParams(q);
  if (cursor) p.set('cursor', cursor);
  return getJson<SearchResponse>(`/api/search?${p}`, signal);
}

export function fetchRecent(filters: RecentFilters, cursor: string | null, signal?: AbortSignal): Promise<SearchResponse> {
  if (STATIC) return local().then((m) => m.recent(cursor, filters));
  const p = new URLSearchParams();
  for (const k of ['gift', 'model', 'backdrop', 'symbol'] as const) if (filters[k]) p.set(k, filters[k]);
  if (cursor) p.set('cursor', cursor);
  return getJson<SearchResponse>(`/api/recent?${p}`, signal);
}

/** Model, backdrop and symbol of one number, for cards that came without them. */
export async function fetchAttrs(slug: string, signal?: AbortSignal): Promise<NftItem> {
  if (STATIC) {
    const item = await (await local()).attrs(slug);
    if (!item) throw new Error('404');
    return item;
  }
  return fetchNft(slug, signal);
}

export async function lookup(text: string, signal?: AbortSignal): Promise<SearchResponse> {
  if (STATIC) return (await local()).lookup(text);
  const res = await fetch('/api/lookup', { method: 'POST', body: text, signal });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as SearchResponse;
}

export async function fetchNft(slug: string, signal?: AbortSignal): Promise<NftItem> {
  if (STATIC) {
    const item = await (await local()).single(slug);
    if (!item) throw new Error('404');
    return item;
  }
  return getJson<NftItem>(`/api/nft/${encodeURIComponent(slug)}`, signal);
}

// ------------------------------------------------------------ catalog (api.changes.tg)

export interface CatalogModel {
  name: string;
  rarity: number;
  crafted?: boolean;
  rarityTier?: string | null;
}
export interface CatalogBackdrop {
  name: string;
  rarity?: number;
  hex: { centerColor: string; edgeColor: string; patternColor: string; textColor: string };
}
export interface CatalogSymbol {
  name: string;
  rarity: number;
}
export interface GiftDetail {
  gift: { name: string; id: string };
  models: CatalogModel[];
  backdrops: CatalogBackdrop[];
  symbols: CatalogSymbol[];
}

const detailCache = new Map<string, Promise<GiftDetail>>();
export function fetchGiftDetail(gift: string): Promise<GiftDetail> {
  let p = detailCache.get(gift);
  if (!p) {
    p = getJson<GiftDetail>(`${CHANGES}/gift/${encodeURIComponent(gift)}`);
    p.catch(() => detailCache.delete(gift));
    detailCache.set(gift, p);
  }
  return p;
}

let backdropsPromise: Promise<CatalogBackdrop[]> | null = null;
export function fetchAllBackdrops(): Promise<CatalogBackdrop[]> {
  if (!backdropsPromise) {
    backdropsPromise = getJson<CatalogBackdrop[]>(`${CHANGES}/backdrops`);
    backdropsPromise.catch(() => (backdropsPromise = null));
  }
  return backdropsPromise;
}

const enc = encodeURIComponent;
export const img = {
  original: (gift: string, size = 64) => `${CHANGES}/original/${enc(gift)}.png?size=${size}`,
  model: (gift: string, model: string, size = 256) => `${CHANGES}/model/${enc(gift)}/${enc(model)}.png?size=${size}`,
  modelLottie: (gift: string, model: string) => `${CHANGES}/model/${enc(gift)}/${enc(model)}.json`,
  originalLottie: (gift: string) => `${CHANGES}/original/${enc(gift)}.json`,
  symbol: (gift: string, symbol: string, size = 64) => `${CHANGES}/symbol/${enc(gift)}/${enc(symbol)}.png?size=${size}`,
  /** Rendered NFT (backdrop + pattern + model) from Fragment. */
  nft: (slug: string, size: 'small' | 'medium' | 'large' = 'medium') =>
    `https://nft.fragment.com/gift/${slug.toLowerCase()}.${size}.jpg`,
  /** Animated NFT (backdrop + pattern + model) from Fragment. */
  nftLottie: (slug: string) => `https://nft.fragment.com/gift/${slug.toLowerCase()}.lottie.json`,
};
