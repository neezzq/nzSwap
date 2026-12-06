// Active listings from the Portals marketplace public search (portal-market.com).
// Only public, unauthenticated endpoints are used.

import { Limiter, cached, fetchJson } from '../http.ts';
import type { Listing, NftItem } from '../../shared/types.ts';
import { giftSlug } from './changes.ts';

const API = 'https://portal-market.com/api';
const limiter = new Limiter(4, 120);

interface PortalsCollection {
  id: string;
  name: string;
  short_name: string;
  floor_price: string | null;
  supply: number | null;
  listed_count: number | null;
}

interface PortalsNft {
  tg_id: string;
  name: string;
  external_collection_number: number;
  price: string | null;
  status: string;
  listed_at: string | null;
  is_crafted?: boolean;
  attributes: { type: 'model' | 'symbol' | 'backdrop'; value: string; rarity_per_mille: number }[];
}

export const getPortalsCollections = cached(3 * 60_000, async () => {
  const res = await fetchJson<{ collections: PortalsCollection[] }>(`${API}/collections?limit=1000`, { limiter });
  return new Map(res.collections.map((c) => [c.name, c]));
});

export type PortalsSort =
  | 'listed_at desc'
  | 'price asc'
  | 'price desc'
  | 'external_collection_number asc'
  | 'external_collection_number desc'
  | 'model_rarity asc'
  | 'model_rarity desc'
  | 'name asc'
  | 'name desc';

export interface PortalsQuery {
  gift?: string;
  model?: string;
  backdrop?: string;
  symbol?: string;
  minTon?: number;
  maxTon?: number;
  sort: PortalsSort;
  offset: number;
  limit: number;
}

export async function searchPortals(q: PortalsQuery): Promise<{ items: NftItem[]; exhausted: boolean }> {
  const params = new URLSearchParams({
    offset: String(q.offset),
    limit: String(q.limit),
    sort_by: q.sort,
    status: 'listed',
  });
  if (q.gift) {
    const col = (await getPortalsCollections()).get(q.gift);
    if (!col) return { items: [], exhausted: true };
    params.set('collection_ids', col.id);
  }
  if (q.model) params.set('filter_by_models', q.model);
  if (q.backdrop) params.set('filter_by_backdrops', q.backdrop);
  if (q.symbol) params.set('filter_by_symbols', q.symbol);
  if (q.minTon != null) params.set('min_price', String(q.minTon));
  if (q.maxTon != null) params.set('max_price', String(q.maxTon));

  const res = await fetchJson<{ results: PortalsNft[] }>(`${API}/nfts/search?${params}`, { limiter });
  const items: NftItem[] = [];
  for (const r of res.results ?? []) {
    const price = r.price == null ? NaN : Number(r.price);
    if (r.status !== 'listed' || !Number.isFinite(price)) continue;
    const attr = (t: string) => {
      const a = r.attributes.find((x) => x.type === t);
      return a ? { name: a.value, rarity: a.rarity_per_mille != null ? a.rarity_per_mille : null } : null;
    };
    const listing: Listing = {
      market: 'portals',
      price,
      currency: 'TON',
      priceTon: price,
      listedAt: r.listed_at,
      url: 'https://t.me/portals',
    };
    items.push({
      // tg_id is sometimes a numeric id rather than the public slug
      slug: /^\d+$/.test(r.tg_id ?? '') || !r.tg_id ? `${giftSlug(r.name)}-${r.external_collection_number}` : r.tg_id,
      gift: r.name,
      num: r.external_collection_number,
      model: attr('model'),
      backdrop: attr('backdrop'),
      symbol: attr('symbol'),
      crafted: !!r.is_crafted,
      listing,
    });
  }
  return { items, exhausted: (res.results ?? []).length < q.limit };
}
