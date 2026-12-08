// Shared contracts between the server (server/) and the web app (src/).

export type Tab = 'gifts' | 'sales';
export type SortKey = 'number' | 'name' | 'price' | 'score' | 'date';
export type SortOrder = 'asc' | 'desc';
export type Currency = 'TON' | 'USDT' | 'STARS';
export type OwnerKind = 'account' | 'hidden' | 'blockchain';

/** Markets shown in the UI. Only some have a public data source. */
export type Market = 'telegram' | 'portals' | 'tonnel' | 'mrkt' | 'getgems' | 'marketapp' | 'fragment';
export const ALL_MARKETS: Market[] = ['telegram', 'portals', 'tonnel', 'mrkt', 'getgems', 'marketapp', 'fragment'];
/** Markets with a public data source, read without any key. */
export const AVAILABLE_MARKETS: Market[] = ['portals', 'fragment'];
/**
 * Markets read through our lots service (market/: Telegram resale over MTProto,
 * on-chain lots from tonapi.io, Portals) once it is up. Tonnel and MRKT have no
 * official open access, so they stay off.
 */
export const PROXY_MARKETS: Market[] = ['telegram', 'portals', 'getgems', 'marketapp', 'fragment'];
/** Markets a user can pick. */
export const SELECTABLE_MARKETS: Market[] = [...ALL_MARKETS];

export interface Attr {
  name: string;
  /** Rarity in percent (e.g. 1.5 means 1.5%). Null when unknown. */
  rarity: number | null;
}

export interface Owner {
  kind: OwnerKind;
  name?: string;
  address?: string;
}

export interface Listing {
  market: Market;
  price: number;
  currency: Currency;
  priceTon: number;
  listedAt: string | null;
  url: string;
}

export interface NftItem {
  /** Telegram slug, e.g. "PlushPepe-1". */
  slug: string;
  /** Gift (collection) name as used by api.changes.tg, e.g. "Plush Pepe". */
  gift: string;
  num: number;
  model: Attr | null;
  backdrop: Attr | null;
  symbol: Attr | null;
  crafted?: boolean;
  owner?: Owner | null;
  /** Owner wanted but t.me could not be asked right now (it limits requests). */
  ownerUnavailable?: boolean;
  /** "Gifted to … on …" line from t.me, when present. */
  footer?: string | null;
  listing?: Listing | null;
  /** True when t.me said this number does not exist (yet). */
  missing?: boolean;
  fetchedAt?: number;
  /** "Just upgraded" feed: when the scanner saw this number appear (ms). */
  seenAt?: number;
  /** seenAt is an estimate: the number appeared somewhere between two scans. */
  seenApprox?: boolean;
}

export type SearchMode = 'enumerate' | 'index' | 'market' | 'lookup' | 'recent';

export interface Coverage {
  indexed: number;
  total: number;
}

export interface SearchResponse {
  items: NftItem[];
  total: number | null;
  /** True when total is a lower bound or estimate. */
  totalApprox?: boolean;
  next: string | null;
  mode: SearchMode;
  coverage?: Coverage | null;
  /** i18n keys for notes the UI should show above the results. */
  notes?: string[];
  /** "Just upgraded" feed: numbers per gift in the whole feed, before filters. */
  counts?: Record<string, number>;
}

/** Filters of the "just upgraded" feed. */
export interface RecentFilters {
  gift?: string;
  model?: string;
  backdrop?: string;
  symbol?: string;
}

export interface GiftMeta {
  name: string;
  slug: string;
  id: string | null;
  /** Highest NFT number issued so far (numbers run 1..issued). */
  issued: number | null;
  /** Total supply that can be upgraded. */
  total: number | null;
  releasedAt: number | null;
  floorTon: number | null;
  listed: number | null;
}

export interface MetaResponse {
  gifts: GiftMeta[];
  totalIssued: number;
  listedTotal: number | null;
  rates: Rates;
  markets: { id: Market; available: boolean }[];
  updatedAt: number;
}

export interface Rates {
  /** USD per 1 TON. */
  tonUsd: number | null;
  /** USD per 1 Telegram Star. */
  starUsd: number;
}

/** Query accepted by GET /api/search. Arrays are comma separated in the URL. */
export interface SearchQuery {
  tab: Tab;
  gift?: string;
  model?: string;
  backdrop?: string;
  symbol?: string;
  /** "12" or "1-500". */
  num?: string;
  sort: SortKey;
  order: SortOrder;
  cursor?: string;
  forSale?: boolean;
  markets?: Market[];
  priceMin?: number;
  priceMax?: number;
  priceCurrency?: Currency;
  payCurrencies?: Currency[];
  crafted?: boolean;
  /** Minimum share (0..100) of the model's colour that matches the backdrop. */
  monochrome?: number;
  stale?: boolean;
  copies?: boolean;
  unique?: boolean;
  blockchain?: 'yes' | 'no';
  ownerKinds?: OwnerKind[];
}

export const PAGE_SIZE = 36;
