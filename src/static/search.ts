// Search for the static build, run in the browser. Same contract as the
// server's /api endpoints (see server/search.ts), with what public sources allow:
//  - enumerate: numbers 1..issued in every collection (counts from the snapshot);
//  - market: Portals lots live, Fragment lots from the snapshot;
//  - attribute filters on the Gifts tab: gifts held on Portals (listed or not),
//    since there is no index of every NFT without a server.

import {
  type GiftInfo,
  type PortalsSort,
  findGift,
  getBackdropCenters,
  getCatalog,
  getCrafted,
  getFragmentLots,
  getPortalsCollections,
  getRates,
  getSnapshot,
  giftSlug,
  liveIssued,
  modelHist,
  nftExists,
  portalsByNumber,
  searchPortals,
  toTon,
} from './sources.ts';
import { decodeCursor, encodeCursor } from './net.ts';
import { backdropMatch } from '../../shared/colors.ts';
import {
  ALL_MARKETS,
  AVAILABLE_MARKETS,
  PAGE_SIZE,
  type GiftMeta,
  type MetaResponse,
  type NftItem,
  type SearchQuery,
  type SearchResponse,
} from '../../shared/types.ts';

/** "12" -> [12, 12], "1-500" -> [1, 500], "100-" -> [100, ∞). */
export function parseRange(s: string | undefined): [number, number] {
  if (!s) return [1, Infinity];
  const m = s.replace(/\s/g, '').match(/^#?(\d*)(?:([-–—])(\d*))?$/);
  if (!m) return [1, Infinity];
  const a = m[1] ? Number(m[1]) : 1;
  if (!m[2]) return m[1] ? [a, a] : [1, Infinity];
  const b = m[3] ? Number(m[3]) : Infinity;
  return a <= b ? [Math.max(1, a), b] : [Math.max(1, b), a];
}

const bare = (g: GiftInfo, n: number): NftItem => ({
  slug: `${g.slug}-${n}`,
  gift: g.name,
  num: n,
  model: null,
  backdrop: null,
  symbol: null,
});

// ---------------------------------------------------------------- meta

export async function fetchMeta(): Promise<MetaResponse> {
  const [gifts, rates, portals] = await Promise.all([getCatalog(), getRates(), getPortalsCollections().catch(() => null)]);
  const out: GiftMeta[] = gifts.map((g) => {
    const p = portals?.get(g.name);
    return { ...g, floorTon: p?.floor_price != null ? Number(p.floor_price) : null, listed: p?.listed_count ?? null };
  });
  return {
    gifts: out,
    totalIssued: gifts.reduce((s, g) => s + (g.issued ?? 0), 0),
    listedTotal: portals ? [...portals.values()].reduce((s, c) => s + (c.listed_count ?? 0), 0) : null,
    rates,
    markets: ALL_MARKETS.map((id) => ({ id, available: AVAILABLE_MARKETS.includes(id) })),
    updatedAt: Date.now(),
  };
}

// ---------------------------------------------------------------- entry point

const ATTRS = (q: SearchQuery) => !!(q.model || q.backdrop || q.symbol || q.crafted || q.monochrome || q.sort === 'score');
const NEEDS_INDEX = (q: SearchQuery) => !!(q.unique || q.copies || q.blockchain || q.ownerKinds?.length);

export async function search(query: SearchQuery, cursor: string | null): Promise<SearchResponse> {
  const q: SearchQuery = { ...query, cursor: cursor ?? undefined };
  let gifts = (await getCatalog()).filter((g) => g.issued);
  if (q.gift) {
    const g = await findGift(q.gift);
    if (!g) return { items: [], total: 0, next: null, mode: 'enumerate' };
    g.issued = Math.max(g.issued ?? 0, await liveIssued(g.name).catch(() => 0)) || null;
    gifts = g.issued ? [g] : [];
    q.gift = g.name;
  }
  const notes = NEEDS_INDEX(q) ? ['note.staticUnsupported'] : [];
  let res: SearchResponse;
  if (q.tab === 'sales' || q.forSale || q.sort === 'price' || q.stale) res = await searchMarket(q, 'listed');
  else if (ATTRS(q)) res = await searchMarket(q, 'any');
  else res = enumerate(q, gifts);
  res.notes = [...notes, ...(res.notes ?? [])];
  return res;
}

// ---------------------------------------------------------------- enumerate

interface EnumCursor {
  n: number;
  gi: number;
}

function enumerate(q: SearchQuery, ready: GiftInfo[]): SearchResponse {
  const [a, b] = parseRange(q.num);
  const total = ready.reduce((s, g) => s + Math.max(0, Math.min(b, g.issued!) - a + 1), 0);
  const items: NftItem[] = [];
  let next: EnumCursor | null = null;

  if (q.sort === 'name') {
    const ordered = [...ready].sort((x, y) => x.name.localeCompare(y.name) * (q.order === 'desc' ? -1 : 1));
    let { gi, n } = decodeCursor<EnumCursor>(q.cursor) ?? { gi: 0, n: a };
    while (items.length < PAGE_SIZE && gi < ordered.length) {
      if (n > Math.min(b, ordered[gi].issued!)) {
        gi++;
        n = a;
        continue;
      }
      items.push(bare(ordered[gi], n));
      n++;
    }
    if (gi < ordered.length) next = { gi, n };
  } else {
    // By number; collections in release order within one number.
    const maxIssued = Math.max(0, ...ready.map((g) => g.issued!));
    const desc = q.order === 'desc';
    const lo = a;
    const hi = Math.min(b, maxIssued);
    let { n, gi } = decodeCursor<EnumCursor>(q.cursor) ?? { n: desc ? hi : lo, gi: 0 };
    while (items.length < PAGE_SIZE && n >= lo && n <= hi) {
      for (; gi < ready.length && items.length < PAGE_SIZE; gi++) {
        if (ready[gi].issued! >= n) items.push(bare(ready[gi], n));
      }
      if (gi >= ready.length) {
        gi = 0;
        n += desc ? -1 : 1;
      }
    }
    if (n >= lo && n <= hi) next = { n, gi };
  }
  return { items, total, next: next ? encodeCursor(next) : null, mode: 'enumerate' };
}

// ---------------------------------------------------------------- market

interface MarketCursor {
  p: number;
  f: number;
  pd?: boolean;
}

const STALE_MS = 30 * 24 * 3600_000;

async function monoFilter(items: NftItem[], min: number): Promise<NftItem[]> {
  const centers = await getBackdropCenters().catch(() => new Map<string, string>());
  const out: NftItem[] = [];
  await Promise.all(
    items.map(async (it) => {
      if (!it.model || !it.backdrop) return;
      const hist = await modelHist(`${it.gift}\u0000${it.model.name}`);
      const color = centers.get(it.backdrop.name);
      if (hist && color && backdropMatch(hist, color) >= min) out.push(it);
    }),
  );
  return items.filter((it) => out.includes(it));
}

async function fragmentItems(gift: string | undefined): Promise<NftItem[] | null> {
  const data = await getFragmentLots();
  if (!data) return null;
  const out: NftItem[] = [];
  for (const [name, lots] of Object.entries(data.lots)) {
    if (gift && name !== gift) continue;
    const slug = giftSlug(name);
    for (const [num, price] of lots) {
      out.push({
        slug: `${slug}-${num}`,
        gift: name,
        num,
        model: null,
        backdrop: null,
        symbol: null,
        listing: {
          market: 'fragment',
          price,
          currency: 'TON',
          priceTon: price,
          listedAt: null,
          url: `https://fragment.com/gift/${slug.toLowerCase()}-${num}`,
        },
      });
    }
  }
  return out;
}

/** `status: 'listed'` for lots on sale; `'any'` for attribute search on the Gifts tab. */
async function searchMarket(q: SearchQuery, status: 'listed' | 'any'): Promise<SearchResponse> {
  const notes: string[] = [];
  if (status === 'any') notes.push('note.staticAttrs');
  const forSale = status === 'listed';
  const markets = forSale ? (q.markets ?? AVAILABLE_MARKETS).filter((m) => AVAILABLE_MARKETS.includes(m)) : ['portals'];
  if (forSale && q.markets?.some((m) => !AVAILABLE_MARKETS.includes(m))) notes.push('note.marketsUnavailable');
  if (forSale && q.payCurrencies && !q.payCurrencies.includes('TON')) {
    return { items: [], total: 0, next: null, mode: 'market', notes: ['note.onlyTon'] };
  }

  const [rates, crafted] = await Promise.all([getRates(), getCrafted().catch(() => new Map<string, Set<string>>())]);
  const minTon = q.priceMin != null ? toTon(q.priceMin, q.priceCurrency ?? 'TON', rates) : null;
  const maxTon = q.priceMax != null ? toTon(q.priceMax, q.priceCurrency ?? 'TON', rates) : null;
  const [a, b] = parseRange(q.num);
  const sort = q.sort;
  const desc = q.order === 'desc';

  const portalsSort: PortalsSort =
    sort === 'price'
      ? desc
        ? 'price desc'
        : 'price asc'
      : sort === 'number'
        ? desc
          ? 'external_collection_number desc'
          : 'external_collection_number asc'
        : sort === 'name'
          ? desc
            ? 'name desc'
            : 'name asc'
          : sort === 'score'
            ? desc
              ? 'model_rarity asc'
              : 'model_rarity desc'
            : forSale
              ? 'listed_at desc'
              : 'external_collection_number asc';

  // Fragment lots come without attributes and without a listing time.
  const needAttrs = !!(q.model || q.backdrop || q.symbol || q.crafted || q.monochrome);
  const wantFragment = markets.includes('fragment');
  const useFragment = wantFragment && sort !== 'date' && sort !== 'score' && !needAttrs;
  if (wantFragment && (sort === 'date' || sort === 'score')) notes.push('note.fragmentNoDate');
  else if (wantFragment && needAttrs) notes.push('note.fragmentNoAttrs');

  const passes = (it: NftItem) => {
    if (it.num < a || it.num > b) return false;
    const price = it.listing?.priceTon;
    if (minTon != null && (price == null || price < minTon)) return false;
    if (maxTon != null && (price == null || price > maxTon)) return false;
    if (q.model && it.model?.name !== q.model) return false;
    if (q.backdrop && it.backdrop?.name !== q.backdrop) return false;
    if (q.symbol && it.symbol?.name !== q.symbol) return false;
    if (q.crafted && !it.crafted) return false;
    if (q.stale && (!it.listing?.listedAt || Date.now() - Date.parse(it.listing.listedAt) < STALE_MS)) return false;
    return true;
  };

  const cur = decodeCursor<MarketCursor>(q.cursor) ?? { p: 0, f: 0 };

  // Portals: read raw pages until a page's worth passes the filters.
  const pBuf: { it: NftItem; raw: number }[] = [];
  let pNext = cur.p;
  let pDone = !markets.includes('portals') || !!cur.pd;
  for (let scans = 0; !pDone && pBuf.length < PAGE_SIZE && scans < 8; scans++) {
    const res = await searchPortals({
      gift: q.gift,
      model: q.model,
      backdrop: q.backdrop,
      symbol: q.symbol,
      minTon: minTon ?? undefined,
      maxTon: maxTon ?? undefined,
      sort: portalsSort,
      offset: pNext,
      limit: 100,
      status,
    });
    for (const it of res.items) {
      it.crafted = it.crafted || (it.model ? crafted.get(it.gift)?.has(it.model.name) ?? false : false);
    }
    let ok = res.items.filter(passes);
    if (q.monochrome) ok = await monoFilter(ok, q.monochrome);
    for (const it of ok) pBuf.push({ it, raw: pNext + res.items.indexOf(it) });
    pNext += 100;
    if (res.exhausted) pDone = true;
  }

  let fItems: NftItem[] = [];
  if (useFragment) {
    const all = await fragmentItems(q.gift);
    if (!all) notes.push('note.fragmentFailed');
    else {
      fItems = all.filter(passes);
      const cmpF = (x: NftItem, y: NftItem) =>
        sort === 'price'
          ? (x.listing!.priceTon - y.listing!.priceTon) * (desc ? -1 : 1)
          : sort === 'name'
            ? x.gift.localeCompare(y.gift) * (desc ? -1 : 1) || x.num - y.num
            : (x.num - y.num) * (desc ? -1 : 1);
      fItems.sort(cmpF);
    }
  }

  const cmp = (x: NftItem, y: NftItem): number => {
    if (sort === 'price') return (x.listing!.priceTon - y.listing!.priceTon) * (desc ? -1 : 1);
    if (sort === 'number') return (x.num - y.num) * (desc ? -1 : 1);
    if (sort === 'name') return x.gift.localeCompare(y.gift) * (desc ? -1 : 1) || x.num - y.num;
    return 0;
  };

  const page: NftItem[] = [];
  let pi = 0;
  let fi = cur.f;
  while (page.length < PAGE_SIZE) {
    const p = pBuf[pi]?.it;
    const f = fItems[fi];
    if (!p && !f) break;
    if (p && (!f || cmp(p, f) <= 0)) {
      page.push(p);
      pi++;
    } else {
      page.push(f);
      fi++;
    }
  }

  const nextP = pi < pBuf.length ? pBuf[pi].raw : pNext;
  const portalsLeft = pi < pBuf.length || !pDone;
  const next = portalsLeft || fi < fItems.length ? encodeCursor({ p: nextP, f: fi, pd: !portalsLeft }) : null;

  // Count: Portals publishes listed counts per collection; exact only without extra filters.
  let total: number | null = null;
  const plain = forSale && !needAttrs && !q.stale && !q.num && minTon == null && maxTon == null;
  if (plain && markets.includes('portals')) {
    try {
      const cols = await getPortalsCollections();
      total = q.gift
        ? (cols.get(q.gift)?.listed_count ?? 0)
        : [...cols.values()].reduce((s, c) => s + (c.listed_count ?? 0), 0);
      if (useFragment) total += fItems.length;
    } catch {
      total = null;
    }
  }
  return { items: page, total, totalApprox: total == null, next, mode: 'market', notes };
}

// ---------------------------------------------------------------- recent

/**
 * Numbers issued since the snapshot, checked live. The check runs at most once
 * a minute; results that take longer than `waitMs` show up on the next call.
 */
const live: [string, number, number, number][] = [];
let liveRun: { at: number; done: Promise<void> } | null = null;

async function checkLiveUpgrades(waitMs = 2500): Promise<[string, number, number, number][]> {
  if (!liveRun || Date.now() - liveRun.at > 60_000) {
    const at = Date.now();
    const done = (async () => {
      const [snap, gifts] = await Promise.all([getSnapshot(), getCatalog()]);
      await Promise.all(
        gifts.map(async (g) => {
          const base = snap?.gifts[g.name]?.issued;
          if (!base) return;
          const known = Math.max(base, ...live.filter((r) => r[0] === g.name).map((r) => r[2]));
          const issued = await liveIssued(g.name).catch(() => 0);
          if (issued > known) live.unshift([g.name, known + 1, issued, Date.now()]);
        }),
      );
    })();
    liveRun = { at, done };
  }
  await Promise.race([liveRun.done, new Promise((r) => setTimeout(r, waitMs))]);
  return [...live];
}

export async function recent(cursor: string | null): Promise<SearchResponse> {
  const [snap, fresh, gifts] = await Promise.all([getSnapshot(), checkLiveUpgrades(), getCatalog()]);
  const byName = new Map(gifts.map((g) => [g.name, g]));
  const ranges = [...fresh, ...(snap?.upgrades ?? [])].sort((x, y) => y[3] - x[3]);
  const total = ranges.reduce((s, r) => s + (r[2] - r[1] + 1), 0);
  const offset = decodeCursor<{ o: number }>(cursor)?.o ?? 0;
  const items: NftItem[] = [];
  let skip = offset;
  for (const [name, from, to] of ranges) {
    const g = byName.get(name);
    const size = to - from + 1;
    if (skip >= size) {
      skip -= size;
      continue;
    }
    for (let n = to - skip; n >= from && items.length < PAGE_SIZE; n--) if (g) items.push(bare(g, n));
    skip = 0;
    if (items.length >= PAGE_SIZE) break;
  }
  const end = offset + PAGE_SIZE;
  return {
    items,
    total,
    next: end < total ? encodeCursor({ o: end }) : null,
    mode: 'recent',
    notes: total === 0 ? ['note.recentStatic'] : [],
  };
}

// ---------------------------------------------------------------- lookup, single

/** Accepts t.me/nft links, fragment links, "PlushPepe-1", "Plush Pepe #1", one per line or comma separated. */
export async function lookup(text: string): Promise<SearchResponse> {
  const catalog = await getCatalog();
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const byKey = new Map<string, GiftInfo>();
  for (const g of catalog) {
    byKey.set(norm(g.slug), g);
    byKey.set(norm(g.name), g);
  }
  const pairs: { g: GiftInfo; n: number; at: number }[] = [];
  const seen = new Set<string>();
  const add = (name: string, n: number, at: number) => {
    const g = byKey.get(norm(name));
    if (!g || !n) return;
    const key = `${g.name}#${n}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ g, n, at });
  };
  for (const m of text.matchAll(/([\p{L}\p{N}]+)-(\d+)\b/gu)) add(m[1], Number(m[2]), m.index ?? 0);
  for (const m of text.matchAll(/([\p{L}][\p{L}\p{N}'’.& -]*?)\s*#\s*(\d+)/gu)) add(m[1], Number(m[2]), m.index ?? 0);
  pairs.sort((x, y) => x.at - y.at);
  pairs.splice(100);
  const items = pairs.map(({ g, n }) => bare(g, n));
  return { items, total: items.length, next: null, mode: 'lookup' };
}

/** One gift: attributes when Portals holds it; the owner is only on Telegram. */
export async function single(slug: string): Promise<NftItem | null> {
  const m = slug.match(/^(.+)-(\d+)$/);
  if (!m) return null;
  const g = await findGift(m[1]);
  const num = Number(m[2]);
  if (!g || !num) return null;
  const item: NftItem = { ...bare(g, num), fetchedAt: Date.now() };
  if (num > (g.issued ?? 0) && !(await nftExists(g.slug, num))) {
    item.missing = true;
    return item;
  }
  const [found, crafted] = await Promise.all([
    portalsByNumber(`${g.name}#${num}`).catch(() => null),
    getCrafted().catch(() => new Map<string, Set<string>>()),
  ]);
  if (found) {
    item.model = found.model;
    item.backdrop = found.backdrop;
    item.symbol = found.symbol;
    item.listing = found.listing ?? null;
    item.crafted = found.crafted || (found.model ? crafted.get(g.name)?.has(found.model.name) ?? false : false);
  }
  return item;
}
