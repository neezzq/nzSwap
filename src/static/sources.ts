// Public data sources the browser can read directly (they allow cross-origin
// requests), plus the snapshot the GitHub Actions job publishes next to the site.
//
// Gift catalog, models, backdrops and patterns: thanks to @GiftChanges for this
// API (api.changes.tg).

import { Pool, getJson, memo, memoBy } from './net.ts';
import { findIssued } from '../../shared/issued.ts';
import { hueHistogram } from '../../shared/colors.ts';
import { type GiftFingerprints, type Lottie, readNftLottie } from '../../shared/lottie.ts';
import type { FragmentLots, Snapshot, UpgradeAttrs } from '../../shared/snapshot.ts';
import type { Attr, Listing, NftItem, Rates } from '../../shared/types.ts';

const CHANGES = 'https://api.changes.tg';
const PORTALS = 'https://portal-market.com/api';
const NFT_CDN = 'https://nft.fragment.com/gift';
export const STAR_USD = 0.013;

const changesPool = new Pool(6);
const portalsPool = new Pool(4);
const cdnPool = new Pool(12);

/** Telegram slug prefix: "Durov's Cap" -> "DurovsCap". */
export const giftSlug = (name: string) => name.replace(/[^\p{L}\p{N}]/gu, '');

// ---------------------------------------------------------------- catalog

export interface GiftInfo {
  name: string;
  slug: string;
  id: string | null;
  issued: number | null;
  total: number | null;
  releasedAt: number | null;
}

const getBase = memo(10 * 60_000, async () => {
  const [names, nameToId, dates] = await Promise.all([
    getJson<string[]>(`${CHANGES}/gifts`, { pool: changesPool }),
    getJson<Record<string, string>>(`${CHANGES}/names`, { pool: changesPool }),
    getJson<{ id: string; releasedAt?: number | null }[]>(`${CHANGES}/dates`, { pool: changesPool }).catch(() => []),
  ]);
  const released = new Map(dates.map((d) => [String(d.id), d.releasedAt ?? null]));
  return names.map((name) => {
    const id = nameToId[name] ?? null;
    return { name, slug: giftSlug(name), id, releasedAt: (id && released.get(id)) || null };
  });
});

export const getCrafted = memo(15 * 60_000, async () => {
  const res = await getJson<{ gifts: { name: string; craftedModels: { name: string }[] }[] }>(`${CHANGES}/crafts`, {
    pool: changesPool,
  });
  return new Map((res.gifts ?? []).map((g) => [g.name, new Set(g.craftedModels.map((m) => m.name))]));
});

const getBackdrops = memo(60 * 60_000, () =>
  getJson<{ name: string; hex: { centerColor: string; edgeColor: string } }[]>(`${CHANGES}/backdrops`, { pool: changesPool }),
);

export const getBackdropCenters = async () => new Map((await getBackdrops()).map((b) => [b.name, b.hex.centerColor]));

const getBackdropsByColor = memo(60 * 60_000, async () =>
  new Map((await getBackdrops()).map((b) => [`${b.hex.centerColor}|${b.hex.edgeColor}`.toLowerCase(), b.name])),
);

interface Rarities {
  m: Map<string, number>;
  b: Map<string, number>;
  s: Map<string, number>;
}

/** Rarity (percent) of a gift's models, backdrops and symbols. */
export const getRarities = memoBy<string, Rarities>(30 * 60_000, async (gift) => {
  type Named = { name: string; rarity?: number | null }[];
  const d = await getJson<{ models: Named; backdrops: Named; symbols: Named }>(`${CHANGES}/gift/${encodeURIComponent(gift)}`, {
    pool: changesPool,
  });
  const map = (xs: Named) => new Map(xs.map((x) => [x.name, x.rarity ?? NaN]));
  return { m: map(d.models), b: map(d.backdrops), s: map(d.symbols) };
});

// ---------------------------------------------------------------- snapshot

const dataUrl = (file: string) => `${import.meta.env.BASE_URL}data/${file}?t=${Math.floor(Date.now() / 300_000)}`;

export const getSnapshot = memo(5 * 60_000, () => getJson<Snapshot>(dataUrl('snapshot.json'), { retries: 1 }).catch(() => null));

export const getFragmentLots = memo(5 * 60_000, () =>
  getJson<FragmentLots>(dataUrl('fragment.json'), { retries: 1 }).catch(() => null),
);

/** Model, backdrop and symbol of the feed's numbers, recognised by the scheduled job. */
export const getUpgradeAttrs = memo(5 * 60_000, () =>
  getJson<UpgradeAttrs>(dataUrl('upgrades.json'), { retries: 1 }).catch(() => null),
);

