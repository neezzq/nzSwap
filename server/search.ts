// Search over Telegram NFT gifts. Three strategies:
//  - enumerate: no attribute filters. Numbers run 1..issued in every collection,
//    so any page can be computed directly and its NFTs read from t.me.
//  - index: model/backdrop/pattern and other attribute filters. Runs over the
//    local index the crawler fills; the response says how complete it is.
//  - market: "for sale" filters, price sort and the Sales tab. Listings from
//    Portals (paged) and Fragment (first page of each query).

import { db, getNftRows, type NftRow } from './db.ts';
import { type GiftInfo, coverageFor, findGift, getCatalog } from './catalog.ts';
import { rememberListed, resolveNft } from './nft.ts';
import { getAllBackdrops, getCraftedModels } from './sources/changes.ts';
import { type PortalsSort, getPortalsCollections, searchPortals } from './sources/portals.ts';
import { type FragmentSort, listFragment } from './sources/fragment.ts';
import { getRates, toTon } from './sources/rates.ts';
import { backdropMatch } from './colors.ts';
import { modelHists, prioritize } from './jobs.ts';
import {
  AVAILABLE_MARKETS,
  PAGE_SIZE,
  type Currency,
  type Market,
  type NftItem,
  type OwnerKind,
  type RecentFilters,
  type SearchQuery,
  type SearchResponse,
  type SortKey,
} from '../shared/types.ts';

// ---------------------------------------------------------------- parsing

const SORTS: SortKey[] = ['number', 'name', 'price', 'score', 'date'];

function list<T extends string>(v: string | null, allowed: readonly T[]): T[] | undefined {
  if (!v) return undefined;
  const out = v.split(',').filter((x): x is T => (allowed as readonly string[]).includes(x));
  return out.length ? out : undefined;
}

