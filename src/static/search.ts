// Search for the static build, run in the browser. Same contract as the
// server's /api endpoints (see server/search.ts), with what public sources allow:
//  - enumerate: numbers 1..issued in every collection (counts from the snapshot);
//  - market: through our proxy (proxy/) when it has a key: Portals, Tonnel,
//    MRKT, Getgems, MarketApp and Fragment lots; otherwise Portals lots live and
//    Fragment lots from the snapshot;
//  - attribute filters on the Gifts tab: gifts held on Portals (listed or not),
//    since there is no index of every NFT without a server.

import {
  type GiftInfo,
  type PortalsSort,
  detected,
  detectNft,
  findGift,
  getBackdropCenters,
  getCatalog,
  getCrafted,
  getFragmentLots,
  getPortalsCollections,
  getRates,
  getSnapshot,
  getUpgradeAttrs,
  giftSlug,
  liveIssued,
  modelHist,
  nftExists,
  portalsByNumber,
  searchPortals,
  toTon,
  withAttrs,
} from './sources.ts';
import { decodeCursor, encodeCursor } from './net.ts';
import { type AggregatorSort, ProxyError, actions, aggregator, proxyReady, toNftItem } from './proxy.ts';
import { backdropMatch } from '../../shared/colors.ts';
import type { UpgradeRange } from '../../shared/snapshot.ts';
import {
  ALL_MARKETS,
  AVAILABLE_MARKETS,
  PAGE_SIZE,
  PROXY_MARKETS,
  SELECTABLE_MARKETS,
  type GiftMeta,
  type Market,
  type MetaResponse,
  type NftItem,
  type RecentFilters,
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
  const [gifts, rates, portals, proxy] = await Promise.all([
    getCatalog(),
    getRates(),
    getPortalsCollections().catch(() => null),
    proxyReady(),
  ]);
  const available = proxy ? PROXY_MARKETS : AVAILABLE_MARKETS;
  const out: GiftMeta[] = gifts.map((g) => {
    const p = portals?.get(g.name);
    return { ...g, floorTon: p?.floor_price != null ? Number(p.floor_price) : null, listed: p?.listed_count ?? null };
  });
  return {
    gifts: out,
    totalIssued: gifts.reduce((s, g) => s + (g.issued ?? 0), 0),
    listedTotal: portals ? [...portals.values()].reduce((s, c) => s + (c.listed_count ?? 0), 0) : null,
    rates,
    markets: ALL_MARKETS.map((id) => ({ id, available: available.includes(id) })),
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
  if (forSale && q.payCurrencies && !q.payCurrencies.includes('TON')) {
    return { items: [], total: 0, next: null, mode: 'market', notes: ['note.onlyTon'] };
  }

  const [rates, crafted] = await Promise.all([getRates(), getCrafted().catch(() => new Map<string, Set<string>>())]);
  const minTon = q.priceMin != null ? toTon(q.priceMin, q.priceCurrency ?? 'TON', rates) : null;
  const maxTon = q.priceMax != null ? toTon(q.priceMax, q.priceCurrency ?? 'TON', rates) : null;

  // Lots on sale: every market through the proxy when it works.
  const proxyCursor = decodeCursor<ProxyCursor>(q.cursor);
  if (forSale) {
    const wanted = (q.markets ?? SELECTABLE_MARKETS).filter((m) => PROXY_MARKETS.includes(m));
    if (proxyCursor?.x || (wanted.length && (await proxyReady()))) {
      try {
        return await searchProxy(q, wanted, minTon, maxTon, crafted);
      } catch (e) {
        // A later page cannot switch sources halfway: report the error instead.
        if (proxyCursor?.x) throw e;
        notes.push(e instanceof ProxyError && e.code === 'rate_limited' ? 'note.proxyBusy' : 'note.proxyFailed');
      }
    }
  }

  const markets = forSale ? (q.markets ?? SELECTABLE_MARKETS).filter((m) => AVAILABLE_MARKETS.includes(m)) : ['portals'];
  if (forSale && q.markets?.some((m) => !AVAILABLE_MARKETS.includes(m))) notes.push('note.marketsUnavailable');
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

// ---------------------------------------------------------------- market, through the proxy

interface ProxyCursor {
  /** "a": aggregator pages of lots; "l": listing actions, newest first. */
  x: 'a' | 'l';
  pp: number;
}

/** Markets the listing-actions feed covers well; on-chain venues come along when the API names them. */
const FEED_MARKETS: Market[] = ['portals', 'tonnel', 'mrkt'];
const ACTIONS_LAST_PAGE = 35;

function aggregatorSort(q: SearchQuery): AggregatorSort {
  const desc = q.order === 'desc';
  switch (q.sort) {
    case 'price':
      return desc ? 'price desc' : 'price asc';
    case 'number':
      return desc ? 'external_collection_number desc' : 'external_collection_number asc';
    case 'name':
      return desc ? 'name desc' : 'name asc';
    case 'score':
      return desc ? 'model_rarity asc' : 'model_rarity desc';
    default:
      return 'listed_at desc';
  }
}

async function searchProxy(
  q: SearchQuery,
  wanted: Market[],
  minTon: number | null,
  maxTon: number | null,
  crafted: Map<string, Set<string>>,
): Promise<SearchResponse> {
  const notes: string[] = [];
  const [a, b] = parseRange(q.num);
  const cur = decodeCursor<ProxyCursor>(q.cursor);
  // "Just listed": the merged listing feed is newest-first on every market it
  // covers, where the aggregator can order by listing time only on Portals and Tonnel.
  const feed = q.sort === 'date' && !q.num && !q.stale && wanted.some((m) => FEED_MARKETS.includes(m));
  const mode: ProxyCursor['x'] = cur?.x ?? (feed ? 'l' : 'a');
  let page = cur?.pp ?? 0;

  const passes = (it: NftItem) => {
    const l = it.listing!;
    if (!wanted.includes(l.market)) return false;
    if (it.num < a || it.num > b) return false;
    if (minTon != null && l.priceTon < minTon) return false;
    if (maxTon != null && l.priceTon > maxTon) return false;
    if (q.crafted && !it.crafted) return false;
    if (q.stale && (!l.listedAt || Date.now() - Date.parse(l.listedAt) < STALE_MS)) return false;
    return true;
  };

  const out: NftItem[] = [];
  const seen = new Set<string>();
  let more = true;
  let total: number | null = null;
  let partial = false;
  for (let scans = 0; more && out.length < PAGE_SIZE && scans < 3; scans++) {
    let raw;
    if (mode === 'l') {
      const res = await actions(
        {
          type: 'listing',
          collection: q.gift,
          model: q.model,
          backdrop: q.backdrop,
          symbol: q.symbol,
          min_price: minTon ?? undefined,
          max_price: maxTon ?? undefined,
        },
        page,
      );
      raw = res.items;
      more = raw.length > 0 && page < ACTIONS_LAST_PAGE;
    } else {
      const res = await aggregator(
        {
          collections: q.gift ? [q.gift] : undefined,
          models: q.model ? [q.model] : undefined,
          backdrops: q.backdrop ? [q.backdrop] : undefined,
          symbols: q.symbol ? [q.symbol] : undefined,
          item_num_from: q.num ? a : undefined,
          item_num_to: q.num && Number.isFinite(b) ? b : undefined,
          min_price: minTon ?? undefined,
          max_price: maxTon ?? undefined,
          market: wanted,
          sort_by: aggregatorSort(q),
        },
        page,
        PAGE_SIZE,
      );
      raw = res.items;
      more = res.has_more || raw.length >= PAGE_SIZE;
      if (scans === 0) {
        total = res.total;
        const m = res.meta;
        partial = !!m?.partial;
        if (m?.partial) notes.push('note.proxyPartial');
        if (m?.item_num_range_unsupported_providers?.length) notes.push('note.proxyNumRange');
        if (q.sort !== 'price' && m?.sort_unordered_providers?.length) notes.push('note.proxyUnordered');
      }
    }
    page++;
    const items = (await Promise.all(raw.map((r) => toNftItem(r, mode === 'l' ? 'action' : 'lot')))).filter(
      (x): x is NftItem => !!x,
    );
    let ok: NftItem[] = [];
    for (const it of items) {
      it.crafted = it.crafted || (it.model ? (crafted.get(it.gift)?.has(it.model.name) ?? false) : false);
      const k = it.slug.toLowerCase();
      if (seen.has(k) || !passes(it)) continue;
      seen.add(k);
      ok.push(it);
    }
    if (q.monochrome) ok = await monoFilter(ok, q.monochrome);
    out.push(...ok);
  }

  const filtered = !!(q.crafted || q.monochrome || q.stale);
  return {
    items: out,
    total: filtered ? null : total,
    totalApprox: filtered || partial || total == null,
    next: more ? encodeCursor({ x: mode, pp: page } satisfies ProxyCursor) : null,
    mode: 'market',
    notes,
  };
}

// ---------------------------------------------------------------- recent

/**
 * Numbers issued since the snapshot, checked live. The check runs at most once
 * a minute; results that take longer than `waitMs` show up on the next call.
 */
const live: UpgradeRange[] = [];
let liveRun: { at: number; done: Promise<void> } | null = null;
let lastCheckAt = 0;

async function checkLiveUpgrades(waitMs = 2500): Promise<UpgradeRange[]> {
  if (!liveRun || Date.now() - liveRun.at > 60_000) {
    const at = Date.now();
    const done = (async () => {
      const [snap, gifts] = await Promise.all([getSnapshot(), getCatalog()]);
      // Numbers found now appeared after the previous check (or the snapshot).
      const since = lastCheckAt || snap?.updatedAt || at;
      await Promise.all(
        gifts.map(async (g) => {
          const base = snap?.gifts[g.name]?.issued;
          if (!base) return;
          const known = Math.max(base, ...live.filter((r) => r[0] === g.name).map((r) => r[2]));
          const issued = await liveIssued(g.name).catch(() => 0);
          if (issued > known) live.unshift([g.name, known + 1, issued, Date.now(), since]);
        }),
      );
      lastCheckAt = at;
    })();
    liveRun = { at, done };
  }
  await Promise.race([liveRun.done, new Promise((r) => setTimeout(r, waitMs))]);
  return [...live];
}

/** A scan gap longer than this makes the time an estimate. */
const EXACT_MS = 3 * 60_000;
/** Animations read per request to answer a model, backdrop or symbol filter. */
const DETECT_PER_CALL = 48;

interface FeedEntry {
  g: GiftInfo;
  n: number;
  seenAt: number;
  approx: boolean;
}

/** Every number in the feed, newest first, with the time it appeared (estimated within a scan gap). */
function feedEntries(ranges: UpgradeRange[], byName: Map<string, GiftInfo>): FeedEntry[] {
  const sorted = [...ranges].sort((x, y) => y[3] - x[3]);
  const out: FeedEntry[] = [];
  for (const [i, [name, from, to, seen, since]] of sorted.entries()) {
    const g = byName.get(name);
    if (!g) continue;
    // Older files lack the start of the gap; the gift's previous range ends it.
    const start = since ?? sorted.slice(i + 1).find((r) => r[0] === name)?.[3] ?? null;
    const gap = start == null ? Infinity : seen - start;
    // k numbers spread evenly over the gap: the i-th at i/(k+1) of it.
    for (let n = to; n >= from; n--) {
      const at = start == null ? seen : start + ((n - from + 1) / (to - from + 2)) * gap;
      out.push({ g, n, seenAt: Math.round(at), approx: gap > EXACT_MS });
    }
  }
  // Interpolated times interleave ranges of different gifts.
  return out.sort((x, y) => y.seenAt - x.seenAt || y.n - x.n);
}

export async function recent(cursor: string | null, f: RecentFilters = {}): Promise<SearchResponse> {
  // The first check after the page opens catches up with the snapshot and takes longer.
  const [snap, fresh, gifts, known] = await Promise.all([
    getSnapshot(),
    checkLiveUpgrades(lastCheckAt ? 2500 : 8000),
    getCatalog(),
    getUpgradeAttrs(),
  ]);
  const byName = new Map(gifts.map((g) => [g.name, g]));
  const all = feedEntries([...fresh, ...(snap?.upgrades ?? [])], byName);
  const counts: Record<string, number> = {};
  for (const e of all) counts[e.g.name] = (counts[e.g.name] ?? 0) + 1;

  const namesOf = (e: FeedEntry) => known?.attrs[e.g.name]?.[e.n] ?? detected.get(`${e.g.name}#${e.n}`) ?? null;
  let list = f.gift ? all.filter((e) => e.g.name === f.gift) : all;
  const notes: string[] = [];
  let partial = false;
  if (f.model || f.backdrop || f.symbol) {
    // Numbers the job has not recognised yet are read here, newest first, a few per request.
    const unknown = list.filter((e) => !namesOf(e)).slice(0, DETECT_PER_CALL);
    await Promise.all(unknown.map((e) => detectNft(`${e.g.name}#${e.n}`).catch(() => null)));
    partial = list.some((e) => !namesOf(e));
    list = list.filter((e) => {
      const a = namesOf(e);
      return !!a && (!f.model || a[0] === f.model) && (!f.backdrop || a[1] === f.backdrop) && (!f.symbol || a[2] === f.symbol);
    });
    if (partial) notes.push('note.recentPartial');
  }

  const offset = decodeCursor<{ o: number }>(cursor)?.o ?? 0;
  const page = list.slice(offset, offset + PAGE_SIZE);
  const items = await Promise.all(
    page.map(async (e) => {
      const item: NftItem = { ...bare(e.g, e.n), seenAt: e.seenAt, seenApprox: e.approx };
      const names = namesOf(e);
      return names ? withAttrs(item, names) : item;
    }),
  );
  const end = offset + PAGE_SIZE;
  if (all.length === 0) notes.push('note.recentStatic');
  return {
    items,
    total: list.length,
    totalApprox: partial,
    next: end < list.length ? encodeCursor({ o: end }) : null,
    mode: 'recent',
    notes,
    counts,
  };
}

/** Model, backdrop and symbol of one number, read from its animation (cards of the feed). */
export async function attrs(slug: string): Promise<NftItem | null> {
  const m = slug.match(/^(.+)-(\d+)$/);
  if (!m) return null;
  const g = await findGift(m[1]);
  const num = Number(m[2]);
  if (!g || !num) return null;
  const known = (await getUpgradeAttrs())?.attrs[g.name]?.[num];
  const names = known ?? (await detectNft(`${g.name}#${num}`));
  return withAttrs(bare(g, num), names);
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
    return item;
  }
  // Not on Portals: read the attributes from the NFT's animation.
  const names = await detectNft(`${g.name}#${num}`).catch(() => null);
  return names ? { ...(await withAttrs(item, names)), listing: null } : item;
}