/** A gift's model and symbol fingerprints (scripts/attrs.ts), null until the job has indexed it. */
const getGiftFingerprints = memoBy<string, GiftFingerprints | null>(30 * 60_000, (gift) =>
  getJson<GiftFingerprints>(dataUrl(`fp/${giftSlug(gift).toLowerCase()}.json`), { retries: 1 }).catch(() => null),
);

export type AttrNames = [model: string | null, backdrop: string | null, symbol: string | null];

/** Names recognised in this browser, by "gift#number". */
export const detected = new Map<string, AttrNames>();

/**
 * Model, backdrop and symbol read from the NFT's animation on nft.fragment.com
 * (about 70 KB). Null where not recognised, e.g. a gift the job has not indexed.
 */
export const detectNft = memoBy<string, AttrNames>(
  24 * 3600_000,
  async (key) => {
    const [gift, n] = key.split('#');
    const [lottie, fps, colors] = await Promise.all([
      getJson<Lottie>(`${NFT_CDN}/${giftSlug(gift).toLowerCase()}-${n}.lottie.json`, { pool: cdnPool, retries: 1 }),
      getGiftFingerprints(gift),
      getBackdropsByColor(),
    ]);
    const info = readNftLottie(lottie);
    const names: AttrNames = [
      (info.model && fps?.m[info.model]) || null,
      colors.get(`${info.center}|${info.edge}`) ?? null,
      (info.symbol && fps?.s[info.symbol]) || null,
    ];
    if (names.every(Boolean)) detected.set(key, names);
    return names;
  },
  3000,
);

/** Fills model, backdrop and symbol (with rarity) from names. */
export async function withAttrs(item: NftItem, names: AttrNames): Promise<NftItem> {
  const [rar, crafted] = await Promise.all([
    getRarities(item.gift).catch(() => null),
    getCrafted().catch(() => new Map<string, Set<string>>()),
  ]);
  const attr = (name: string | null, m: Map<string, number> | undefined): Attr | null => {
    if (!name) return null;
    const r = m?.get(name);
    return { name, rarity: r != null && Number.isFinite(r) ? r : null };
  };
  return {
    ...item,
    model: attr(names[0], rar?.m),
    backdrop: attr(names[1], rar?.b),
    symbol: attr(names[2], rar?.s),
    crafted: !!(names[0] && crafted.get(item.gift)?.has(names[0])),
  };
}

// ---------------------------------------------------------------- issued counts

/**
 * True when the NFT picture exists. Missing pictures answer 404 without CORS
 * headers, so the browser reports them as a failed request; a rare network
 * error reads the same way, which at worst hides the newest numbers for a minute.
 */
async function nftExists(slug: string, n: number): Promise<boolean> {
  try {
    const res = await cdnPool.run(() => fetch(`${NFT_CDN}/${slug.toLowerCase()}-${n}.small.jpg`, { method: 'HEAD' }));
    return res.ok;
  } catch {
    return false;
  }
}

export { nftExists };

/** Highest number seen in this browser, so each check starts from there. */
const latestIssued = new Map<string, number>();

/** Issued count checked live, starting from the latest known value. */
export const liveIssued = memoBy<string, number>(60_000, async (name) => {
  const snap = await getSnapshot();
  const seed = Math.max(snap?.gifts[name]?.issued ?? 0, latestIssued.get(name) ?? 0);
  const issued = await findIssued(seed, (n) => nftExists(giftSlug(name), n));
  latestIssued.set(name, Math.max(issued, latestIssued.get(name) ?? 0));
  return issued;
});