function num(v: string | null): number | undefined {
  if (v == null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function parseQuery(p: URLSearchParams): SearchQuery {
  const tab = p.get('tab') === 'sales' ? 'sales' : 'gifts';
  const sortRaw = p.get('sort') as SortKey | null;
  const sort: SortKey = sortRaw && SORTS.includes(sortRaw) ? sortRaw : tab === 'sales' ? 'date' : 'number';
  const currencies = ['TON', 'USDT', 'STARS'] as const;
  return {
    tab,
    gift: p.get('gift') || undefined,
    model: p.get('model') || undefined,
    backdrop: p.get('backdrop') || undefined,
    symbol: p.get('symbol') || undefined,
    num: p.get('num') || undefined,
    sort,
    order: p.get('order') === 'desc' ? 'desc' : p.get('order') === 'asc' ? 'asc' : sort === 'date' ? 'desc' : 'asc',
    cursor: p.get('cursor') || undefined,
    forSale: p.get('forSale') === '1',
    markets: list<Market>(p.get('markets'), ['telegram', 'portals', 'tonnel', 'getgems', 'mrkt', 'fragment']),
    priceMin: num(p.get('priceMin')),
    priceMax: num(p.get('priceMax')),
    priceCurrency: (currencies as readonly string[]).includes(p.get('priceCurrency') ?? '')
      ? (p.get('priceCurrency') as Currency)
      : 'TON',
    payCurrencies: list<Currency>(p.get('pay'), currencies),
    crafted: p.get('crafted') === '1',
    monochrome: num(p.get('mono')),
    stale: p.get('stale') === '1',
    copies: p.get('copies') === '1',
    unique: p.get('unique') === '1',
    blockchain: p.get('chain') === 'yes' ? 'yes' : p.get('chain') === 'no' ? 'no' : undefined,
    ownerKinds: list<OwnerKind>(p.get('owners'), ['account', 'hidden', 'blockchain']),
  };
}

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

const encodeCursor = (c: unknown) => Buffer.from(JSON.stringify(c)).toString('base64url');
function decodeCursor<T>(s: string | undefined): T | null {
  if (!s) return null;
  try {
    return JSON.parse(Buffer.from(s, 'base64url').toString()) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- helpers

let craftedMap = new Map<string, Set<string>>();
async function refreshCrafted() {
  try {
    craftedMap = await getCraftedModels();
  } catch {
    /* keep the last copy */
  }
}

let backdropColors = new Map<string, string>();
async function refreshBackdrops() {
  try {
    const all = await getAllBackdrops();
    backdropColors = new Map(all.map((b) => [b.name, b.hex.centerColor]));
  } catch {
    /* keep the last copy */
  }
}

function monoMatch(gift: string, model: string | null, backdrop: string | null): number {
  if (!model || !backdrop) return 0;
  const hist = modelHists.get(`${gift}\u0000${model}`);
  const color = backdropColors.get(backdrop);
  return hist && color ? backdropMatch(hist, color) : 0;
}

db.function('is_crafted', { deterministic: true }, (gift, model) =>
  craftedMap.get(String(gift))?.has(String(model)) ? 1 : 0,
);
db.function('mono_match', { deterministic: true }, (gift, model, backdrop) =>
  monoMatch(String(gift), model == null ? null : String(model), backdrop == null ? null : String(backdrop)),
);

export function rowToItem(row: NftRow): NftItem {
  return {
    slug: row.slug,
    gift: row.gift,
    num: row.num,
    model: row.model ? { name: row.model, rarity: row.model_rarity } : null,
    backdrop: row.backdrop ? { name: row.backdrop, rarity: row.backdrop_rarity } : null,
    symbol: row.symbol ? { name: row.symbol, rarity: row.symbol_rarity } : null,
    crafted: row.model ? craftedMap.get(row.gift)?.has(row.model) ?? false : false,
    owner: row.owner_kind
      ? {
          kind: row.owner_kind as OwnerKind,
          name: row.owner_name ?? undefined,
          address: row.owner_address ?? undefined,
        }
      : null,
    footer: row.footer,
    fetchedAt: row.fetched_at,
  };
}

/**
 * NFTs for (gift, number) pairs, keeping order. Attributes come from the index
 * when known; with `resolve`, unknown ones are read from Fragment's metadata.
 * The picture never needs them: the web app shows nft.fragment.com renders.
 */
async function loadPairs(pairs: { g: GiftInfo; n: number }[], resolve = false): Promise<NftItem[]> {
  const slugs = pairs.map((p) => `${p.g.slug}-${p.n}`);
  const have = getNftRows(slugs);
  return Promise.all(
    pairs.map(async ({ g, n }, i) => {
      let row = have.get(slugs[i].toLowerCase()) ?? null;
      if (resolve && !row?.model) row = (await resolveNft(g, n).catch(() => null))?.row ?? row;
      if (row) return rowToItem(row);
      return { slug: slugs[i], gift: g.name, num: n, model: null, backdrop: null, symbol: null };
    }),
  );
}

/** Fills model/backdrop/pattern for market items that came without them (Fragment). */
async function enrich(items: NftItem[], resolve: boolean): Promise<NftItem[]> {
  const catalog = await getCatalog();
  const bySlug = new Map(catalog.map((g) => [g.slug.toLowerCase(), g]));
  const need = items.filter((it) => !it.model);
  const rows = getNftRows(need.map((it) => it.slug));
  await Promise.all(
    need.map(async (it) => {
      let row = rows.get(it.slug.toLowerCase()) ?? null;
      if (!row?.model && resolve) {
        const g = bySlug.get(it.slug.replace(/-\d+$/, '').toLowerCase());
        if (g) row = (await resolveNft(g, it.num).catch(() => null))?.row ?? row;
      }
      if (row?.model) {
        const full = rowToItem(row);
        it.gift = full.gift;
        it.model = full.model;
        it.backdrop = full.backdrop;
        it.symbol = full.symbol;
        it.crafted = full.crafted;
      }
    }),
  );
  return items;
}

// ---------------------------------------------------------------- entry point

const INDEX_ONLY = (q: SearchQuery) =>
  !!(
    q.model ||
    q.backdrop ||
    q.symbol ||
    q.crafted ||
    q.monochrome ||
    q.unique ||
    q.copies ||
    q.blockchain ||
    q.ownerKinds?.length ||
    q.sort === 'score'
  );

export async function search(q: SearchQuery): Promise<SearchResponse> {
  await Promise.all([refreshCrafted(), refreshBackdrops()]);
  let gifts = (await getCatalog()).filter((g) => g.issued);
  if (q.gift) {
    const g = await findGift(q.gift);
    if (!g) return { items: [], total: 0, next: null, mode: 'enumerate' };
    gifts = [g];
    q.gift = g.name;
  }
  if (q.tab === 'sales' || q.forSale || q.sort === 'price' || q.stale) return searchMarket(q);
  if (INDEX_ONLY(q)) return searchIndex(q, gifts);
  return enumerate(q, gifts);
}

// ---------------------------------------------------------------- enumerate

interface EnumCursor {
  n: number;
  gi: number;
}

async function enumerate(q: SearchQuery, gifts: GiftInfo[]): Promise<SearchResponse> {
  const [a, b] = parseRange(q.num);
  const ready = gifts.filter((g) => g.issued);
  const total = ready.reduce((s, g) => s + Math.max(0, Math.min(b, g.issued!) - a + 1), 0);
  const pairs: { g: GiftInfo; n: number }[] = [];
  let next: EnumCursor | null = null;

  if (q.sort === 'name') {
    const ordered = [...ready].sort((x, y) => x.name.localeCompare(y.name) * (q.order === 'desc' ? -1 : 1));
    let { gi, n } = decodeCursor<EnumCursor>(q.cursor) ?? { gi: 0, n: a };
    while (pairs.length < PAGE_SIZE && gi < ordered.length) {
      const last = Math.min(b, ordered[gi].issued!);
      if (n > last) {
        gi++;
        n = a;
        continue;
      }
      pairs.push({ g: ordered[gi], n });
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
    while (pairs.length < PAGE_SIZE && n >= lo && n <= hi) {
      for (; gi < ready.length && pairs.length < PAGE_SIZE; gi++) {
        if (ready[gi].issued! >= n) pairs.push({ g: ready[gi], n });
      }
      if (gi >= ready.length) {
        gi = 0;
        n += desc ? -1 : 1;
      }
    }
    if (n >= lo && n <= hi) next = { n, gi };
  }

  const items = await loadPairs(pairs);
  const notes = gifts.some((g) => !g.issued) ? ['note.countsLoading'] : [];
  return { items, total, next: next ? encodeCursor(next) : null, mode: 'enumerate', notes };
}

// ---------------------------------------------------------------- index

async function searchIndex(q: SearchQuery, gifts: GiftInfo[]): Promise<SearchResponse> {
  const [a, b] = parseRange(q.num);
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (q.gift) {
    where.push('n.gift = ?');
    args.push(q.gift);
    prioritize([q.gift]);
  }
  if (a > 1) {
    where.push('n.num >= ?');
    args.push(a);
  }
  if (Number.isFinite(b)) {
    where.push('n.num <= ?');
    args.push(b);
  }
  for (const [col, v] of [
    ['model', q.model],
    ['backdrop', q.backdrop],
    ['symbol', q.symbol],
  ] as const) {
    if (v) {
      where.push(`n.${col} = ?`);
      args.push(v);
    }
  }
  if (q.crafted) where.push('is_crafted(n.gift, n.model) = 1');
  if (q.monochrome) {
    where.push('mono_match(n.gift, n.model, n.backdrop) >= ?');
    args.push(q.monochrome);
  }
  if (q.ownerKinds?.length) {
    where.push(`n.owner_kind IN (${q.ownerKinds.map(() => '?').join(',')})`);
    args.push(...q.ownerKinds);
  }
  if (q.blockchain === 'yes') where.push("n.owner_kind = 'blockchain'");
  if (q.blockchain === 'no') where.push("n.owner_kind <> 'blockchain'");
  if (q.unique) {
    where.push(
      '(SELECT COUNT(*) FROM nfts x WHERE x.gift = n.gift AND x.model = n.model AND x.backdrop = n.backdrop) = 1',
    );
  }
  if (q.copies) {
    where.push(
      '(SELECT COUNT(*) FROM nfts x WHERE x.gift = n.gift AND x.model = n.model AND x.backdrop = n.backdrop AND x.symbol = n.symbol) > 1',
    );
  }

  const dir = q.order === 'desc' ? 'DESC' : 'ASC';
  let orderBy: string;
  if (q.sort === 'name') orderBy = `n.gift ${dir}, n.num ASC`;
  else if (q.sort === 'score') {
    // Lower product of rarities = rarer. "desc" shows the rarest first.
    const prod = 'COALESCE(n.model_rarity, 100) * COALESCE(n.backdrop_rarity, 100) * COALESCE(n.symbol_rarity, 100)';
    orderBy = `${prod} ${q.order === 'desc' ? 'ASC' : 'DESC'}, n.num ASC`;
  } else orderBy = `n.num ${dir}, n.gift ASC`;

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const offset = decodeCursor<{ o: number }>(q.cursor)?.o ?? 0;
  const rows = db
    .prepare(`SELECT n.* FROM nfts n ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...args, PAGE_SIZE + 1, offset) as unknown as NftRow[];
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM nfts n ${whereSql}`).get(...args) as { c: number }).c;

  const coverage = coverageFor(gifts);
  const notes: string[] = [];
  if (coverage.indexed < coverage.total) notes.push('note.indexPartial');
  if (q.monochrome) notes.push('note.monoHeuristic');
  if (q.ownerKinds?.length || q.blockchain) notes.push('note.ownerSparse');
  return {
    items: rows.slice(0, PAGE_SIZE).map(rowToItem),
    total,
    totalApprox: coverage.indexed < coverage.total,
    next: rows.length > PAGE_SIZE ? encodeCursor({ o: offset + PAGE_SIZE }) : null,
    mode: 'index',
    coverage,
    notes,
  };
}

// ---------------------------------------------------------------- market

interface MarketCursor {
  p: number;
  f: number;
  pd?: boolean;
}

const STALE_MS = 30 * 24 * 3600_000;

async function searchMarket(q: SearchQuery): Promise<SearchResponse> {
  const notes: string[] = [];
  const markets = (q.markets ?? AVAILABLE_MARKETS).filter((m) => AVAILABLE_MARKETS.includes(m));
  if (q.markets?.some((m) => !AVAILABLE_MARKETS.includes(m))) notes.push('note.marketsUnavailable');
  if (q.payCurrencies && !q.payCurrencies.includes('TON')) {
    return { items: [], total: 0, next: null, mode: 'market', notes: ['note.onlyTon'] };
  }

  const rates = await getRates();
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
            : 'listed_at desc';

  // Fragment has no listing time and no attribute data in its list.
  const useFragment = markets.includes('fragment') && sort !== 'date' && sort !== 'score';
  if (markets.includes('fragment') && !useFragment) notes.push('note.fragmentNoDate');

  const passes = (it: NftItem) => {
    if (it.num < a || it.num > b) return false;
    if (minTon != null && it.listing!.priceTon < minTon) return false;
    if (maxTon != null && it.listing!.priceTon > maxTon) return false;
    if (q.model && it.model?.name !== q.model) return false;
    if (q.backdrop && it.backdrop?.name !== q.backdrop) return false;
    if (q.symbol && it.symbol?.name !== q.symbol) return false;
    if (q.crafted && !it.crafted) return false;
    if (q.monochrome && monoMatch(it.gift, it.model?.name ?? null, it.backdrop?.name ?? null) < q.monochrome) return false;
    if (q.stale && (!it.listing!.listedAt || Date.now() - Date.parse(it.listing!.listedAt) < STALE_MS)) return false;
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
    });
    for (const [i, it] of res.items.entries()) {
      it.crafted = it.crafted || (it.model ? craftedMap.get(it.gift)?.has(it.model.name) ?? false : false);
      if (passes(it)) pBuf.push({ it, raw: pNext + i });
    }
    pNext += 100;
    if (res.exhausted) pDone = true;
  }

  // Fragment: one page per query, merged in.
  let fItems: NftItem[] = [];
  if (useFragment) {
    const fSort: FragmentSort = sort === 'price' ? (desc ? 'price_desc' : 'price_asc') : 'listed';
    try {
      fItems = (await listFragment(q.gift, fSort)).map((it) => ({ ...it, listing: { ...it.listing! } }));
      const needAttrs = !!(q.model || q.backdrop || q.symbol || q.crafted || q.monochrome);
      if (needAttrs) await enrich(fItems, true);
      fItems = fItems.filter(passes);
      if (sort === 'number') fItems.sort((x, y) => (x.num - y.num) * (desc ? -1 : 1));
      if (sort === 'name') fItems.sort((x, y) => x.gift.localeCompare(y.gift) * (desc ? -1 : 1) || x.num - y.num);
    } catch {
      notes.push('note.fragmentFailed');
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

  await enrich(page, false);
  rememberListed(page);

  // Count: Portals publishes listed counts per collection; exact only without extra filters.
  let total: number | null = null;
  const plainFilters = !(q.model || q.backdrop || q.symbol || q.crafted || q.monochrome || q.stale || q.num) &&
    minTon == null && maxTon == null;
  if (plainFilters && markets.includes('portals')) {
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

// ---------------------------------------------------------------- recent, lookup, single

export async function recent(cursor: string | undefined, f: RecentFilters = {}): Promise<SearchResponse> {
  await refreshCrafted();
  const offset = decodeCursor<{ o: number }>(cursor)?.o ?? 0;
  const where: string[] = [];
  const args: string[] = [];
  const cond = (sql: string, value: string | undefined) => {
    if (!value) return;
    where.push(sql);
    args.push(value);
  };
  cond('u.gift = ?', f.gift);
  cond('n.model = ?', f.model);
  cond('n.backdrop = ?', f.backdrop);
  cond('n.symbol = ?', f.symbol);
  const from = `FROM upgrades u LEFT JOIN nfts n ON n.slug = u.slug ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`;
  const rows = db
    .prepare(`SELECT u.gift, u.num, u.seen_at ${from} ORDER BY u.seen_at DESC, u.num DESC LIMIT ? OFFSET ?`)
    .all(...args, PAGE_SIZE + 1, offset) as unknown as { gift: string; num: number; seen_at: number }[];
  const total = (db.prepare(`SELECT COUNT(*) AS c ${from}`).get(...args) as { c: number }).c;
  const counts = Object.fromEntries(
    (db.prepare('SELECT gift, COUNT(*) AS c FROM upgrades GROUP BY gift').all() as unknown as { gift: string; c: number }[]).map(
      (r) => [r.gift, r.c],
    ),
  );
  const catalog = await getCatalog();
  const byName = new Map(catalog.map((g) => [g.name, g]));
  const page = rows.slice(0, PAGE_SIZE).filter((r) => byName.has(r.gift));
  const items = await loadPairs(page.map((r) => ({ g: byName.get(r.gift)!, n: r.num })));
  items.forEach((it, i) => (it.seenAt = page[i].seen_at));
  // Attribute filters only see numbers whose attributes are already known.
  const notes = total === 0 && !where.length ? ['note.recentWarmup'] : f.model || f.backdrop || f.symbol ? ['note.recentPartial'] : [];
  return {
    items,
    total,
    totalApprox: !!(f.model || f.backdrop || f.symbol),
    next: rows.length > PAGE_SIZE ? encodeCursor({ o: offset + PAGE_SIZE }) : null,
    mode: 'recent',
    notes,
    counts,
  };
}

/** Accepts t.me/nft links, fragment links, "PlushPepe-1", "Plush Pepe #1", one per line or comma separated. */
export async function lookup(text: string): Promise<SearchResponse> {
  await refreshCrafted();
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
    if (!g || !n || n > (g.issued ?? Infinity)) return;
    const key = `${g.name}#${n}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ g, n, at });
  };
  // Slugs and links: PlushPepe-1, t.me/nft/PlushPepe-1, fragment.com/gift/plushpepe-1
  for (const m of text.matchAll(/([\p{L}\p{N}]+)-(\d+)\b/gu)) add(m[1], Number(m[2]), m.index ?? 0);
  // Titles: "Plush Pepe #1"
  for (const m of text.matchAll(/([\p{L}][\p{L}\p{N}'’.& -]*?)\s*#\s*(\d+)/gu)) add(m[1], Number(m[2]), m.index ?? 0);
  pairs.sort((x, y) => x.at - y.at);
  pairs.splice(100);
  const items = await loadPairs(pairs, true);
  return { items, total: items.length, next: null, mode: 'lookup' };
}

export async function single(slug: string): Promise<NftItem | null> {
  await refreshCrafted();
  const m = slug.match(/^(.+)-(\d+)$/);
  if (!m) return null;
  const g = await findGift(m[1]);
  const num = Number(m[2]);
  if (!g || !num || (g.issued != null && num > g.issued)) return null;
  const res = await resolveNft(g, num, { owner: true });
  const item: NftItem = res.row
    ? rowToItem(res.row)
    : { slug: `${g.slug}-${num}`, gift: g.name, num, model: null, backdrop: null, symbol: null };
  if (res.missing) item.missing = true;
  if (res.ownerUnavailable && !res.row?.owner_at) {
    item.owner = null;
    item.ownerUnavailable = true;
  }
  return item;
}
