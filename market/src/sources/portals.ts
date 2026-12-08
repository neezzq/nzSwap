// Portals lots from its public, unauthenticated search (portal-market.com/api),
// the same endpoints the web app reads in the browser. Two loops share one pacer:
// the newest listings every 15 s, and a slow walk over every collection that
// also finds lots taken off sale.

import { type Attr, type Lot, dropCollectionsExcept, dropUnseen, saveLots } from '../db.ts';
import { config } from '../config.ts';
import { Pacer, getJson, giftSlug, log } from '../util.ts';
import { roundDone, status } from '../status.ts';

const API = 'https://portal-market.com/api';
const pacer = new Pacer(config.portalsGapMs);
const PAGE = 50; // Portals answers at most 50 per page
/** Pages overlap a little: lots sold during the walk shift the rest up. */
const STEP = 45;

interface PortalsCollection {
  id: string;
  name: string;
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
  attributes?: { type: string; value: string; rarity_per_mille: number | null }[];
}

function toLot(r: PortalsNft): Lot | null {
  const price = r.price == null ? NaN : Number(r.price);
  const num = r.external_collection_number;
  if (r.status !== 'listed' || !Number.isFinite(price) || price <= 0 || !Number.isInteger(num) || !r.name) return null;
  const attr = (t: string): Attr | null => {
    const a = r.attributes?.find((x) => x.type === t);
    // Portals calls it per mille, but the numbers are percent (the web app reads them the same way).
    return a ? { name: a.value, rarity: typeof a.rarity_per_mille === 'number' ? a.rarity_per_mille : null } : null;
  };
  const slug = r.tg_id && /^[\p{L}\p{N}]+-\d+$/u.test(r.tg_id) ? r.tg_id : `${giftSlug(r.name)}-${num}`;
  return {
    provider: 'portals',
    slug,
    collection: r.name,
    number: num,
    model: attr('model'),
    backdrop: attr('backdrop'),
    symbol: attr('symbol'),
    crafted: !!r.is_crafted,
    priceTon: price,
    priceStars: null,
    link: null,
  };
}

const listedAt = (byslug: Map<string, string | null>) => (l: Lot) => {
  const t = Date.parse(byslug.get(l.slug) ?? '');
  return Number.isFinite(t) ? t : null;
};

async function page(params: Record<string, string>): Promise<{ raw: number; lots: Lot[]; at: Map<string, string | null> }> {
  const q = new URLSearchParams({ limit: String(PAGE), sort_by: 'listed_at desc', status: 'listed', ...params });
  const res = await getJson<{ results?: PortalsNft[] }>(`${API}/nfts/search?${q}`, pacer);
  const results = res.results ?? [];
  const lots: Lot[] = [];
  const at = new Map<string, string | null>();
  for (const r of results) {
    const l = toLot(r);
    if (!l) continue;
    lots.push(l);
    at.set(l.slug, r.listed_at);
  }
  return { raw: results.length, lots, at };
}

/** Newest listings on every collection. Returns the pause before the next call. */
export async function portalsFresh(): Promise<number> {
  const p = await page({ offset: '0' });
  saveLots(p.lots, 'exact', listedAt(p.at));
  return 15_000;
}

/** One walk over every collection. */
export async function portalsRound(): Promise<number> {
  const t0 = Date.now();
  const res = await getJson<{ collections?: PortalsCollection[] }>(`${API}/collections?limit=1000`, pacer);
  const cols = res.collections ?? [];
  if (!cols.length) return 60_000;
  const dropped = dropCollectionsExcept(
    'portals',
    cols.filter((c) => (c.listed_count ?? 0) > 0).map((c) => c.name),
  );
  if (dropped) log('portals', `${dropped} lots of collections without listings dropped`);

  let total = 0;
  let done = 0;
  for (const c of cols) {
    done++;
    if (!(c.listed_count ?? 0)) continue;
    const start = Date.now();
    let complete = false;
    try {
      for (let offset = 0; offset < 100_000; offset += STEP) {
        const p = await page({ offset: String(offset), collection_ids: c.id });
        saveLots(p.lots, 'exact', listedAt(p.at));
        total += p.lots.length;
        if (p.raw < PAGE) {
          complete = true;
          break;
        }
      }
    } catch (e) {
      log('portals', `${c.name}:`, e instanceof Error ? e.message : e);
    }
    // Only a walk that reached the end may say which lots are gone.
    if (complete) dropUnseen(['portals'], c.name, start);
    status.portals.progress = `${done}/${cols.length} collections`;
  }
  roundDone('portals');
  log('portals', `round done: ${total} lots, ${Math.round((Date.now() - t0) / 1000)} s`);
  return 5 * 60_000;
}