/** Every upgradable gift, oldest release first, with issued counts. */
export async function getCatalog(): Promise<GiftInfo[]> {
  const [base, snap] = await Promise.all([getBase(), getSnapshot()]);
  const gifts = base.map((g) => ({
    ...g,
    issued: Math.max(snap?.gifts[g.name]?.issued ?? 0, latestIssued.get(g.name) ?? 0) || null,
    total: snap?.gifts[g.name]?.total ?? null,
  }));
  // Collections the snapshot does not know yet (new releases) are counted live.
  const unknown = gifts.filter((g) => g.issued == null);
  if (unknown.length && unknown.length <= 12) {
    await Promise.all(unknown.map(async (g) => (g.issued = (await liveIssued(g.name).catch(() => 0)) || null)));
  } else if (unknown.length) {
    for (const g of unknown) void liveIssued(g.name).catch(() => 0);
  }
  return gifts.sort((a, b) => (a.releasedAt ?? Infinity) - (b.releasedAt ?? Infinity) || a.name.localeCompare(b.name));
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export async function findGift(nameOrSlug: string): Promise<GiftInfo | undefined> {
  const key = norm(nameOrSlug);
  return (await getCatalog()).find((g) => norm(g.name) === key || norm(g.slug) === key);
}

// ---------------------------------------------------------------- Portals

interface PortalsCollection {
  id: string;
  name: string;
  floor_price: string | null;
  listed_count: number | null;
}

interface PortalsNft {
  tg_id: string | null;
  name: string;
  external_collection_number: number;
  price: string | null;
  status: string;
  listed_at: string | null;
  is_crafted?: boolean;
  attributes: { type: 'model' | 'symbol' | 'backdrop'; value: string; rarity_per_mille: number | null }[];
}

export const getPortalsCollections = memo(3 * 60_000, async () => {
  const res = await getJson<{ collections: PortalsCollection[] }>(`${PORTALS}/collections?limit=1000`, { pool: portalsPool });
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
  /** Numbers containing these digits (Portals matches a substring). */
  number?: number;
  sort: PortalsSort;
  offset: number;
  limit: number;
  /** "listed" (default): lots on sale. "any": also gifts kept on Portals but not listed. */
  status?: 'listed' | 'any';
}

export async function searchPortals(q: PortalsQuery): Promise<{ items: NftItem[]; exhausted: boolean }> {
  const params = new URLSearchParams({ offset: String(q.offset), limit: String(q.limit), sort_by: q.sort });
  if (q.status !== 'any') params.set('status', 'listed');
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
  if (q.number != null) params.set('external_collection_number', String(q.number));
  const res = await getJson<{ results: PortalsNft[] }>(`${PORTALS}/nfts/search?${params}`, { pool: portalsPool });
  const raw = res.results ?? [];
  const items: NftItem[] = [];
  for (const r of raw) {
    const price = r.price == null ? NaN : Number(r.price);
    const listed = r.status === 'listed' && Number.isFinite(price);
    if (q.status !== 'any' && !listed) continue;
    const attr = (t: string) => {
      const a = r.attributes?.find((x) => x.type === t);
      return a ? { name: a.value, rarity: a.rarity_per_mille ?? null } : null;
    };
    const listing: Listing | null = listed
      ? { market: 'portals', price, currency: 'TON', priceTon: price, listedAt: r.listed_at, url: 'https://t.me/portals' }
      : null;
    items.push({
      // tg_id is sometimes a numeric id rather than the public slug
      slug: r.tg_id && !/^\d+$/.test(r.tg_id) ? r.tg_id : `${giftSlug(r.name)}-${r.external_collection_number}`,
      gift: r.name,
      num: r.external_collection_number,
      model: attr('model'),
      backdrop: attr('backdrop'),
      symbol: attr('symbol'),
      crafted: !!r.is_crafted,
      listing,
    });
  }
  return { items, exhausted: raw.length < q.limit };
}

/** The gift with this exact number if Portals holds it (listed or not). */
export const portalsByNumber = memoBy<string, NftItem | null>(5 * 60_000, async (key) => {
  const [gift, n] = key.split('#');
  const num = Number(n);
  // Portals matches numbers as substrings; the smallest match is the number itself.
  const res = await searchPortals({ gift, number: num, sort: 'external_collection_number asc', offset: 0, limit: 1, status: 'any' });
  const it = res.items[0];
  return it && it.num === num ? it : null;
});

// ---------------------------------------------------------------- rates

export const getRates = memo(5 * 60_000, async (): Promise<Rates> => {
  try {
    const r = await getJson<{ rates: { TON: { prices: { USD: number } } } }>(
      'https://tonapi.io/v2/rates?tokens=ton&currencies=usd',
      { retries: 1 },
    );
    return { tonUsd: r.rates.TON.prices.USD, starUsd: STAR_USD };
  } catch {
    try {
      const r = await getJson<{ 'the-open-network': { usd: number } }>(
        'https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd',
        { retries: 1 },
      );
      return { tonUsd: r['the-open-network'].usd, starUsd: STAR_USD };
    } catch {
      return { tonUsd: null, starUsd: STAR_USD };
    }
  }
});

export function toTon(amount: number, currency: 'TON' | 'USDT' | 'STARS', rates: Rates): number | null {
  if (currency === 'TON') return amount;
  if (!rates.tonUsd) return null;
  const usd = currency === 'USDT' ? amount : amount * rates.starUsd;
  return usd / rates.tonUsd;
}

// ---------------------------------------------------------------- model colours

/** Hue histogram of a model's 64px picture, drawn on a canvas. */
export const modelHist = memoBy<string, number[] | null>(24 * 3600_000, (key) => {
  const [gift, model] = key.split('\u0000');
  return new Promise((resolve) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = im.naturalWidth || 64;
        c.height = im.naturalHeight || 64;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(im, 0, 0);
        resolve(hueHistogram(ctx.getImageData(0, 0, c.width, c.height)));
      } catch {
        resolve(null);
      }
    };
    im.onerror = () => resolve(null);
    im.src = `${CHANGES}/model/${encodeURIComponent(gift)}/${encodeURIComponent(model)}.png?size=64`;
  });
});
