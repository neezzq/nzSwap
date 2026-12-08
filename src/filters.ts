import { SELECTABLE_MARKETS, type Currency, type Market, type OwnerKind, type SearchQuery } from '../shared/types.ts';
import { STATIC } from './env.ts';

/** Everything the "More filters" sheet edits. */
export interface ExtraFilters {
  forSale: boolean;
  markets: Market[];
  price: boolean;
  priceCurrency: Currency;
  priceMin: string;
  priceMax: string;
  pay: boolean;
  payCurrencies: Currency[];
  crafted: boolean;
  mono: boolean;
  monoMatch: number;
  stale: boolean;
  copies: boolean;
  unique: boolean;
  chain: boolean;
  chainValue: 'yes' | 'no';
  owner: boolean;
  ownerKinds: OwnerKind[];
}

export interface Filters {
  gift: string | null;
  model: string | null;
  backdrop: string | null;
  symbol: string | null;
  num: string;
  extra: ExtraFilters;
}

export const defaultExtra: ExtraFilters = {
  forSale: false,
  markets: [...SELECTABLE_MARKETS],
  price: false,
  priceCurrency: 'TON',
  priceMin: '',
  priceMax: '',
  pay: false,
  payCurrencies: ['TON', 'USDT', 'STARS'],
  crafted: false,
  mono: false,
  monoMatch: 80,
  stale: false,
  copies: false,
  unique: false,
  chain: false,
  chainValue: 'yes',
  owner: false,
  ownerKinds: ['account', 'hidden', 'blockchain'],
};

export const emptyFilters: Filters = {
  gift: null,
  model: null,
  backdrop: null,
  symbol: null,
  num: '',
  extra: defaultExtra,
};

/** Filters that need an index of every NFT and its owner; the static build has none. */
const needsServer = (e: ExtraFilters) => (STATIC ? [] : [e.copies, e.unique, e.chain, e.owner]);

export function countExtra(e: ExtraFilters): number {
  return [e.forSale, e.price, e.pay, e.crafted, e.mono, e.stale, ...needsServer(e)].filter(Boolean).length;
}

/** True when every market a user can pick is picked: then the query names none. */
const allMarkets = (ms: Market[]) => SELECTABLE_MARKETS.every((m) => ms.includes(m));

const toNum = (s: string) => {
  const n = Number(s.replace(',', '.').replace(/\s/g, ''));
  return s.trim() && Number.isFinite(n) ? n : undefined;
};

/** Builds the API query from panel filters plus tab and sort. */
export function toQuery(f: Filters, base: Pick<SearchQuery, 'tab' | 'sort' | 'order'>): SearchQuery {
  const e = f.extra;
  return {
    ...base,
    gift: f.gift ?? undefined,
    model: f.model ?? undefined,
    backdrop: f.backdrop ?? undefined,
    symbol: f.symbol ?? undefined,
    num: f.num.trim() || undefined,
    forSale: e.forSale || undefined,
    markets: (e.forSale || base.tab === 'sales') && !allMarkets(e.markets) ? e.markets : undefined,
    priceMin: e.price ? toNum(e.priceMin) : undefined,
    priceMax: e.price ? toNum(e.priceMax) : undefined,
    priceCurrency: e.price ? e.priceCurrency : undefined,
    payCurrencies: e.pay ? e.payCurrencies : undefined,
    crafted: e.crafted || undefined,
    monochrome: e.mono ? e.monoMatch : undefined,
    stale: e.stale || undefined,
    copies: (!STATIC && e.copies) || undefined,
    unique: (!STATIC && e.unique) || undefined,
    blockchain: !STATIC && e.chain ? e.chainValue : undefined,
    ownerKinds: !STATIC && e.owner ? e.ownerKinds : undefined,
  };
}

// ---------------------------------------------------------- URL state

export function filtersToUrl(f: Filters, tab: string, sort: string, order: string): string {
  const p = new URLSearchParams();
  if (tab !== 'gifts') p.set('tab', tab);
  if (f.gift) p.set('gift', f.gift);
  if (f.model) p.set('model', f.model);
  if (f.backdrop) p.set('backdrop', f.backdrop);
  if (f.symbol) p.set('symbol', f.symbol);
  if (f.num) p.set('num', f.num);
  p.set('sort', sort);
  p.set('order', order);
  const changed = (Object.keys(defaultExtra) as (keyof ExtraFilters)[]).filter(
    (k) => JSON.stringify(f.extra[k]) !== JSON.stringify(defaultExtra[k]),
  );
  if (changed.length) p.set('x', JSON.stringify(Object.fromEntries(changed.map((k) => [k, f.extra[k]]))));
  const s = p.toString();
  return s ? `?${s}` : location.pathname;
}

export function filtersFromUrl(): { filters: Filters; tab?: string; sort?: string; order?: string } | null {
  const p = new URLSearchParams(location.search);
  if (![...p.keys()].length) return null;
  let extra = defaultExtra;
  try {
    const x = p.get('x');
    if (x) extra = { ...defaultExtra, ...(JSON.parse(x) as Partial<ExtraFilters>) };
  } catch {
    /* ignore a broken link */
  }
  return {
    filters: {
      gift: p.get('gift'),
      model: p.get('model'),
      backdrop: p.get('backdrop'),
      symbol: p.get('symbol'),
      num: p.get('num') ?? '',
      extra,
    },
    tab: p.get('tab') ?? undefined,
    sort: p.get('sort') ?? undefined,
    order: p.get('order') ?? undefined,
  };
}
