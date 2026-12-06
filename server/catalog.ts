// The list of collections with their issued counts, plus /api/meta.

import { cached } from './http.ts';
import { getCollections, indexedCounts } from './db.ts';
import { getDates, getGiftNames, getNameToId, giftSlug } from './sources/changes.ts';
import { getPortalsCollections } from './sources/portals.ts';
import { getRates } from './sources/rates.ts';
import { ALL_MARKETS, AVAILABLE_MARKETS, type GiftMeta, type MetaResponse } from '../shared/types.ts';

export interface GiftInfo {
  name: string;
  slug: string;
  id: string | null;
  issued: number | null;
  total: number | null;
  releasedAt: number | null;
}

const loadBase = cached(5 * 60_000, async () => {
  const [names, nameToId, dates] = await Promise.all([getGiftNames(), getNameToId(), getDates()]);
  return names.map((name) => {
    const id = nameToId[name] ?? null;
    return { name, slug: giftSlug(name), id, releasedAt: (id && dates.get(id)?.releasedAt) || null };
  });
});

/** Every upgradable gift, oldest release first, with issued counts from the DB. */
export async function getCatalog(): Promise<GiftInfo[]> {
  const base = await loadBase();
  const cols = getCollections();
  return base
    .map((g) => {
      const c = cols.get(g.name);
      return { ...g, slug: c?.slug ?? g.slug, issued: c?.issued ?? null, total: c?.total ?? null };
    })
    .sort((a, b) => (a.releasedAt ?? Infinity) - (b.releasedAt ?? Infinity) || a.name.localeCompare(b.name));
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export async function findGift(nameOrSlug: string): Promise<GiftInfo | undefined> {
  const key = norm(nameOrSlug);
  return (await getCatalog()).find((g) => norm(g.name) === key || norm(g.slug) === key);
}

export async function getMeta(): Promise<MetaResponse> {
  const [gifts, rates, portals] = await Promise.all([
    getCatalog(),
    getRates(),
    getPortalsCollections().catch(() => null),
  ]);
  const out: GiftMeta[] = gifts.map((g) => {
    const p = portals?.get(g.name);
    return {
      ...g,
      floorTon: p?.floor_price != null ? Number(p.floor_price) : null,
      listed: p?.listed_count ?? null,
    };
  });
  const listedTotal = portals ? [...portals.values()].reduce((s, c) => s + (c.listed_count ?? 0), 0) : null;
  return {
    gifts: out,
    totalIssued: gifts.reduce((s, g) => s + (g.issued ?? 0), 0),
    listedTotal,
    rates,
    markets: ALL_MARKETS.map((id) => ({ id, available: AVAILABLE_MARKETS.includes(id) })),
    updatedAt: Date.now(),
  };
}

export function coverageFor(gifts: GiftInfo[]) {
  const counts = indexedCounts();
  let indexed = 0;
  let total = 0;
  for (const g of gifts) {
    indexed += Math.min(counts.get(g.name) ?? 0, g.issued ?? 0);
    total += g.issued ?? 0;
  }
  return { indexed, total };
}
